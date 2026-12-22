import type { Bindings } from "./auth";
import { deliver, type Language } from "./mail";

const copy = {
  en: {
    password: "Your password was changed",
    "authenticator-on": "Two-factor authentication was turned on",
    "authenticator-off": "Two-factor authentication was turned off",
    "recovery-codes": "Your recovery codes were replaced",
    "passkey-added": "A passkey was added to your account",
    "passkey-removed": "A passkey was removed from your account",
    linked: "A sign-in method was linked to your account",
    unlinked: "A sign-in method was removed from your account",
    advice:
      "If you did this, you do not need to do anything. If not, sign in, check your security settings and sign out your other sessions. If you cannot sign in, reset your password.",
  },
  fi: {
    password: "Salasanasi vaihdettiin",
    "authenticator-on": "Kaksivaiheinen tunnistautuminen otettiin käyttöön",
    "authenticator-off": "Kaksivaiheinen tunnistautuminen poistettiin käytöstä",
    "recovery-codes": "Palautuskoodisi uusittiin",
    "passkey-added": "Tilillesi lisättiin pääsyavain",
    "passkey-removed": "Tililtäsi poistettiin pääsyavain",
    linked: "Tiliisi liitettiin kirjautumistapa",
    unlinked: "Tililtäsi poistettiin kirjautumistapa",
    advice:
      "Jos teit tämän itse, sinun ei tarvitse tehdä mitään. Jos et, kirjaudu sisään, tarkista tietoturva-asetuksesi ja kirjaudu ulos muista istunnoista. Jos et pääse kirjautumaan, vaihda salasanasi kirjautumissivulta.",
  },
};
export type Notice = Exclude<keyof (typeof copy)["en"], "advice">;

/**
 * The notice for a successful auth request. `enrolled` is whether the user had
 * two-factor authentication before it. Password resets and linked accounts have
 * no session to rely on, so worker/auth.ts reports those.
 */
export function noticeFor(path: string, enrolled: boolean): Notice | null {
  switch (path) {
    case "POST /api/auth/change-password":
      return "password";
    case "POST /api/auth/two-factor/verify-totp":
      return enrolled ? null : "authenticator-on";
    case "POST /api/auth/two-factor/generate-backup-codes":
      return "recovery-codes";
    case "POST /api/auth/two-factor/disable":
      return enrolled ? "authenticator-off" : null;
    case "POST /api/auth/passkey/verify-registration":
      return "passkey-added";
    case "POST /api/auth/passkey/delete-passkey":
      return "passkey-removed";
    case "POST /api/auth/unlink-account":
      return "unlinked";
    default:
      return null;
  }
}

/** Never throws, because the change it reports has already been made. */
export async function sendNotice(
  env: Bindings,
  user: { email: string; emailVerified: boolean },
  notice: Notice,
  language: Language,
) {
  if (!env.EMAIL_FROM || !env.RESEND_API_KEY || !user.emailVerified) return;
  const { [notice]: subject, advice } = copy[language];
  try {
    await deliver(env, user.email, subject, subject + "\n\n" + advice);
  } catch {
    console.error({ event: "mail.notice_failed" });
  }
}
