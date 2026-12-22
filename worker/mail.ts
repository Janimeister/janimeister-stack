import type { Bindings } from "./auth";

const copy = {
  en: {
    verify: "Verify your email address",
    reset: "Reset your password",
    ignore: "If you did not request this, ignore this message.",
  },
  fi: {
    verify: "Vahvista sähköpostiosoitteesi",
    reset: "Vaihda salasanasi",
    ignore: "Jos et pyytänyt tätä viestiä, voit jättää sen huomiotta.",
  },
};

export type Language = keyof typeof copy;

/** Reads the interface language sent by the client. Anything unknown is English. */
export function mailLanguage(request: Request | undefined): Language {
  return request?.headers.get("x-language") === "fi" ? "fi" : "en";
}

// Use fixed destinations so an arbitrary callback can never receive a token.
export async function sendMail(
  env: Bindings,
  email: string,
  token: string,
  kind: "verify" | "reset",
  language: Language = "en",
) {
  const verify = kind === "verify";
  const link = new URL(
    verify ? "/api/auth/verify-email" : "/reset-password",
    env.BETTER_AUTH_URL,
  );
  link.searchParams.set("token", token);
  if (verify) link.searchParams.set("callbackURL", "/login?verified=1");
  const { [kind]: subject, ignore } = copy[language];
  await deliver(
    env,
    email,
    subject,
    subject + "\n\n" + link.href + "\n\n" + ignore,
  );
}

export async function deliver(
  env: Bindings,
  email: string,
  subject: string,
  text: string,
) {
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject,
      text,
    }),
  }).catch(() => null);
  if (!result?.ok) throw new Error("Email delivery failed");
}
