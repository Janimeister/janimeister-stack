import { Button } from "./button";
import { useChallenge } from "./turnstile";
import { t } from "./i18n";
import { useState, type SubmitEventHandler } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, MapPin, Terminal } from "lucide-react";
import { auth, failureText, providersQuery, RequestError } from "./api";
import { PasswordField } from "./password-field";
import { returnPage } from "./return";

const suspended = "ACCOUNT_SUSPENDED";
const closed = "REGISTRATION_CLOSED";
const suspendedText = () =>
  t("This account is suspended. Contact the administrator of this site.");

export function Login({ register }: { register: boolean }) {
  const providers = useQuery(providersQuery);
  // A verification link always leads here with "verified", and adds "error" if it failed.
  const query = new URLSearchParams(location.search);
  const failed = query.has("error");
  const verification = query.has("verified");
  const [error, setError] = useState(
    !failed
      ? ""
      : verification
        ? t(
            "This verification link is invalid or has expired. Sign in with your password to get a new one.",
          )
        : // The code is added after the "oauth" that sign-in started with.
          query.getAll("error").includes(suspended)
          ? suspendedText()
          : query.getAll("error").includes(closed)
            ? t(
                "No account here uses this sign-in, and registration is closed.",
              )
            : t("Sign-in failed. Try again with the original provider."),
  );
  const [notice, setNotice] = useState(
    verification && !failed ? t("Email verified. You can now sign in.") : "",
  );
  const [busy, setBusy] = useState(false);
  // The address that a new member still has to confirm.
  const [sent, setSent] = useState("");
  const options = providers.data;
  const challenge = useChallenge(
    sent ? undefined : options?.turnstile,
    register ? "signup" : "signin",
  );
  function beginAttempt() {
    setError("");
    setNotice("");
    setBusy(true);
  }
  async function social(provider: "google" | "github") {
    beginAttempt();
    try {
      const result = await auth.signIn.social({
        provider,
        callbackURL: returnPage(),
        errorCallbackURL: "/login?error=oauth",
      });
      if (result.error) throw new RequestError(result.error);
    } catch (error) {
      setError(
        failureText(error, t("Could not start sign-in. Please try again.")),
      );
      setBusy(false);
    }
  }
  const submit: SubmitEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    if (challenge.pending) return;
    const form = new FormData(event.currentTarget);
    const credentials = {
      email: String(form.get("email")),
      password: String(form.get("password")),
    };
    const name = String(form.get("name")).trim();
    if (register && !name) {
      setError(t("Please enter a display name."));
      return;
    }
    beginAttempt();
    try {
      const result = register
        ? await auth.signUp.email({ ...credentials, name }, challenge.request)
        : await auth.signIn.email(credentials, challenge.request);
      if (result.error?.code === closed) {
        setError(t("Registration is closed."));
        setBusy(false);
        return;
      }
      if (result.error?.code === suspended) {
        setError(suspendedText());
        setBusy(false);
        return;
      }
      if (result.error?.code === "CHALLENGE_FAILED") {
        setError(t("Verification failed. Please try again."));
        setBusy(false);
        return;
      }
      if (register && options?.email && !result.error) {
        setSent(credentials.email);
        return;
      }
      if (result.error?.code === "EMAIL_NOT_VERIFIED") {
        setNotice(
          t("Check your inbox for a verification link before signing in."),
        );
        setError("");
        setBusy(false);
        return;
      }
      if (result.error) throw new RequestError(result.error);
      if (
        result.data &&
        "twoFactorRedirect" in result.data &&
        result.data.twoFactorRedirect
      ) {
        location.replace("/challenge");
        return;
      }
      location.replace(returnPage());
    } catch (error) {
      setError(
        failureText(
          error,
          register
            ? t("Could not create this account. Try another email.")
            : t("Check your email and password and try again."),
        ),
      );
      setBusy(false);
    } finally {
      if (options?.turnstile) challenge.reset();
    }
  };
  return (
    <main className="entrance">
      <div className="landscape" aria-hidden="true">
        <div className="caption">
          <MapPin size={16} />
          {t("Kilpisjärvi, Finland")}
        </div>
      </div>
      <section className="login">
        {providers.isPending ? (
          <p role="status">{t("Loading sign-in…")}</p>
        ) : !options ||
          !(
            options.github ||
            options.google ||
            options.email ||
            options.local
          ) ? (
          <>
            <h1>{t("Sign-in unavailable")}</h1>
            {providers.isError ? (
              <p role="alert">{t("Request failed. Please try again later.")}</p>
            ) : (
              <p>{t("Ask the site owner to configure a sign-in provider.")}</p>
            )}
            <button className="primary" onClick={() => providers.refetch()}>
              {t("Retry")}
            </button>
          </>
        ) : sent ? (
          <>
            <h1>{t("Check your inbox")}</h1>
            <div role="status" className="grid gap-4">
              <p>
                {t("We sent a message to")}{" "}
                <strong className="wrap-anywhere">{sent}</strong>
              </p>
              <p>
                {t(
                  "Open the link in it to confirm your address. Then you can sign in.",
                )}
              </p>
              <p>
                {t(
                  "Nothing there? Check your spam folder. Signing in with your password sends a new link.",
                )}
              </p>
            </div>
            <p className="mt-6">
              <Link to="/login">{t("Sign in")}</Link>
            </p>
          </>
        ) : register && options.registrationClosed ? (
          <>
            <h1>{t("Registration is closed")}</h1>
            <p>{t("You can still sign in if you have an account.")}</p>
            <p className="mt-6">
              <Link to="/login">{t("Sign in")}</Link>
            </p>
          </>
        ) : (
          <>
            <h1>
              {register
                ? t("Create account")
                : options.local || options.email
                  ? t("Welcome back")
                  : t("Sign in")}
            </h1>
            <p>
              {register
                ? t("Set up your personal workspace.")
                : options.local || options.email
                  ? t("Sign in to your workspace.")
                  : options.registrationClosed
                    ? t("Choose a provider to sign in.")
                    : t("Choose a provider to sign in or create an account.")}
            </p>
            {!register && typeof PublicKeyCredential !== "undefined" && (
              <Button
                className="secondary mt-5 w-full"
                disabled={busy}
                onClick={async () => {
                  beginAttempt();
                  try {
                    const { error } = await auth.signIn.passkey();
                    if (error)
                      throw new Error("code" in error ? error.code : "");
                    location.replace(returnPage());
                  } catch (error) {
                    setError(
                      error instanceof Error && error.message === suspended
                        ? suspendedText()
                        : t("Passkey sign-in was cancelled or failed."),
                    );
                    setBusy(false);
                  }
                }}
              >
                {t("Sign in with a passkey")}
              </Button>
            )}
            {(options.github || options.google) && (
              <div className="grid gap-3 mt-7">
                {options.github && (
                  <Button
                    className="primary"
                    disabled={busy}
                    onClick={() => social("github")}
                  >
                    {t("Continue with GitHub")}
                  </Button>
                )}
                {options.google && (
                  <Button
                    className="secondary"
                    disabled={busy}
                    onClick={() => social("google")}
                  >
                    {t("Continue with Google")}
                  </Button>
                )}
              </div>
            )}
            {(options.local || options.email) && (
              <>
                <form onSubmit={submit} className="grid gap-5 mt-7">
                  {register && (
                    <label>
                      {t("Display name")}
                      <input
                        name="name"
                        required
                        maxLength={64}
                        autoComplete="name"
                        placeholder={t("Your name")}
                      />
                    </label>
                  )}
                  <label>
                    {t("Email address")}
                    <input
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                    />
                  </label>
                  <PasswordField
                    label={t("Password")}
                    name="password"
                    autoComplete={
                      register ? "new-password" : "current-password"
                    }
                    placeholder={
                      register
                        ? t("At least 12 characters")
                        : t("Enter your password")
                    }
                  />
                  {challenge.widget}
                  <Button
                    disabled={busy || challenge.pending}
                    className="primary mt-1"
                  >
                    {busy
                      ? t("Please wait…")
                      : register
                        ? t("Create account")
                        : t("Sign in")}{" "}
                    <ArrowRight />
                  </Button>
                </form>
                {!options.registrationClosed && (
                  <p className="text-center text-sm mt-6">
                    {register ? t("Already have an account?") : t("New here?")}{" "}
                    <Link to={register ? "/login" : "/register"}>
                      {register ? t("Sign in") : t("Create account")}
                    </Link>
                  </p>
                )}
                {options.email && !register && (
                  <p className="text-center text-sm mt-4">
                    <Link to="/forgot-password">{t("Forgot password?")}</Link>
                  </p>
                )}
                {options.local && !options.email && (
                  <small className="local">
                    <Terminal size={15} />
                    {t("Local development only")}
                  </small>
                )}
              </>
            )}
            {!register && options.registrationClosed && (
              <p className="text-center text-sm mt-4">
                {t("Registration is closed.")}
              </p>
            )}
            {!error && notice && (
              <p role="status" className="mt-4">
                {notice}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </section>
    </main>
  );
}
