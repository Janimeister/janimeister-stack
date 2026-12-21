import { t, locale } from "./i18n";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { auth, accountQuery } from "./api";
import type { Account } from "../shared/contracts";

export function Challenge() {
  const [backup, setBackup] = useState(false);
  const verify = useMutation({
    mutationFn: async (code: string) => {
      const result = backup
        ? await auth.twoFactor.verifyBackupCode({ code })
        : await auth.twoFactor.verifyTotp({ code });
      if (result.error) throw new Error();
      location.replace("/dashboard");
    },
  });
  return (
    <main className="entrance">
      <div className="landscape" aria-hidden="true" />
      <section className="login">
        <h1>{t("Verify sign-in")}</h1>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            verify.mutate(
              String(new FormData(event.currentTarget).get("code")).trim(),
            );
          }}
        >
          <label>
            {backup ? t("Recovery code") : t("Authenticator code")}
            <input
              key={String(backup)}
              required
              autoComplete="one-time-code"
              name="code"
              inputMode={backup ? "text" : "numeric"}
            />
          </label>
          <button disabled={verify.isPending} className="primary">
            {t("Verify")}
          </button>
          {verify.isError && (
            <p role="alert">
              {t("Invalid or expired code. Try again or restart sign-in.")}
            </p>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              verify.reset();
              setBackup(!backup);
            }}
          >
            {backup ? t("Use authenticator") : t("Use recovery code")}
          </button>
          <button
            type="button"
            onClick={async () => {
              await auth.signOut();
              location.replace("/login");
            }}
          >
            {t("Cancel")}
          </button>
        </form>
      </section>
    </main>
  );
}

export function Security({ account }: { account: Account }) {
  const [setup, setSetup] = useState<{
    totpURI: string;
    backupCodes: string[];
  } | null>(null);
  const client = useQueryClient();
  const keys = useMutation({
    mutationFn: async (id?: string) => {
      const result = id
        ? await auth.passkey.deletePasskey({ id })
        : await auth.passkey.addPasskey({
            name: t("Passkey ") + new Date().toLocaleDateString(locale),
          });
      if (result.error) throw new Error();
    },
    onSuccess: () => client.invalidateQueries(accountQuery),
  });
  const change = useMutation({
    mutationFn: async (form: FormData) => {
      if (setup) {
        const response = await auth.twoFactor.verifyTotp({
          code: String(form.get("code")).trim(),
        });
        if (response.error) throw new Error();
        setSetup(null);
      } else {
        const password = String(form.get("password") ?? "");
        if (account.twoFactorEnabled) {
          if ((await auth.twoFactor.disable({ password })).error)
            throw new Error();
        } else {
          const result = await auth.twoFactor.enable({ password });
          if (result.data?.method !== "totp") throw new Error();
          setSetup(result.data);
          return;
        }
      }
      await client.invalidateQueries(accountQuery);
    },
  });
  return (
    <section className="grid gap-5">
      <h2>{t("Two-factor authentication")}</h2>
      <p>
        {account.twoFactorEnabled
          ? t("An authenticator code is required at sign-in.")
          : t("Add a second step to protect your account.")}
      </p>
      {account.admin ? (
        <p>
          {t("Administrators must keep two-factor authentication enabled.")}
        </p>
      ) : (
        <form
          className="grid gap-4"
          key={String(account.twoFactorEnabled)}
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate(new FormData(event.currentTarget));
          }}
        >
          {setup ? (
            <>
              <p>
                {t("Scan with your authenticator app or enter the setup key.")}
              </p>
              <QRCodeSVG
                value={setup.totpURI}
                marginSize={4}
                size={192}
                title={t("Authenticator setup")}
              />
              <code className="break-all" data-testid="setup-key">
                {new URL(setup.totpURI).searchParams.get("secret")}
              </code>
              <strong>
                {t("Save these single-use recovery codes somewhere safe.")}
              </strong>
              <ul
                className="grid grid-cols-2 font-mono text-sm"
                data-testid="codes"
              >
                {setup.backupCodes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
              <label>
                {t("Authenticator code")}
                <input
                  required
                  name="code"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                />
              </label>
            </>
          ) : (
            account.providers.includes("credential") && (
              <label>
                {t("Current password")}
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
            )
          )}
          <button className="primary" disabled={change.isPending}>
            {setup
              ? t("Confirm enrollment")
              : account.twoFactorEnabled
                ? t("Disable authenticator")
                : t("Set up authenticator")}
          </button>
          {change.isError && (
            <p role="alert">
              {t(
                "Check your details or sign in again before changing security settings.",
              )}
            </p>
          )}
        </form>
      )}
      <h2>{t("Passkeys")}</h2>
      {account.passkeys.map((key) => (
        <div key={key.id} className="flex items-center justify-between gap-2">
          <span className="break-all">{key.name ?? t("Passkey")}</span>
          <button
            className="secondary"
            disabled={keys.isPending}
            onClick={() => keys.mutate(key.id)}
          >
            {t("Remove passkey")}
          </button>
        </div>
      ))}
      <button
        className="secondary"
        onClick={() => keys.mutate(undefined)}
        disabled={keys.isPending}
      >
        {t("Add passkey")}
      </button>
      {keys.isError && (
        <p role="alert">
          {t(
            "Could not update passkeys. Check device support or sign in again.",
          )}
        </p>
      )}
      <p className="text-sm">
        {t(
          "For security, sign in again before making changes if five minutes have passed.",
        )}
      </p>
    </section>
  );
}
