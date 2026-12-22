import { readFileSync } from "node:fs";
import process from "node:process";
import { checkTarget } from "./check-target.mjs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const [, , target, file] = process.argv;
const output = ".cloudflare/output/v1";
const { buildContext } = read(output + "/config.json");
const config = read(output + "/workers/default/worker.config.json");
const id = checkTarget(target, buildContext, config, file === "--check-build");
if (file === "--check-build") process.exit(0);
let secrets;
try {
  secrets = read(file);
} catch {
  throw new Error("WORKER_SECRETS must be valid JSON.");
}
if (
  !secrets ||
  Array.isArray(secrets) ||
  typeof secrets !== "object" ||
  Object.values(secrets).some(
    (value) => typeof value !== "string" || !value.trim(),
  )
)
  throw new Error(
    "Use non-empty strings in WORKER_SECRETS and omit unused keys.",
  );
for (const [left, right] of [
  ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"],
  ["EMAIL_FROM", "RESEND_API_KEY"],
  ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
  ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
]) {
  if (Boolean(secrets[left]) !== Boolean(secrets[right]))
    throw new Error(
      "Provide both " + left + " and " + right + " or omit both.",
    );
}
if (
  secrets.AUDIT_RETENTION_DAYS !== undefined &&
  !/^[1-9]\d{0,4}$/.test(secrets.AUDIT_RETENTION_DAYS)
)
  throw new Error(
    "Set AUDIT_RETENTION_DAYS to a positive whole number of days or omit it.",
  );
if (secrets.ADMIN_MFA_RESET !== undefined && secrets.ADMIN_MFA_RESET !== "true")
  throw new Error('Set ADMIN_MFA_RESET to "true" or omit it.');
const url = secrets.BETTER_AUTH_URL;
if (
  typeof url !== "string" ||
  !URL.canParse(url) ||
  !url.startsWith("https://") ||
  new URL(url).origin !== url
)
  throw new Error(
    "Set BETTER_AUTH_URL to the exact HTTPS origin without a trailing slash.",
  );
if (
  typeof secrets.BETTER_AUTH_SECRET !== "string" ||
  secrets.BETTER_AUTH_SECRET.length < 32
)
  throw new Error("Configure a random BETTER_AUTH_SECRET.");
if (
  !(secrets.EMAIL_FROM && secrets.RESEND_API_KEY) &&
  !["GITHUB", "GOOGLE"].some(
    (key) => secrets[key + "_CLIENT_ID"] && secrets[key + "_CLIENT_SECRET"],
  )
)
  throw new Error("Configure at least one sign-in provider.");
process.stdout.write(id);
