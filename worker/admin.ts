import { Hono, type Context } from "hono";
import { drizzle } from "drizzle-orm/d1";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  like,
  lt,
  or,
  sql,
  type AnyColumn,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  activityPage,
  adminChange,
  memberSearch,
  type AdminActivity,
  type AdminData,
  type AdminMembers,
} from "../shared/contracts";
import { administrator, flags, recent } from "./access";
import {
  audit,
  flag,
  session,
  twoFactor,
  user,
  verification,
} from "./db/schema";
import { pendingId } from "./email-change";
import { sendNotice } from "./notices";
import { contains } from "./search";
import type { AppEnv } from "./index";

export const admin = new Hono<AppEnv>();

// Names are not unique, so include the email address.
const label = (member: { name: AnyColumn; email: AnyColumn }) =>
  sql<string | null>`${member.name} || ' (' || ${member.email} || ')'`;

/** The site owner turns this on, because it relies on checking who is asking. */
function resetAllowed(env: AppEnv["Bindings"]) {
  return env.ADMIN_MFA_RESET === "true";
}

admin.use("*", async (c, next) => {
  if (!c.get("identity").admin)
    return c.json({ error: "Administrator verification required" }, 403);
  await next();
});

admin.get("/", async (c) => {
  const db = drizzle(c.env.DB);
  const [total, sessions, blocked] = await db.batch([
    db.select({ n: count() }).from(user),
    db
      .select({ n: count() })
      .from(session)
      .where(gt(session.expiresAt, new Date())),
    db.select({ n: count() }).from(user).where(eq(user.suspended, true)),
  ]);
  return c.json({
    stats: {
      members: total[0].n,
      activeSessions: sessions[0].n,
      suspended: blocked[0].n,
    },
    flags: await flags(c.env.DB),
    aiReady: Boolean(c.env.ANTHROPIC_API_KEY),
  } satisfies AdminData);
});

const eventsPerPage = 50;

// Pages start from a record and not a number, so new records don't move them.
admin.get("/activity", async (c) => {
  const input = activityPage.safeParse(c.req.query());
  if (!input.success) return c.json({ error: "Invalid page" }, 400);
  const { before } = input.data;
  const actor = alias(user, "actor");
  const target = alias(user, "target");
  // One more than a page, to know if there are older ones.
  const found = await drizzle(c.env.DB)
    .select({
      id: audit.id,
      actor: audit.actor,
      action: audit.action,
      target: audit.target,
      createdAt: audit.createdAt,
      actorName: label(actor),
      targetName: label(target),
    })
    .from(audit)
    .leftJoin(actor, eq(actor.id, audit.actor))
    .leftJoin(
      target,
      and(
        eq(target.id, audit.target),
        inArray(audit.action, ["suspended", "reactivated", "mfa-reset"]),
      ),
    )
    .where(before ? lt(audit.id, before) : undefined)
    .orderBy(desc(audit.id))
    .limit(eventsPerPage + 1);
  const events = found.slice(0, eventsPerPage);
  return c.json({
    events: events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
    before: found.length > eventsPerPage ? events[events.length - 1].id : null,
  } satisfies AdminActivity);
});

// A POST keeps searched names and email addresses out of request URLs.
admin.post("/members", async (c) => {
  const input = memberSearch.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "Invalid search" }, 400);
  const { search, page } = input.data;
  const db = drizzle(c.env.DB);
  const match = search
    ? contains([user.name, user.email, user.username], search)
    : undefined;
  const [total, users] = await db.batch([
    db.select({ n: count() }).from(user).where(match),
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        username: user.username,
        suspended: user.suspended,
        enrolled: user.twoFactorEnabled,
      })
      .from(user)
      .where(match)
      .orderBy(desc(user.createdAt), user.id)
      .limit(20)
      .offset(page * 20),
  ]);
  return c.json({
    total: total[0].n,
    users: users.map(({ enrolled, ...u }) => {
      const admin = administrator(c.env.ADMIN_USER_IDS, u.id);
      return {
        ...u,
        admin,
        mfaReset: resetAllowed(c.env) && enrolled && !u.suspended && !admin,
      };
    }),
  } satisfies AdminMembers);
});

