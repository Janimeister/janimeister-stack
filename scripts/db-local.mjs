import { execFileSync } from "node:child_process";
import process from "node:process";
import { localId } from "../cloudflare.config.ts";

execFileSync(
  process.execPath,
  ["node_modules/cf/bin/cf", "d1", "migrations", "apply", localId, "--local"],
  { stdio: "inherit" },
);
