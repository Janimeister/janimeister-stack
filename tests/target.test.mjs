import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { randomUUID } from "node:crypto";
import configure, { localId, targets } from "../cloudflare.config.ts";
import { checkTarget } from "../scripts/check-target.mjs";

test("release checks reject stale builds, local IDs and unsafe logging", (t) => {
  const { production, staging } = targets;
  const original = [production.id, staging.id];
  t.after(() => {
    [production.id, staging.id] = original;
  });
  production.id = randomUUID();
  staging.id = randomUUID();
  for (const mode of ["production", "staging"]) {
    const context = { mode, isPreview: false };
    const worker = configure({ mode }).worker;
    const check = () => checkTarget(mode, context, worker);
    assert.equal(check(), targets[mode].id);
    const other = mode === "production" ? "staging" : "production";
    assert.throws(
      () => checkTarget(mode, { ...context, mode: other }, worker),
      /does not match/,
    );
    const withDatabase = (changes) => ({
      ...worker,
      env: { ...worker.env, DB: { ...worker.env.DB, ...changes } },
    });
    for (const build of [
      { ...worker, name: targets[other].name },
      withDatabase({ type: "kv" }),
      withDatabase({ name: targets[other].database }),
      withDatabase({ id: targets[other].id }),
    ]) {
      assert.throws(() => checkTarget(mode, context, build), /does not match/);
    }
    assert.throws(
      () => checkTarget(mode, { ...context, isPreview: true }, worker),
      /does not match/,
    );
    const stale = {
      assets: { ...worker.assets, runWorkerFirst: [] },
      triggers: [],
      compatibilityFlags: [],
      compatibilityDate: "2025-01-01",
    };
    for (const [key, value] of Object.entries(stale)) {
      const build = { ...worker, [key]: value };
      assert.throws(() => checkTarget(mode, context, build), {
        message: "Worker build differs from configuration for " + key,
      });
    }
    worker.observability.logs.invocationLogs = true;
    assert.throws(check, /invocation logs/);
    worker.observability.logs.invocationLogs = false;
    worker.env.DB.id = localId;
    assert.throws(check, /does not match/);
    const saved = targets[mode].id;
    targets[mode].id = localId.toUpperCase();
    assert.throws(check, /reserved/);
    targets[mode].id = saved;
  }
  const context = { mode: "production", isPreview: false };
  const check = () =>
    checkTarget("production", context, configure(context).worker);
  production.id = staging.id.toUpperCase();
  assert.throws(check, /distinct/);
  const checkBuild = () =>
    checkTarget("production", context, configure(context).worker, true);
  production.id = "00000000-0000-0000-0000-000000000000";
  assert.equal(checkBuild(), production.id);
  assert.throws(check, /database ID/);
  production.id = "invalid";
  assert.throws(checkBuild, /database ID/);
  assert.throws(check, /database ID/);
});

for (const key of ["name", "database"]) {
  test(`release checks reject a shared ${key} across targets`, (t) => {
    const { production, staging } = targets;
    const saved = { ...staging };
    const productionId = production.id;
    t.after(() => {
      Object.assign(staging, saved);
      production.id = productionId;
    });
    production.id = randomUUID();
    staging.id = randomUUID();

    for (const mode of ["production", "staging"]) {
      const context = { mode, isPreview: false };
      for (const buildOnly of [false, true]) {
        // Rebuild after each edit so the stale-build check cannot mask a collision.
        const check = () =>
          checkTarget(mode, context, configure(context).worker, buildOnly);
        assert.equal(check(), targets[mode].id);
        staging[key] = production[key];
        assert.throws(check, /Configure distinct Workers and D1 databases/);
        staging[key] = saved[key];
      }
    }
  });
}

test("local migrations use only local D1 and report CLI failures", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-migrations-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, "node_modules", "cf", "bin");
  mkdirSync(bin, { recursive: true });
  const cli = join(bin, "cf");
  const script = resolve("scripts/db-local.mjs");
  const run = () => spawnSync(process.execPath, [script], { cwd });
  writeFileSync(cli, "console.log(JSON.stringify(process.argv.slice(2)))");
  const result = run();
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout.toString()), [
    "d1",
    "migrations",
    "apply",
    localId,
    "--local",
  ]);

  writeFileSync(cli, "process.exit(7)");
  assert.ok((run().status ?? 0) > 0);
});
