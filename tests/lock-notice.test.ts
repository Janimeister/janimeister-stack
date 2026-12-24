import { APIError } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { afterEach, expect, test, vi } from "vitest";
import { createAuth, type Bindings } from "../worker/auth";

afterEach(() => vi.restoreAllMocks());

test("a failed lookup for the lock notice does not change the answer", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const env = {
    DB: {},
    BETTER_AUTH_URL: "https://app.example.test",
    BETTER_AUTH_SECRET: "s".repeat(32),
  } as Bindings;
  const { hooks } = createAuth(env, {
    local: false,
    email: true,
    github: false,
    google: false,
  }).options;
  const find = vi.fn().mockRejectedValue(new Error("member@example.test"));
  const secret = env.BETTER_AUTH_SECRET;
  const signature = await makeSignature("challenge", secret);
  const cookie = "two_factor=" + encodeURIComponent("challenge." + signature);
  const wrong = (status: "UNAUTHORIZED" | "TOO_MANY_REQUESTS") =>
    hooks.after({
      path: "/two-factor/verify-totp",
      headers: new Headers({ cookie }),
      context: {
        returned: new APIError(status),
        createAuthCookie: () => ({ name: "two_factor" }),
        secret,
        internalAdapter: { findVerificationValue: find },
      },
    } as unknown as Parameters<typeof hooks.after>[0]);

  await wrong("UNAUTHORIZED");
  expect(find).toHaveBeenCalledWith("challenge");
  expect(log.mock.calls).toEqual([[{ event: "mail.notice_failed" }]]);

  // Codes refused during a lock are not looked up at all.
  await wrong("TOO_MANY_REQUESTS");
  expect(find).toHaveBeenCalledTimes(1);
});
