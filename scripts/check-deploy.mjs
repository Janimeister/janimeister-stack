import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const config = read(
  resolve(".wrangler/deploy", read(".wrangler/deploy/config.json").configPath),
);
const id = config.d1_databases.find((d) => d.binding === "DB")?.database_id;
if (!id || id === "00000000-0000-0000-0000-000000000000")
  throw new Error("Set a production D1 database ID in wrangler.jsonc.");
let secrets;
try {
  secrets = read(process.argv[2]);
} catch {
  throw new Error("WORKER_SECRETS must be valid JSON.");
}
const url = secrets?.BETTER_AUTH_URL;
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
