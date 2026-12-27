import { afterEach, expect, test, vi } from "vitest";
import { createAuth, type Bindings } from "../worker/auth";
import { setsLeakedPassword } from "../worker/leaked-password";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The SHA-1 hash of "password1234", in the two parts that the service uses.
const start = "E6B6A";
const rest = "FBD6D76BB5D2041542D7D2E3FAC5BB05593";
const other = "0".repeat(35);
const check = (path = "/sign-up/email", body: unknown = { password }) =>
  setsLeakedPassword(path, body);
const password = "password1234";

test.each([
  [`${other}:3\r\n${rest}:443416`, true],
  [`${other}:3\r\n${rest}:0`, false],
  [`${other}:3\r\n${rest.slice(1)}:9`, false],
  ["", false],
])("reads the answer %j", async (answer, leaked) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const signal = new AbortController().signal;
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
  const request = vi.fn(async () => new Response(answer));
  vi.stubGlobal("fetch", request);
  expect(await check()).toBe(leaked);
  // Nothing else about the password or the member leaves the Worker.
  expect(request.mock.calls).toEqual([
    [
      "https://api.pwnedpasswords.com/range/" + start,
      { headers: { "Add-Padding": "true" }, signal },
    ],
  ]);
  expect(timeout).toHaveBeenCalledWith(3000);
  expect(log).not.toHaveBeenCalled();
});

test("allows a password that cannot be checked, without logging details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(rest + ":9", { status: 503 }))
    .mockRejectedValueOnce(new Error(start));
  vi.stubGlobal("fetch", request);
  expect(await check()).toBe(false);
  expect(await check()).toBe(false);
  expect(log.mock.calls).toEqual(
    Array(2).fill([{ event: "password.check_failed" }]),
  );
});

test("checks only new passwords", async () => {
  const request = vi.fn(async () => new Response(rest + ":9"));
  vi.stubGlobal("fetch", request);
  const change = { currentPassword: password, newPassword: "x" };
  expect(await check("/sign-in/email")).toBe(false);
  expect(await check("/two-factor/enable")).toBe(false);
  expect(await setsLeakedPassword("/sign-up/email", undefined)).toBe(false);
  expect(await check("/sign-up/email", { password: 1 })).toBe(false);
  // Other paths have no field to read, whatever the request calls its own.
  for (const path of ["/sign-in/email", "/verify-email"])
    expect(await check(path, { undefined: password })).toBe(false);
  expect(request).not.toHaveBeenCalled();
  expect(await check("/change-password", change)).toBe(false);
  expect(request).toHaveBeenCalledOnce();
  expect(await check("/change-password", { newPassword: password })).toBe(true);
  expect(await check("/reset-password", { newPassword: password })).toBe(true);
  expect(await check("/api/me/password", { newPassword: password })).toBe(true);
});

test.each([true, false])("asks the service only with email: %s", async (on) => {
  const request = vi.fn(async () => new Response(rest + ":9"));
  vi.stubGlobal("fetch", request);
  const { hooks } = createAuth(
    {
      BETTER_AUTH_URL: "https://app.example.test",
      BETTER_AUTH_SECRET: "s".repeat(32),
    } as Bindings,
    { local: !on, email: on, github: false, google: false },
  ).options;
  const answer = hooks.before({
    path: "/sign-up/email",
    body: { password },
  } as never);
  if (on)
    await expect(answer).rejects.toMatchObject({
      body: { code: "PASSWORD_LEAKED" },
    });
  else await answer;
  expect(request).toHaveBeenCalledTimes(on ? 1 : 0);
});
