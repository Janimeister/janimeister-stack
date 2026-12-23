import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import configure, { localId, targets } from "../cloudflare.config.ts";
import { checkTarget } from "../scripts/check-target.mjs";
import { checkSecrets } from "../scripts/check-secrets.mjs";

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
    assert.throws(() => checkTarget(other, context, worker), /does not match/);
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
  for (const id of ["00000000-0000-0000-0000-000000000000", "invalid"]) {
    production.id = id;
    assert.throws(check, /database ID/);
  }
});

test("administrator recovery requires an explicit release opt-in", () => {
  const valid = {
    BETTER_AUTH_URL: "https://dashboard.test",
    BETTER_AUTH_SECRET: "x".repeat(32),
    GITHUB_CLIENT_ID: "test-id",
    GITHUB_CLIENT_SECRET: "test-secret",
  };
  const check = (value) => checkSecrets({ ...valid, ADMIN_MFA_RESET: value });
  checkSecrets(valid);
  check("true");
  for (const value of ["false", "TRUE", " true", "true ", "1"])
    assert.throws(() => check(value), /ADMIN_MFA_RESET/);
  for (const value of [true, false, null, ""])
    assert.throws(() => check(value), /non-empty strings/);
});

test("release checks reject each README placeholder independently", () => {
  const valid = {
    BETTER_AUTH_URL: "https://dashboard.test",
    BETTER_AUTH_SECRET: "x".repeat(32),
    EMAIL_FROM: "sender@dashboard.test",
    RESEND_API_KEY: "test-key",
  };
  checkSecrets(valid);
  const reject = (settings) =>
    assert.throws(() => checkSecrets(settings), {
      message: "Replace the README placeholders in WORKER_SECRETS.",
    });
  reject({ ...valid, BETTER_AUTH_URL: "https://app.example" });
  for (const provider of ["GITHUB", "GOOGLE"]) {
    const id = provider + "_CLIENT_ID";
    const secret = provider + "_CLIENT_SECRET";
    const settings = { ...valid, [id]: "test-id", [secret]: "test-secret" };
    checkSecrets(settings);
    reject({ ...settings, [id]: "<client ID>" });
    reject({ ...settings, [secret]: "<client secret>" });
  }
});

test("release secret length excludes surrounding whitespace", () => {
  const valid = {
    BETTER_AUTH_URL: "https://dashboard.test",
    BETTER_AUTH_SECRET: "x".repeat(32),
    EMAIL_FROM: "sender@dashboard.test",
    RESEND_API_KEY: "test-key",
  };
  checkSecrets(valid);
  const padded = " " + valid.BETTER_AUTH_SECRET + "\n";
  const settings = { ...valid, BETTER_AUTH_SECRET: padded };
  checkSecrets(settings);
  assert.equal(settings.BETTER_AUTH_SECRET, padded);

  const short = "x".repeat(31);
  for (const value of [" " + short, short + "\n", " " + short + " ", short]) {
    assert.throws(() => checkSecrets({ ...valid, BETTER_AUTH_SECRET: value }), {
      message: "Use a random BETTER_AUTH_SECRET of 32+ characters.",
    });
  }
});
