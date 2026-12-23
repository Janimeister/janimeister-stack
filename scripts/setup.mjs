import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

function localSettings() {
  const template = readFileSync(".dev.vars.example", "utf8");
  const assignments = template.match(
    /^[ \t]*(?:export[ \t]+)?BETTER_AUTH_SECRET[ \t]*=.*$/gm,
  );
  if (assignments?.length !== 1 || assignments[0] !== "BETTER_AUTH_SECRET=") {
    throw new Error(
      "Keep exactly one empty BETTER_AUTH_SECRET= line in .dev.vars.example.",
    );
  }
  return template.replace(
    /^BETTER_AUTH_SECRET=$/m,
    "BETTER_AUTH_SECRET=" + randomBytes(32).toString("hex"),
  );
}

if (existsSync(".dev.vars")) {
  console.log("Keeping your existing .dev.vars.");
} else {
  try {
    writeFileSync(".dev.vars", localSettings(), { flag: "wx", mode: 0o600 });
    console.log("Created .dev.vars with a random local secret.");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.log("Keeping your existing .dev.vars.");
  }
}
