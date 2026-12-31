import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { buffer } from "node:stream/consumers";
import { promisify } from "node:util";
import { Response } from "miniflare";
import { targets } from "../cloudflare.config.ts";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

// Runs the real deploy command against a fake Cloudflare API on this machine.
// `cf deploy --help` says undeclared secrets are skipped, but releases need them.
test("a release sends its secrets, database, logging setting and schedule", async (t) => {
  const uploads = [];
  const schedules = [];
  const unauthorized = [];
  const server = createServer(async (request, response) => {
    const body = await buffer(request);
    const { method, url, headers } = request;
    if (headers.authorization !== "Bearer fake-token") unauthorized.push(url);
    const { pathname } = new URL(url, "http://localhost");
    const reply = (result, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          success: status === 200,
          errors: status === 200 ? [] : [{ code: 10007, message: "None" }],
          messages: [],
          result,
        }),
      );
    };
    if (pathname.endsWith("/assets-upload-session"))
      return reply({ jwt: "test", buckets: [] });
    if (pathname.endsWith("/schedules")) {
      schedules.push(...JSON.parse(body));
      return reply({ schedules: [] });
    }
    if (method === "PUT" && pathname.includes("/workers/scripts/")) {
      const form = await new Response(body, {
        headers: { "content-type": headers["content-type"] },
      }).formData();
      const metadata = form.get("metadata");
      uploads.push({
        name: pathname.split("/").at(-1),
        ...JSON.parse(
          typeof metadata === "string" ? metadata : await metadata.text(),
        ),
      });
      return reply({ id: "test", startup_time_ms: 1 });
    }
    if (pathname.endsWith("/subdomain"))
      return reply({ subdomain: "test", enabled: true });
    if (pathname.includes("/workers/workers/"))
      return reply({
        id: "test",
        subdomain: { enabled: true, previews_enabled: false },
      });
    // The Worker does not exist yet, as in a first release.
    if (method === "GET") return reply(null, 404);
    return reply({});
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const directory = mkdtempSync(join(tmpdir(), "release-"));
  t.after(() => {
    server.close();
    rmSync(directory, { recursive: true });
  });
  const secrets = {
    BETTER_AUTH_URL: "https://app.example",
    BETTER_AUTH_SECRET: "test-secret",
    GITHUB_CLIENT_ID: "test-id",
  };
  const file = join(directory, "secrets.json");
  writeFileSync(file, JSON.stringify(secrets));
  const api = `http://127.0.0.1:${server.address().port}/client/v4`;
  // Anything that is not local goes to a closed port instead of the internet.
  const closed = "http://127.0.0.1:9";
  const [command, ...options] = read("package.json").scripts.deploy.split(" ");
  assert.equal(command, "cf");

  const runRelease = async (target) => {
    const buildArgs = ["node_modules/vite/bin/vite.js", "build"];
    if (target === "staging") buildArgs.push("--mode", "staging");
    await promisify(execFile)(process.execPath, buildArgs, {
      timeout: 60_000,
      env: {
        PATH: process.env.PATH,
        HOME: directory,
        CI: "true",
        DO_NOT_TRACK: "1",
        HTTP_PROXY: closed,
        HTTPS_PROXY: closed,
        NO_PROXY: "127.0.0.1",
      },
    });

    await promisify(execFile)(
      process.execPath,
      ["node_modules/cf/bin/cf", ...options, "--secrets-file", file],
      {
        timeout: 60_000,
        env: {
          PATH: process.env.PATH,
          HOME: directory,
          CI: "true",
          DO_NOT_TRACK: "1",
          CLOUDFLARE_API_BASE_URL: api,
          CLOUDFLARE_API_TOKEN: "fake-token",
          CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
          HTTP_PROXY: closed,
          HTTPS_PROXY: closed,
          NO_PROXY: "127.0.0.1",
        },
      },
    );

    const { buildContext } = read(".cloudflare/output/v1/config.json");
    assert.equal(buildContext.mode, target);
    const upload = uploads.at(-1);
    const { name, id } = targets[target];
    assert.equal(upload.name, name);
    const sent = upload.bindings.filter((b) => b.type === "secret_text");
    assert.deepEqual(
      Object.fromEntries(sent.map((b) => [b.name, b.text])),
      secrets,
    );
    const database = upload.bindings.find((b) => b.name === "DB");
    assert.equal(database.type, "d1");
    assert.equal(database.database_id ?? database.id, id);
    // Secrets that were set earlier stay in place.
    assert.ok(upload.keep_bindings.includes("secret_text"));
    assert.equal(upload.observability.logs.enabled, true);
    assert.equal(upload.observability.logs.invocation_logs, false);
  };

  for (const target of ["production", "staging"]) await runRelease(target);

  assert.deepEqual(unauthorized, []);
  assert.equal(uploads.length, 2);
  assert.deepEqual(
    schedules.map((s) => s.cron),
    ["23 3 * * *", "23 3 * * *"],
  );
});
