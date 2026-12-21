import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const template = readFileSync(".dev.vars.example", "utf8");
try {
  writeFileSync(
    ".dev.vars",
    template.replace(
      "BETTER_AUTH_SECRET=",
      "BETTER_AUTH_SECRET=" + randomBytes(32).toString("hex"),
    ),
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created .dev.vars with a random local secret.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Keeping your existing .dev.vars.");
}
