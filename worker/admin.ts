import { Hono } from "hono";
import { drizzle } from "drizzle-orm/d1";
import { count, desc, eq, gt } from "drizzle-orm";
import { adminChange, type AdminData } from "../shared/contracts";
import { administrator, flags } from "./access";
import { audit, flag, session, user } from "./db/schema";
import type { AppEnv } from "./index";

export const admin = new Hono<AppEnv>();

admin.use("*", async (c, next) => {
  if (!c.get("identity").admin)
    return c.json({ error: "Administrator verification required" }, 403);
  await next();
});

admin.get("/", async (c) => {
  const page = Number(c.req.query("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0 || page > 1e6)
    return c.json({ error: "Invalid page" }, 400);
  const db = drizzle(c.env.DB);
  const [total, sessions, blocked, users, events] = await db.batch([
    db.select({ n: count() }).from(user),
    db
      .select({ n: count() })
      .from(session)
      .where(gt(session.expiresAt, new Date())),
    db.select({ n: count() }).from(user).where(eq(user.suspended, true)),
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        suspended: user.suspended,
      })
      .from(user)
      .orderBy(desc(user.createdAt), user.id)
      .limit(20)
      .offset(page * 20),
    db.select().from(audit).orderBy(desc(audit.id)).limit(50),
  ]);
  return c.json({
    stats: {
      members: total[0].n,
      activeSessions: sessions[0].n,
      suspended: blocked[0].n,
    },
    flags: await flags(c.env.DB),
    users: users.map((u) => ({
      ...u,
      admin: administrator(c.env.ADMIN_USER_IDS, u.id),
    })),
    events: events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
  } satisfies AdminData);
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
