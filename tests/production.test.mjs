import { Miniflare, convertV4MiniflareOptions } from "miniflare";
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

test("production build only starts configured OAuth providers", async (t) => {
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
      bindings: {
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
    { local: false, google: true, github: true },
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
