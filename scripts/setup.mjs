import { isUtf8 } from "node:buffer";
import { lstatSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

function localSettings() {
  const path = ".dev.vars.example";
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Expected .dev.vars.example to point to a regular file.");
  }
  const example = readFileSync(path);
  if (!isUtf8(example) || example.includes(0)) {
    throw new Error(
      "Save .dev.vars.example as UTF-8 without NUL bytes before running setup.",
    );
  }
  const template = example.toString("utf8").replace(/^\uFEFF/, "");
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

function keepSettings() {
  const settings = statSync(".dev.vars", { throwIfNoEntry: false });
  if (!settings?.isFile()) {
    throw new Error("Expected .dev.vars to point to a regular file.");
  }
  if (settings.size === 0) {
    throw new Error(
      ".dev.vars is empty. Move it aside and run npm run setup again.",
    );
  }
  console.log("Keeping your existing .dev.vars.");
}

if (lstatSync(".dev.vars", { throwIfNoEntry: false })) {
  keepSettings();
} else {
  try {
    writeFileSync(".dev.vars", localSettings(), { flag: "wx", mode: 0o600 });
    console.log("Created .dev.vars with a random local secret.");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    keepSettings();
  }
}
