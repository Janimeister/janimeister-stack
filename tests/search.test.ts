import { drizzle } from "drizzle-orm/d1";
import { expect, test } from "vitest";
import { user } from "../worker/db/schema";
import { contains } from "../worker/search";
import { migratedD1 } from "./d1";

test("search ignores case, treats wildcards as text and accepts long values", async () => {
  const { DB, dispose } = await migratedD1();
  try {
    const db = drizzle(DB);
    const long = "long." + "x".repeat(59) + "@example.test";
    const now = new Date();
    for (const [id, name, email, username] of [
      ["1", "Äijä Öhman", "aija@example.test", "aija_o"],
      ["2", "100% Real", long, null],
      ["3", "Plain", "plain@example.test", "plainXo"],
    ] as const)
      await db
        .insert(user)
        .values({ id, name, email, username, createdAt: now, updatedAt: now });
    const find = async (search: string) =>
      (
        await db
          .select({ id: user.id })
          .from(user)
          .where(contains([user.name, user.email, user.username], search))
          .orderBy(user.id)
      ).map((u) => u.id);

    expect(await find("äijä ö")).toEqual(["1"]);
    expect(await find("ÄIJÄ")).toEqual(["1"]);
    expect(await find("PLAIN@")).toEqual(["3"]);
    expect(await find(long.toUpperCase())).toEqual(["2"]);
    expect(await find("%")).toEqual(["2"]);
    expect(await find("a_o")).toEqual(["1"]);
    expect(await find("' OR 1=1 --")).toEqual([]);
    expect(await find("абвгдежзийклмнопрстуфхцчшщ")).toEqual([]);
    expect(await find("")).toEqual(["1", "2", "3"]);
  } finally {
    await dispose();
  }
});
