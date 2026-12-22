import { readFileSync } from "node:fs";
import process from "node:process";
import { isDeepStrictEqual } from "node:util";
import configure, { localId, targets } from "../cloudflare.config.ts";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const [, , target, file] = process.argv;
if (!["production", "staging"].includes(target))
  throw new Error("Unknown release target.");
const { production, staging } = targets;
const selected = targets[target];
const source = configure({ mode: target }).worker;
const output = ".cloudflare/output/v1";
const { buildContext } = read(output + "/config.json");
const config = read(output + "/workers/default/worker.config.json");
const placeholder = "00000000-0000-0000-0000-000000000000";
const id = config.env?.DB?.id;
if (
  buildContext?.mode !== target ||
  buildContext.isPreview !== false ||
  !id ||
  config.name !== selected.name ||
  config.env.DB.type !== "d1" ||
  id !== selected.id ||
  id.toLowerCase() === localId ||
  config.env.DB.name !== selected.database
)
  throw new Error("Worker build does not match the selected release target.");
if (
  production.name === staging.name ||
  production.database === staging.database ||
  (id !== placeholder &&
    production.id.toLowerCase() === staging.id.toLowerCase())
)
  throw new Error(
    "Configure distinct Workers and D1 databases for staging and production.",
  );
for (const worker of [source, config]) {
  const logging = worker.observability;
  if (
    !logging?.enabled ||
    !logging.logs?.enabled ||
    logging.logs.invocationLogs !== false
  )
    throw new Error("Enable Worker logs with invocation logs disabled.");
}
if (!source.triggers?.some((t) => t.type === "scheduled" && t.schedule))
  throw new Error("Schedule the daily cleanup for the selected Worker.");
for (const key of [
  "compatibilityDate",
  "compatibilityFlags",
  "assets",
  "triggers",
])
  if (!isDeepStrictEqual(source[key], config[key]))
    throw new Error("Worker build differs from configuration for " + key);
if (file === "--check-build") process.exit(0);
if (
  !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    id,
  )
)
  throw new Error("Set the selected D1 database ID in cloudflare.config.ts.");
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
