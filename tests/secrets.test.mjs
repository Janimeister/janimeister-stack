import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSecrets } from "../scripts/check-secrets.mjs";

const originMessage =
  "Set BETTER_AUTH_URL to the exact HTTPS origin without a trailing slash.";
const secretMessage = "Use a random BETTER_AUTH_SECRET of 32+ characters.";

function mailSettings() {
  return {
    BETTER_AUTH_URL: "https://dashboard.test",
    BETTER_AUTH_SECRET: "x".repeat(32),
    EMAIL_FROM: "sender@dashboard.test",
    RESEND_API_KEY: "test-key",
  };
}

test("release settings must be an object of non-empty strings", () => {
  const reject = (settings) =>
    assert.throws(() => checkSecrets(settings), {
      message: "Use non-empty strings in WORKER_SECRETS and omit unused keys.",
    });
  for (const input of [null, true, 42, "sample", [], ["sample"]]) reject(input);

  const valid = mailSettings();
  checkSecrets({ ...valid, ADMIN_USER_IDS: "test-id" });
  const invalid = [null, false, 0, "", " \t", ["sample"], { key: "sample" }];
  for (const value of invalid) reject({ ...valid, ADMIN_USER_IDS: value });
});

test("release rejects unknown settings and reports only their names", () => {
  const typos = [
    ["TURNSTILE_SITEKEY", "TURNSTILE_SECRETKEY"],
    ["AUDIT_RETENTION_DAY"],
    ["ADMIN_USERS_IDS"],
    ["DB"],
  ];
  for (const names of typos) {
    const unknown = Object.fromEntries(
      names.map((name) => [name, "sample-value-that-must-stay-private"]),
    );
    assert.throws(() => checkSecrets({ ...mailSettings(), ...unknown }), {
      message:
        "Unknown settings in WORKER_SECRETS: " +
        names.map((name) => JSON.stringify(name)).join(", ") +
        ". Check worker-secret-names.ts.",
    });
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

test("release checks reject each documented placeholder independently", () => {
  const valid = mailSettings();
  checkSecrets(valid);
  const reject = (settings) =>
    assert.throws(() => checkSecrets(settings), {
      message:
        "Replace the placeholders from docs/deploy.md in WORKER_SECRETS.",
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

test("release names each missing auth setting", () => {
  const valid = mailSettings();
  checkSecrets(valid);
  for (const [key, message] of [
    ["BETTER_AUTH_URL", originMessage],
    ["BETTER_AUTH_SECRET", secretMessage],
  ]) {
    const settings = { ...valid };
    delete settings[key];
    assert.throws(() => checkSecrets(settings), { message });
  }
});

test("release secret length excludes surrounding whitespace", () => {
  const valid = mailSettings();
  checkSecrets(valid);
  const padded = " " + valid.BETTER_AUTH_SECRET + "\n";
  const settings = { ...valid, BETTER_AUTH_SECRET: padded };
  checkSecrets(settings);
  assert.equal(settings.BETTER_AUTH_SECRET, padded);

  const short = "x".repeat(31);
  for (const value of [" " + short, short + "\n", " " + short + " ", short]) {
    assert.throws(() => checkSecrets({ ...valid, BETTER_AUTH_SECRET: value }), {
      message: secretMessage,
    });
  }
});

test("release settings require both halves of each pair", () => {
  const valid = {
    BETTER_AUTH_URL: "https://dashboard.test",
    BETTER_AUTH_SECRET: "x".repeat(32),
    EMAIL_FROM: "sender@dashboard.test",
    RESEND_API_KEY: "test-key",
    GITHUB_CLIENT_ID: "test-id",
    GITHUB_CLIENT_SECRET: "test-secret",
    GOOGLE_CLIENT_ID: "test-id",
    GOOGLE_CLIENT_SECRET: "test-secret",
    TURNSTILE_SITE_KEY: "test-site",
    TURNSTILE_SECRET_KEY: "test-secret",
  };
  checkSecrets(valid);
  for (const [left, right] of [
    ["EMAIL_FROM", "RESEND_API_KEY"],
    ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"],
  ]) {
    for (const missing of [left, right]) {
      const settings = { ...valid };
      delete settings[missing];
      assert.throws(() => checkSecrets(settings), {
        message: `Provide both ${left} and ${right} or omit both.`,
      });
    }
  }
});

test("release requires an exact HTTPS origin", () => {
  const check = (url) =>
    checkSecrets({ ...mailSettings(), BETTER_AUTH_URL: url });
  check("https://dashboard.test:8443");
  for (const url of [
    "https://",
    "http://dashboard.test",
    "https://dashboard.test:443",
    "https://dashboard.test/",
    "https://dashboard.test/login",
    "https://dashboard.test?mode=test",
    "https://dashboard.test#profile",
    "https://member@dashboard.test",
  ])
    assert.throws(() => check(url), { message: originMessage }, url);
});

test("release requires a sign-in provider even with Turnstile", () => {
  const base = {
    BETTER_AUTH_URL: "https://dashboard.test",
    BETTER_AUTH_SECRET: "x".repeat(32),
  };
  const turnstile = {
    TURNSTILE_SITE_KEY: "test-site",
    TURNSTILE_SECRET_KEY: "test-secret",
  };
  for (const settings of [base, { ...base, ...turnstile }])
    assert.throws(() => checkSecrets(settings), /at least one sign-in/);

  for (const provider of [
    { EMAIL_FROM: "sender@dashboard.test", RESEND_API_KEY: "test-key" },
    { GITHUB_CLIENT_ID: "test-id", GITHUB_CLIENT_SECRET: "test-secret" },
    { GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret" },
  ])
    checkSecrets({ ...base, ...provider });
});

test("release accepts only whole audit retention days from 1 to 99999", () => {
  const base = mailSettings();
  const check = (days) => checkSecrets({ ...base, AUDIT_RETENTION_DAYS: days });
  checkSecrets(base);
  for (const days of ["1", "365", "99999"]) check(days);
  for (const days of ["0", "-1", "01", "1.5", "1e2", " 1", "1 ", "100000"])
    assert.throws(() => check(days), /AUDIT_RETENTION_DAYS/, days);
  for (const days of [1, null, true, "", " "])
    assert.throws(() => check(days), /non-empty strings/);
});
