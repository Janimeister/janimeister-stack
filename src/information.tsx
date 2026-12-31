import { Link } from "@tanstack/react-router";
import { unconfirmedDays } from "../shared/app";
import { locale, t } from "./i18n";

// Replace these starter notices with the application's reviewed policies before launch.
const copy = {
  en: {
    notice:
      "Template draft. The site owner must complete this page before launch.",
    privacy: [
      "This application stores a profile, sign-in methods and sessions to manage your account.",
      "When you sign in with GitHub or Google, we store your account ID with that provider and when you added that sign-in method.",
      "When you choose a password, we check it against known data leaks. The service that we ask gets only the first characters of a code calculated from the password.",
      "We store the workouts you log: dates, durations, exercises, sets, how they felt and your notes. We also store the workout templates you save. The app uses your workouts to suggest the next ones and show your progress.",
      "An unfinished workout stays in this browser until you save or discard it, or sign out. If you turn on offline logging, workouts saved without a connection stay in this browser until they sync, even if you sign out. Your muscle group choices are also kept only in this browser.",
      "If the AI coach is on and you ask for a review, your last 20 workouts are sent to Anthropic, without your notes, name or email address. This includes suggestions, insights, workout frequency and streaks based on up to two years of training. We keep only the latest review and record request times to enforce the daily limit. Nothing is sent unless you ask.",
      "A session includes your IP address and browser details. Administrators can see account details and suspend access. Administrator actions are logged.",
      `If you register with an email address and do not confirm it within ${unconfirmedDays} days, the next daily cleanup deletes the account. Suspended accounts and accounts connected to GitHub or Google are kept.`,
      "Open Account to download your data or delete your profile. Administrative records can remain after deletion.",
      "Site owner checklist — add contact details, data uses, legal bases, service providers, transfer arrangements, retention periods and instructions for privacy requests.",
    ],
    terms: [
      "Keep your sign-in details and recovery codes private. Use only accounts you control. Do not disrupt the service or attempt to access another person's data.",
      "You can close your account from Account. Administrators can suspend access.",
      "Site owner checklist — describe the service, operator, eligibility, fees, support, cancellation, content rules and dispute process.",
    ],
  },
  fi: {
    notice:
      "Mallipohja. Ylläpitäjän tulee täydentää tämä sivu ennen julkaisua.",
    privacy: [
      "Sovellus tallentaa profiilin, kirjautumistavat ja istunnot tilisi hallintaa varten.",
      "Kun kirjaudut GitHubin tai Googlen kautta, tallennamme kyseisen palvelun tilitunnisteen ja ajankohdan, jolloin lisäsit kirjautumistavan.",
      "Kun valitset salasanan, tarkistamme, onko se mukana tunnetuissa tietovuodoissa. Tarkistuspalvelu saa vain alkuosan salasanasta lasketusta tunnisteesta.",
      "Tallennamme kirjaamasi treenit: päivät, kestot, liikkeet, sarjat, miltä treeni tuntui ja muistiinpanosi. Tallennamme myös luomasi treenipohjat. Sovellus käyttää treenejäsi ehdotuksiin ja kehityksesi näyttämiseen.",
      "Keskeneräinen treeni säilyy tässä selaimessa, kunnes tallennat tai hylkäät sen tai kirjaudut ulos. Jos sallit käytön ilman verkkoyhteyttä, ilman yhteyttä tallennetut treenit säilyvät tässä selaimessa synkronointiin asti, vaikka kirjautuisit ulos. Myös lihasryhmävalintasi säilyvät vain tässä selaimessa.",
      "Jos tekoälyvalmentaja on käytössä ja pyydät arvion, viimeiset 20 treeniäsi lähetetään Anthropicille ilman muistiinpanojasi, nimeäsi ja sähköpostiosoitettasi. Mukana ovat myös enintään kahden vuoden treenihistoriaan perustuvat ehdotukset, havainnot, treenitiheys ja peräkkäisten treeniviikkojen määrä. Säilytämme vain uusimman arvion ja tallennamme pyyntöjen ajankohdat päiväkohtaista rajoitusta varten. Mitään ei lähetetä ilman pyyntöäsi.",
      "Istunnosta tallennetaan IP-osoite ja selaimen tiedot. Ylläpitäjät näkevät tilitiedot ja voivat jäädyttää tilin. Hallintatoimet kirjataan lokiin.",
      `Jos rekisteröidyt sähköpostiosoitteella etkä vahvista sitä ${unconfirmedDays} päivän kuluessa, seuraava päivittäinen siivous poistaa tilin. Jäädytetyt sekä GitHubiin tai Googleen liitetyt tilit säilytetään.`,
      "Voit ladata tietosi tai poistaa profiilisi Tili-sivulla. Hallintalokin tietoja voi säilyä poistamisen jälkeen.",
      "Ylläpitäjän muistilista — lisää yhteystiedot, käsittelytarkoitukset ja -perusteet, palveluntarjoajat, tietojen siirrot, säilytysajat ja ohjeet tietosuojapyyntöihin.",
    ],
    terms: [
      "Pidä kirjautumistietosi ja palautuskoodisi salassa. Käytä vain omia tilejäsi. Älä häiritse palvelua tai yritä päästä muiden käyttäjien tietoihin.",
      "Voit sulkea tilisi Tili-sivulta. Ylläpitäjä voi jäädyttää tilin.",
      "Ylläpitäjän muistilista — kuvaa palvelu, ylläpitäjä, käytön edellytykset, maksut, tuki, irtisanominen, sisältösäännöt ja riitojen ratkaisu.",
    ],
  },
};
export function Information({ page }: { page: "privacy" | "terms" }) {
  return (
    <main className="dashboard grid gap-5 max-w-2xl">
      <h1>{page === "terms" ? t("Terms") : t("Privacy")}</h1>
      <strong>{copy[locale].notice}</strong>
      {copy[locale][page].map((line) => (
        <p key={line}>{line}</p>
      ))}
      <Link to="/">{t("Return home")}</Link>
    </main>
  );
}
