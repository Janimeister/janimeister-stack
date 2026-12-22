import { readFileSync } from "node:fs";
import process from "node:process";
import { checkTarget } from "./check-target.mjs";
import { checkSecrets } from "./check-secrets.mjs";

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
checkSecrets(secrets);
process.stdout.write(id);
