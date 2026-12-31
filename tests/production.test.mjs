import { URLSearchParams } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { URI } from "otpauth";
import { setTimeout } from "node:timers";
import { Response, Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { Buffer } from "node:buffer";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { appName } from "../shared/app.ts";

const output = resolve(".cloudflare/output/v1/workers/default");
const bundle = resolve(output, "bundle");
const config = JSON.parse(
  readFileSync(resolve(output, "worker.config.json"), "utf8"),
);
const origin = "https://starter.example";

async function setup(t, mailbox, turnstile = false, outbound, settings = {}) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: [
        config.manifest.mainModule,
        ...readdirSync(resolve(bundle, "assets"))
          .filter((name) => name.endsWith(".js"))
          .map((name) => "assets/" + name),
      ].map((path) => ({
        type: "ESModule",
        path: resolve(bundle, path),
      })),
      modulesRoot: bundle,
      compatibilityDate: config.compatibilityDate,
      compatibilityFlags: config.compatibilityFlags,
      d1Databases: ["DB"],
      outboundService: async (request) => {
        if (
          turnstile &&
          request.url ===
            "https://challenges.cloudflare.com/turnstile/v0/siteverify"
        ) {
          const body = new URLSearchParams(await request.text());
          assert.equal(body.get("secret"), "private-key");
          const token = body.get("response");
          return new Response(
            JSON.stringify({
              success: token !== "invalid",
              hostname:
                token === "foreign"
                  ? "other.example"
                  : new URL(origin).hostname,
              action: token === "wrong-action" ? "signin" : "signup",
            }),
          );
        }
        const simulated = await outbound?.(request);
        if (simulated) return simulated;
        if (request.url.startsWith("https://api.pwnedpasswords.com/range/"))
          return new Response("");
        assert.equal(request.url, "https://api.resend.com/emails");
        assert.ok(mailbox);
        const { subject, text, to } = await request.json();
        // Security notices have no link.
        const link = URL.parse(text.split("\n")[2]) ?? {};
        // Every subject ends with the product name. Tests compare the rest.
        const suffix = " · " + appName;
        assert.ok(subject.endsWith(suffix));
        const title = subject.slice(0, -suffix.length);
        mailbox.push(Object.assign(link, { subject: title, text, to }));
        return new Response("{}");
      },
      bindings: {
        ...(turnstile
          ? {
              TURNSTILE_SITE_KEY: "public-key",
              TURNSTILE_SECRET_KEY: "private-key",
            }
          : {}),
        ADMIN_USER_IDS: "test-admin",
        ...settings,
        ...(mailbox
          ? { EMAIL_FROM: "account@example.test", RESEND_API_KEY: "fake-token" }
          : {}),
        BETTER_AUTH_URL: origin,
        BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
        GOOGLE_CLIENT_ID: "test-google",
        GOOGLE_CLIENT_SECRET: "test-only",
        GITHUB_CLIENT_ID: "test-github",
        GITHUB_CLIENT_SECRET: "test-only",
      },
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  for (const name of readdirSync("migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    for (const sql of readFileSync("migrations/" + name, "utf8").split(
      "--> statement-breakpoint",
    )) {
      if (sql.trim()) await db.prepare(sql.trim()).run();
    }
  }
  return mf;
}
test("production build only starts configured OAuth providers", async (t) => {
  const mf = await setup(t);
  const login = async (path, provider) =>
    mf.dispatchFetch(origin + "/api/auth/" + path, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "cf-connecting-ip": "192.0.2.1",
      },
      body: JSON.stringify({
        provider,
        callbackURL: "/dashboard",
        disableRedirect: true,
      }),
    });
  assert.deepEqual(
    await (await mf.dispatchFetch(origin + "/api/providers")).json(),
    {
      local: false,
      email: false,
      google: true,
      github: true,
      registrationClosed: false,
    },
  );
  for (const path of ["sign-up/email", "sign-in/email"])
    assert.equal((await login(path)).status, 404);
  for (const [provider, host] of [
    ["google", "accounts.google.com"],
    ["github", "github.com"],
  ]) {
    const response = await login("sign-in/social", provider);
    assert.equal(response.status, 200);
    const url = new URL((await response.json()).url);
    assert.equal(url.host, host);
    assert.equal(
      url.searchParams.get("redirect_uri"),
      origin + "/api/auth/callback/" + provider,
    );
    assert.ok(url.searchParams.get("state"));
  }
});

test("pages and API responses send the same HTTPS policy", async (t) => {
  const mf = await setup(t);
  const api = await mf.dispatchFetch(origin + "/api/health");
  const policy = api.headers.get("strict-transport-security");
  assert.equal(policy, "max-age=15552000");
  const built = readFileSync(resolve(output, "assets", "_headers"), "utf8");
  const [path, ...rules] = built.trim().split("\n");
  assert.equal(path, "/*");
  assert.ok(
    rules.some((r) => r.trim() === "Strict-Transport-Security: " + policy),
  );
});

test("built stylesheets contain no inline font data", () => {
  const assets = resolve(output, "assets");
  const styles = readdirSync(assets, { recursive: true }).filter((name) =>
    name.endsWith(".css"),
  );
  assert.ok(styles.length > 0, "No built stylesheets found");
  for (const name of styles) {
    const css = readFileSync(resolve(assets, name), "utf8");
    assert.ok(!/data:font/i.test(css), `Inline font in ${name}`);
  }
});

test("email verification, one-use recovery and session revocation", async (t) => {
  const mail = [];
  const mf = await setup(t, mail);
  const email = "example@example.test",
    password = randomBytes(16).toString("hex");
  const post = async (path, data, language) =>
    mf.dispatchFetch(origin + "/api/auth/" + path, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "cf-connecting-ip": "192.0.2.3",
        ...(language && { "x-language": language }),
      },
      body: JSON.stringify(data),
    });
  const receive = async (pathname, subject) => {
    for (let i = 0; i < 100 && !mail.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    const link = mail.shift();
    assert.equal(link?.origin, pathname && origin);
    assert.equal(link?.pathname, pathname);
    assert.equal(link.subject, subject);
    return link;
  };
  const created = await post("sign-up/email", {
    email,
    password,
    name: "New member",
  });
  assert.equal(created.status, 200);
  assert.equal(created.headers.get("set-cookie"), null);
  const verify = await receive(
    "/api/auth/verify-email",
    "Verify your email address",
  );
  assert.equal(
    (await post("sign-in/email", { email, password }, "fi")).status,
    403,
  );
  await receive("/api/auth/verify-email", "Vahvista sähköpostiosoitteesi");
  // The sign-in page tells these addresses apart, see e2e/verify-link.spec.ts.
  const open = async (url) => {
    const response = await mf.dispatchFetch(url, { redirect: "manual" });
    assert.equal(response.status, 302);
    return response.headers.get("location");
  };
  const damaged = new URL(verify);
  damaged.searchParams.set("token", "invalid");
  assert.equal(await open(damaged), "/login?verified=1&error=INVALID_TOKEN");
  assert.equal(await open(verify), "/login?verified=1");
  const session = await post("sign-in/email", { email, password });
  assert.equal(session.status, 200);
  const cookie = session.headers.get("set-cookie").split(";")[0];
  const me = () =>
    mf.dispatchFetch(origin + "/api/me", { headers: { cookie } });
  assert.equal((await me()).status, 200);
  assert.equal(
    (await post("request-password-reset", { email }, "fi")).status,
    200,
  );
  const link = await receive("/reset-password", "Vaihda salasanasi");
  const reset = {
    token: link.searchParams.get("token"),
    newPassword: password + "1",
  };
  assert.equal((await post("reset-password", reset, "fi")).status, 200);
  await receive(undefined, "Salasanasi vaihdettiin");
  assert.equal((await me()).status, 401);
  assert.equal((await post("reset-password", reset)).status, 400);
  assert.equal(
    (await post("sign-in/email", { email, password: reset.newPassword }))
      .status,
    200,
  );
  assert.equal(mail.length, 0);
});

