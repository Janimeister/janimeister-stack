import { chooseLanguage, readPreference } from "./preferences";
import { trainingText } from "./training-text";

const fi = {
  ...trainingText,
  "Skip to content": "Siirry sisältöön",
  "Theme changed but could not be saved.":
    "Teema vaihtui, mutta sitä ei voitu tallentaa.",
  "Could not save language.": "Kielen tallennus epäonnistui.",
  "Administration unavailable. Check your access and sign in again.":
    "Hallinta ei ole käytettävissä. Tarkista käyttöoikeutesi ja kirjaudu uudelleen.",
  "Loading administration…": "Ladataan hallintaa…",
  "Could not refresh. This information may be out of date.":
    "Päivitys epäonnistui. Tiedot voivat olla vanhentuneita.",
  "Loading members…": "Ladataan käyttäjiä…",
  "Could not load members.": "Käyttäjiä ei voitu ladata.",
  Administration: "Hallinta",
  "Active sessions": "Aktiiviset istunnot",
  "Feature flags": "Toimintojen hallinta",
  "New registrations": "Uudet rekisteröitymiset",
  "Preview banner": "Esikatseluilmoitus",
  On: "Käytössä",
  Off: "Pois käytöstä",
  "two-factor authentication turned off":
    "kaksivaiheinen tunnistautuminen poistettu käytöstä",
  "Turn off two-factor": "Poista kaksivaiheisuus",
  "Turn off two-factor authentication for ":
    "Poista kaksivaiheinen tunnistautuminen käytöstä tililtä ",
  "First check who is asking, outside this site. An email alone is not enough. The member is signed out everywhere.":
    "Varmista ensin pyytäjän henkilöllisyys muuta kautta kuin tällä sivustolla. Pelkkä sähköposti ei riitä. Käyttäjä kirjataan ulos kaikkialta.",
  "Sign in again with your second factor and retry within five minutes.":
    "Kirjaudu uudelleen kaksivaiheisesti ja yritä sitten uudelleen viiden minuutin kuluessa.",
  "Update failed. Please refresh.": "Päivitys epäonnistui. Päivitä sivu.",
  "Update saved": "Muutos tallennettu",
  Members: "Käyttäjät",
  Suspended: "Jäädytetyt tilit",
  "Account suspended": "Tili jäädytetty",
  "Email address not confirmed": "Sähköpostiosoitetta ei vahvistettu",
  Administrator: "Ylläpitäjä",
  Reactivate: "Aktivoi uudelleen",
  Suspend: "Jäädytä tili",
  "Reactivate ": "Aktivoidaanko uudelleen tili ",
  "Suspend ": "Jäädytetäänkö tili ",
  Previous: "Edellinen",
  Next: "Seuraava",
  "Admin activity": "Hallintatoimet",
  "Loading activity…": "Ladataan hallintatoimia…",
  "Could not load activity. Try again.":
    "Hallintatoimia ei voitu ladata. Yritä uudelleen.",
  "{count} shown.": "Näkyvissä {count}.",
  "End of history.": "Ei vanhempia tapahtumia.",
  "Show older": "Näytä vanhemmat",
  "Search by name, email or username":
    "Hae nimellä, sähköpostilla tai käyttäjätunnuksella",
  Search: "Hae",
  "Members found:": "Käyttäjiä löytyi:",
  "No members found.": "Käyttäjiä ei löytynyt.",
  "No changes yet.": "Ei vielä muutoksia.",
  Profile: "Profiili",
  Avatar: "Profiilikuva",
  Username: "Käyttäjätunnus",
  "Optional. Use 3–30 letters, numbers or underscores.":
    "Valinnainen. Käytä 3–30 kirjainta (a–z), numeroa tai alaviivaa.",
  "Display name": "Näyttönimi",
  "Email address": "Sähköpostiosoite",
  "Save changes": "Tallenna muutokset",
  "Profile saved": "Profiili tallennettu",
  "That username is taken.": "Käyttäjätunnus on jo käytössä.",
  "Could not save your profile.": "Profiilin tallennus epäonnistui.",
  "This device": "Tämä laite",
  "Other session": "Muu istunto",
  "Unknown browser": "Tuntematon selain",
  "· Signed in": "· Kirjauduttu",
  Expires: "Vanhenee",
  "Sign out other sessions": "Kirjaudu ulos muista istunnoista",
  "Could not sign out other sessions.":
    "Muiden istuntojen sulkeminen epäonnistui.",
  "Other sessions signed out.": "Muut istunnot suljettu.",
  "Sign out session": "Sulje istunto",
  "Session signed out.": "Istunto suljettu.",
  "Could not sign out the session.": "Istunnon sulkeminen epäonnistui.",
  "Preview · Features may change.": "Esikatselu · Toiminnot voivat muuttua.",
  "Member since": "Liittynyt",
  Account: "Tili",
  Sessions: "Istunnot",
  Security: "Tietoturva",
  "Sign out": "Kirjaudu ulos",
  "Sign in again": "Kirjaudu uudelleen",
  "For security, sign in again before this change.":
    "Kirjaudu turvallisuussyistä uudelleen ennen tätä muutosta.",
  "This account is suspended. Contact the administrator of this site.":
    "Tämä tili on jäädytetty. Ota yhteyttä sivuston ylläpitäjään.",
  "Check the code and try again.": "Tarkista koodi ja yritä uudelleen.",
  "Sign out failed. Try again.":
    "Uloskirjautuminen epäonnistui. Yritä uudelleen.",
  "Sign-in failed. Try again with the original provider.":
    "Kirjautuminen epäonnistui. Kokeile alkuperäistä kirjautumistapaa.",
  "This verification link is invalid or has expired. Sign in with your password to get a new one.":
    "Vahvistuslinkki on virheellinen tai vanhentunut. Saat uuden, kun kirjaudut sisään salasanallasi.",
  "Email verified. You can now sign in.":
    "Sähköpostiosoite vahvistettu. Voit nyt kirjautua sisään.",
  "Could not start sign-in. Please try again.":
    "Kirjautumisen aloitus epäonnistui. Yritä uudelleen.",
  "Please enter a display name.": "Kirjoita näyttönimi.",
  "Check your inbox": "Tarkista sähköpostisi",
  "We sent a message to": "Lähetimme viestin osoitteeseen",
  "Open the link in it to confirm your address. Then you can sign in.":
    "Vahvista osoitteesi viestin linkistä. Sen jälkeen voit kirjautua sisään.",
  "Nothing there? Check your spam folder. Signing in with your password sends a new link.":
    "Eikö viestiä näy? Katso myös roskapostikansiosta. Saat uuden linkin, kun kirjaudut sisään salasanallasi.",
  "Check your inbox for a verification link before signing in.":
    "Vahvista sähköpostiosoitteesi saamasi linkin kautta ennen kirjautumista.",
  "Could not create this account. Try another email.":
    "Tilin luominen epäonnistui. Kokeile toista sähköpostiosoitetta.",
  "Check your email and password and try again.":
    "Tarkista sähköpostiosoite ja salasana ja yritä uudelleen.",
  "Kilpisjärvi, Finland": "Kilpisjärvi, Suomi",
  "Loading sign-in…": "Ladataan kirjautumista…",
  "Sign-in unavailable": "Kirjautuminen ei ole käytettävissä",
  "Ask the site owner to configure a sign-in provider.":
    "Pyydä ylläpitäjää määrittämään kirjautumistapa.",
  Retry: "Yritä uudelleen",
  "Registration is closed.": "Rekisteröityminen on suljettu.",
  "Registration is closed": "Rekisteröityminen on suljettu",
  "You can still sign in if you have an account.":
    "Voit silti kirjautua sisään, jos sinulla on jo tili.",
  "No account here uses this sign-in, and registration is closed.":
    "Tähän kirjautumistapaan ei ole liitetty tiliä, ja rekisteröityminen on suljettu.",
  "Choose a provider to sign in.": "Kirjaudu valitsemalla kirjautumistapa.",
  "Create account": "Luo tili",
  "Welcome back": "Tervetuloa takaisin",
  "Sign in": "Kirjaudu sisään",
  "Set up your personal workspace.": "Luo oma työtilasi.",
  "Sign in to your workspace.": "Kirjaudu työtilaasi.",
  "Choose a provider to sign in or create an account.":
    "Kirjaudu tai luo tili valitsemalla kirjautumistapa.",
  "Passkey sign-in was cancelled or failed.":
    "Kirjautuminen pääsyavaimella peruttiin tai epäonnistui.",
  "Sign in with a passkey": "Kirjaudu pääsyavaimella",
  "Continue with GitHub": "Jatka GitHub-tilillä",
  "Continue with Google": "Jatka Google-tilillä",
  "Your name": "Nimesi",
  Password: "Salasana",
  "At least 12 characters": "Vähintään 12 merkkiä",
  "Enter your password": "Syötä salasana",
  "Hide password": "Piilota salasana",
  "Show password": "Näytä salasana",
  "Please wait…": "Odota hetki…",
  "Already have an account?": "Onko sinulla jo tili?",
  "New here?": "Eikö sinulla ole vielä tiliä?",
  "Forgot password?": "Unohditko salasanasi?",
  "Local development only": "Vain paikalliseen kehitykseen",
  "Use light theme": "Käytä vaaleaa teemaa",
  "Use dark theme": "Käytä tummaa teemaa",
  "Use system theme": "Käytä järjestelmän teemaa",
  "Loading account…": "Ladataan tiliä…",
  "Account unavailable": "Tili ei ole käytettävissä",
  "Check your connection or server configuration.":
    "Tarkista yhteytesi tai palvelimen asetukset.",
  "Page not found": "Sivua ei löytynyt",
  "This page could not be shown": "Sivua ei voitu näyttää",
  "The application may have been updated. Reload to try again.":
    "Sovellus on ehkä päivitetty. Yritä uudelleen lataamalla sivu.",
  "Reload page": "Lataa sivu uudelleen",
  "Return home": "Palaa etusivulle",
  "Connected accounts": "Yhdistetyt tilit",
  "Sign-in methods:": "Kirjautumistavat:",
  Email: "Sähköposti",
  Disconnect: "Irrota",
  "At least one of these sign-in methods must stay connected.":
    "Vähintään yhden näistä kirjautumistavoista on pysyttävä yhdistettynä.",
  Connect: "Yhdistä",
  "The account was not connected. Check that it uses the same verified email address as this one and is not connected to another user.":
    "Tiliä ei yhdistetty. Tarkista, että sillä on sama vahvistettu sähköpostiosoite kuin tällä tilillä ja ettei sitä ole yhdistetty toiseen käyttäjään.",
  "Could not update connected accounts. Try again.":
    "Yhdistettyjen tilien päivitys epäonnistui. Yritä uudelleen.",
  "Your data": "Omat tiedot",
  "Download my account data (JSON)": "Lataa tilin tiedot (JSON)",
  "Delete account": "Poista tili",
  "Deletion permanently removes your profile, workouts, linked sign-ins and sessions. Sign in again if more than five minutes have passed.":
    "Poistaminen hävittää profiilin, treenit, tilien yhteydet ja istunnot pysyvästi. Kirjaudu uudelleen, jos kirjautumisesta on yli viisi minuuttia.",
  "Type your email to confirm": "Vahvista kirjoittamalla sähköpostiosoitteesi",
  "Permanently delete my account": "Poista tilini pysyvästi",
  "Could not delete this account. Try again.":
    "Tilin poisto epäonnistui. Yritä uudelleen.",
  "Choose a password": "Valitse salasana",
  "Reset password": "Vaihda salasana",
  "Password changed. Sign in again.": "Salasana vaihdettu. Kirjaudu uudelleen.",
  "If your account has a password, we sent a link to":
    "Jos tililläsi on salasana, lähetimme linkin osoitteeseen",
  "Nothing there? Check the address and your spam folder. If you usually sign in another way, use that instead.":
    "Eikö viestiä näy? Tarkista osoite ja roskapostikansio. Jos kirjaudut yleensä muulla tavalla, käytä sitä.",
  "Try again": "Yritä uudelleen",
  "New password (at least 12 characters)":
    "Uusi salasana (vähintään 12 merkkiä)",
  "Save password": "Tallenna salasana",
  "Send reset link": "Lähetä palautuslinkki",
  "Invalid or expired link.": "Linkki on virheellinen tai vanhentunut.",
  "Request a new link": "Pyydä uusi linkki",
  "Invalid or expired link. Request a new one.":
    "Linkki on virheellinen tai vanhentunut. Pyydä uusi linkki.",
  "Request failed. Please try again later.":
    "Pyyntö epäonnistui. Yritä myöhemmin uudelleen.",
  "Back to sign in": "Takaisin kirjautumiseen",
  "Verify sign-in": "Vahvista kirjautuminen",
  "Recovery code": "Palautuskoodi",
  "Recovery codes": "Palautuskoodit",
  "Create new recovery codes": "Luo uudet palautuskoodit",
  "Create new codes if you have used or lost the old ones. The old ones stop working.":
    "Luo uudet koodit, jos olet käyttänyt tai kadottanut vanhat. Vanhat koodit lakkaavat toimimasta.",
  "Unused codes:": "Käyttämättömiä koodeja:",
  "You have no unused codes left.":
    "Sinulla ei ole enää käyttämättömiä koodeja.",
  "Your old recovery codes no longer work.":
    "Vanhat palautuskoodisi eivät enää toimi.",
  "Authenticator code": "Vahvistuskoodi",
  Verify: "Vahvista",
  "Invalid or expired code. Try again or restart sign-in.":
    "Koodi on virheellinen tai vanhentunut. Yritä uudelleen tai aloita kirjautuminen alusta.",
  "Use authenticator": "Käytä tunnistussovellusta",
  "Use recovery code": "Käytä palautuskoodia",
  Cancel: "Peruuta",
  Added: "Lisätty",
  "Two-factor authentication": "Kaksivaiheinen tunnistautuminen",
  "An authenticator code is required at sign-in.":
    "Kirjautumiseen tarvitaan vahvistuskoodi.",
  "Add a second step to protect your account.":
    "Suojaa tilisi toisella tunnistautumisvaiheella.",
  "Administrators must keep two-factor authentication enabled.":
    "Ylläpitäjien on käytettävä kaksivaiheista tunnistautumista.",
  "Scan with your authenticator app or enter the setup key.":
    "Skannaa koodi tunnistussovelluksella tai syötä asennusavain.",
  "Authenticator setup": "Tunnistussovelluksen käyttöönotto",
  "Open your authenticator app": "Avaa tunnistussovellus",
  "Copy setup key": "Kopioi asennusavain",
  "Copy recovery codes": "Kopioi palautuskoodit",
  Copied: "Kopioitu",
  "Could not copy. Select the text and copy it yourself.":
    "Kopiointi ei onnistunut. Valitse teksti ja kopioi se itse.",
  "Save these single-use recovery codes somewhere safe.":
    "Tallenna kertakäyttöiset palautuskoodit turvalliseen paikkaan.",
  "Current password": "Nykyinen salasana",
  "Change password": "Vaihda salasana",
  "Password changed": "Salasana vaihdettu",
  "Add a password": "Lisää salasana",
  "Password added": "Salasana lisätty",
  "You can also add a password under Security.":
    "Voit myös lisätä salasanan Tietoturva-sivulla.",
  "With a password, you can also sign in with your email address.":
    "Salasanan avulla voit kirjautua myös sähköpostiosoitteellasi.",
  "Could not add a password. Try again.":
    "Salasanan lisääminen ei onnistunut. Yritä uudelleen.",
  "Changing your password signs out your other devices.":
    "Salasanan vaihtaminen kirjaa ulos muut laitteesi.",
  "Could not change your password. Check your current password and try again.":
    "Salasanan vaihto epäonnistui. Tarkista nykyinen salasana ja yritä uudelleen.",
  "Confirm enrollment": "Vahvista käyttöönotto",
  "Disable authenticator": "Poista tunnistussovellus käytöstä",
  "Set up authenticator": "Ota tunnistussovellus käyttöön",
  "Could not save the change. Check your details and try again.":
    "Muutosta ei voitu tallentaa. Tarkista tietosi ja yritä uudelleen.",
  Passkeys: "Pääsyavaimet",
  Passkey: "Pääsyavain",
  "Remove passkey": "Poista pääsyavain",
  "Remove this passkey?": "Poistetaanko tämä pääsyavain?",
  "It will no longer work here. You can also delete it from your device or password manager.":
    "Se ei enää toimi täällä. Voit poistaa sen myös laitteestasi tai salasanojen hallinnasta.",
  "Passkey added": "Pääsyavain lisätty",
  "Passkey removed": "Pääsyavain poistettu",
  "Two-factor authentication turned on":
    "Kaksivaiheinen tunnistautuminen otettu käyttöön",
  "Two-factor authentication turned off":
    "Kaksivaiheinen tunnistautuminen poistettu käytöstä",
  "Add passkey": "Lisää pääsyavain",
  "Could not update passkeys. Check device support and try again.":
    "Pääsyavainten päivitys ei onnistunut. Tarkista laitteen tuki ja yritä uudelleen.",
  "For security, sign in again before making changes if five minutes have passed.":
    "Kirjaudu turvallisuussyistä uudelleen ennen muutoksia, jos kirjautumisesta on yli viisi minuuttia.",
  "Verification failed. Please try again.":
    "Vahvistus epäonnistui. Yritä uudelleen.",
  "Change email address": "Vaihda sähköpostiosoite",
  "New email address": "Uusi sähköpostiosoite",
  "Open the link we sent to your current address. After that, we send another link to the new one.":
    "Avaa nykyiseen osoitteeseesi lähetetty linkki. Sen jälkeen lähetämme toisen linkin uuteen osoitteeseen.",
  "Open the link we sent to the new address to finish the change.":
    "Viimeistele vaihto avaamalla uuteen osoitteeseen lähetetty linkki.",
  "Too many wrong codes. Wait 15 minutes, then try again.":
    "Liian monta väärää koodia. Odota 15 minuuttia ja yritä sitten uudelleen.",
  "This password is known from data leaks. Choose one you don't use anywhere else.":
    "Salasana on mukana tietovuodoissa. Valitse salasana, jota et käytä muualla.",
  "Too many attempts. Wait a minute, then try again.":
    "Liian monta yritystä. Odota minuutti ja yritä sitten uudelleen.",
  "Too many attempts. Try again in an hour.":
    "Liian monta yritystä. Yritä uudelleen tunnin kuluttua.",
  "Could not start the change. Check your details and try again.":
    "Vaihtoa ei voitu aloittaa. Tarkista tietosi ja yritä uudelleen.",
  "Thank you. Now open the link we sent to the new address to finish the change.":
    "Kiitos. Viimeistele vaihto avaamalla uuteen osoitteeseen lähetetty linkki.",
  "Your email address was changed.": "Sähköpostiosoitteesi vaihdettiin.",
  "Continue only if you asked to change the email address of your account.":
    "Jatka vain, jos pyysit tilisi sähköpostiosoitteen vaihtoa.",
  "Confirm the change": "Vahvista vaihto",
  "Sign in to your account first, then open this link again.":
    "Kirjaudu ensin tilillesi ja avaa sitten tämä linkki uudelleen.",
  "Back to account settings": "Takaisin tilin asetuksiin",
  Dismiss: "Sulje",
  Privacy: "Tietosuoja",
  Terms: "Käyttöehdot",
  Theme: "Teema",
  Language: "Kieli",
  System: "Järjestelmä",
  Light: "Vaalea",
  Dark: "Tumma",
  mountains: "vuoret",
  forest: "metsä",
  moon: "kuu",
  sun: "aurinko",
  suspended: "jäädytetty",
  reactivated: "aktivoitu",
  enabled: "käytössä",
  disabled: "pois käytöstä",
  registration: "rekisteröityminen",
  preview: "esikatselu",
  ai: "tekoälyvalmentaja",
} as const;
export const locale = chooseLanguage(
  readPreference("language"),
  navigator.languages,
);
document.documentElement.lang = locale;
export function t(key: keyof typeof fi): string {
  return locale === "fi" ? fi[key] : key;
}
