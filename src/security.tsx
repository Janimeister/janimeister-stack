import { Button } from "./button";
import { t, locale } from "./i18n";
import { ChangeError } from "./sign-in-again";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { auth, accountQuery, failureText, refused, RequestError } from "./api";
import { browserName } from "./browser";
import { Copy } from "./copy";
import { PasswordField } from "./password-field";
import { returnPage } from "./return";
import type { Account } from "../shared/contracts";
import { Toast } from "./feedback";

export function Challenge() {
  const [backup, setBackup] = useState(false);
  const verify = useMutation({
    mutationFn: async (code: string) => {
      const result = backup
        ? await auth.twoFactor.verifyBackupCode({ code })
        : await auth.twoFactor.verifyTotp({ code });
      if (result.error) throw new RequestError(result.error);
      location.replace(returnPage());
    },
  });
  const cancel = useMutation({
    mutationFn: async () => {
      if ((await auth.signOut()).error) throw new Error();
      location.replace("/login");
    },
  });
  const busy = verify.isPending || cancel.isPending;
  return (
    <main className="entrance">
      <div className="landscape" aria-hidden="true" />
      <section className="login">
        <h1>{t("Verify sign-in")}</h1>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            cancel.reset();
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
          <Button disabled={busy} className="primary">
            {t("Verify")}
          </Button>
          {verify.isError && (
            <p role="alert">
              {failureText(
                verify.error,
                t("Invalid or expired code. Try again or restart sign-in."),
              )}
            </p>
          )}
          <Button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              verify.reset();
              cancel.reset();
              setBackup(!backup);
            }}
          >
            {backup ? t("Use authenticator") : t("Use recovery code")}
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              verify.reset();
              cancel.mutate();
            }}
          >
            {t("Cancel")}
          </Button>
          {cancel.isError && (
            <p role="alert">{t("Sign out failed. Try again.")}</p>
          )}
        </form>
      </section>
    </main>
  );
}

function CodeList({ codes }: { codes: string[] }) {
  return (
    <>
      <strong>
        {t("Save these single-use recovery codes somewhere safe.")}
      </strong>
      <ul className="grid grid-cols-2 font-mono text-sm" data-testid="codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Copy text={codes.join("\n")}>{t("Copy recovery codes")}</Copy>
    </>
  );
}

/** Everything that finishes the setup without the QR code. */
function SetupKey({ uri }: { uri: string }) {
  const key = new URL(uri).searchParams.get("secret") ?? "";
  return (
    <>
      {/* A phone cannot scan its own screen. */}
      <a href={uri} className="hidden pointer-coarse:block">
        {t("Open your authenticator app")}
      </a>
      <code className="break-all" data-testid="setup-key">
        {key}
      </code>
      <Copy text={key}>{t("Copy setup key")}</Copy>
    </>
  );
}

function RecoveryCodes({
  password,
  left,
}: {
  password: boolean;
  left: number | null;
}) {
  const create = useMutation({
    mutationFn: async (form: FormData) => {
      const result = await auth.twoFactor.generateBackupCodes(
        password ? { password: String(form.get("password")) } : {},
      );
      if (result.error) throw new RequestError(result.error);
      return result.data.backupCodes;
    },
    // Keep the codes only while they are on screen.
    gcTime: 0,
  });
  return (
    <>
      <h2>{t("Recovery codes")}</h2>
      {create.data ? (
        <div className="grid gap-4">
          <CodeList codes={create.data} />
        </div>
      ) : (
        <form
          className="grid gap-4"
          aria-label={t("Recovery codes")}
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(new FormData(event.currentTarget));
          }}
        >
          {left !== null && (
            <p>
              <strong>
                {left
                  ? `${t("Unused codes:")} ${left}`
                  : t("You have no unused codes left.")}
              </strong>
            </p>
          )}
          <p>
            {t(
              "Create new codes if you have used or lost the old ones. The old ones stop working.",
            )}
          </p>
          {password && (
            <label>
              {t("Current password")}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
          )}
          <Button className="secondary" disabled={create.isPending}>
            {t("Create new recovery codes")}
          </Button>
          {create.isError && (
            <ChangeError error={create.error}>
              {t(
                "Could not save the change. Check your details and try again.",
              )}
            </ChangeError>
          )}
        </form>
      )}
      {/* Announce the change without reading out the codes. */}
      <p
        role="status"
        aria-label={t("Recovery codes")}
        className="empty:sr-only"
      >
        {create.data && t("Your old recovery codes no longer work.")}
      </p>
    </>
  );
}

