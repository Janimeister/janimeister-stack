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
  const standard = { en: "sign out your other", fi: "muista istunnoista" };
  const advice: Record<Notice, { en: string; fi: string }> = {
    password: standard,
    "password-added": standard,
    "authenticator-on": standard,
    "authenticator-off": standard,
    "recovery-codes": standard,
    "passkey-added": standard,
    "passkey-removed": standard,
    linked: standard,
    unlinked: standard,
    "email-requested": standard,
    "email-changed": {
      en: "This address can no longer",
      fi: "Tällä osoitteella ei voi enää",
    },
    deleted: {
      en: "The account cannot be restored",
      fi: "Tiliä ei voi palauttaa",
    },
    registered: {
      en: "sign in the same way as before",
      fi: "kirjaudu sisään samalla tavalla",
    },
    "mfa-reset": {
      en: "turn it on again",
      fi: "ota se uudelleen käyttöön",
    },
    "recovery-used": {
      en: "create new recovery codes",
      fi: "luo uudet palautuskoodit",
    },
    locked: {
      en: "change your password if you have one",
      fi: "vaihda salasanasi, jos sinulla on sellainen",
    },
  };
  const notices = Object.keys(advice) as Notice[];
  const headings = new Set<string>();
  for (const notice of notices)
    for (const language of ["en", "fi"] as const) {
      await sendNotice(env, user, notice, language);
      const [, init] = request.mock.lastCall as unknown as [
        string,
        RequestInit,
      ];
      const { subject, text } = JSON.parse(String(init.body));
      const [heading, body] = text.split("\n\n");
      expect(subject).toBe(`${heading} · ${appName}`);
      expect(body).toContain(advice[notice][language]);
      expect(text).not.toMatch(/https?:/);
      headings.add(heading);
    }
  expect(headings.size).toBe(notices.length * 2);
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

test("the last code shows zero and an unknown count still sends the warning", async () => {
  const messages: string[] = [];
  vi.stubGlobal("fetch", async (_input: unknown, init: RequestInit) => {
    messages.push(JSON.parse(String(init.body)).text);
    return new Response("{}");
  });
  await sendNotice(env, user, "recovery-used", "both", 0);
  await sendNotice(env, user, "recovery-used", "both");
  expect(messages).toHaveLength(2);
  expect(messages[0]).toContain("Unused codes: 0");
  expect(messages[0]).toContain("Käyttämättömiä koodeja: 0");
  expect(messages[1]).not.toMatch(/Unused codes|Käyttämättömiä|undefined/);
  expect(messages[1]).toContain("create new recovery codes");
  expect(messages[1]).toContain("luo uudet palautuskoodit");
});
