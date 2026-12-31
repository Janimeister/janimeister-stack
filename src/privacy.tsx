import { muscleKey } from "./muscles";
import { clearDraft } from "./draft";
import { forgetOffline } from "./offline";
import { Button } from "./button";
import { locale, t } from "./i18n";
import { Fragment, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { auth, providersQuery, refused, RequestError } from "./api";
import { EmailChange } from "./email-change";
import { ChangeError } from "./sign-in-again";
import type { Account } from "../shared/contracts";

export function Privacy({ account }: { account: Account }) {
  const [confirm, setConfirm] = useState("");
  // The provider sends the user back here with "error" if connecting failed.
  const [failed] = useState(() =>
    new URLSearchParams(location.search).has("error"),
  );
  const options = useQuery(providersQuery).data;
  const remove = useMutation({
    mutationFn: async () => {
      const result = await fetch("/api/me", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "X-Language": locale },
        body: JSON.stringify({ confirm }),
      });
      if (!result.ok) throw await refused(result);
      try {
        localStorage.removeItem(muscleKey(account.id));
      } catch {
        /* Storage unavailable. */
      }
      clearDraft(account.id);
      forgetOffline(account.id, true);
      location.replace("/login");
    },
  });
  const providerChange = useMutation({
    mutationFn: async (provider: "google" | "github") => {
      const connected = account.providers.includes(provider);
      if (connected) {
        const result = await auth.unlinkAccount({
          accountId: account.providerIds[provider],
        });
        if (result.error) throw new RequestError(result.error);
        // Not a reload, because that would keep an earlier error.
        location.replace("/settings/account");
      } else {
        const result = await auth.linkSocial({
          provider,
          callbackURL: "/settings/account",
          errorCallbackURL: "/settings/account",
        });
        if (result.error) throw new RequestError(result.error);
      }
    },
  });
  return (
    <section className="grid gap-5">
      <h2>{t("Connected accounts")}</h2>
      <p>
        {t("Sign-in methods:")}{" "}
        {account.providers
          .map((p) =>
            p === "credential"
              ? t("Email")
              : p === "google"
                ? "Google"
                : "GitHub",
          )
          .join(", ")}
      </p>
      {(["github", "google"] as const).map((provider) => {
        if (!options?.[provider]) return null;
        const connected = account.providers.includes(provider);
        const only = connected && account.providers.length === 1;
        return (
          <Fragment key={provider}>
            <Button
              disabled={providerChange.isPending || only}
              aria-describedby={only ? "only-method" : undefined}
              className="secondary"
              onClick={() => providerChange.mutate(provider)}
            >
              {connected ? t("Disconnect") : t("Connect")}{" "}
              {provider === "github" ? "GitHub" : "Google"}
            </Button>
            {only && (
              <p id="only-method" className="text-sm">
                {t(
                  "At least one of these sign-in methods must stay connected.",
                )}
                {account.canAddPassword &&
                  " " + t("You can also add a password under Security.")}
              </p>
            )}
          </Fragment>
        );
      })}
      {failed && providerChange.isIdle && (
        <p role="alert">
          {t(
            "The account was not connected. Check that it uses the same verified email address as this one and is not connected to another user.",
          )}
        </p>
      )}
      {providerChange.isError && (
        <ChangeError error={providerChange.error}>
          {t("Could not update connected accounts. Try again.")}
        </ChangeError>
      )}
      {options?.email && <EmailChange account={account} />}
      <h2>{t("Your data")}</h2>
      <a href="/api/me/export" download="account.json">
        {t("Download my account data (JSON)")}
      </a>
      <details
        onToggle={(event) => {
          if (!event.currentTarget.open) setConfirm("");
        }}
      >
        <summary className="font-bold cursor-pointer">
          {t("Delete account")}
        </summary>
        <form
          className="grid gap-4 mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            remove.mutate();
          }}
        >
          <p>
            {t(
              "Deletion permanently removes your profile, workouts, linked sign-ins and sessions. Sign in again if more than five minutes have passed.",
            )}
          </p>
          <label>
            {t("Type your email to confirm")}
            <input
              type="email"
              required
              autoComplete="off"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </label>
          <Button
            className="secondary danger"
            disabled={confirm !== account.email || remove.isPending}
          >
            {t("Permanently delete my account")}
          </Button>
          {remove.isError && (
            <ChangeError error={remove.error}>
              {t("Could not delete this account. Try again.")}
            </ChangeError>
          )}
        </form>
      </details>
    </section>
  );
}