admin.post("/", async (c) => {
  const change = adminChange.safeParse(await c.req.json().catch(() => null));
  if (!change.success) return c.json({ error: "Invalid change" }, 400);
  const actor = c.get("identity").user.id;
  const db = drizzle(c.env.DB);
  const log = (action: string, target: string) =>
    db.insert(audit).values({ actor, action, target, createdAt: new Date() });
  const data = change.data;
  if (data.type === "flag") {
    await db.batch([
      db
        .insert(flag)
        .values({ key: data.key, enabled: data.enabled })
        .onConflictDoUpdate({
          target: flag.key,
          set: { enabled: data.enabled },
        }),
      log(data.enabled ? "enabled" : "disabled", data.key),
    ]);
  } else if (data.type === "mfa-reset") {
    return resetSecondFactor(c, data.id);
  } else {
    if (administrator(c.env.ADMIN_USER_IDS, data.id))
      return c.json({ error: "Protected administrator" }, 403);
    if (
      !(await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, data.id))
        .get())
    )
      return c.notFound();
    const update = db
      .update(user)
      .set({ suspended: data.suspended, updatedAt: new Date() })
      .where(eq(user.id, data.id));
    if (data.suspended) {
      await db.batch([
        update,
        db.delete(session).where(eq(session.userId, data.id)),
        log("suspended", data.id),
      ]);
    } else {
      await db.batch([update, log("reactivated", data.id)]);
    }
  }
  return c.json({ ok: true });
});

async function resetSecondFactor(c: Context<AppEnv>, id: string) {
  const { user: me, sessionId } = c.get("identity");
  if (!resetAllowed(c.env)) return c.json({ error: "Not enabled" }, 403);
  if (administrator(c.env.ADMIN_USER_IDS, id))
    return c.json({ error: "Protected administrator" }, 403);
  const db = drizzle(c.env.DB);
  const own = await db
    .select({ verifiedAt: session.verifiedAt })
    .from(session)
    .where(eq(session.id, sessionId))
    .get();
  if (!own?.verifiedAt || !recent(own.verifiedAt.getTime()))
    return c.json({ error: "Sign in again" }, 403);
  // Every write checks this, and the last one makes it false.
  const target = and(
    eq(user.id, id),
    eq(user.twoFactorEnabled, true),
    eq(user.suspended, false),
  );
  const member = db.select({ id: user.id }).from(user).where(target);
  const now = new Date();
  const [, , , , updated] = await db.batch([
    db.insert(audit).select(
      db
        .select({
          id: sql<number>`NULL`.as("id"),
          actor: sql<string>`${me.id}`.as("actor"),
          action: sql<string>`'mfa-reset'`.as("action"),
          target: user.id,
          createdAt: sql<Date>`${now.getTime()}`.as("created_at"),
        })
        .from(user)
        .where(target),
    ),
    db.delete(twoFactor).where(inArray(twoFactor.userId, member)),
    db.delete(session).where(inArray(session.userId, member)),
    db.delete(verification).where(
      or(
        // Devices that may skip the second factor.
        and(
          inArray(verification.value, member),
          like(verification.identifier, "trust-device-%"),
        ),
        and(eq(verification.id, pendingId(id)), sql`EXISTS ${member}`),
      ),
    ),
    db
      .update(user)
      .set({ twoFactorEnabled: false, updatedAt: now })
      .where(target)
      .returning({ email: user.email, emailVerified: user.emailVerified }),
  ]);
  if (!updated.length)
    return c.json({ error: "Two-factor authentication is not on" }, 409);
  c.executionCtx.waitUntil(sendNotice(c.env, updated[0], "mfa-reset", "both"));
  return c.json({ ok: true });
}
