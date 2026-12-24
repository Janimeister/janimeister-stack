import { Button } from "./button";
import { t } from "./i18n";
import { useState, type SubmitEventHandler } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PasswordField } from "./password-field";
import { useChallenge } from "./turnstile";
import { auth, failureText, providersQuery, RequestError } from "./api";

export function Recovery({ reset }: { reset: boolean }) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const providers = useQuery({ ...providersQuery, enabled: !reset });
  const challenge = useChallenge(
    reset || done ? undefined : providers.data?.turnstile,
    "recovery",
  );
  const pending =
    !reset && (providers.isPending || providers.isError || challenge.pending);
  const token = new URLSearchParams(location.search).get("token");
  const expired = t("Invalid or expired link.");
  // Some apps cut long links short, so the token can be missing.
  const [failed, setFailed] = useState(reset && !token ? expired : "");
  const submit: SubmitEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    if (pending) return;
    const value = String(new FormData(event.currentTarget).get("value"));
    setBusy(true);
    setFailed("");
    try {
      const result = reset
        ? await auth.resetPassword({ token: token ?? "", newPassword: value })
        : await auth.requestPasswordReset({ email: value }, challenge.request);
      if (result.error) throw new RequestError(result.error);
      setDone(true);
    } catch (error) {
      setFailed(
        failureText(
          error,
          reset ? expired : t("Request failed. Please try again later."),
        ),
      );
      if (!reset) challenge.reset();
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="entrance">
      <div className="landscape" aria-hidden="true" />
      <section className="login">
        <h1>{reset ? t("Choose a password") : t("Reset password")}</h1>
        {done ? (
          <p role="status">
            {reset
              ? t("Password changed. Sign in again.")
              : t("If your account has a password, check your inbox.")}
          </p>
        ) : reset && !token ? null : (
          <form onSubmit={submit} className="grid gap-5 mt-7">
            {reset ? (
              <PasswordField
                label={t("New password (at least 12 characters)")}
                name="value"
                autoComplete="new-password"
              />
            ) : (
              <label>
                {t("Email address")}
                <input
                  required
                  name="value"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                />
              </label>
            )}
            {challenge.widget}
            {!reset && providers.isError && (
              <p role="alert">
                {t("Request failed. Please try again later.")}{" "}
                <button type="button" onClick={() => providers.refetch()}>
                  {t("Retry")}
                </button>
              </p>
            )}
            <Button disabled={busy || pending} className="primary">
              {reset ? t("Save password") : t("Send reset link")}
            </Button>
          </form>
        )}
        {failed && (
          <p role="alert">
            {failed}
            {failed === expired && (
              <>
                {" "}
                <Link to="/forgot-password">{t("Request a new link")}</Link>
              </>
            )}
          </p>
        )}
        <p className="mt-6">
          <Link to="/login">{t("Back to sign in")}</Link>
        </p>
      </section>
    </main>
  );
}
