import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { admin } from "../worker/admin";
import { emailChange } from "../worker/email-change";
import type { AppEnv } from "../worker/index";
import { migratedD1 } from "./d1";

let db: D1Database;
let dispose: () => Promise<void>;
let mail: { to: string[]; subject: string; text: string }[] = [];

beforeAll(async () => {
  const local = await migratedD1();
  db = local.DB as unknown as D1Database;
  dispose = local.dispose;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await dispose();
});
beforeEach(async () => {
  mail = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    mail.push(JSON.parse(String(init.body)));
    return new Response("{}");
  });
  const later = Date.now() + 3_600_000;
  const week = Date.now() - 8 * 86_400_000;
  await db.batch(
    [
      "DROP TRIGGER IF EXISTS fail",
      "DELETE FROM admin_audit",
      "DELETE FROM verification",
      "DELETE FROM user",
      "INSERT INTO user(id,email,email_verified,name,two_factor_enabled,created_at,updated_at) VALUES ('boss','boss@example.test',1,'B',1,0,0),('m','m@example.test',1,'M',1,0,0),('other','other@example.test',1,'O',1,0,0)",
      `INSERT INTO session(id,user_id,token,expires_at,verified_at,created_at,updated_at) VALUES ('boss','boss','b',${later},${Date.now()},0,0),('m','m','m',${later},${Date.now()},0,0),('other','other','o',${later},NULL,0,0)`,
      `INSERT INTO two_factor(id,user_id,secret,backup_codes,enabled_at) VALUES ('m','m','s','c',${week}),('other','other','s','c',${week})`,
      `INSERT INTO verification(id,identifier,value,expires_at,created_at,updated_at) VALUES ('email-change:m','email-change:m','{}',${later},0,0),('email-change:other','email-change:other','{}',${later},0,0),('tm','trust-device-m','m',${later},0,0),('to','trust-device-o','other',${later},0,0)`,
    ].map((sql) => db.prepare(sql)),
  );
});

async function call(
  user: "boss" | "m",
  path: string,
  body: object,
  binding = db,
  setting: string | undefined = "true",
) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("options", {
      local: false,
      email: true,
      github: false,
      google: false,
    });
    c.set("identity", {
      user: {
        id: user,
        name: user,
        email: user + "@example.test",
        emailVerified: true,
        createdAt: new Date(0),
      },
      sessionId: user,
      signedInAt: Date.now(),
      admin: user === "boss",
    });
    await next();
  });
  app.route("/admin", admin);
  app.route("/email", emailChange);
  app.onError((_error, c) => c.json({ error: "Failed" }, 500));
  const tasks: Promise<unknown>[] = [];
  const response = await app.request(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    {
      DB: binding,
      BETTER_AUTH_URL: "https://app.example",
      EMAIL_FROM: "a@example.test",
      RESEND_API_KEY: "t",
      ADMIN_USER_IDS: "boss,second",
      ADMIN_MFA_RESET: setting,
    },
    {
      waitUntil: (task: Promise<unknown>) => void tasks.push(task),
      passThroughOnException() {},
      props: {},
    } as unknown as ExecutionContext,
  );
  await Promise.all(tasks);
  return response.status;
}
const reset = (id = "m", binding = db, setting?: string) =>
  call("boss", "/admin", { type: "mfa-reset", id }, binding, setting);

/** What a reset removes for one member, and the audit records it wrote. */
async function state(id = "m") {
  const row = await db
    .prepare(
      `SELECT two_factor_enabled AS enrolled,
      (SELECT count(*) FROM two_factor WHERE user_id = ?1) AS factor,
      (SELECT count(*) FROM session WHERE user_id = ?1) AS sessions,
      (SELECT count(*) FROM verification WHERE id = 'email-change:' || ?1) AS change,
      (SELECT count(*) FROM verification WHERE value = ?1) AS trusted,
      (SELECT count(*) FROM admin_audit WHERE target = ?1) AS audited
      FROM user WHERE id = ?1`,
    )
    .bind(id)
    .first();
  return Object.values(row!).join();
}
const untouched = "1,1,1,1,1,0";
const done = "0,0,0,0,0,1";

/** Runs `action` before the reset's batch, after its earlier checks. */
const beforeBatch = (action: () => Promise<unknown>) =>
  ({
    prepare: (sql: string) => db.prepare(sql),
    batch: async (statements: D1PreparedStatement[]) => {
      await action();
      return db.batch(statements);
    },
  }) as unknown as D1Database;