test("admin operations require an assigned ID and MFA, enforce suspension and log changes", async (t) => {
  const mf = await setup(t, []);
  const db = await mf.getD1Database("DB");
  const password = randomBytes(16).toString("hex");
  const hashed = await hashPassword(password);
  const request = (path, cookie = "", data) =>
    mf.dispatchFetch(origin + "/api/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        origin,
        cookie,
        "content-type": "application/json",
        "cf-connecting-ip": "192.0.2.7",
      },
      body: JSON.stringify(data),
    });
  const sessionCookie = (response) =>
    response.headers
      .getSetCookie()
      .find(
        (s) => s.includes("session_token=") && !s.includes("session_token=;"),
      )
      ?.split(";")[0];
  const signIn = (id) =>
    request("auth/sign-in/email", "", {
      email: id + "@example.test",
      password,
    });
  async function seed(id) {
    await db
      .prepare(
        "INSERT INTO user(id,email,email_verified,name,created_at,updated_at) VALUES (?,?,1,?,?,?)",
      )
      .bind(id, id + "@example.test", id, Date.now(), Date.now())
      .run();
    await db
      .prepare(
        "INSERT INTO account(id,user_id,account_id,provider_id,password,created_at,updated_at) VALUES (?,?,?,'credential',?,?,?)",
      )
      .bind(id, id, id, hashed, Date.now(), Date.now())
      .run();
    const res = await signIn(id);
    assert.equal(res.status, 200);
    return sessionCookie(res);
  }
  const ordinary = await seed("ordinary");
  const first = await seed("test-admin");
  assert.equal((await request("admin")).status, 401);
  assert.equal((await request("admin", ordinary)).status, 403);
  assert.equal((await request("admin", first)).status, 403);
  for (const [cookie, status] of [
    ["", 401],
    [ordinary, 403],
    [first, 403],
  ])
    assert.equal((await request("admin/activity", cookie)).status, status);
  const find = (cookie, search, page = 0) =>
    request("admin/members", cookie, { search, page });
  assert.equal((await find("", "")).status, 401);
  assert.equal((await find(ordinary, "")).status, 403);
  assert.equal((await find(first, "")).status, 403);
  const enrollment = await request("auth/two-factor/enable", first, {
    password,
  });
  assert.equal(enrollment.status, 200);
  const code = URI.parse((await enrollment.json()).totpURI).generate();
  const verify = await request("auth/two-factor/verify-totp", first, { code });
  assert.equal(verify.status, 200);
  const admin = sessionCookie(verify);
  // The query needs MFA enrollment to compute mfaReset. Keep enrollment private.
  const self = await find(admin, "test-admin");
  assert.equal(self.status, 200);
  assert.deepEqual(await self.json(), {
    total: 1,
    users: [
      {
        id: "test-admin",
        name: "test-admin",
        email: "test-admin@example.test",
        emailVerified: true,
        username: null,
        suspended: false,
        admin: true,
        mfaReset: false,
      },
    ],
  });
  assert.equal(
    (await request("auth/two-factor/disable", admin, { password })).status,
    403,
  );
  const change = (data) => request("admin", admin, data);
  assert.equal(
    (await change({ type: "status", id: "test-admin", suspended: true }))
      .status,
    403,
  );
  assert.equal(
    (await change({ type: "status", id: "ordinary", suspended: true })).status,
    200,
  );
  assert.equal((await request("me", ordinary)).status, 401);
  const denied = await signIn("ordinary");
  assert.notEqual(denied.status, 429);
  assert.equal(sessionCookie(denied), undefined);
  // Reset the isolated test clock window before the fourth sign-in from this address.
  await db.prepare("DELETE FROM rate_limit").run();
  assert.equal(
    (await change({ type: "status", id: "ordinary", suspended: false })).status,
    200,
  );
  assert.equal((await signIn("ordinary")).status, 200);
  assert.equal(
    (await change({ type: "flag", key: "registration", enabled: false }))
      .status,
    200,
  );
  for (const email of ["closed@example.test", "ordinary@example.test"]) {
    const response = await request("auth/sign-up/email", "", {
      email,
      password,
      name: "Test",
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: "Registration is closed",
      code: "REGISTRATION_CLOSED",
    });
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
  const result = await request("admin", admin);
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.stats.members, 2);
  assert.equal(data.flags.registration, false);
  const activity = async (query = "") => {
    const response = await request("admin/activity" + query, admin);
    assert.equal(response.status, 200);
    return response.json();
  };
  const recorded = await activity();
  assert.equal(recorded.before, null);
  assert.deepEqual(
    recorded.events.map((e) => e.action),
    ["disabled", "reactivated", "suspended"],
  );
  assert.deepEqual(
    recorded.events.map((e) => [e.actorName, e.target, e.targetName]),
    [
      ["test-admin (test-admin@example.test)", "registration", null],
      ...Array(2).fill([
        "test-admin (test-admin@example.test)",
        "ordinary",
        "ordinary (ordinary@example.test)",
      ]),
    ],
  );

  await db
    .prepare(
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 21) INSERT INTO user(id,email,email_verified,name,username,created_at,updated_at) SELECT 'm' || i, 'm' || i || '@example.test', 1, 'Match', 'match_' || i, i, i FROM n",
    )
    .run();
  const members = async (search, page) => {
    const response = await find(admin, search, page);
    assert.equal(response.status, 200);
    const { total, users } = await response.json();
    return [total, users.length, users[0]?.id];
  };
  assert.deepEqual(await members("", 1), [23, 3, "m3"]);
  assert.deepEqual(await members("mAtCh", 0), [21, 20, "m21"]);
  assert.deepEqual(await members("match", 1), [21, 1, "m1"]);
  assert.deepEqual(await members(" match_21 ", 0), [1, 1, "m21"]);
  assert.deepEqual(await members("M7@EXAMPLE", 0), [1, 1, "m7"]);
  assert.deepEqual(await members("%", 0), [0, 0, undefined]);
  await db
    .prepare(
      "UPDATE user SET email_verified = 0, suspended = 1 WHERE id = 'm21'",
    )
    .run();
  const status = async (search) => {
    const [found] = (await (await find(admin, search)).json()).users;
    return [found.username, found.emailVerified, found.suspended];
  };
  assert.deepEqual(await status("match_21"), ["match_21", false, true]);
  assert.deepEqual(await status("ordinary"), [null, true, false]);
  for (const [search, page] of [
    ["x".repeat(255), 0],
    ["", -1],
    ["", 0.5],
    [null, 0],
  ])
    assert.equal((await find(admin, search, page)).status, 400);

  // Records stay as they were when the account is deleted.
  await db.prepare("DELETE FROM user WHERE id = 'ordinary'").run();
  const { events } = await activity();
  assert.deepEqual(
    [events[1].target, events[1].targetName],
    ["ordinary", null],
  );

  // 100 records are exactly two pages.
  const add = (count) =>
    db
      .prepare(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) INSERT INTO admin_audit(actor,action,target,created_at) SELECT 'test-admin', 'enabled', 'preview', i FROM n",
      )
      .bind(count)
      .run();
  await add(97);
  const newest = await activity();
  assert.equal(newest.before, newest.events.at(-1).id);
  // A record that is added meanwhile does not move the next page.
  await add(1);
  const oldest = await activity("?before=" + newest.before);
  assert.equal(oldest.before, null);
  const ids = [...newest.events, ...oldest.events].map((e) => e.id);
  assert.deepEqual(
    ids,
    Array.from({ length: 100 }, (_, i) => ids[0] - i),
  );
  assert.equal(ids.at(-1), recorded.events.at(-1).id);
  assert.deepEqual((await activity("?before=1")).events, []);
  for (const query of [
    "before=0",
    "before=-1",
    "before=1.5",
    "before=x",
    "a=1",
  ])
    assert.equal(
      (await request("admin/activity?" + query, admin)).status,
      400,
      query,
    );
});

test("Turnstile enforces action and hostname before creating an account", async (t) => {
  const mail = [];
  const mf = await setup(t, mail, true);
  const options = await (
    await mf.dispatchFetch(origin + "/api/providers")
  ).json();
  assert.equal(options.turnstile, "public-key");
  assert.ok(!JSON.stringify(options).includes("private-key"));
  const body = JSON.stringify({
    name: "New",
    email: "challenge@example.test",
    password: randomBytes(16).toString("hex"),
  });
  const send = async (path, token) =>
    mf.dispatchFetch(origin + "/api/auth/" + path, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "cf-connecting-ip": "192.0.2.7",
        ...(token ? { "x-captcha-response": token } : {}),
      },
      body,
    });
  for (const path of [
    "sign-in/email",
    "sign-up/email",
    "request-password-reset",
  ]) {
    assert.equal((await send(path)).status, 403);
  }
  for (const token of ["invalid", "foreign", "wrong-action"]) {
    assert.equal((await send("sign-up/email", token)).status, 403);
  }
  assert.equal(mail.length, 0);
  assert.equal((await send("sign-up/email", "valid")).status, 200);
});

test("scheduled cleanup removes stale email registrations and their credentials", async (t) => {
  const mf = await setup(t, []);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const register = async (email) => {
    const response = await request("auth/sign-up/email", "", {
      email,
      name: "Guest",
      password: randomBytes(16).toString("hex"),
    });
    assert.equal(response.status, 200);
    return db
      .prepare("SELECT id FROM user WHERE email = ?1")
      .bind(email)
      .first("id");
  };
  const old = await register("old@example.test");
  const recent = await register("recent@example.test");
  const counts = async (id) => {
    const row = await db
      .prepare(
        "SELECT (SELECT count(*) FROM user WHERE id = ?1) AS users, (SELECT count(*) FROM account WHERE user_id = ?1 AND provider_id = 'credential') AS credentials",
      )
      .bind(id)
      .first();
    return [row.users, row.credentials];
  };
  assert.deepEqual(await counts(old), [1, 1]);
  assert.deepEqual(await counts(recent), [1, 1]);
  await db
    .prepare("UPDATE user SET created_at = ?1 WHERE id = ?2")
    .bind(Date.now() - 31 * 86_400_000, old)
    .run();

  const worker = await mf.getWorker();
  assert.equal((await worker.scheduled({ cron: "23 3 * * *" })).outcome, "ok");
  assert.deepEqual(await counts(old), [0, 0]);
  assert.deepEqual(await counts(recent), [1, 1]);
});

test("the scheduled handler removes only expired rows", async (t) => {
  const mf = await setup(t);
  const db = await mf.getD1Database("DB");
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO user(id,email,name,created_at,updated_at) VALUES ('u','u@example.test','U',?1,?1)",
    )
    .bind(now)
    .run();
  for (const [id, expires] of [
    ["expired", now - 60_000],
    ["active", now + 60_000],
  ]) {
    await db
      .prepare(
        "INSERT INTO session(id,user_id,token,expires_at,created_at,updated_at) VALUES (?1,'u',?1,?2,?3,?3)",
      )
      .bind(id, expires, now)
      .run();
    await db
      .prepare(
        "INSERT INTO verification(id,identifier,value,expires_at,created_at,updated_at) VALUES (?1,?1,'v',?2,?3,?3)",
      )
      .bind(id, expires, now)
      .run();
    await db
      .prepare(
        "INSERT INTO rate_limit(id,key,count,last_request) VALUES (?1,?1,1,?2)",
      )
      .bind(id, id === "expired" ? now - 2 * 86_400_000 : now)
      .run();
  }
  await db
    .prepare(
      "INSERT INTO admin_audit(actor,action,target,created_at) VALUES ('a','suspended','u',0)",
    )
    .run();
  const worker = await mf.getWorker();
  assert.equal((await worker.scheduled({ cron: "23 3 * * *" })).outcome, "ok");
  const ids = async (table) =>
    (await db.prepare("SELECT id FROM " + table).all()).results.map(
      (r) => r.id,
    );
  assert.deepEqual(await ids("session"), ["active"]);
  assert.deepEqual(await ids("verification"), ["active"]);
  assert.deepEqual(await ids("rate_limit"), ["active"]);
  assert.equal((await ids("admin_audit")).length, 1);
});

test("scheduled cleanup applies the configured audit retention period", async (t) => {
  const mf = await setup(t, undefined, false, undefined, {
    AUDIT_RETENTION_DAYS: "7",
  });
  const db = await mf.getD1Database("DB");
  const now = Date.now();
  for (const [target, age] of [
    ["older", 7.5],
    ["recent", 6.5],
  ]) {
    await db
      .prepare(
        "INSERT INTO admin_audit(actor,action,target,created_at) VALUES ('a','suspended',?1,?2)",
      )
      .bind(target, now - age * 86_400_000)
      .run();
  }
  const targets = async () =>
    (
      await db.prepare("SELECT target FROM admin_audit ORDER BY target").all()
    ).results.map((row) => row.target);
  assert.deepEqual(await targets(), ["older", "recent"]);

  const worker = await mf.getWorker();
  assert.equal((await worker.scheduled({ cron: "23 3 * * *" })).outcome, "ok");
  assert.deepEqual(await targets(), ["recent"]);
});

function client(mf, headers = {}) {
  let address = 0;
  // Use a new address each time unless the test is about rate limiting.
  return (
    path,
    cookie,
    data,
    ip = "198.51.100." + ++address,
    method = data ? "POST" : "GET",
  ) =>
    mf.dispatchFetch(origin + "/api/" + path, {
      method,
      headers: {
        origin,
        cookie: cookie ?? "",
        "content-type": "application/json",
        "cf-connecting-ip": ip,
        ...headers,
      },
      redirect: "manual",
      body: JSON.stringify(data),
    });
}

function sessionCookie(response) {
  return response.headers
    .getSetCookie()
    .find((s) => /session_token=[^;]/.test(s))
    ?.split(";")[0];
}

async function addMember(db, id, email, password) {
  await db
    .prepare(
      "INSERT INTO user(id,email,email_verified,name,created_at,updated_at) VALUES (?1,?2,1,'M',?3,?3)",
    )
    .bind(id, email, Date.now())
    .run();
  await db
    .prepare(
      "INSERT INTO account(id,user_id,account_id,provider_id,password,created_at,updated_at) VALUES (?1,?1,?1,'credential',?2,?3,?3)",
    )
    .bind(id, await hashPassword(password), Date.now())
    .run();
}

