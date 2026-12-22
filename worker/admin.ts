import { Hono } from "hono";
import { drizzle } from "drizzle-orm/d1";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  sql,
  type AnyColumn,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  adminChange,
  memberSearch,
  type AdminData,
  type AdminMembers,
} from "../shared/contracts";
import { administrator, flags } from "./access";
import { audit, flag, session, user } from "./db/schema";
import { contains } from "./search";
import type { AppEnv } from "./index";

export const admin = new Hono<AppEnv>();

// Names are not unique, so include the email address.
const label = (member: { name: AnyColumn; email: AnyColumn }) =>
  sql<string | null>`${member.name} || ' (' || ${member.email} || ')'`;

admin.use("*", async (c, next) => {
  if (!c.get("identity").admin)
    return c.json({ error: "Administrator verification required" }, 403);
  await next();
});

admin.get("/", async (c) => {
  const db = drizzle(c.env.DB);
  const actor = alias(user, "actor");
  const target = alias(user, "target");
  const [total, sessions, blocked, events] = await db.batch([
    db.select({ n: count() }).from(user),
    db
      .select({ n: count() })
      .from(session)
      .where(gt(session.expiresAt, new Date())),
    db.select({ n: count() }).from(user).where(eq(user.suspended, true)),
    db
      .select({
        id: audit.id,
        actor: audit.actor,
        action: audit.action,
        target: audit.target,
        createdAt: audit.createdAt,
        // Aliases keep the joined columns apart in a D1 batch.
        actorName: label(actor).as("actor_name"),
        targetName: label(target).as("target_name"),
      })
      .from(audit)
      .leftJoin(actor, eq(actor.id, audit.actor))
      .leftJoin(
        target,
        and(
          eq(target.id, audit.target),
          inArray(audit.action, ["suspended", "reactivated"]),
        ),
      )
      .orderBy(desc(audit.id))
      .limit(50),
  ]);
  return c.json({
    stats: {
      members: total[0].n,
      activeSessions: sessions[0].n,
      suspended: blocked[0].n,
    },
    flags: await flags(c.env.DB),
    events: events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
  } satisfies AdminData);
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
        suspended: user.suspended,
      })
      .from(user)
      .where(match)
      .orderBy(desc(user.createdAt), user.id)
      .limit(20)
      .offset(page * 20),
  ]);
  return c.json({
    total: total[0].n,
    users: users.map((u) => ({
      ...u,
      admin: administrator(c.env.ADMIN_USER_IDS, u.id),
    })),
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