test("a reset removes everything of one member and tells them in both languages", async () => {
  expect(await reset()).toBe(200);
  expect(await state()).toBe(done);
  expect(await state("other")).toBe(untouched);
  expect(
    await db.prepare("SELECT actor, action, target FROM admin_audit").first(),
  ).toEqual({ actor: "boss", action: "mfa-reset", target: "m" });
  expect(mail).toHaveLength(1);
  expect(mail[0].to).toEqual(["m@example.test"]);
  expect(mail[0].subject).toContain("An administrator turned off");
  expect(mail[0].subject).toContain("Ylläpitäjä poisti");
  expect(mail[0].text).toContain("If you did not");
  expect(mail[0].text).toContain("Jos et");
  expect(mail[0].text).not.toMatch(/https?:/);
  // Nothing is left to turn off.
  expect(await reset()).toBe(409);
  expect(await state()).toBe(done);
  expect(mail).toHaveLength(1);
});

test("a failure in the last write undoes the whole reset", async () => {
  await db
    .prepare(
      "CREATE TRIGGER fail BEFORE UPDATE ON user BEGIN SELECT RAISE(ABORT, 'no'); END",
    )
    .run();
  expect(await reset()).toBe(500);
  expect(await state()).toBe(untouched);
  expect(mail).toHaveLength(0);
});

test("the member is checked again when the changes are written", async () => {
  const change = (sql: string) =>
    beforeBatch(() => db.prepare("UPDATE user SET " + sql).run());
  expect(await reset("m", change("suspended = 1 WHERE id = 'm'"))).toBe(409);
  expect(await state()).toBe(untouched);
  await db.prepare("UPDATE user SET suspended = 0").run();
  expect(await reset("m", change("two_factor_enabled = 0"))).toBe(409);
  expect(await state()).toBe("0,1,1,1,1,0");
  expect(mail).toHaveLength(0);
});

test("the setting, a fresh second factor and an ordinary member are required", async () => {
  for (const setting of ["", "false", "TRUE", "1"])
    expect(await reset("m", db, setting)).toBe(403);
  for (const id of ["boss", "second"]) expect(await reset(id)).toBe(403);
  expect(await reset("missing")).toBe(409);
  for (const verified of [null, Date.now() - 300_001]) {
    await db
      .prepare("UPDATE session SET verified_at = ?1 WHERE id = 'boss'")
      .bind(verified)
      .run();
    expect(await reset()).toBe(403);
  }
  expect(await call("m", "/admin", { type: "mfa-reset", id: "other" })).toBe(
    403,
  );
  expect(await state()).toBe(untouched);
  expect(await state("other")).toBe(untouched);
});

test("an email change that was being requested does not outlive a reset", async () => {
  // The request has already accepted the old second factor at any of these points.
  let position = 0;
  for (; ; position++) {
    await db.batch(
      [
        "DELETE FROM verification",
        "DELETE FROM admin_audit",
        "UPDATE user SET two_factor_enabled = 1",
        `INSERT OR REPLACE INTO session(id,user_id,token,expires_at,verified_at,created_at,updated_at) VALUES ('m','m','m',${Date.now() + 3_600_000},${Date.now()},0,0)`,
        "INSERT OR REPLACE INTO two_factor(id,user_id,secret,backup_codes,enabled_at) VALUES ('m','m','s','c',0)",
      ].map((sql) => db.prepare(sql)),
    );
    let calls = 0;
    const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
      new Proxy(statement, {
        get(target, key) {
          const value = Reflect.get(target, key) as unknown;
          if (typeof value !== "function") return value;
          if (key === "bind")
            return (...args: unknown[]) => wrap(target.bind(...args));
          return async (...args: unknown[]) => {
            if (calls++ === position) expect(await reset()).toBe(200);
            return Reflect.apply(value, target, args) as unknown;
          };
        },
      });
    const binding = {
      prepare: (sql: string) => wrap(db.prepare(sql)),
    } as unknown as D1Database;
    await call("m", "/email", { email: "new@example.test" }, binding);
    if (calls <= position) break;
    expect(
      await db
        .prepare("SELECT id FROM verification WHERE id = 'email-change:m'")
        .first(),
    ).toBeNull();
  }
  expect(position).toBeGreaterThan(2);
});