test("password changes need the current password and keep the second factor", async (t) => {
  const mf = await setup(t, []);
  const db = await mf.getD1Database("DB");
  const email = "member@example.test";
  let password = randomBytes(16).toString("hex");
  const request = client(mf);
  const signIn = (secret) =>
    request("auth/sign-in/email", "", { email, password: secret });
  const change = (cookie, data, ip) =>
    request(
      "auth/change-password",
      cookie,
      { currentPassword: password, newPassword: password + "1", ...data },
      ip,
    );
  const me = async (cookie) => (await request("me", cookie)).status;
  await addMember(db, "m", email, password);

  const first = sessionCookie(await signIn(password));
  const second = sessionCookie(await signIn(password));
  assert.equal((await change(undefined)).status, 403);
  assert.equal((await change(first, { currentPassword: "wrong" })).status, 400);
  assert.equal((await change(first, { newPassword: "short" })).status, 400);
  assert.equal(await me(first), 200);
  assert.equal(await me(second), 200);

  // The client cannot keep other sessions alive.
  const changed = await change(first, { revokeOtherSessions: false });
  assert.equal(changed.status, 200);
  const current = sessionCookie(changed);
  assert.equal(await me(first), 401);
  assert.equal(await me(second), 401);
  assert.equal(await me(current), 200);
  assert.equal((await signIn(password)).status, 401);
  password += "1";
  assert.equal((await signIn(password)).status, 200);

  const enrollment = await request("auth/two-factor/enable", current, {
    password,
  });
  assert.equal(enrollment.status, 200);
  const verified = await request("auth/two-factor/verify-totp", current, {
    code: URI.parse((await enrollment.json()).totpURI).generate(),
  });
  assert.equal(verified.status, 200);
  const strong = sessionCookie(verified) ?? current;
  await db.prepare("UPDATE session SET verified_at = NULL").run();
  assert.equal((await change(strong)).status, 403);
  await db.prepare("UPDATE session SET verified_at = 1000").run();
  const again = await change(strong);
  assert.equal(again.status, 200);
  password += "1";
  const kept = sessionCookie(again);
  assert.equal(await me(kept), 200);
  assert.equal(
    await db.prepare("SELECT verified_at FROM session").first("verified_at"),
    1000,
  );

  await db.prepare("UPDATE session SET created_at = created_at - 301000").run();
  assert.equal((await change(kept)).status, 403);
  await db.prepare("UPDATE session SET created_at = created_at + 301000").run();
  const statuses = [];
  for (let i = 0; i < 4; i++)
    statuses.push(
      (await change(kept, { currentPassword: "wrong" }, "203.0.113.9")).status,
    );
  assert.deepEqual(statuses, [400, 400, 400, 429]);

  await db
    .prepare("UPDATE account SET provider_id = 'github', password = NULL")
    .run();
  assert.equal((await change(kept)).status, 400);
});

test("a user can sign out one of their own sessions only", async (t) => {
  const mf = await setup(t, []);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const password = randomBytes(16).toString("hex");
  await addMember(db, "a", "a@example.test", password);
  await addMember(db, "b", "b@example.test", password);
  const signIn = async (email) =>
    sessionCookie(await request("auth/sign-in/email", "", { email, password }));
  const remove = async (cookie, id) =>
    (await request("me/sessions/" + id, cookie, undefined, undefined, "DELETE"))
      .status;
  const status = async (cookie) => (await request("me", cookie)).status;
  const current = await signIn("a@example.test");
  const lost = await signIn("a@example.test");
  const kept = await signIn("a@example.test");
  const foreign = await signIn("b@example.test");
  const id = async (cookie) => {
    const { sessions } = await (await request("me", cookie)).json();
    return sessions.find((s) => s.current).id;
  };
  const [currentId, lostId, keptId, foreignId] = await Promise.all(
    [current, lost, kept, foreign].map(id),
  );

  const { results } = await db.prepare("SELECT token FROM session").all();
  assert.equal(results.length, 4);
  for (const path of ["me", "me/export"]) {
    const text = await (await request(path, current)).text();
    for (const { token } of results) assert.ok(!text.includes(token));
    assert.ok(!text.includes(foreignId));
  }

  assert.equal(await remove(undefined, lostId), 401);
  assert.equal(await remove(current, foreignId), 404);
  assert.equal(await remove(current, "missing"), 404);
  assert.equal(await remove(current, currentId), 400);
  assert.equal(await status(foreign), 200);
  assert.equal(await remove(current, lostId), 204);
  assert.equal(await status(lost), 401);
  assert.equal(await status(kept), 200);
  assert.equal(await status(current), 200);
  assert.equal(await remove(current, lostId), 404);

  // An enrolled user must complete the second factor first.
  await db
    .prepare("UPDATE user SET two_factor_enabled = 1 WHERE id = 'a'")
    .run();
  assert.equal(await remove(current, keptId), 403);
  await db.prepare("UPDATE session SET verified_at = 1000").run();
  assert.equal(await remove(current, keptId), 204);
});

test("recovery codes can be replaced after a full check, also by administrators", async (t) => {
  const mf = await setup(t, []);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const password = randomBytes(16).toString("hex");
  const email = "test-admin@example.test";
  await addMember(db, "test-admin", email, password);
  const signIn = () => request("auth/sign-in/email", "", { email, password });
  const first = sessionCookie(await signIn());
  const create = (cookie, data = { password }) =>
    request("auth/two-factor/generate-backup-codes", cookie, data);
  assert.equal((await create("")).status, 403);
  assert.equal((await create(first)).status, 400);

  const enrollment = await (
    await request("auth/two-factor/enable", first, { password })
  ).json();
  const verified = await request("auth/two-factor/verify-totp", first, {
    code: URI.parse(enrollment.totpURI).generate(),
  });
  const cookie = sessionCookie(verified);
  await db.prepare("UPDATE session SET verified_at = NULL").run();
  assert.equal((await create(cookie)).status, 403);
  await db
    .prepare(
      "UPDATE session SET verified_at = 1000, created_at = created_at - 301000",
    )
    .run();
  assert.equal((await create(cookie)).status, 403);
  await db.prepare("UPDATE session SET created_at = created_at + 301000").run();
  assert.equal((await create(cookie, {})).status, 400);
  assert.equal((await create(cookie, { password: "wrong" })).status, 400);

  const created = await create(cookie);
  assert.equal(created.status, 200);
  const { backupCodes } = await created.json();
  assert.equal(backupCodes.length, enrollment.backupCodes.length);
  const left = async (cookie) => {
    const response = await request("me", cookie);
    assert.equal(response.status, 200);
    return (await response.json()).recoveryCodes;
  };
  await db.prepare("UPDATE session SET verified_at = 1000").run();
  assert.equal(await left(cookie), 10);

  const challenge = (await signIn()).headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  const recover = async (code) =>
    (await request("auth/two-factor/verify-backup-code", challenge, { code }))
      .status;
  assert.equal(await recover(enrollment.backupCodes[0]), 401);
  assert.equal(await left(cookie), 10);
  assert.equal(await recover(backupCodes[0]), 200);
  assert.equal(await left(cookie), 9);

  // Codes from a setup that was not finished do not count.
  await db.prepare("UPDATE user SET two_factor_enabled = 0").run();
  assert.equal(await left(cookie), null);
  await db.prepare("UPDATE user SET two_factor_enabled = 1").run();
  assert.equal(await left(cookie), 9);

  // Codes from another secret cannot be read, but the account still loads.
  await db.prepare("UPDATE two_factor SET backup_codes = 'unreadable'").run();
  assert.equal(await left(cookie), null);
});

