import { afterEach, expect, test, vi } from "vitest";
import { appName } from "../shared/app";
import type { Bindings } from "../worker/auth";
import { mailLanguage, sendMail } from "../worker/mail";

const env = {
  BETTER_AUTH_URL: "https://starter.example",
  EMAIL_FROM: "sender@example.test",
  RESEND_API_KEY: "test",
} as Bindings;
const send = (kind: "verify" | "reset") =>
  sendMail(env, "recipient@example.test", "sample", kind);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  ["verify", "/api/auth/verify-email"],
  ["reset", "/reset-password"],
] as const)(
  "%s mail has a deadline and a fixed destination",
  async (kind, path) => {
    const controller = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(controller.signal);
    const request = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", request);
    await send(kind);
    expect(timeout).toHaveBeenCalledWith(8000);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.signal).toBe(controller.signal);
    expect(JSON.parse(init.body).text).toContain(
      env.BETTER_AUTH_URL + path + "?token=sample",
    );
  },
);

test("aborted delivery fails without leaking the cause or retrying", async () => {
  const controller = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  const request = vi.fn(
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise<Response>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  vi.stubGlobal("fetch", request);
  const pending = send("reset");
  controller.abort(new Error("provider details"));
  await expect(pending).rejects.toThrow(/^Email delivery failed$/);
  expect(request).toHaveBeenCalledTimes(1);
});

test("a provider rejection fails without retrying", async () => {
  const request = vi
    .fn()
    .mockResolvedValue(new Response("provider details", { status: 503 }));
  vi.stubGlobal("fetch", request);
  await expect(send("verify")).rejects.toThrow(/^Email delivery failed$/);
  expect(request).toHaveBeenCalledTimes(1);
});

test.each([
  ["en", "verify", "Verify your email address", 60, "If you did not"],
  ["en", "reset", "Reset your password", 15, "If you did not"],
  [
    "en",
    "leave",
    "Confirm that you want to change your email address",
    60,
    "do not confirm it",
  ],
  ["en", "join", "Confirm your new email address", 60, "ignore this message"],
  ["fi", "verify", "Vahvista sähköpostiosoitteesi", 60, "Jos et pyytänyt"],
  ["fi", "reset", "Vaihda salasanasi", 15, "Jos et pyytänyt"],
  [
    "fi",
    "leave",
    "Vahvista, että haluat vaihtaa sähköpostiosoitteesi",
    60,
    "älä vahvista muutosta",
  ],
  [
    "fi",
    "join",
    "Vahvista uusi sähköpostiosoitteesi",
    60,
    "jättää sen huomiotta",
  ],
] as const)(
  "%s %s mail is fully translated",
  async (language, kind, subject, minutes, warning) => {
    const request = vi.fn().mockResolvedValue(new Response(null));
    vi.stubGlobal("fetch", request);
    await sendMail(env, "recipient@example.test", "sample", kind, language);
    const mail = JSON.parse(request.mock.calls[0][1].body);
    expect(mail.subject).toBe(`${subject} · ${appName}`);
    const [heading, link, time, footer] = mail.text.split("\n\n");
    expect(heading).toBe(subject);
    const url = new URL(link);
    if (kind === "leave" || kind === "join")
      expect(url.pathname).toBe("/confirm-email");
    expect(url.searchParams.get("token")).toBe("sample");
    expect(time).toBe(
      language === "en"
        ? `The link works for ${minutes} minutes.`
        : `Linkki toimii ${minutes} minuuttia.`,
    );
    expect(footer).toContain(warning);
  },
);

test("only an exact supported language is accepted", () => {
  const read = (value?: string) =>
    mailLanguage(
      new Request("https://starter.example", {
        headers: value === undefined ? {} : { "x-language": value },
      }),
    );
  expect(read("fi")).toBe("fi");
  for (const value of [undefined, "", "en", "FI", "fi-FI", "sv", "constructor"])
    expect(read(value)).toBe("en");
  expect(mailLanguage(undefined)).toBe("en");
});
