import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

test("setup creates a fresh secret and preserves local edits", () => {
  const example = readFileSync(".dev.vars.example", "utf8");
  const script = resolve("scripts/setup.mjs");

  function setup() {
    const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
    try {
      writeFileSync(join(cwd, ".dev.vars.example"), example);
      const file = join(cwd, ".dev.vars");
      execFileSync(process.execPath, [script], { cwd });
      const created = readFileSync(file, "utf8");
      const secret = /^BETTER_AUTH_SECRET=([a-f0-9]{64})$/m.exec(created)?.[1];
      // Only compare booleans so failures don't print generated secrets.
      expect(Boolean(secret)).toBe(true);
      expect(created.replace(secret ?? "", "") === example).toBe(true);

      const edited = created.replace("GITHUB_CLIENT_ID=", "      const edited = created.replace(
        "GITHUB_CLIENT_ID=",
        "GITHUB_CLIENT_ID=test",
      );test");
      expect(edited !== created).toBe(true);
      writeFileSync(file, edited);
      execFileSync(process.execPath, [script], { cwd });
      expect(readFileSync(file, "utf8") === edited).toBe(true);
      return secret;
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }

  expect(setup() !== setup()).toBe(true);
});
