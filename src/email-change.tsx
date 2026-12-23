import { t, locale } from "./i18n";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { SignInAgain } from "./sign-in-again";
import type { Account, EmailChangeResult } from "../shared/contracts";

class RequestError extends Error {
  constructor(readonly status: number) {
    super();
  }
}

async function send(path: string, data: unknown): Promise<EmailChangeResult> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Language": locale },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new RequestError(response.status);
  return response.json();
}

export function EmailChange({ account }: { account: Account }) {
  const password = account.providers.includes("credential");
  const change = useMutation({
    mutationFn: (form: FormData) =>
      send("/api/me/email", {
        email: String(form.get("email")),
        ...(password && { password: String(form.get("password")) }),
      }),
  });
  return (
    <>
      <h2>{t("Email address")}</h2>
      {change.data ? (
        <p role="status">
          {change.data.next === "old"
            ? t(
                "Open the link we sent to your current address. After that, we send another link to the new one.",
              )
            : t(
                "Open the link we sent to the new address to finish the change.",
              )}
        </p>
      ) : (
        <form
          className="grid gap-4"
          aria-label={t("Change email address")}
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate(new FormData(event.currentTarget));
          }}
        >
          <p className="break-words">{account.email}</p>
          <label>
            {t("New email address")}
            <input
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
            />
          </label>
          {password && (
            <label>
              {t("Current password")}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                maxLength={128}
                required
              />
            </label>
          )}
          <button className="secondary" disabled={change.isPending}>
            {t("Change email address")}
          </button>
          {change.isError &&
            (change.error instanceof RequestError &&
            change.error.status === 429 ? (
              <p role="alert">
                {t("Too many attempts. Try again in an hour.")}
              </p>
            ) : (
              <SignInAgain>
                {t(
                  "Could not start the change. Check your details, or sign in again if more than five minutes have passed.",
                )}
              </SignInAgain>
            ))}
        </form>
      )}
    </>
  );
}

// Opening the link changes nothing by itself, because mail scanners open links too.
export function ConfirmEmail() {
  const token = new URLSearchParams(location.search).get("token") ?? "";
  const confirm = useMutation({
    mutationFn: () => send("/api/me/email/confirm", { token }),
  });
  const signedOut =
    confirm.error instanceof RequestError &&
    [401, 403].includes(confirm.error.status);
  return (
    <main className="entrance">
      <div className="landscape" aria-hidden="true" />
      <section className="login">
        <h1>{t("Change email address")}</h1>
        {confirm.data ? (
          <p role="status">
            {confirm.data.next
              ? t(
                  "Thank you. Now open the link we sent to the new address to finish the change.",
                )
              : t("Your email address was changed.")}
          </p>
        ) : (
          <div className="grid gap-5 mt-7">
            <p>
              {t(
                "Continue only if you asked to change the email address of your account.",
              )}
            </p>
            <button
              className="primary"
              disabled={confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              {t("Confirm the change")}
            </button>
          </div>
        )}
        {confirm.isError && (
          <p role="alert">
            {signedOut
              ? t("Sign in to your account first, then open this link again.")
              : confirm.error instanceof RequestError &&
                  confirm.error.status === 400
                ? t("Invalid or expired link. Request a new one.")
                : t("Request failed. Please try again later.")}
          </p>
        )}
        <p className="mt-6">
          {signedOut ? (
            <Link to="/login">{t("Sign in")}</Link>
          ) : (
            <Link to="/settings/account">{t("Back to account settings")}</Link>
          )}
        </p>
      </section>
    </main>
  );
}
