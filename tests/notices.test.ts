import { afterEach, expect, test, vi } from "vitest";
import { appName } from "../shared/app";
import type { Bindings } from "../worker/auth";
import { noticeFor, sendNotice, type Notice } from "../worker/notices";

const env = { EMAIL_FROM: "a@example.test", RESEND_API_KEY: "t" } as Bindings;
const user = { email: "member@example.test", emailVerified: true };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("only real changes have a notice", () => {
  const auth = "POST /api/auth/";
  const add = auth + "passkey/verify-registration";
  expect(noticeFor(add, false)).toBe("passkey-added");
  expect(noticeFor(auth + "two-factor/verify-totp", true)).toBeNull();
  expect(noticeFor(auth + "two-factor/disable", false)).toBeNull();
  expect(noticeFor("GET /api/auth/get-session", true)).toBeNull();
});

test("every notice is translated and has no link", async () => {
  const request = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", request);
  const notices: Notice[] = [
    "password",
    "authenticator-on",
    "authenticator-off",
    "recovery-codes",
    "passkey-added",
    "passkey-removed",
    "linked",
    "unlinked",
    "email-requested",
    "email-changed",
    "deleted",
  ];
  const texts = new Set<string>();
  for (const notice of notices)
    for (const language of ["en", "fi"] as const) {
      await sendNotice(env, user, notice, language);
      const [, init] = request.mock.lastCall as unknown as [
        string,
        RequestInit,
      ];
      const { subject, text } = JSON.parse(String(init.body));
      const [heading] = text.split("\n\n");
      expect(subject).toBe(`${heading} · ${appName}`);
      expect(text).toContain(language === "fi" ? "Jos teit" : "If you did");
      expect(text).not.toMatch(/https?:/);
      texts.add(text);
    }
  expect(texts.size).toBe(notices.length * 2);
});

test("a failed delivery logs only a fixed event", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("member@example.test")),
  );
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await sendNotice(env, user, "password", "en");
  expect(log.mock.calls).toEqual([[{ event: "mail.notice_failed" }]]);
});

test("nothing is sent without mail settings or a verified address", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await sendNotice({} as Bindings, user, "password", "en");
  await sendNotice(env, { ...user, emailVerified: false }, "password", "en");
  expect(request).not.toHaveBeenCalled();
});
