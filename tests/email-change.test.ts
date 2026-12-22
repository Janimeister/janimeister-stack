import { expect, test } from "vitest";
import { emailChangeRequest } from "../shared/contracts";
import { skipsOldAddress } from "../worker/email-change";

const now = Date.UTC(2026, 0, 31);
const ago = (minutes: number) => new Date(now - minutes * 60_000);
const week = 7 * 24 * 60;

test("the old address is skipped only with a fresh, settled second factor", () => {
  const verifiedAt = ago(4);
  const enabledAt = ago(week);
  expect(skipsOldAddress({ verifiedAt, enabledAt }, now)).toBe(true);
  for (const factor of [
    {},
    { verifiedAt, enabledAt: null },
    { verifiedAt: null, enabledAt },
    { verifiedAt: ago(5), enabledAt },
    { verifiedAt, enabledAt: ago(week - 1) },
  ])
    expect(skipsOldAddress(factor, now)).toBe(false);
});

test("new addresses are normalized and checked", () => {
  const parse = (email: string) => emailChangeRequest.safeParse({ email });
  expect(parse(" New@Example.test ").data?.email).toBe("new@example.test");
  for (const email of ["", "new", "a@b", "x".repeat(250) + "@example.test"])
    expect(parse(email).success).toBe(false);
});
