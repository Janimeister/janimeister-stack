import { appName } from "../shared/app";
import type { Bindings } from "./auth";

const copy = {
  en: {
    verify: "Verify your email address",
    reset: "Reset your password",
    leave: "Confirm that you want to change your email address",
    join: "Confirm your new email address",
    minutes: (n: number) => `The link works for ${n} minutes.`,
    ignore: "If you did not request this, ignore this message.",
    refuse:
      "If you did not request this, do not confirm it. Sign in, check your security settings and sign out your other sessions.",
  },
  fi: {
    verify: "Vahvista sähköpostiosoitteesi",
    reset: "Vaihda salasanasi",
    leave: "Vahvista, että haluat vaihtaa sähköpostiosoitteesi",
    join: "Vahvista uusi sähköpostiosoitteesi",
    minutes: (n: number) => `Linkki toimii ${n} minuuttia.`,
    ignore: "Jos et pyytänyt tätä viestiä, voit jättää sen huomiotta.",
    refuse:
      "Jos et pyytänyt tätä, älä vahvista muutosta. Kirjaudu sisään, tarkista tietoturva-asetuksesi ja kirjaudu ulos muista istunnoista.",
  },
};

export type Language = keyof typeof copy;

/** Reads the interface language sent by the client. Anything unknown is English. */
export function mailLanguage(request: Request | undefined): Language {
  return request?.headers.get("x-language") === "fi" ? "fi" : "en";
}

// Use fixed destinations so an arbitrary callback can never receive a token.
const paths = {
  verify: "/api/auth/verify-email",
  reset: "/reset-password",
  leave: "/confirm-email",
  join: "/confirm-email",
};

/** With mail, password members have to confirm their address before signing in. */
export const mailEnabled = (
  env: Pick<Bindings, "EMAIL_FROM" | "RESEND_API_KEY">,
) => Boolean(env.EMAIL_FROM && env.RESEND_API_KEY);

/** How many minutes each link works. The message says so. */
export const linkMinutes = { verify: 60, reset: 15, leave: 60, join: 60 };

export async function sendMail(
  env: Bindings,
  email: string,
  token: string,
  kind: keyof typeof paths,
  language: Language = "en",
) {
  const link = new URL(paths[kind], env.BETTER_AUTH_URL);
  link.searchParams.set("token", token);
  if (kind === "verify")
    link.searchParams.set("callbackURL", "/login?verified=1");
  const { [kind]: subject, minutes, ignore, refuse } = copy[language];
  await deliver(
    env,
    email,
    subject,
    subject +
      "\n\n" +
      link.href +
      "\n\n" +
      minutes(linkMinutes[kind]) +
      "\n\n" +
      (kind === "leave" ? refuse : ignore),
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
      subject: `${subject} · ${appName}`,
      text,
    }),
  }).catch(() => null);
  if (!result?.ok) throw new Error("Email delivery failed");
}
