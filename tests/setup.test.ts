import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

test("setup creates a fresh secret and preserves local edits", () => {
  const original = readFileSync(".dev.vars.example", "utf8");
  const example =
    "# BETTER_AUTH_SECRET=\r\n" + original.replace(/\r?\n/g, "\r\n");
  const script = resolve("scripts/setup.mjs");

  function setup() {
    const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
    try {
      writeFileSync(join(cwd, ".dev.vars.example"), example);
      const file = join(cwd, ".dev.vars");
      execFileSync(process.execPath, [script], { cwd });
      // A stricter umask may also remove owner permissions.
      if (process.platform !== "win32") {
        expect(statSync(file).mode & 0o077).toBe(0);
      }
      const created = readFileSync(file, "utf8");
      const secret = /^BETTER_AUTH_SECRET=([a-f0-9]{64})$/m.exec(created)?.[1];
      // Only compare booleans so failures don't print generated secrets.
      expect(Boolean(secret)).toBe(true);
      expect(created.replace(secret ?? "", "") === example).toBe(true);

      const edited = created.replace("GITHUB_CLIENT_ID=", "$&test");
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

test("setup removes a UTF-8 BOM before filling the first line", () => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
  try {
    const file = join(cwd, ".dev.vars");
    const example = "\uFEFFBETTER_AUTH_SECRET=\r\nNAME=café\r\n";
    writeFileSync(file + ".example", example);
    execFileSync(process.execPath, [resolve("scripts/setup.mjs")], { cwd });
    const created = readFileSync(file, "utf8");
    const pattern = /^BETTER_AUTH_SECRET=[a-f0-9]{64}\r\nNAME=café\r\n$/;
    expect(pattern.test(created)).toBe(true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test.each([
  Buffer.from("BETTER_AUTH_SECRET=\nNAME=café\n", "latin1"),
  // Appending UTF-16LE text can leave valid UTF-8 containing NUL bytes.
  Buffer.concat([
    Buffer.from("BETTER_AUTH_SECRET=\r\n"),
    Buffer.from("NAME=sample\r\n", "utf16le"),
  ]),
])("setup rejects invalid encoding %# without printing settings", (example) => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
  try {
    const file = join(cwd, ".dev.vars");
    writeFileSync(file + ".example", example);
    const script = resolve("scripts/setup.mjs");
    const result = spawnSync(process.execPath, [script], { cwd });
    expect(result.status).toBe(1);
    expect(result.stderr.toString()).toContain("UTF-8");
    expect(result.stderr.includes(example)).toBe(false);
    expect(result.stderr.toString()).not.toContain("NAME=");
    expect(existsSync(file)).toBe(false);

    writeFileSync(file, "keep");
    execFileSync(process.execPath, [script], { cwd });
    expect(readFileSync(file, "utf8")).toBe("keep");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test.each([
  "\uFEFFBETTER_AUTH_SECRET=sample\r\nBETTER_AUTH_SECRET=",
  "# BETTER_AUTH_SECRET=",
  "BETTER_AUTH_SECRET=sample",
  "BETTER_AUTH_SECRET=\nBETTER_AUTH_SECRET=",
  "BETTER_AUTH_SECRET=\n export BETTER_AUTH_SECRET=sample",
])("setup rejects malformed example %#", (example) => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
  try {
    const file = join(cwd, ".dev.vars");
    writeFileSync(file + ".example", example);
    const script = resolve("scripts/setup.mjs");
    const result = spawnSync(process.execPath, [script], { cwd });
    expect(result.status).toBe(1);
    expect(result.stderr.toString()).toContain("one empty BETTER_AUTH_SECRET=");
    expect(result.stderr.toString()).not.toContain("sample");
    expect(existsSync(file)).toBe(false);

    writeFileSync(file, "keep");
    execFileSync(process.execPath, [script], { cwd });
    expect(readFileSync(file, "utf8") === "keep").toBe(true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("setup leaves an empty settings file for the user to move aside", () => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
  try {
    const file = join(cwd, ".dev.vars");
    const script = resolve("scripts/setup.mjs");
    writeFileSync(file + ".example", "BETTER_AUTH_SECRET=\n");
    writeFileSync(file, "");
    const result = spawnSync(process.execPath, [script], { cwd });
    expect(result.status).toBe(1);
    expect(result.stderr.toString()).toContain(".dev.vars is empty");
    expect(statSync(file).size).toBe(0);

    rmSync(file);
    execFileSync(process.execPath, [script], { cwd });
    expect(statSync(file).size).toBeGreaterThan(0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("setup requires a regular settings file", () => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
  try {
    const file = join(cwd, ".dev.vars");
    const script = resolve("scripts/setup.mjs");
    function reject() {
      const result = spawnSync(process.execPath, [script], { cwd });
      expect(result.status).toBe(1);
      expect(result.stderr.toString()).toContain("regular file");
    }

    mkdirSync(file);
    reject();
    rmSync(file, { recursive: true });

    // Creating file symlinks can require elevated privileges on Windows.
    if (process.platform === "win32") return;
    const target = join(cwd, "settings");
    symlinkSync(target, file);
    reject();
    expect(existsSync(target)).toBe(false);
    writeFileSync(target, "keep");
    execFileSync(process.execPath, [script], { cwd });
    expect(readFileSync(file, "utf8") === "keep").toBe(true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("setup needs a regular example only for new settings", () => {
  const cwd = mkdtempSync(join(tmpdir(), "stack-setup-"));
  try {
    const file = join(cwd, ".dev.vars");
    const example = file + ".example";
    const script = resolve("scripts/setup.mjs");
    function reject() {
      const result = spawnSync(process.execPath, [script], { cwd });
      expect(result.status).toBe(1);
      expect(result.stderr.toString()).toContain(".dev.vars.example to point");
      expect(existsSync(file)).toBe(false);
    }

    reject();
    mkdirSync(example);
    reject();
    writeFileSync(file, "keep");
    execFileSync(process.execPath, [script], { cwd });
    expect(readFileSync(file, "utf8") === "keep").toBe(true);

    if (process.platform === "win32") return;
    rmSync(file);
    rmSync(example, { recursive: true });
    const target = join(cwd, "template");
    symlinkSync(target, example);
    reject();
    writeFileSync(target, "BETTER_AUTH_SECRET=\n");
    execFileSync(process.execPath, [script], { cwd });
    expect(statSync(file).size).toBeGreaterThan(0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