test("security changes email the owner once and only when they succeed", async (t) => {
  const mail = [];
  let mailDown = false;
  let github = { id: 7, email: "member@example.test" };
  const mf = await setup(t, mail, false, (request) => {
    const { origin: host, pathname } = new URL(request.url);
    if (mailDown && host === "https://api.resend.com")
      return new Response("private details", { status: 503 });
    if (host === "https://github.com")
      return Response.json({ access_token: "test", token_type: "bearer" });
    if (host !== "https://api.github.com") return;
    return Response.json(
      pathname === "/user"
        ? { ...github, login: "member", name: "M" }
        : [{ email: github.email, primary: true, verified: true }],
    );
  });
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const finnish = client(mf, { "x-language": "fi" });
  const email = "member@example.test";
  let password = randomBytes(16).toString("hex");
  await addMember(db, "m", email, password);
  const received = async (...subjects) => {
    for (let i = 0; i < 100 && mail.length < subjects.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(
      mail.map((m) => m.subject),
      subjects,
    );
    for (const { text, to } of mail.splice(0)) {
      assert.deepEqual(to, [email]);
      assert.doesNotMatch(text, /https?:|198\.51/);
    }
  };
  const ok = async (response) => {
    assert.equal(response.status, 200);
    return response;
  };
  let cookie = sessionCookie(
    await ok(await request("auth/sign-in/email", "", { email, password })),
  );
  const change = (send, currentPassword) =>
    send("auth/change-password", cookie, {
      currentPassword,
      newPassword: password + "1",
    });

  // Failed requests come first, so an unwanted email would show up below.
  assert.equal((await change(request, "wrong")).status, 400);
  const absent = { id: "missing" };
  assert.equal(
    (await request("auth/passkey/delete-passkey", cookie, absent)).status,
    404,
  );
  cookie = sessionCookie(await ok(await change(request, password)));
  password += "1";
  await received("Your password was changed");

  // Turning it off when it is already off changes nothing.
  await request("auth/two-factor/disable", cookie, { password });
  cookie = sessionCookie(
    await ok(await request("auth/sign-in/email", "", { email, password })),
  );
  const { totpURI } = await (
    await ok(await request("auth/two-factor/enable", cookie, { password }))
  ).json();
  const verify = (send) =>
    send("auth/two-factor/verify-totp", cookie, {
      code: URI.parse(totpURI).generate(),
    });
  cookie = sessionCookie(await ok(await verify(finnish)));
  await received("Kaksivaiheinen tunnistautuminen otettiin käyttöön");
  const replace = "auth/two-factor/generate-backup-codes";
  assert.equal(
    (await request(replace, cookie, { password: "wrong" })).status,
    400,
  );
  await ok(await finnish(replace, cookie, { password }));
  await received("Palautuskoodisi uusittiin");
  await verify(request);
  cookie = sessionCookie(
    await ok(await finnish("auth/two-factor/disable", cookie, { password })),
  );
  await received("Kaksivaiheinen tunnistautuminen poistettiin käytöstä");

  await db
    .prepare(
      "INSERT INTO passkey(id,user_id,public_key,credential_id,counter,device_type,backed_up) VALUES ('p','m','k','c',0,'x',0)",
    )
    .run();
  await ok(await request("auth/passkey/delete-passkey", cookie, { id: "p" }));
  await received("A passkey was removed from your account");

  const authorize = async (path, session) => {
    const started = await ok(
      await finnish("auth/" + path, session, {
        provider: "github",
        callbackURL: "/settings/account",
        errorCallbackURL: "/settings/account",
        disableRedirect: true,
      }),
    );
    const state = new URL((await started.json()).url).searchParams.get("state");
    // Leave out the session, as if the user had signed out in between.
    const cookies = started.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
    const callback = await request(
      "auth/callback/github?code=test&state=" + encodeURIComponent(state),
      cookies,
    );
    assert.equal(callback.status, 302);
    return callback.headers.get("location");
  };
  const connected = "/settings/account";
  // The account page explains this address, see e2e/connect.spec.ts.
  const matching = github;
  github = { id: 9, email: "other@example.test" };
  assert.match(
    await authorize("link-social", cookie),
    /^\/settings\/account\?error=/,
  );
  await received();
  github = matching;
  assert.equal(await authorize("link-social", cookie), connected);
  await received("Tiliisi liitettiin kirjautumistapa");
  // Linking again and signing in with it are not changes.
  assert.equal(await authorize("link-social", cookie), connected);
  assert.equal(await authorize("sign-in/social", ""), connected);
  const { id } = await db
    .prepare("SELECT id FROM account WHERE provider_id = 'github'")
    .first();
  await ok(
    await request("auth/unlink-account", cookie, {
      providerId: "github",
      accountId: id,
    }),
  );
  await received("A sign-in method was removed from your account");
  // A new account is not a linked one.
  github = { id: 8, email: "new@example.test" };
  assert.equal(await authorize("sign-in/social", ""), connected);
  assert.equal(
    await db
      .prepare("SELECT count(*) AS n FROM account WHERE provider_id = 'github'")
      .first("n"),
    1,
  );

  // The change stands when the mail service fails or the address is unverified.
  mailDown = true;
  cookie = sessionCookie(await ok(await change(request, password)));
  password += "1";
  await new Promise((r) => setTimeout(r, 200));
  mailDown = false;
  await db.prepare("UPDATE user SET email_verified = 0").run();
  await ok(await change(request, password));
  await new Promise((r) => setTimeout(r, 200));
  await received();
});

async function emailSetup(t, outbound) {
  const mail = [];
  const mf = await setup(t, mail, false, outbound);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const password = randomBytes(16).toString("hex");
  await addMember(db, "m", "old@example.test", password);
  const signIn = async (email = "old@example.test") => {
    const response = await request("auth/sign-in/email", "", {
      email,
      password,
    });
    return response.ok ? sessionCookie(response) : null;
  };
  const change = (cookie, email, data = { password }) =>
    request("me/email", cookie, { email, ...data });
  const confirm = (cookie, message) =>
    request("me/email/confirm", cookie, {
      token: message.searchParams.get("token"),
    });
  // Fails if anything other than these messages arrives.
  const receive = async (...expected) => {
    for (let i = 0; i < 100 && mail.length < expected.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    if (!expected.length) await new Promise((r) => setTimeout(r, 200));
    const received = mail.splice(0);
    const line = (m) => m.to[0].split("@")[0] + ": " + m.subject;
    assert.deepEqual(received.map(line).sort(), expected.sort());
    for (const message of received)
      if (message.origin) {
        assert.equal(message.origin, origin);
        assert.equal(message.pathname, "/confirm-email");
      }
    return received.find((message) => message.origin);
  };
  const email = async () =>
    db.prepare("SELECT email FROM user WHERE id = 'm'").first("email");
  return { mf, db, request, password, signIn, change, confirm, receive, email };
}
const leave = "Confirm that you want to change your email address";
const join = "Confirm your new email address";
const requested = "A new email address was requested for your account";
const changed = "The email address of your account was changed";

test("both mailboxes confirm an email change without a settled second factor", async (t) => {
  let github;
  const { db, request, password, signIn, change, confirm, receive, email } =
    await emailSetup(t, ({ url }) => {
      if (url === "https://github.com/login/oauth/access_token")
        return Response.json({ access_token: "test", token_type: "bearer" });
      if (!url.startsWith("https://api.github.com/user")) return;
      return Response.json(
        url.endsWith("/user")
          ? github
          : [{ email: github.email, primary: true, verified: true }],
      );
    });
  github = { id: 7, name: "M", login: "m", email: "old@example.test" };
  await db
    .prepare(
      "INSERT INTO account(id,user_id,account_id,provider_id,created_at,updated_at) VALUES ('g','m','7','github',0,0)",
    )
    .run();
  const cookie = await signIn();
  const elsewhere = await signIn();
  await addMember(db, "other", "other@example.test", password);
  const stranger = await signIn("other@example.test");

  assert.equal((await change("", "new@example.test")).status, 401);
  for (const data of [{}, { password: "wrong" }])
    assert.equal((await change(cookie, "new@example.test", data)).status, 403);
  assert.equal((await change(cookie, "OLD@example.test")).status, 400);
  await receive();

  const first = await change(cookie, "New@example.test");
  assert.equal(first.status, 202);
  assert.deepEqual(await first.json(), { next: "old" });
  const superseded = await receive("old: " + leave);
  await change(cookie, "new@example.test");
  const approval = await receive("old: " + leave);
  assert.equal((await confirm(cookie, superseded)).status, 400);
  assert.equal((await confirm("", approval)).status, 401);
  assert.equal((await confirm(stranger, approval)).status, 400);
  const approved = await confirm(cookie, approval);
  assert.deepEqual(await approved.json(), { next: "new" });
  const final = await receive("new: " + join);
  assert.equal((await confirm(cookie, approval)).status, 400);
  assert.equal(await email(), "old@example.test");

  // A reset link from before the change must not work after it.
  await request("auth/request-password-reset", "", {
    email: "old@example.test",
  });
  const identifier = await db
    .prepare(
      "SELECT identifier FROM verification WHERE identifier LIKE 'reset-password:%'",
    )
    .first("identifier");
  assert.ok(identifier);
  // Two devices opening the same link cannot both use it.
  const attempts = await Promise.all([
    confirm(cookie, final),
    confirm(cookie, final),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 400]);
  assert.equal(await email(), "new@example.test");
  assert.equal((await request("me", cookie)).status, 200);
  assert.equal((await request("me", elsewhere)).status, 401);
  assert.equal((await request("me", stranger)).status, 200);
  const reset = await request("auth/reset-password", "", {
    token: identifier.split(":")[1],
    newPassword: password + "1",
  });
  assert.equal(reset.status, 400);
  assert.equal(await signIn(), null);
  assert.ok(await signIn("new@example.test"));

  // The provider still knows the old address, and stays linked to this user.
  const started = await request("auth/sign-in/social", "", {
    provider: "github",
    callbackURL: "/dashboard",
    disableRedirect: true,
  });
  const state = new URL((await started.json()).url).searchParams.get("state");
  const callback = await request(
    "auth/callback/github?code=test&state=" + encodeURIComponent(state),
    started.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; "),
  );
  const me = await (await request("me", sessionCookie(callback))).json();
  assert.equal(me.id, "m");
  assert.equal(me.email, "new@example.test");
});

test("a fresh and settled second factor replaces the old mailbox", async (t) => {
  const { db, request, password, signIn, change, confirm, receive, email } =
    await emailSetup(t);
  let cookie = await signIn();
  const { totpURI } = await (
    await request("auth/two-factor/enable", cookie, { password })
  ).json();
  cookie = sessionCookie(
    await request("auth/two-factor/verify-totp", cookie, {
      code: URI.parse(totpURI).generate(),
    }),
  );
  await receive("old: Two-factor authentication was turned on");
  const next = async () =>
    (await (await change(cookie, "new@example.test")).json()).next;
  // An authenticator that was just turned on could belong to an intruder.
  assert.equal(await next(), "old");
  await receive("old: " + leave);
  await db
    .prepare("UPDATE two_factor SET enabled_at = enabled_at - ?1")
    .bind(7 * 86_400_000)
    .run();
  await db
    .prepare("UPDATE session SET verified_at = verified_at - 300000")
    .run();
  assert.equal(await next(), "old");
  await receive("old: " + leave);
  await db
    .prepare("UPDATE session SET verified_at = verified_at + 300000")
    .run();
  assert.equal(await next(), "new");
  const link = await receive("new: " + join, "old: " + requested);
  assert.equal(await email(), "old@example.test");
  assert.equal((await confirm(cookie, link)).status, 200);
  await receive("old: " + changed);
  assert.equal(await email(), "new@example.test");

  // A link belongs to the address it was requested from.
  await change(cookie, "third@example.test");
  const stale = await receive("third: " + join, "new: " + requested);
  await db.prepare("UPDATE user SET email = 'fixed@example.test'").run();
  assert.equal((await confirm(cookie, stale)).status, 400);
});

test("an email change reveals nothing and stops when it should", async (t) => {
  const { db, request, password, signIn, change, confirm, receive, email } =
    await emailSetup(t);
  const cookie = await signIn();
  await addMember(db, "other", "taken@example.test", password);
  const approve = async (address) => {
    const response = await change(cookie, address);
    assert.equal(response.status, 202);
    const approved = await confirm(cookie, await receive("old: " + leave));
    return [approved.status, await approved.text()];
  };
  // The answer is the same, but no link is sent to an address in use.
  const taken = await approve("taken@example.test");
  await receive();
  assert.deepEqual(await approve("new@example.test"), taken);
  const late = await receive("new: " + join);
  await addMember(db, "late", "new@example.test", password);
  assert.equal((await confirm(cookie, late)).status, 400);
  assert.equal(await email(), "old@example.test");

  await change(cookie, "third@example.test");
  const expired = await receive("old: " + leave);
  await db
    .prepare(
      "UPDATE verification SET expires_at = 1 WHERE id = 'email-change:m'",
    )
    .run();
  assert.equal((await confirm(cookie, expired)).status, 400);

  await change(cookie, "third@example.test");
  const cancelled = await receive("old: " + leave);
  const renewed = sessionCookie(
    await request("auth/change-password", cookie, {
      currentPassword: password,
      newPassword: password + "1",
    }),
  );
  await receive("old: Your password was changed");
  assert.equal((await confirm(renewed, cancelled)).status, 400);

  // Four requests so far. A wrong password counts as well.
  const again = () => change(renewed, "third@example.test");
  assert.equal((await again()).status, 403);
  assert.equal((await again()).status, 429);
  await db
    .prepare(
      "UPDATE verification SET expires_at = 1 WHERE id = 'email-attempts:m'",
    )
    .run();
  assert.equal((await again()).status, 403);
  await db.prepare("UPDATE session SET created_at = created_at - 300000").run();
  assert.equal(
    (await change(renewed, "third@example.test", { password: password + "1" }))
      .status,
    403,
  );
  await receive();
});

test("email changes need a configured mail service", async (t) => {
  const mf = await setup(t, undefined, false, ({ url }) =>
    Response.json(
      url.endsWith("/access_token")
        ? { access_token: "test", token_type: "bearer" }
        : url.endsWith("/user")
          ? { id: 7, name: "M", login: "m", email: "m@example.test" }
          : [{ email: "m@example.test", primary: true, verified: true }],
    ),
  );
  const request = client(mf);
  const started = await request("auth/sign-in/social", "", {
    provider: "github",
    callbackURL: "/dashboard",
    disableRedirect: true,
  });
  const state = new URL((await started.json()).url).searchParams.get("state");
  const callback = await request(
    "auth/callback/github?code=test&state=" + encodeURIComponent(state),
    started.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; "),
  );
  const cookie = sessionCookie(callback);
  assert.equal((await request("me", cookie)).status, 200);
  const change = { email: "new@example.test" };
  assert.equal((await request("me/email", cookie, change)).status, 404);
});

test("an administrator can turn off a lost second factor only when the owner allows it", async (t) => {
  for (const settings of [{}, { ADMIN_MFA_RESET: "true" }]) {
    const mail = [];
    const mf = await setup(t, mail, false, undefined, settings);
    const db = await mf.getD1Database("DB");
    const request = client(mf);
    const password = randomBytes(16).toString("hex");
    const signIn = (id, cookie) =>
      request("auth/sign-in/email", cookie, {
        email: id + "@example.test",
        password,
      });
    const cookies = (response) =>
      response.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .filter((c) => !c.endsWith("="))
        .join("; ");
    const enroll = async (id) => {
      const cookie = sessionCookie(await signIn(id));
      const { totpURI } = await (
        await request("auth/two-factor/enable", cookie, { password })
      ).json();
      const code = () => URI.parse(totpURI).generate();
      const verified = await request("auth/two-factor/verify-totp", cookie, {
        code: code(),
      });
      assert.equal(verified.status, 200);
      return { cookie: sessionCookie(verified), code };
    };
    for (const id of ["test-admin", "m"])
      await addMember(db, id, id + "@example.test", password);
    const admin = await enroll("test-admin");
    const member = await enroll("m");
    // The member also has a device that may skip the second factor.
    const trusted = cookies(
      await request("auth/two-factor/verify-totp", cookies(await signIn("m")), {
        code: member.code(),
        trustDevice: true,
      }),
    )
      .split("; ")
      .find((c) => c.includes("trust_device="));
    assert.ok(trusted);
    assert.ok(sessionCookie(await signIn("m", trusted)));
    assert.equal(sessionCookie(await signIn("m")), undefined);

    const listed = async () => {
      const { users } = await (
        await request("admin/members", admin.cookie, { search: "", page: 0 })
      ).json();
      return Object.fromEntries(users.map((u) => [u.id, u.mfaReset]));
    };
    const reset = () =>
      request("admin", admin.cookie, { type: "mfa-reset", id: "m" });
    if (!settings.ADMIN_MFA_RESET) {
      assert.deepEqual(await listed(), { "test-admin": false, m: false });
      assert.equal((await reset()).status, 403);
      assert.equal((await request("me", member.cookie)).status, 200);
      continue;
    }
    assert.deepEqual(await listed(), { "test-admin": false, m: true });
    mail.length = 0;
    assert.equal((await reset()).status, 200);
    assert.deepEqual(await listed(), { "test-admin": false, m: false });
    for (let i = 0; i < 100 && !mail.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(
      mail.map((m) => [m.to[0], m.subject]),
      [
        [
          "m@example.test",
          "An administrator turned off your two-factor authentication / Ylläpitäjä poisti kaksivaiheisen tunnistautumisesi käytöstä",
        ],
      ],
    );
    const { events } = await (
      await request("admin/activity", admin.cookie)
    ).json();
    assert.deepEqual(
      events.map((e) => [e.action, e.targetName]),
      [["mfa-reset", "M (m@example.test)"]],
    );

    // The password alone works again, until a new authenticator is turned on.
    assert.equal((await request("me", member.cookie)).status, 401);
    const back = sessionCookie(await signIn("m"));
    assert.equal((await request("me", back)).status, 200);
    await enroll("m");
    assert.equal(sessionCookie(await signIn("m", trusted)), undefined);
  }
});

test("only successful recovery sends a bilingual warning, even on a password challenge", async (t) => {
  const mail = [];
  let mailDown = false;
  let failed = 0;
  const mf = await setup(t, mail, false, (request) => {
    if (mailDown && new URL(request.url).hostname === "api.resend.com") {
      failed++;
      return new Response("", { status: 503 });
    }
  });
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const email = "owner@example.test";
  const password = randomBytes(16).toString("hex");
  await addMember(db, "owner", email, password);
  const signIn = () => request("auth/sign-in/email", "", { email, password });
  const first = sessionCookie(await signIn());
  const { totpURI, backupCodes } = await (
    await request("auth/two-factor/enable", first, { password })
  ).json();
  const verified = await request("auth/two-factor/verify-totp", first, {
    code: URI.parse(totpURI).generate(),
  });
  assert.equal(verified.status, 200);
  const challenge = async () =>
    (await signIn()).headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
  const recover = (cookie, code) =>
    request("auth/two-factor/verify-backup-code", cookie, { code });
  const cookie = await challenge();
  assert.equal((await recover(cookie, "wrong")).status, 401);
  assert.equal((await recover(cookie, backupCodes[0])).status, 200);
  for (let i = 0; i < 100 && mail.length < 2; i++)
    await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(
    mail.map((m) => m.subject),
    [
      "Two-factor authentication was turned on",
      "A recovery code was used to sign in to your account / Tilillesi kirjauduttiin palautuskoodilla",
    ],
  );
  const { text, to } = mail[1];
  assert.deepEqual(to, [email]);
  assert.match(text, /Unused codes: 9/);
  assert.match(text, /Käyttämättömiä koodeja: 9/);
  assert.doesNotMatch(text, /https?:|198\.51/);
  for (const code of backupCodes) assert.ok(!text.includes(code));

  mailDown = true;
  const next = await recover(await challenge(), backupCodes[1]);
  assert.equal(next.status, 200);
  assert.equal((await request("me", sessionCookie(next))).status, 200);
  for (let i = 0; i < 100 && !failed; i++)
    await new Promise((r) => setTimeout(r, 20));
  assert.equal(failed, 1);

  // Let verification read the real code. Only the subsequent count lookup
  // sees unreadable data, after the used code has been removed.
  mailDown = false;
  await db
    .prepare(
      `CREATE TRIGGER lose_count AFTER UPDATE OF backup_codes ON two_factor
       WHEN NEW.backup_codes <> OLD.backup_codes AND NEW.backup_codes <> 'unreadable'
       BEGIN
         UPDATE two_factor SET backup_codes = 'unreadable' WHERE user_id = NEW.user_id;
       END`,
    )
    .run();
  const last = await recover(await challenge(), backupCodes[2]);
  assert.equal(last.status, 200);
  assert.equal((await request("me", sessionCookie(last))).status, 200);
  for (let i = 0; i < 100 && mail.length < 3; i++)
    await new Promise((r) => setTimeout(r, 20));
  assert.equal(mail.length, 3);
  assert.deepEqual(mail[2].to, [email]);
  assert.equal(mail[2].subject, mail[1].subject);
  assert.match(mail[2].text, /create new recovery codes/);
  assert.match(mail[2].text, /luo uudet palautuskoodit/);
  assert.doesNotMatch(
    mail[2].text,
    /Unused codes|Käyttämättömiä|undefined|unreadable/,
  );
});

test("a deleted account is reported once and never blocked by the mail service", async (t) => {
  let mailDown = false;
  const { mf, db, request, password, signIn, receive } = await emailSetup(
    t,
    ({ url }) =>
      mailDown && url === "https://api.resend.com/emails"
        ? new Response("{}", { status: 500 })
        : undefined,
  );
  const finnish = client(mf, { "x-language": "fi" });
  const remove = (send, cookie, confirm) =>
    send("me", cookie, { confirm }, undefined, "DELETE");
  const members = () => db.prepare("SELECT count(*) AS n FROM user").first("n");

  const cookie = await signIn();
  assert.equal((await remove(request, cookie, "wrong")).status, 400);
  await db.prepare("UPDATE session SET created_at = created_at - 300000").run();
  assert.equal((await remove(request, cookie, "old@example.test")).status, 403);
  await receive();
  assert.equal(await members(), 1);
  await db.prepare("UPDATE session SET created_at = created_at + 300000").run();
  assert.equal((await remove(finnish, cookie, "old@example.test")).status, 200);
  await receive("old: Tilisi poistettiin");
  assert.equal(await members(), 0);

  await addMember(db, "next", "next@example.test", password);
  const next = await signIn("next@example.test");
  mailDown = true;
  assert.equal((await remove(request, next, "next@example.test")).status, 200);
  assert.equal(await members(), 0);
});

test("registering an address twice gives the same answer and tells its owner", async (t) => {
  const mail = [];
  let mailDown = false;
  const mf = await setup(t, mail, false, ({ url }) =>
    mailDown && url === "https://api.resend.com/emails"
      ? new Response("{}", { status: 500 })
      : undefined,
  );
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const finnish = client(mf, { "x-language": "fi" });
  const password = randomBytes(16).toString("hex");
  const register = async (send, name) => {
    const response = await send("auth/sign-up/email", "", {
      email: name + "@example.test",
      password: password + "x",
      name: "Someone",
    });
    const { token, user, ...rest } = await response.json();
    // The ID and times always differ, and the address is the one that was sent.
    const { id, createdAt, updatedAt, email, ...details } = user;
    assert.equal(email, name + "@example.test");
    assert.ok(id && createdAt && updatedAt);
    return {
      status: response.status,
      cookies: response.headers.getSetCookie(),
      keys: Object.keys(user),
      token,
      rest,
      details,
    };
  };
  const receive = async (...expected) => {
    for (let i = 0; i < 100 && mail.length < expected.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    await new Promise((r) => setTimeout(r, 100));
    const received = mail.splice(0);
    assert.deepEqual(
      received.map((m) => m.to[0].split("@")[0] + ": " + m.subject),
      expected,
    );
    return received[0];
  };
  await addMember(db, "m", "member@example.test", password);

  const answer = await register(request, "new");
  assert.equal(answer.status, 200);
  await receive("new: Verify your email address");
  assert.deepEqual(await register(request, "member"), answer);
  const { text } = await receive("member: You already have an account");
  assert.doesNotMatch(text, /https?:/);
  // An unverified address may belong to someone else, so it gets no new link.
  assert.deepEqual(await register(finnish, "new"), answer);
  assert.doesNotMatch(
    (await receive("new: Sinulla on jo tili")).text,
    /https?:/,
  );
  mailDown = true;
  assert.deepEqual(await register(request, "member"), answer);

  // None of these attempts changed the member's account.
  const signIn = (password) =>
    request("auth/sign-in/email", "", {
      email: "member@example.test",
      password,
    });
  assert.equal((await signIn(password)).status, 200);
  assert.equal((await signIn(password + "x")).status, 401);
  assert.equal(
    await db.prepare("SELECT count(*) AS n FROM user").first("n"),
    2,
  );
});

test("a reset recovers an unverified account for the owner of the address", async (t) => {
  const mail = [];
  const mf = await setup(t, mail);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const email = "owner@example.test";
  const [first, second] = [0, 1].map(() => randomBytes(16).toString("hex"));
  const receive = async (subject) => {
    for (let i = 0; i < 100 && !mail.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    const [message, ...rest] = mail.splice(0);
    assert.equal(message?.subject, subject);
    assert.deepEqual(rest, []);
    return message;
  };
  const signIn = (password) =>
    request("auth/sign-in/email", "", { email, password });
  const reset = async (address) => {
    const response = await request("auth/request-password-reset", "", {
      email: address,
    });
    return { status: response.status, body: await response.json() };
  };

  // Someone else registers the address, so its owner does not know the password.
  await request("auth/sign-up/email", "", {
    email,
    password: first,
    name: "Someone",
  });
  await receive("Verify your email address");
  assert.equal(sessionCookie(await signIn(first)), undefined);
  await receive("Verify your email address");

  const answer = await reset(email);
  assert.equal(answer.status, 200);
  const link = await receive("Reset your password");
  const used = await request("auth/reset-password", "", {
    token: link.searchParams.get("token"),
    newPassword: second,
  });
  assert.equal(used.status, 200);
  await receive("Your password was changed");
  assert.equal((await signIn(first)).status, 401);
  const owner = await signIn(second);
  assert.equal(owner.status, 200);
  assert.equal((await request("me", sessionCookie(owner))).status, 200);

  // Accounts without a password and unknown addresses get the same answer.
  await db
    .prepare(
      "INSERT INTO user(id,email,email_verified,name,created_at,updated_at) VALUES ('g','github@example.test',0,'M',1,1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO account(id,user_id,account_id,provider_id,created_at,updated_at) VALUES ('g','g','g','github',1,1)",
    )
    .run();
  for (const address of ["github@example.test", "unknown@example.test"]) {
    await db.prepare("DELETE FROM rate_limit").run();
    assert.deepEqual(await reset(address), answer);
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(mail, []);
});

test("using a session renews its cookie as well as the database", async (t) => {
  const mf = await setup(t, []);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const password = randomBytes(16).toString("hex");
  const day = 86_400_000;
  await addMember(db, "m", "member@example.test", password);
  const signedIn = await request("auth/sign-in/email", "", {
    email: "member@example.test",
    password,
  });
  const cookie = sessionCookie(signedIn);
  const daysLeft = async () =>
    Math.round(
      ((await db
        .prepare("SELECT expires_at FROM session")
        .first("expires_at")) -
        Date.now()) /
        day,
    );
  const signedInAt = Date.now() - 3 * day;
  await db.prepare("UPDATE session SET created_at = ?").bind(signedInAt).run();
  const age = () =>
    db
      .prepare("UPDATE session SET expires_at = expires_at - ?")
      .bind(3 * day)
      .run();

  for (const path of ["me", "auth/get-session"]) {
    await age();
    assert.equal(await daysLeft(), 4);
    const renewed = await request(path, cookie);
    assert.equal(renewed.status, 200);
    assert.equal(await daysLeft(), 7);
    // The same session, so other open tabs stay signed in.
    assert.equal(sessionCookie(renewed), cookie);
    assert.match(
      renewed.headers.getSetCookie().join("\n"),
      /session_token=.*Max-Age=604800;.*HttpOnly; Secure/,
    );
    // Rolling expiry must not reopen the five-minute password change window.
    assert.equal(
      await db.prepare("SELECT created_at FROM session").first("created_at"),
      signedInAt,
    );
    const change = await request("auth/change-password", cookie, {
      currentPassword: password,
      newPassword: password + "1",
    });
    assert.equal(change.status, 403);
    assert.deepEqual(await change.json(), { error: "Sign in again" });

    const again = await request(path, cookie);
    assert.equal(again.status, 200);
    assert.deepEqual(again.headers.getSetCookie(), []);
  }

  await db.prepare("DELETE FROM session").run();
  const ended = await request("me", cookie);
  assert.equal(ended.status, 401);
  assert.deepEqual(ended.headers.getSetCookie(), []);
});

test("suspended members learn why only after a correct sign-in", async (t) => {
  const github = { id: 7, name: "M", login: "m", email: "old@example.test" };
  const { db, request, password } = await emailSetup(t, ({ url }) => {
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({ access_token: "test", token_type: "bearer" });
    if (!url.startsWith("https://api.github.com/user")) return;
    return Response.json(
      url.endsWith("/user")
        ? github
        : [{ email: github.email, primary: true, verified: true }],
    );
  });
  await db
    .prepare(
      "INSERT INTO account(id,user_id,account_id,provider_id,created_at,updated_at) VALUES ('g','m','7','github',0,0)",
    )
    .run();
  const attempt = async (email, password) => {
    const response = await request("auth/sign-in/email", "", {
      email,
      password,
    });
    assert.deepEqual(response.headers.getSetCookie(), []);
    return [response.status, await response.text()];
  };
  const wrong = await attempt("old@example.test", "not-the-password");
  await db.prepare("UPDATE user SET suspended = 1").run();

  // The same answer as before the suspension and for an unknown address.
  assert.equal(wrong[0], 401);
  assert.deepEqual(
    await attempt("old@example.test", "not-the-password"),
    wrong,
  );
  assert.deepEqual(await attempt("nobody@example.test", password), wrong);
  const [status, body] = await attempt("old@example.test", password);
  assert.equal(status, 403);
  assert.equal(JSON.parse(body).code, "ACCOUNT_SUSPENDED");

  // The same addresses as in src/login.tsx.
  const started = await request("auth/sign-in/social", "", {
    provider: "github",
    callbackURL: "/dashboard",
    errorCallbackURL: "/login?error=oauth",
    disableRedirect: true,
  });
  const state = new URL((await started.json()).url).searchParams.get("state");
  const callback = await request(
    "auth/callback/github?code=test&state=" + encodeURIComponent(state),
    started.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; "),
  );
  assert.equal(callback.status, 302);
  const target = new URL(callback.headers.get("location"), origin);
  assert.equal(target.origin + target.pathname, origin + "/login");
  assert.ok(target.searchParams.getAll("error").includes("ACCOUNT_SUSPENDED"));
  assert.equal(sessionCookie(callback), undefined);
  const { n } = await db.prepare("SELECT count(*) AS n FROM session").first();
  assert.equal(n, 0);
});

test("closed registration stops new provider sign-ins but not members", async (t) => {
  const github = { id: 7, name: "M", login: "m", email: "old@example.test" };
  const { mf, db, request } = await emailSetup(t, ({ url }) => {
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({ access_token: "test", token_type: "bearer" });
    if (!url.startsWith("https://api.github.com/user")) return;
    return Response.json(
      url.endsWith("/user")
        ? github
        : [{ email: github.email, primary: true, verified: true }],
    );
  });
  await db
    .prepare(
      "INSERT INTO account(id,user_id,account_id,provider_id,created_at,updated_at) VALUES ('g','m','7','github',0,0)",
    )
    .run();
  await db.prepare("INSERT INTO feature_flag VALUES ('registration',0)").run();
  const options = await mf.dispatchFetch(origin + "/api/providers");
  assert.equal((await options.json()).registrationClosed, true);

  const signIn = async () => {
    // The same addresses as in src/login.tsx.
    const started = await request("auth/sign-in/social", "", {
      provider: "github",
      callbackURL: "/dashboard",
      errorCallbackURL: "/login?error=oauth",
      disableRedirect: true,
    });
    const state = new URL((await started.json()).url).searchParams.get("state");
    const callback = await request(
      "auth/callback/github?code=test&state=" + encodeURIComponent(state),
      started.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; "),
    );
    assert.equal(callback.status, 302);
    return [
      new URL(callback.headers.get("location"), origin),
      sessionCookie(callback),
    ];
  };
  const [home, member] = await signIn();
  assert.equal(home.pathname, "/dashboard");
  assert.ok(member);

  Object.assign(github, { id: 8, login: "n", email: "new@example.test" });
  const [target, stranger] = await signIn();
  assert.equal(target.pathname, "/login");
  assert.ok(
    target.searchParams.getAll("error").includes("REGISTRATION_CLOSED"),
  );
  assert.equal(stranger, undefined);
  const { n } = await db.prepare("SELECT count(*) AS n FROM user").first();
  assert.equal(n, 1);
});

test("sensitive changes name an old sign-in as the reason", async (t) => {
  const { db, request, password, signIn } = await emailSetup(t);
  const cookie = await signIn();
  const old = { error: "Sign in again" };
  const answer = async (path, data, method) => {
    const response = await request(path, cookie, data, undefined, method);
    assert.ok(response.status >= 400);
    return { status: response.status, ...(await response.json()) };
  };
  // The page offers a new sign-in only for this exact answer. See src/api.ts.
  const wrong = { password: "wrong", currentPassword: "wrong" };
  for (const [path, data] of [
    ["auth/change-password", { ...wrong, newPassword: password + "1" }],
    ["auth/two-factor/enable", wrong],
    ["me/email", { ...wrong, email: "new@example.test" }],
  ])
    assert.notEqual((await answer(path, data)).error, old.error, path);

  await db.prepare("UPDATE session SET created_at = created_at - 300000").run();
  for (const [path, data, method] of [
    ["auth/change-password", {}],
    ["auth/link-social", {}],
    ["auth/unlink-account", {}],
    ["auth/passkey/generate-register-options"],
    ["auth/passkey/verify-registration", {}],
    ["auth/passkey/delete-passkey", {}],
    ["auth/two-factor/enable", {}],
    ["auth/two-factor/disable", {}],
    ["auth/two-factor/generate-backup-codes", {}],
    ["me/email", {}],
    ["me/password", {}],
    ["me", {}, "DELETE"],
  ])
    assert.deepEqual(
      await answer(path, data, method),
      { status: 403, ...old },
      path,
    );
});

test("a rate limit refuses even the right password with 429", async (t) => {
  const { mf, request, password } = await emailSetup(t);
  const worker = await mf.getWorker();
  const attempts = async (path, data, right) => {
    let wait;
    const send = async (body) => {
      const response = await request("auth/" + path, "", body, "203.0.113.7");
      wait = Number(response.headers.get("x-retry-after"));
      return response.status;
    };
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push(await send(data));
    // Cleanup must preserve counters written by Better Auth itself.
    assert.equal(
      (await worker.scheduled({ cron: "23 3 * * *" })).outcome,
      "ok",
    );
    statuses.push(await send(right));
    // The page says to wait a minute.
    assert.ok(wait > 0 && wait <= 60, `${path}: ${wait}`);
    return statuses;
  };
  const email = "old@example.test";
  // The page tells 429 apart from a wrong password. See failureText in src/api.ts.
  assert.deepEqual(
    await attempts(
      "sign-in/email",
      { email, password: "wrong" },
      { email, password },
    ),
    [401, 401, 401, 429],
  );
  const code = { code: "000000" };
  assert.deepEqual(
    await attempts("two-factor/verify-totp", code, code),
    [401, 401, 401, 429],
  );
  const reset = { email: "nobody@example.test" };
  assert.deepEqual(
    await attempts("request-password-reset", reset, reset),
    [200, 200, 200, 429],
  );
});

test("leaked passwords are refused wherever a new one is set", async (t) => {
  const leaked = "password1234";
  const { db, request, password, signIn, receive } = await emailSetup(
    t,
    ({ url }) =>
      url === "https://api.pwnedpasswords.com/range/E6B6A" &&
      new Response("FBD6D76BB5D2041542D7D2E3FAC5BB05593:443416"),
  );
  const refused = async (path, cookie, data) => {
    const response = await request("auth/" + path, cookie, data);
    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).code, "PASSWORD_LEAKED", path);
  };
  const email = "old@example.test";
  // The same answer whether or not the address has an account.
  for (const address of [email, "new@example.test"])
    await refused("sign-up/email", "", {
      name: "M",
      email: address,
      password: leaked,
    });
  await receive();
  assert.equal(await db.prepare("SELECT COUNT(*) n FROM user").first("n"), 1);

  const cookie = await signIn();
  const change = { currentPassword: password, newPassword: leaked };
  await refused("change-password", cookie, change);
  assert.ok(await signIn());

  await request("auth/request-password-reset", "", { email });
  const token = await db
    .prepare(
      "SELECT identifier FROM verification WHERE identifier LIKE 'reset-password:%'",
    )
    .first("identifier");
  const reset = { token: token.slice("reset-password:".length) };
  await refused("reset-password", "", { ...reset, newPassword: leaked });
  // The link still works.
  const newPassword = randomBytes(16).toString("hex");
  const done = await request("auth/reset-password", "", {
    ...reset,
    newPassword,
  });
  assert.equal(done.status, 200);

  // A leaked password from before this check still signs in.
  await db
    .prepare("UPDATE account SET password = ?")
    .bind(await hashPassword(leaked))
    .run();
  const old = await request("auth/sign-in/email", "", {
    email,
    password: leaked,
  });
  assert.equal(old.status, 200);
});

test("a member without a password can add one, once", async (t) => {
  const leaked = "password1234";
  let duringCheck;
  const {
    db,
    request,
    password,
    signIn,
    change,
    confirm,
    receive,
    email: address,
  } = await emailSetup(t, async ({ url }) => {
    if (!url.startsWith("https://api.pwnedpasswords.com/range/")) return;
    await duringCheck?.();
    return new Response(
      url.endsWith("/E6B6A")
        ? "FBD6D76BB5D2041542D7D2E3FAC5BB05593:443416"
        : "",
    );
  });
  const email = "old@example.test";
  const cookie = await signIn();
  const other = await signIn();
  // The list shows the latest first.
  const ending = await signIn();
  const add = (newPassword, session = cookie) =>
    request("me/password", session, { newPassword });
  const account = async () => (await request("me", cookie)).json();
  const credentials = () =>
    db
      .prepare(
        "SELECT COUNT(*) n FROM account WHERE provider_id = 'credential'",
      )
      .first("n");
  const signsIn = async (password) =>
    (await request("auth/sign-in/email", "", { email, password })).status;

  // Changing a password needs the current one, so this must not replace it.
  assert.equal((await account()).canAddPassword, false);
  assert.equal((await add(password + "1")).status, 409);

  await db
    .prepare("UPDATE account SET provider_id = 'github', password = NULL")
    .run();
  assert.equal((await account()).canAddPassword, true);
  assert.equal((await request("me/password", "", {})).status, 401);
  const raw = { newPassword: password };
  assert.equal((await request("auth/set-password", cookie, raw)).status, 404);
  for (const wrong of ["x".repeat(11), "x".repeat(129), undefined])
    assert.equal((await add(wrong)).status, 400);
  const known = await add(leaked);
  assert.equal(known.status, 400);
  assert.equal((await known.json()).code, "PASSWORD_LEAKED");

  // The address has to be confirmed before a password works.
  await db.prepare("UPDATE user SET email_verified = 0").run();
  assert.equal((await account()).canAddPassword, false);
  assert.equal((await add(password)).status, 403);
  await db.prepare("UPDATE user SET email_verified = 1").run();

  // So does the second factor, if there is one.
  await db.prepare("UPDATE user SET two_factor_enabled = 1").run();
  const factor = await add(password);
  assert.equal(factor.status, 403);
  assert.deepEqual(await factor.json(), { error: "Second factor required" });
  await db.prepare("UPDATE user SET two_factor_enabled = 0").run();

  // A session that ends while the password is checked cannot add it.
  const { id } = (await account()).sessions.find((s) => !s.current);
  duringCheck = () =>
    db.prepare("DELETE FROM session WHERE id = ?").bind(id).run();
  assert.equal((await add(password, ending)).status, 409);
  duringCheck = undefined;
  assert.equal(await credentials(), 0);
  await receive();

  // A refusal leaves an email change alone, so its first link still works.
  assert.equal((await change(cookie, "new@example.test", {})).status, 202);
  const first = await receive("old: " + leave);
  assert.equal((await add(leaked)).status, 400);
  assert.equal((await confirm(cookie, first)).status, 202);
  const last = await receive("new: " + join);

  // Only one of two that arrive together is kept and reported.
  const both = [password + "a", password + "b"];
  const statuses = (await Promise.all(both.map((p) => add(p)))).map(
    (r) => r.status,
  );
  assert.deepEqual(statuses.toSorted(), [204, 409]);
  const kept = both[statuses.indexOf(204)];
  assert.equal((await add(password)).status, 409);
  await receive("old: A password was added to your account");
  // Someone else may have started the change, so a new password stops it.
  assert.equal((await confirm(cookie, last)).status, 400);
  assert.equal(await address(), email);
  assert.equal(await credentials(), 1);
  assert.equal(await signsIn(kept), 200);
  for (const refused of [password, both[statuses.indexOf(409)]])
    assert.equal(await signsIn(refused), 401);
  const { canAddPassword, providers } = await account();
  assert.equal(canAddPassword, false);
  assert.deepEqual(providers.toSorted(), ["credential", "github"]);
  // Other sessions go on, because nothing that worked before was replaced.
  assert.equal((await request("me", other)).status, 200);
});

/** Moves the end of a lock, and of the mark that it was reported, to the past. */
function endLock(db) {
  const past = Date.now() - 1;
  return db.batch([
    db.prepare("UPDATE two_factor SET locked_until = ?").bind(past),
    db
      .prepare(
        "UPDATE verification SET expires_at = ? WHERE id LIKE 'lock-notice:%'",
      )
      .bind(past),
  ]);
}

test("ten wrong codes lock the second factor for 15 minutes and tell the owner once", async (t) => {
  const { db, request, password, signIn, receive } = await emailSetup(t);
  const { totpURI, backupCodes } = await (
    await request("auth/two-factor/enable", await signIn(), { password })
  ).json();
  const verify = async (cookie, code, kind = "totp") => {
    const response = await request("auth/two-factor/verify-" + kind, cookie, {
      code,
    });
    return [response.status, (await response.json()).code];
  };
  const right = () => URI.parse(totpURI).generate();
  assert.equal((await verify(await signIn(), right()))[0], 200);
  await receive("old: Two-factor authentication was turned on");
  // Each challenge accepts a few codes, so the count has to span several.
  const challenge = async () => {
    const response = await request("auth/sign-in/email", "", {
      email: "old@example.test",
      password,
    });
    return response.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
  };
  const wrong = async (kind = "totp") =>
    assert.deepEqual(await verify(await challenge(), "wrong", kind), [
      401,
      kind === "totp" ? "INVALID_CODE" : "INVALID_BACKUP_CODE",
    ]);
  for (let i = 0; i < 9; i++) await wrong();
  await receive();
  // The tenth one is enough, so stopping there does not hide it.
  await wrong();
  const notice =
    "old: Too many wrong codes were entered for your account / Tilillesi syötettiin liian monta väärää koodia";
  await receive(notice);
  const cookie = await challenge();
  // The page names the 15 minutes. See failureText in src/api.ts.
  const locked = [429, "ACCOUNT_TEMPORARILY_LOCKED"];
  assert.deepEqual(await verify(cookie, right()), locked);
  assert.deepEqual(await verify(cookie, backupCodes[0], "backup-code"), locked);
  const left =
    (await db
      .prepare("SELECT locked_until FROM two_factor")
      .first("locked_until")) - Date.now();
  assert.ok(left > 14 * 60_000 && left <= 15 * 60_000);
  await receive();

  // Once the time is up, the right code works again.
  await endLock(db);
  assert.equal((await verify(cookie, right()))[0], 200);

  // Recovery codes count too, and a later lock gets a message of its own.
  for (let i = 0; i < 10; i++) await wrong("backup-code");
  await receive(notice);

  // Requests run one at a time here. This gives the next one what a wrong code
  // sees if it was checked just before another one locked the second factor.
  const ninth =
    "UPDATE two_factor SET locked_until = NULL, failed_verification_count = 9";
  await db.prepare(ninth).run();
  await wrong();
  await receive();

  // A new authenticator has a lock of its own.
  await db.prepare(ninth + ", id = 'new'").run();
  await wrong();
  await receive(notice);
});

test("wrong codes count the same after every kind of sign-in", async (t) => {
  const { db, request, password, signIn, receive } = await emailSetup(t);
  await addMember(db, "other", "other@example.test", password);
  const answer = async (cookie, code, kind = "totp") => {
    const response = await request("auth/two-factor/verify-" + kind, cookie, {
      code,
    });
    return [response.status, (await response.json()).code];
  };
  // Turns it on and leaves a session as a provider or passkey sign-in does.
  const enroll = async (email, mistakes = 0) => {
    const cookie = await signIn(email);
    const { totpURI, backupCodes } = await (
      await request("auth/two-factor/enable", cookie, { password })
    ).json();
    for (let i = 0; i < mistakes; i++)
      assert.deepEqual(await answer(cookie, "wrong"), [401, "INVALID_CODE"]);
    const right = () => URI.parse(totpURI).generate();
    const response = await request("auth/two-factor/verify-totp", cookie, {
      code: right(),
    });
    assert.equal(response.status, 200);
    await receive(
      email.split("@")[0] + ": Two-factor authentication was turned on",
    );
    await db.prepare("UPDATE session SET verified_at = NULL").run();
    return { cookie: sessionCookie(response), right, backupCodes };
  };
  const challenge = async (email) => {
    const response = await request("auth/sign-in/email", "", {
      email,
      password,
    });
    return response.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
  };
  const state = (id) =>
    db
      .prepare(
        "SELECT failed_verification_count AS count, locked_until AS until FROM two_factor WHERE user_id = ?",
      )
      .bind(id)
      .first();
  const clean = { count: 0, until: null };
  const invalid = [401, "INVALID_CODE"];
  const invalidBackup = [401, "INVALID_BACKUP_CODE"];
  const locked = [429, "ACCOUNT_TEMPORARILY_LOCKED"];
  const notice = (name) =>
    name +
    ": Too many wrong codes were entered for your account / Tilillesi syötettiin liian monta väärää koodia";

  // Mistyped codes while turning it on are not counted.
  const mine = await enroll("old@example.test", 12);
  assert.deepEqual(await state("m"), clean);
  const other = await enroll("other@example.test");
  assert.equal((await request("me", mine.cookie)).status, 403);

  // A right code clears the count, even as the tenth.
  for (let i = 0; i < 9; i++)
    assert.deepEqual(await answer(mine.cookie, "wrong"), invalid);
  assert.equal((await answer(mine.cookie, mine.right()))[0], 200);
  assert.deepEqual(await state("m"), clean);
  assert.equal((await request("me", mine.cookie)).status, 200);
  await receive();

  // Codes from both kinds of sign-in add up. A challenge for someone else in
  // the same browser changes nothing for them.
  await db.prepare("UPDATE session SET verified_at = NULL").run();
  const mixed = mine.cookie + "; " + (await challenge("other@example.test"));
  for (let i = 0; i < 3; i++) {
    const cookie = await challenge("old@example.test");
    assert.deepEqual(await answer(cookie, "wrong"), invalid);
    assert.deepEqual(await answer(mixed, "wrong"), invalid);
    assert.deepEqual(
      await answer(mixed, "wrong", "backup-code"),
      invalidBackup,
    );
  }
  assert.equal((await state("m")).count, 9);
  assert.equal((await state("m")).until, null);
  await receive();
  assert.deepEqual(await answer(mixed, "wrong"), invalid);
  await receive(notice("old"));
  const { until } = await state("m");
  const left = until - Date.now();
  assert.ok(left > 14 * 60_000 && left <= 15 * 60_000);
  assert.deepEqual(await state("other"), clean);

  // Nothing works during the lock, and trying does not extend it.
  const [backup] = mine.backupCodes;
  for (const cookie of [mixed, await challenge("old@example.test")]) {
    assert.deepEqual(await answer(cookie, mine.right()), locked);
    assert.deepEqual(await answer(cookie, backup, "backup-code"), locked);
  }
  assert.equal((await state("m")).until, until);
  assert.equal((await request("me", mine.cookie)).status, 403);
  assert.equal((await answer(other.cookie, other.right()))[0], 200);
  await receive();

  // Afterwards the count starts again, and the refused recovery code still works.
  await endLock(db);
  assert.deepEqual(await answer(mine.cookie, "wrong"), invalid);
  assert.deepEqual(await state("m"), { count: 1, until: null });
  assert.equal((await answer(mine.cookie, backup, "backup-code"))[0], 200);
  assert.deepEqual(await state("m"), clean);
  assert.equal((await request("me", mine.cookie)).status, 200);
  await receive(
    "old: A recovery code was used to sign in to your account / Tilillesi kirjauduttiin palautuskoodilla",
  );

  // Codes sent together cannot get past the limit.
  await db.prepare("UPDATE session SET verified_at = NULL").run();
  const answers = await Promise.all(
    Array.from({ length: 20 }, () => answer(mine.cookie, "wrong")),
  );
  assert.deepEqual(
    answers.sort(([a], [b]) => a - b),
    [...Array(10).fill(invalid), ...Array(10).fill(locked)],
  );
  const final = await state("m");
  assert.equal(final.count, 10);
  assert.ok(final.until > Date.now());
  await receive(notice("old"));
});

test("passkeys carry the account's address and are listed with their origin", async (t) => {
  const { db, request, signIn, password } = await emailSetup(t);
  const cookie = await signIn();
  // Password managers show this name. The page's own name is only for its list.
  for (const query of ["", "?name=Chrome"]) {
    const response = await request(
      "auth/passkey/generate-register-options" + query,
      cookie,
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.name, "old@example.test");
  }
  const { status } = await request("auth/passkey/generate-register-options");
  assert.equal(status, 403);

  await addMember(db, "other", "other@example.test", password);
  const other = await signIn("other@example.test");
  const add = (id, name, aaguid, created, owner = "m") =>
    db
      .prepare(
        "INSERT INTO passkey(id,user_id,name,public_key,credential_id,counter,device_type,backed_up,created_at,aaguid) VALUES (?1,?5,?2,'k',?1,0,'x',0,?3,?4)",
      )
      .bind(id, name, created, aaguid, owner)
      .run();
  await add("a", "Chrome", "bada5566-a7aa-401f-bd96-45619a55120d", 0);
  await add("b", "Safari", "00000000-0000-0000-0000-000000000000", 0);
  await add("c", null, null, null);
  await add("d", "Edge", null, 0, "other");
  const created = "1970-01-01T00:00:00.000Z";
  for (const path of ["me", "me/export"]) {
    const list = async (session) => {
      const response = await request(path, session);
      assert.equal(response.status, 200);
      const { passkeys } = await response.json();
      return passkeys.sort((a, b) => a.id.localeCompare(b.id));
    };
    assert.deepEqual(await list(cookie), [
      { id: "a", name: "Chrome", provider: "1Password", created },
      { id: "b", name: "Safari", provider: null, created },
      { id: "c", name: null, provider: null, created: null },
    ]);
    assert.deepEqual(await list(other), [
      { id: "d", name: "Edge", provider: null, created },
    ]);
  }
});

test("the export has what is stored about the member and nothing secret", async (t) => {
  const mf = await setup(t, [], false, ({ url }) => {
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({ access_token: "gh-token", token_type: "bearer" });
    if (!url.startsWith("https://api.github.com/user")) return;
    const email = "member@example.test";
    return Response.json(
      url.endsWith("/user")
        ? { id: 7, login: "member", name: "Member", email }
        : [{ email, primary: true, verified: true }],
    );
  });
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const started = await request("auth/sign-in/social", "", {
    provider: "github",
    callbackURL: "/dashboard",
    disableRedirect: true,
  });
  const state = new URL((await started.json()).url).searchParams.get("state");
  const signedIn = await request(
    "auth/callback/github?code=test&state=" + encodeURIComponent(state),
    started.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; "),
    undefined,
    "203.0.113.5",
  );
  const cookie = sessionCookie(signedIn);
  const password = randomBytes(16).toString("hex");
  const { id } = await db.prepare("SELECT id FROM user").first();
  await addMember(db, "other", "other@example.test", password);
  const other = sessionCookie(
    await request(
      "auth/sign-in/email",
      "",
      { email: "other@example.test", password },
      "203.0.113.6",
    ),
  );

  // An older Worker may have written these before the first daily cleanup.
  const picture = "https://avatars.example.test/legacy";
  const tokens = ["legacy-access", "legacy-refresh", "legacy-id"];
  await db.batch([
    db.prepare("UPDATE user SET image = ?1 WHERE id = ?2").bind(picture, id),
    db
      .prepare(
        "UPDATE account SET access_token = ?1, refresh_token = ?2, id_token = ?3 WHERE user_id = ?4",
      )
      .bind(...tokens, id),
  ]);

  const load = async (path, session) => {
    const response = await request(path, session);
    assert.equal(response.status, 200);
    const policy = response.headers.get("cache-control");
    const directives = policy?.toLowerCase().split(/\s*,\s*/);
    assert.ok(directives?.includes("private"), policy);
    assert.ok(directives?.includes("no-store"), policy);
    assert.equal(
      response.headers.get("content-disposition"),
      path === "me/export" ? 'attachment; filename="account.json"' : null,
    );
    return response.json();
  };
  const exported = await load("me/export", cookie);
  const { signInMethods, sessions, training, ...rest } = exported;
  assert.deepEqual(training, {
    workouts: [],
    templates: [],
    hiddenInsights: [],
    coachReview: null,
  });
  const { created_at: linked } = await db
    .prepare("SELECT created_at FROM account WHERE user_id = ?1")
    .bind(id)
    .first();
  const created = new Date(linked).toISOString();
  assert.deepEqual(signInMethods, [
    { provider: "github", accountId: "7", created },
  ]);
  assert.deepEqual(
    sessions.map((s) => s.ip),
    ["203.0.113.5"],
  );
  // The page gets the same, without the parts it does not show.
  for (const session of sessions) delete session.ip;
  const { canAddPassword, ...shown } = await load("me", cookie);
  assert.equal(typeof canAddPassword, "boolean");
  assert.deepEqual(shown, { ...rest, sessions });

  const theirs = await load("me/export", other);
  assert.deepEqual(
    theirs.signInMethods.map((m) => m.provider),
    ["credential"],
  );
  assert.deepEqual(
    theirs.sessions.map((s) => s.ip),
    ["203.0.113.6"],
  );
  const { results } = await db
    .prepare(
      "SELECT s.token, a.password FROM session s JOIN account a ON a.user_id = s.user_id",
    )
    .all();
  const secrets = results
    .flatMap((row) => Object.values(row))
    .filter((value) => value !== null);
  assert.equal(secrets.length, 3);
  for (const answer of [exported, theirs]) {
    assert.ok(!Object.hasOwn(answer, "image"));
    for (const secret of [...secrets, picture, ...tokens])
      assert.ok(!JSON.stringify(answer).includes(secret));
  }
});

test("tokens and pictures from a provider are never kept", async (t) => {
  let github;
  const mf = await setup(t, [], false, ({ url }) => {
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({
        access_token: "access",
        refresh_token: "refresh",
        id_token: "id",
        token_type: "bearer",
        expires_in: 3600,
        refresh_token_expires_in: 7200,
      });
    if (!url.startsWith("https://api.github.com/user")) return;
    return Response.json(
      url.endsWith("/user")
        ? { ...github, avatar_url: "https://avatars.example.test/7" }
        : [{ email: github.email, primary: true, verified: true }],
    );
  });
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const authorize = async (path, session) => {
    const started = await request("auth/" + path, session, {
      provider: "github",
      callbackURL: "/dashboard",
      disableRedirect: true,
    });
    const state = new URL((await started.json()).url).searchParams.get("state");
    const callback = await request(
      "auth/callback/github?code=test&state=" + encodeURIComponent(state),
      started.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; "),
    );
    assert.equal(callback.headers.get("location"), "/dashboard");
    return sessionCookie(callback);
  };
  const kept = async () => {
    const { results } = await db
      .prepare(
        "SELECT a.account_id, u.image, a.access_token, a.refresh_token, a.id_token, a.access_token_expires_at, a.refresh_token_expires_at FROM account a JOIN user u ON u.id = a.user_id WHERE a.provider_id = 'github' ORDER BY a.account_id",
      )
      .all();
    return results.map((row) =>
      Object.values(row)
        .filter((value) => value !== null)
        .join(),
    );
  };
  // A Worker from before this rule can still run while a new one is released.
  const before = () =>
    db.batch([
      db.prepare(
        "UPDATE account SET access_token = 'a', refresh_token = 'r', id_token = 'i', access_token_expires_at = 1, refresh_token_expires_at = 1",
      ),
      db.prepare("UPDATE user SET image = 'https://avatars.example.test/7'"),
    ]);

  github = { id: 7, login: "new", name: "New", email: "new@example.test" };
  assert.ok(await authorize("sign-in/social", ""));
  assert.deepEqual(await kept(), ["7"]);

  // Signing in again finds the same member and clears the old tokens.
  await before();
  assert.ok(await authorize("sign-in/social", ""));
  assert.equal(
    await db.prepare("SELECT count(*) AS n FROM user").first("n"),
    1,
  );
  assert.deepEqual(await kept(), ["7,https://avatars.example.test/7"]);

  const password = randomBytes(16).toString("hex");
  const email = "linked@example.test";
  await addMember(db, "linked", email, password);
  const signIn = () => request("auth/sign-in/email", "", { email, password });
  github = { id: 8, login: "linked", name: "Linked", email };
  await authorize("link-social", sessionCookie(await signIn()));
  assert.deepEqual(await kept(), ["7,https://avatars.example.test/7", "8"]);

  await before();
  const worker = await mf.getWorker();
  assert.equal((await worker.scheduled({ cron: "23 3 * * *" })).outcome, "ok");
  assert.deepEqual(await kept(), ["7", "8"]);
  assert.equal((await signIn()).status, 200);
});

test("each link works for as long as its message says", async (t) => {
  const mail = [];
  const mf = await setup(t, mail);
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const password = randomBytes(16).toString("hex");
  const email = "member@example.test";
  await addMember(db, "m", email, password);
  // Returns the only new message after comparing its promise with the expiry.
  const check = async (expiry) => {
    for (let i = 0; i < 100 && !mail.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    const [message, ...others] = mail.splice(0);
    assert.deepEqual(others, []);
    const [, minutes] = message.text.match(/The link works for (\d+) minutes/);
    const token = message.searchParams.get("token");
    const left = (await expiry(token)) - Date.now();
    assert.equal(Math.round(left / 60_000), Number(minutes));
    return token;
  };
  const stored = (identifier) => () =>
    db
      .prepare("SELECT expires_at FROM verification WHERE identifier LIKE ?1")
      .bind(identifier)
      .first("expires_at");

  const guest = { email: "guest@example.test", password };
  await request("auth/sign-up/email", "", { name: "Guest", ...guest });
  await check((token) => {
    const payload = Buffer.from(token.split(".")[1], "base64url");
    return JSON.parse(payload).exp * 1000;
  });
  await request("auth/request-password-reset", "", { email });
  await check(stored("reset-password:%"));

  const cookie = sessionCookie(
    await request("auth/sign-in/email", "", { email, password }),
  );
  await request("me/email", cookie, { email: "new@example.test", password });
  const token = await check(stored("email-change:%"));
  // The second link gets its own time.
  await db
    .prepare("UPDATE verification SET expires_at = expires_at / 2 + ?1 / 2")
    .bind(Date.now())
    .run();
  await request("me/email/confirm", cookie, { token });
  await check(stored("email-change:%"));
});

test("the built Worker saves workouts and asks the AI coach only when it is on", async (t) => {
  const asked = [];
  const written = { summary: "Good week.", tips: [] };
  const mf = await setup(
    t,
    [],
    false,
    async (request) => {
      if (!request.url.startsWith("https://api.anthropic.com/")) return;
      asked.push({
        authorization: request.headers.get("authorization"),
        body: await request.json(),
      });
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "test",
        content: [{ type: "text", text: JSON.stringify(written) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    },
    { ANTHROPIC_API_KEY: "coach-key" },
  );
  const db = await mf.getD1Database("DB");
  const request = client(mf);
  const password = randomBytes(16).toString("hex");
  await addMember(db, "member", "member@example.test", password);
  const cookie = sessionCookie(
    await request("auth/sign-in/email", "", {
      email: "member@example.test",
      password,
    }),
  );
  const today = new Date().toISOString().slice(0, 10);
  const overview = async () =>
    (await request("me/training?today=" + today, cookie)).json();
  const change = (method, path, session, body, from = origin) =>
    mf.dispatchFetch(origin + "/api/me/training" + path, {
      method,
      headers: {
        origin: from,
        cookie: session,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const path = "/workouts/" + randomUUID();
  const workout = {
    date: today,
    effort: "hard",
    note: "Private note",
    exercises: [
      { kind: "strength", name: "Squat", sets: [{ reps: 5, grams: 60_000 }] },
    ],
  };
  assert.equal((await change("PUT", path, "", workout)).status, 401);
  assert.equal(
    (await change("PUT", path, cookie, workout, "https://other.example"))
      .status,
    403,
  );
  assert.equal((await change("PUT", path, cookie, workout)).status, 204);

  assert.equal((await overview()).coach, null);
  assert.equal((await change("POST", "/coach", cookie, { today })).status, 404);
  assert.equal(asked.length, 0);
  await db.prepare("INSERT INTO feature_flag VALUES ('ai', 1)").run();
  assert.equal((await change("POST", "/coach", cookie, { today })).status, 204);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].authorization, "Bearer coach-key");
  const sent = JSON.stringify(asked[0].body);
  assert.ok(sent.includes("Squat"));
  assert.ok(!sent.includes("Private note"));
  assert.ok(!sent.includes("example.test"));
  assert.equal((await overview()).coach.review.summary, written.summary);
  const exported = await (await request("me/export", cookie)).json();
  assert.equal(exported.training.workouts[0].note, "Private note");
  assert.equal(exported.training.coachReview.summary, written.summary);
});
