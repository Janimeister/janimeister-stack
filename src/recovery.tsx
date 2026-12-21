import { t } from "./i18n";
import { useState, type SubmitEventHandler } from "react";
import { Link } from "@tanstack/react-router";
import { auth } from "./api";

export function Recovery({ reset }: { reset: boolean }) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const token = new URLSearchParams(location.search).get("token");
  const submit: SubmitEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("value"));
    setBusy(true);
    setFailed(false);
    try {
      const result = reset
        ? await auth.resetPassword({ token: token ?? "", newPassword: value })
        : await auth.requestPasswordReset({ email: value });
      if (result.error) throw new Error();
      setDone(true);
    } catch {
      setFailed(true);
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
              : t("If you have a verified password account, check your inbox.")}
          </p>
        ) : (
          <form onSubmit={submit} className="grid gap-5 mt-7">
            <label>
              {reset
                ? t("New password (at least 12 characters)")
                : t("Email address")}
              <input
                required
                name="value"
                type={reset ? "password" : "email"}
                autoComplete={reset ? "new-password" : "email"}
                minLength={reset ? 12 : undefined}
                maxLength={reset ? 128 : 254}
              />
            </label>
            <button disabled={busy} className="primary">
              {reset ? t("Save password") : t("Send reset link")}
            </button>
          </form>
        )}
        {failed && (
          <p role="alert">
            {reset
              ? t("Invalid or expired link. Request a new one.")
              : t("Request failed. Please try again later.")}
          </p>
        )}
        <p className="mt-6">
          <Link to="/login">{t("Back to sign in")}</Link>
        </p>
      </section>
    </main>
  );
}
