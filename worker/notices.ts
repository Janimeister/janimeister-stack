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
    "email-requested": "A new email address was requested for your account",
    "email-changed": "The email address of your account was changed",
    "mfa-reset": "An administrator turned off your two-factor authentication",
    asked:
      "If you asked for this, sign in and turn it on again under Security. If you did not, change your password and contact the administrator of this site right away.",
    advice:
      "If you did this, you do not need to do anything. If not, sign in, check your security settings and sign out your other sessions. If you cannot sign in, reset your password.",
    lost: "If you did this, you do not need to do anything. This address can no longer be used to recover the account. If you did not do this, contact the administrator of this site right away.",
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
    "email-requested": "Tilillesi pyydettiin uutta sähköpostiosoitetta",
    "email-changed": "Tilisi sähköpostiosoite vaihdettiin",
    "mfa-reset": "Ylläpitäjä poisti kaksivaiheisen tunnistautumisesi käytöstä",
    asked:
      "Jos pyysit tätä, kirjaudu sisään ja ota se uudelleen käyttöön Tietoturva-sivulla. Jos et, vaihda salasanasi ja ota heti yhteyttä sivuston ylläpitäjään.",
    advice:
      "Jos teit tämän itse, sinun ei tarvitse tehdä mitään. Jos et, kirjaudu sisään, tarkista tietoturva-asetuksesi ja kirjaudu ulos muista istunnoista. Jos et pääse kirjautumaan, vaihda salasanasi kirjautumissivulta.",
    lost: "Jos teit tämän itse, sinun ei tarvitse tehdä mitään. Tällä osoitteella ei voi enää palauttaa tiliä. Jos et tehnyt tätä, ota heti yhteyttä sivuston ylläpitäjään.",
  },
};
export type Notice = Exclude<
  keyof (typeof copy)["en"],
  "advice" | "lost" | "asked"
>;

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

/** Use "both" when the reader's language is unknown. Never throws, because the change it reports has already been made. */
export async function sendNotice(
  env: Bindings,
  user: { email: string; emailVerified: boolean },
  notice: Notice,
  language: Language | "both",
) {
  if (!env.EMAIL_FROM || !env.RESEND_API_KEY || !user.emailVerified) return;
  const texts = (
    language === "both" ? (["en", "fi"] as const) : [language]
  ).map((key) => {
    const { [notice]: subject, advice, lost, asked } = copy[key];
    // The old address cannot reset the password after the change.
    const body =
      notice === "email-changed"
        ? lost
        : notice === "mfa-reset"
          ? asked
          : advice;
    return { subject, text: subject + "\n\n" + body };
  });
  try {
    await deliver(
      env,
      user.email,
      texts.map((t) => t.subject).join(" / "),
      texts.map((t) => t.text).join("\n\n"),
    );
  } catch {
    console.error({ event: "mail.notice_failed" });
  }
}