export function Security({ account }: { account: Account }) {
  const [setup, setSetup] = useState<{
    totpURI: string;
    backupCodes: string[];
  } | null>(null);
  const client = useQueryClient();
  // Each change answers with the message to show, if anything has changed yet.
  const keys = useMutation({
    mutationFn: async (id?: string) => {
      const result = id
        ? await auth.passkey.deletePasskey({ id })
        : await auth.passkey.addPasskey({
            name: browserName(navigator.userAgent) ?? undefined,
          });
      if (result.error) throw new RequestError(result.error);
      return id ? t("Passkey removed") : t("Passkey added");
    },
    onSuccess: () => client.invalidateQueries(accountQuery),
  });
  // Shown in the row of the passkey, or under the button that adds one.
  const keysFailure = keys.isError && (
    <ChangeError error={keys.error}>
      {t("Could not update passkeys. Check device support and try again.")}
    </ChangeError>
  );
  const [passwordKey, setPasswordKey] = useState(0);
  const password = useMutation({
    mutationFn: async (form: FormData) => {
      const result = await auth.changePassword({
        currentPassword: String(form.get("current")),
        newPassword: String(form.get("new")),
      });
      if (result.error) throw new RequestError(result.error);
      return t("Password changed");
    },
    onSuccess: () => client.invalidateQueries(accountQuery),
  });
  const addition = useMutation({
    mutationFn: async (form: FormData) => {
      const response = await fetch("/api/me/password", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Language": locale },
        body: JSON.stringify({ newPassword: String(form.get("new")) }),
      });
      if (!response.ok) throw await refused(response);
      return t("Password added");
    },
    // Also after a refusal, because it may have been added in another tab.
    onSettled: () => client.invalidateQueries(accountQuery),
  });
  const change = useMutation({
    mutationFn: async (form: FormData) => {
      if (setup) {
        const { error } = await auth.twoFactor.verifyTotp({
          code: String(form.get("code")).trim(),
        });
        if (error) throw new RequestError(error);
        setSetup(null);
        await client.invalidateQueries(accountQuery);
        return t("Two-factor authentication turned on");
      }
      const password = String(form.get("password") ?? "");
      if (account.twoFactorEnabled) {
        const { error } = await auth.twoFactor.disable({ password });
        if (error) throw new RequestError(error);
        await client.invalidateQueries(accountQuery);
        return t("Two-factor authentication turned off");
      }
      const result = await auth.twoFactor.enable({ password });
      if (result.error) throw new RequestError(result.error);
      if (result.data.method !== "totp") throw new Error();
      setSetup(result.data);
    },
  });
  // Messages share one place on the screen, so only the latest is shown.
  const latest = [keys, password, addition, change].reduce((a, b) =>
    b.submittedAt > a.submittedAt ? b : a,
  );
  return (
    <section className="grid gap-5">
      {latest.data && <Toast key={latest.submittedAt}>{latest.data}</Toast>}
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
          aria-label={t("Two-factor authentication")}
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
              <SetupKey uri={setup.totpURI} />
              <CodeList codes={setup.backupCodes} />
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
          <Button className="primary" disabled={change.isPending}>
            {setup
              ? t("Confirm enrollment")
              : account.twoFactorEnabled
                ? t("Disable authenticator")
                : t("Set up authenticator")}
          </Button>
          {change.isError &&
            (setup ? (
              <p role="alert">
                {failureText(change.error, t("Check the code and try again."))}
              </p>
            ) : (
              <ChangeError error={change.error}>
                {t(
                  "Could not save the change. Check your details and try again.",
                )}
              </ChangeError>
            ))}
        </form>
      )}
      {account.twoFactorEnabled && (
        <RecoveryCodes
          password={account.providers.includes("credential")}
          left={account.recoveryCodes}
        />
      )}
      <h2>{t("Passkeys")}</h2>
      {account.passkeys.map((key) => {
        const title = key.provider ?? t("Passkey");
        const details = [
          key.created &&
            t("Added") + " " + new Date(key.created).toLocaleString(locale),
          key.name,
        ]
          .filter(Boolean)
          .join(" · ");
        const name = [title, details].filter(Boolean).join(", ");
        return (
          <div key={key.id} className="flex flex-wrap items-center gap-3">
            <div className="grow basis-56 wrap-anywhere">
              <strong>{title}</strong>
              <p className="text-sm">{details}</p>
            </div>
            <Button
              className="secondary"
              aria-label={t("Remove passkey") + ": " + name}
              disabled={keys.isPending}
              onClick={() => {
                // The buttons look alike, and this cannot be undone.
                if (
                  window.confirm(
                    t("Remove this passkey?") +
                      "\n\n" +
                      name +
                      "\n\n" +
                      t(
                        "It will no longer work here. You can also delete it from your device or password manager.",
                      ),
                  )
                )
                  keys.mutate(key.id);
              }}
            >
              {t("Remove passkey")}
            </Button>
            {keys.variables === key.id && keysFailure && (
              <div className="basis-full">{keysFailure}</div>
            )}
          </div>
        );
      })}
      <Button
        className="secondary"
        onClick={() => keys.mutate(undefined)}
        disabled={keys.isPending}
      >
        {t("Add passkey")}
      </Button>
      {!keys.variables && keysFailure}
      {(account.canAddPassword || account.providers.includes("credential")) && (
        <h2>{t("Password")}</h2>
      )}
      {account.canAddPassword && (
        <form
          className="grid gap-4"
          aria-label={t("Add a password")}
          onSubmit={(event) => {
            event.preventDefault();
            addition.mutate(new FormData(event.currentTarget));
          }}
        >
          <p>
            {t(
              "With a password, you can also sign in with your email address.",
            )}
          </p>
          {/* Tells password managers which entry to create. */}
          <input
            hidden
            readOnly
            name="username"
            autoComplete="username"
            value={account.email}
          />
          <PasswordField
            label={t("New password (at least 12 characters)")}
            name="new"
            autoComplete="new-password"
          />
          <Button className="primary" disabled={addition.isPending}>
            {t("Add a password")}
          </Button>
          {addition.isError && (
            <ChangeError error={addition.error}>
              {t("Could not add a password. Try again.")}
            </ChangeError>
          )}
        </form>
      )}
      {account.providers.includes("credential") && (
        <form
          className="grid gap-4"
          aria-label={t("Change password")}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            password.mutate(new FormData(form), {
              onSuccess: () => {
                form.reset();
                // A native reset clears the value but leaves the reveal toggle on.
                setPasswordKey((key) => key + 1);
              },
            });
          }}
        >
          <p>{t("Changing your password signs out your other devices.")}</p>
          {/* Tells password managers which entry to update. */}
          <input
            hidden
            readOnly
            name="username"
            autoComplete="username"
            value={account.email}
          />
          <label>
            {t("Current password")}
            <input
              name="current"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
            />
          </label>
          <PasswordField
            key={passwordKey}
            label={t("New password (at least 12 characters)")}
            name="new"
            autoComplete="new-password"
          />
          <Button className="primary" disabled={password.isPending}>
            {t("Change password")}
          </Button>
          {password.isError && (
            <ChangeError error={password.error}>
              {t(
                "Could not change your password. Check your current password and try again.",
              )}
            </ChangeError>
          )}
        </form>
      )}
      <p className="text-sm">
        {t(
          "For security, sign in again before making changes if five minutes have passed.",
        )}
      </p>
    </section>
  );
}
