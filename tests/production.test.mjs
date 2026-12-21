import { setTimeout } from "node:timers";
import { Response, Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve, dirname } from "node:path";

const { configPath } = JSON.parse(
  readFileSync(".wrangler/deploy/config.json", "utf8"),
);
const configFile = resolve(".wrangler/deploy", configPath);
const config = JSON.parse(readFileSync(configFile, "utf8"));
const origin = "https://starter.example";

async function setup(t, mailbox) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: [
        config.main,
        ...readdirSync(resolve(dirname(configFile), "assets"))
          .filter((name) => name.endsWith(".js"))
          .map((name) => "assets/" + name),
      ].map((path) => ({
        type: "ESModule",
        path: resolve(dirname(configFile), path),
      })),
      modulesRoot: dirname(configFile),
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      d1Databases: ["DB"],
      outboundService: async (request) => {
        assert.equal(request.url, "https://api.resend.com/emails");
        assert.ok(mailbox);
        mailbox.push(new URL((await request.json()).text.split("\n")[2]));
        return new Response("{}");
      },
      bindings: {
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
    { local: false, email: false, google: true, github: true },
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

test("email verification, one-use recovery and session revocation", async (t) => {
  const mail = [];
  const mf = await setup(t, mail);
  const email = "example@example.test",
    password = randomBytes(16).toString("hex");
  const post = async (path, data) =>
    mf.dispatchFetch(origin + "/api/auth/" + path, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "cf-connecting-ip": "192.0.2.3",
      },
      body: JSON.stringify(data),
    });
  const receive = async (pathname) => {
    for (let i = 0; i < 100 && !mail.length; i++)
      await new Promise((r) => setTimeout(r, 20));
    const link = mail.shift();
    assert.equal(link?.origin, origin);
    assert.equal(link.pathname, pathname);
    return link;
  };
  const created = await post("sign-up/email", {
    email,
    password,
    name: "New member",
  });
  assert.equal(created.status, 200);
  assert.equal(created.headers.get("set-cookie"), null);
  const verify = await receive("/api/auth/verify-email");
  assert.equal((await post("sign-in/email", { email, password })).status, 403);
  await receive("/api/auth/verify-email");
  const verified = await mf.dispatchFetch(verify.href, { redirect: "manual" });
  assert.equal(verified.status, 302);
  const session = await post("sign-in/email", { email, password });
  assert.equal(session.status, 200);
  const cookie = session.headers.get("set-cookie").split(";")[0];
  const me = () =>
    mf.dispatchFetch(origin + "/api/me", { headers: { cookie } });
  assert.equal((await me()).status, 200);
  assert.equal((await post("request-password-reset", { email })).status, 200);
  const link = await receive("/reset-password");
  const reset = {
    token: link.searchParams.get("token"),
    newPassword: password + "1",
  };
  assert.equal((await post("reset-password", reset)).status, 200);
  assert.equal((await me()).status, 401);
  assert.equal((await post("reset-password", reset)).status, 400);
  assert.equal(
    (await post("sign-in/email", { email, password: reset.newPassword }))
      .status,
    200,
  );
});
