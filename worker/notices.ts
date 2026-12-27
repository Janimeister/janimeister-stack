import type { Bindings } from "./auth";
import { deliver, mailEnabled, type Language } from "./mail";

const copy = {
  en: {
    password: "Your password was changed",
    "password-added": "A password was added to your account",
    "authenticator-on": "Two-factor authentication was turned on",
    "authenticator-off": "Two-factor authentication was turned off",
    "recovery-codes": "Your recovery codes were replaced",
    "passkey-added": "A passkey was added to your account",
    "passkey-removed": "A passkey was removed from your account",
    linked: "A sign-in method was linked to your account",
    unlinked: "A sign-in method was removed from your account",
    "email-requested": "A new email address was requested for your account",
    "email-changed": "The email address of your account was changed",
    deleted: "Your account was deleted",
    registered: "You already have an account",
    known:
      "Someone tried to create an account with this address, but it already has one. If it was you, sign in the same way as before. If you have forgotten your password, you can reset it on the sign-in page. If it was not you, ignore this message.",
    "mfa-reset": "An administrator turned off your two-factor authentication",
    asked:
      "If you asked for this, sign in and turn it on again under Security. If you did not, change your password and contact the administrator of this site right away.",
    "recovery-used": "A recovery code was used to sign in to your account",
    recovered:
      "If this was you, you do not need to do anything. If not, sign in, create new recovery codes, sign out your other sessions and change your password if you have one.",
    remaining: "Unused codes:",
    locked: "Too many wrong codes were entered for your account",
    guessed:
      "Someone completed the first step of signing in to your account and then entered ten wrong codes in a row. No code works for 15 minutes. If this was you, wait and try again. If not, review your sign-in methods and change your password if you have one.",
    advice:
      "If you did this, you do not need to do anything. If not, sign in, check your security settings and sign out your other sessions. If you cannot sign in, reset your password.",
    gone: "If you did this, you do not need to do anything. The account cannot be restored on the site. If you did not do this, contact the administrator of this site right away.",
    lost: "If you did this, you do not need to do anything. This address can no longer be used to recover the account. If you did not do this, contact the administrator of this site right away.",
  },
  fi: {
    password: "Salasanasi vaihdettiin",
    "password-added": "Tilillesi lisättiin salasana",
    "authenticator-on": "Kaksivaiheinen tunnistautuminen otettiin käyttöön",
    "authenticator-off": "Kaksivaiheinen tunnistautuminen poistettiin käytöstä",
    "recovery-codes": "Palautuskoodisi uusittiin",
    "passkey-added": "Tilillesi lisättiin pääsyavain",
    "passkey-removed": "Tililtäsi poistettiin pääsyavain",
    linked: "Tiliisi liitettiin kirjautumistapa",
    unlinked: "Tililtäsi poistettiin kirjautumistapa",
    "email-requested": "Tilillesi pyydettiin uutta sähköpostiosoitetta",
    "email-changed": "Tilisi sähköpostiosoite vaihdettiin",
    deleted: "Tilisi poistettiin",
    registered: "Sinulla on jo tili",
    known:
      "Tällä osoitteella yritettiin luoda tiliä, mutta sillä on jo tili. Jos se olit sinä, kirjaudu sisään samalla tavalla kuin ennenkin. Jos olet unohtanut salasanasi, voit vaihtaa sen kirjautumissivulta. Jos se et ollut sinä, voit jättää viestin huomiotta.",
    "mfa-reset": "Ylläpitäjä poisti kaksivaiheisen tunnistautumisesi käytöstä",
    asked:
      "Jos pyysit tätä, kirjaudu sisään ja ota se uudelleen käyttöön Tietoturva-sivulla. Jos et, vaihda salasanasi ja ota heti yhteyttä sivuston ylläpitäjään.",
    "recovery-used": "Tilillesi kirjauduttiin palautuskoodilla",
    recovered:
      "Jos kirjauduit itse, sinun ei tarvitse tehdä mitään. Jos et, kirjaudu sisään, luo uudet palautuskoodit, kirjaudu ulos muista istunnoista ja vaihda salasanasi, jos sinulla on sellainen.",
    remaining: "Käyttämättömiä koodeja:",
    locked: "Tilillesi syötettiin liian monta väärää koodia",
    guessed:
      "Joku läpäisi tilisi kirjautumisen ensimmäisen vaiheen ja syötti sitten kymmenen väärää koodia peräkkäin. Mikään koodi ei toimi 15 minuuttiin. Jos se olit sinä, odota ja yritä sitten uudelleen. Jos se et ollut sinä, tarkista kirjautumistapasi ja vaihda salasanasi, jos sinulla on sellainen.",
    advice:
      "Jos teit tämän itse, sinun ei tarvitse tehdä mitään. Jos et, kirjaudu sisään, tarkista tietoturva-asetuksesi ja kirjaudu ulos muista istunnoista. Jos et pääse kirjautumaan, vaihda salasanasi kirjautumissivulta.",
    gone: "Jos teit tämän itse, sinun ei tarvitse tehdä mitään. Tiliä ei voi palauttaa sivustolla. Jos et tehnyt tätä, ota heti yhteyttä sivuston ylläpitäjään.",
    lost: "Jos teit tämän itse, sinun ei tarvitse tehdä mitään. Tällä osoitteella ei voi enää palauttaa tiliä. Jos et tehnyt tätä, ota heti yhteyttä sivuston ylläpitäjään.",
  },
};
export type Notice = Exclude<
  keyof (typeof copy)["en"],
  | "advice"
  | "lost"
  | "asked"
  | "gone"
  | "known"
  | "guessed"
  | "recovered"
  | "remaining"
>;

// Notices that need something other than the usual advice.
const bodies: {
  [key in Notice]?:
    "lost" | "asked" | "gone" | "known" | "guessed" | "recovered";
} = {
  // The old address cannot reset the password after the change.
  "email-changed": "lost",
  "mfa-reset": "asked",
  deleted: "gone",
  registered: "known",
  locked: "guessed",
  "recovery-used": "recovered",
};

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
  remaining?: number,
) {
  if (!mailEnabled(env) || !user.emailVerified) return;
  const texts = (
    language === "both" ? (["en", "fi"] as const) : [language]
  ).map((key) => {
    const subject = copy[key][notice];
    const body = copy[key][bodies[notice] ?? "advice"];
    const count =
      notice === "recovery-used" && remaining !== undefined
        ? copy[key].remaining + " " + remaining + "\n\n"
        : "";
    return { subject, text: subject + "\n\n" + count + body };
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
