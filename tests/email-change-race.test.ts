import { readFileSync, readdirSync } from "node:fs";
import { Hono } from "hono";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { cancelEmailChange, emailChange } from "../worker/email-change";
import type { AppEnv } from "../worker/index";

// Runs something else between every two database calls of a confirmation.
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: "export default {}",
    compatibilityDate: "2026-12-01",
    d1Databases: ["DB"],
  }),
);
let db: D1Database;
let mail: { to: string; token: string }[] = [];

beforeAll(async () => {
  db = (await mf.getD1Database("DB")) as unknown as D1Database;
  for (const name of readdirSync("migrations").sort())
    if (name.endsWith(".sql"))
      for (const sql of readFileSync("migrations/" + name, "utf8").split(
        "--> statement-breakpoint",
      ))
        await db.prepare(sql.trim()).run();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await mf.dispose();
});
beforeEach(async () => {
  mail = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { to, text } = JSON.parse(String(init.body));
    const token = /token=(\w+)/.exec(text)?.[1];
    if (token) mail.push({ to: to[0], token });
    return new Response("{}");
  });
  await db.batch([
    db.prepare("DELETE FROM verification"),
    db.prepare("DELETE FROM user"),
    db.prepare(
      "INSERT INTO user(id,email,email_verified,name,created_at,updated_at) VALUES ('m','old@example.test',1,'M',0,0)",
    ),
    db.prepare(
      "INSERT INTO session(id,user_id,token,expires_at,created_at,updated_at) VALUES ('s','m','t',9999999999999,0,0)",
    ),
  ]);
});

function interrupted(before: () => Promise<void>) {
  const originals = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const run =
      (method: "all" | "first" | "raw" | "run") =>
      async (...args: never[]) => {
        await before();
        return (statement[method] as (...args: never[]) => unknown)(...args);
      };
    const wrapped = {
      bind: (...values: unknown[]) => wrap(statement.bind(...values)),
      all: run("all"),
      first: run("first"),
      raw: run("raw"),
      run: run("run"),
    } as unknown as D1PreparedStatement;
    originals.set(wrapped, statement);
    return wrapped;
  };
  return {
    prepare: (sql: string) => wrap(db.prepare(sql)),
    batch: async (statements: D1PreparedStatement[]) => {
      await before();
      return db.batch(statements.map((s) => originals.get(s)!));
    },
  } as unknown as D1Database;
}

async function call(path: string, body: object, binding = db) {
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
        id: "m",
        name: "M",
        email: "old@example.test",
        emailVerified: true,
        createdAt: new Date(0),
      },
      sessionId: "s",
      signedInAt: Date.now(),
      admin: false,
    });
    await next();
  });
  app.route("/", emailChange);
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

const start = (email: string) => call("/", { email });
const pending = async () => {
  const value = await db
    .prepare("SELECT value FROM verification WHERE id = 'email-change:m'")
    .first<string>("value");
  return value ? (JSON.parse(value) as { to: string; step: string }) : null;
};
const address = () =>
  db.prepare("SELECT email FROM user WHERE id = 'm'").first("email");

/** Confirms a link and runs `action` before database call number `call`. */
async function confirmDuring(
  token: string,
  position: number,
  action: () => Promise<unknown>,
) {
  let calls = 0;
  const binding = interrupted(async () => {
    if (calls++ === position) await action();
  });
  const status = await call("/confirm", { token }, binding);
  return { status, reached: calls > position };
}

for (const step of ["old", "new"] as const) {
  async function link() {
    await db.prepare("DELETE FROM verification").run();
    await db.prepare("UPDATE user SET email = 'old@example.test'").run();
    mail = [];
    expect(await start("first@example.test")).toBe(202);
    if (step === "new")
      expect(await call("/confirm", { token: mail[0].token })).toBe(202);
    return mail.at(-1)!.token;
  }

  test(`a change cancelled while the ${step} address confirms stays cancelled`, async () => {
    let position = 0;
    for (; ; position++) {
      const token = await link();
      const { status, reached } = await confirmDuring(token, position, () =>
        cancelEmailChange(db, "m"),
      );
      if (!reached) break;
      expect(await pending()).toBeNull();
      // Cancelling either came first or the change was already complete.
      expect(await address()).toBe(
        status === 200 ? "first@example.test" : "old@example.test",
      );
    }
    expect(position).toBeGreaterThan(0);
  });

  test(`a newer request made while the ${step} address confirms wins`, async () => {
    let position = 0;
    for (; ; position++) {
      const token = await link();
      const { reached } = await confirmDuring(token, position, () =>
        start("second@example.test"),
      );
      if (!reached) break;
      expect(await pending()).toMatchObject({
        to: "second@example.test",
        step: "old",
      });
    }
    expect(position).toBeGreaterThan(0);
  });
}

test("a late address conflict rolls back session and reset link removal", async () => {
  expect(await start("new@example.test")).toBe(202);
  expect(await call("/confirm", { token: mail[0].token })).toBe(202);
  const token = mail[1].token;
  const expires = Date.now() + 60_000;
  await db.batch([
    db
      .prepare(
        "INSERT INTO session(id,user_id,token,expires_at,created_at,updated_at) VALUES ('other','m','other-token',?,0,0)",
      )
      .bind(expires),
    db
      .prepare(
        "INSERT INTO verification(id,identifier,value,expires_at,created_at,updated_at) VALUES ('reset','reset-password:test','m',?,0,0)",
      )
      .bind(expires),
    db.prepare(
      "INSERT INTO user(id,email,email_verified,name,created_at,updated_at) VALUES ('late','new@example.test',1,'Late',0,0)",
    ),
  ]);
  const state = () =>
    db
      .prepare(
        `SELECT email,
      EXISTS(SELECT 1 FROM session WHERE id = 'other') AS otherSession,
      EXISTS(SELECT 1 FROM verification WHERE id = 'reset') AS resetLink
      FROM user WHERE id = 'm'`,
      )
      .first();

  expect(await call("/confirm", { token })).toBe(400);
  expect(await state()).toEqual({
    email: "old@example.test",
    otherSession: 1,
    resetLink: 1,
  });

  // The same batch can now commit, including both deletes.
  await db.prepare("DELETE FROM user WHERE id = 'late'").run();
  expect(await call("/confirm", { token })).toBe(200);
  expect(await state()).toEqual({
    email: "new@example.test",
    otherSession: 0,
    resetLink: 0,
  });
});
