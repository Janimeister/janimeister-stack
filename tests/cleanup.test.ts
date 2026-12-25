import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, retentionDays } from "../worker/cleanup";
import { migratedD1 } from "./d1";

const now = new Date("2026-12-22T03:23:00.000Z");
const at = now.getTime();
const day = 86_400_000;
let DB: D1Database;
let dispose: () => Promise<void>;

beforeEach(async () => {
  ({ DB, dispose } = await migratedD1());
  await DB.prepare(
    "INSERT INTO user(id,email,name,email_verified,created_at,updated_at) VALUES ('u','u@example.test','U',1,0,0)",
  ).run();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await dispose();
});

const addExpiring = (id: string, expires: number) =>
  DB.batch([
    DB.prepare(
      "INSERT INTO session(id,user_id,token,expires_at,created_at,updated_at) VALUES (?1,'u',?1,?2,0,0)",
    ).bind(id, expires),
    DB.prepare(
      "INSERT INTO verification(id,identifier,value,expires_at,created_at,updated_at) VALUES (?1,?1,'v',?2,0,0)",
    ).bind(id, expires),
  ]);
const addAudit = (target: string, created: number) =>
  DB.prepare(
    "INSERT INTO admin_audit(actor,action,target,created_at) VALUES ('a','suspended',?,?)",
  )
    .bind(target, created)
    .run();
const list = async (table: string, column = "id") =>
  (
    await DB.prepare(`SELECT ${column} AS v FROM ${table} ORDER BY v`).all<{
      v: string;
    }>()
  ).results.map((r) => r.v);

test("removes sessions and verification records only after they expire", async () => {
  await addExpiring("before", at - 1);
  await addExpiring("exact", at);
  await addExpiring("later", at + 1);
  await cleanup({ DB }, now);
  expect(await list("session")).toEqual(["exact", "later"]);
  expect(await list("verification")).toEqual(["exact", "later"]);
  expect(await list("user")).toEqual(["u"]);
});

test("removes rate limits that were last used more than a day ago", async () => {
  for (const [id, last] of [
    ["a-older", at - day - 1],
    ["b-exact", at - day],
    ["c-active", at - 1],
  ])
    await DB.prepare(
      "INSERT INTO rate_limit(id,key,count,last_request) VALUES (?1,?1,3,?2)",
    )
      .bind(id, last)
      .run();
  await cleanup({ DB }, now);
  expect(await list("rate_limit")).toEqual(["b-exact", "c-active"]);
});

test("with email, removes accounts that nobody confirmed for 30 days", async () => {
  const add = (id: string, created: number, provider = "credential") =>
    DB.batch([
      DB.prepare(
        "INSERT INTO user(id,email,name,created_at,updated_at) VALUES (?1,?1,?1,?2,?2)",
      ).bind(id, created),
      DB.prepare(
        "INSERT INTO account(id,user_id,account_id,provider_id,password,created_at,updated_at) VALUES (?1,?1,?1,?2,'hash',?3,?3)",
      ).bind(id, provider, created),
    ]);
  const old = at - 30 * day - 1;
  await add("a-old", old);
  await add("b-exact", at - 30 * day);
  await add("c-confirmed", old);
  await add("d-suspended", old);
  await add("e-github", old, "github");
  await DB.batch([
    DB.prepare("UPDATE user SET email_verified = 1 WHERE id = 'c-confirmed'"),
    DB.prepare("UPDATE user SET suspended = 1 WHERE id = 'd-suspended'"),
  ]);
  const mail = { EMAIL_FROM: "a@example.test", RESEND_API_KEY: "key" };
  // Without email nobody has to confirm, so these can be in use.
  await cleanup({ DB }, now);
  await cleanup({ DB, EMAIL_FROM: mail.EMAIL_FROM }, now);
  await cleanup({ DB, RESEND_API_KEY: mail.RESEND_API_KEY }, now);
  expect(await list("user")).toContain("a-old");

  await cleanup({ DB, ...mail }, now);
  const kept = ["b-exact", "c-confirmed", "d-suspended", "e-github"];
  expect(await list("user")).toEqual([...kept, "u"]);
  // The password goes with the account.
  expect(await list("account")).toEqual(kept);
});

test("clears each kind of provider data and nothing else", async () => {
  const columns = [
    "access_token",
    "refresh_token",
    "id_token",
    "access_token_expires_at",
    "refresh_token_expires_at",
  ];
  await DB.batch([
    DB.prepare("UPDATE user SET image = 'p', avatar = 'moon'"),
    // Each row has only one of them, so every condition matters.
    ...columns.map((column) =>
      DB.prepare(
        `INSERT INTO account(id,user_id,account_id,provider_id,scope,password,${column},created_at,updated_at) VALUES (?1,'u',?1,'github','s','hash',1,5,6)`,
      ).bind(column),
    ),
  ]);
  await cleanup({ DB }, now);
  const { results } = await DB.prepare(
    "SELECT * FROM account ORDER BY id",
  ).all();
  expect(results).toEqual(
    columns.toSorted().map((id) => ({
      ...Object.fromEntries(columns.map((column) => [column, null])),
      id,
      user_id: "u",
      account_id: id,
      provider_id: "github",
      scope: "s",
      password: "hash",
      created_at: 5,
      updated_at: 6,
    })),
  );
  expect(
    await DB.prepare("SELECT image, avatar, name FROM user").first(),
  ).toEqual({ image: null, avatar: "moon", name: "U" });
});

test("removes audit records older than the retention period", async () => {
  await addAudit("a-older", at - 30 * day - 1);
  await addAudit("b-exact", at - 30 * day);
  await addAudit("c-newer", at - 30 * day + 1);
  await cleanup({ DB, AUDIT_RETENTION_DAYS: "30" }, now);
  expect(await list("admin_audit", "target")).toEqual(["b-exact", "c-newer"]);
});

test("keeps all audit records unless retention is valid", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await addAudit("ancient", 0);
  for (const value of [undefined, ""])
    await cleanup({ DB, AUDIT_RETENTION_DAYS: value }, now);
  expect(log).not.toHaveBeenCalled();
  const invalid = [
    "0",
    "-1",
    "1.5",
    "1e3",
    " 30",
    "30 days",
    "030",
    "abc",
    "100000",
  ];
  for (const value of invalid) {
    expect(retentionDays(value)).toBeNull();
    await cleanup({ DB, AUDIT_RETENTION_DAYS: value }, now);
  }
  expect(log.mock.calls).toEqual(
    invalid.map(() => [{ event: "cleanup.invalid_retention" }]),
  );
  expect(await list("admin_audit", "target")).toEqual(["ancient"]);
});

test("a failed deletion does not stop the others or log details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await addExpiring("before", at - 1);
  await DB.prepare("DROP TABLE session").run();
  await expect(cleanup({ DB }, now)).rejects.toThrow(/^Cleanup failed$/);
  expect(await list("verification")).toEqual([]);
  expect(log.mock.calls).toEqual([[{ event: "cleanup.failed" }]]);
});
