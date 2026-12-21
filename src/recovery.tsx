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
        <h1>{reset ? "Choose a password" : "Reset password"}</h1>
        {done ? (
          <p role="status">
            {reset
              ? "Password changed. Sign in again."
              : "If you have a verified password account, check your inbox."}
          </p>
        ) : (
          <form onSubmit={submit} className="grid gap-5 mt-7">
            <label>
              {reset
                ? "New password (at least 12 characters)"
                : "Email address"}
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
              {reset ? "Save password" : "Send reset link"}
            </button>
          </form>
        )}
        {failed && (
          <p role="alert">
            {reset
              ? "Invalid or expired link. Request a new one."
              : "Request failed. Please try again later."}
          </p>
        )}
        <p className="mt-6">
          <Link to="/login">Back to sign in</Link>
        </p>
      </section>
    </main>
  );
}
