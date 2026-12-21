import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { auth, providersQuery } from "./api";
import type { Account } from "../shared/contracts";

export function Privacy({ account }: { account: Account }) {
  const [confirm, setConfirm] = useState("");
  const options = useQuery(providersQuery).data;
  const remove = useMutation({
    mutationFn: async () => {
      const result = await fetch("/api/me", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm }),
      });
      if (!result.ok) throw new Error();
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
        if (result.error) throw new Error();
        location.reload();
      } else {
        const result = await auth.linkSocial({
          provider,
          callbackURL: "/settings/account",
        });
        if (result.error) throw new Error();
      }
    },
  });
  return (
    <section className="grid gap-5">
      <h2>Connected accounts</h2>
      <p>
        Sign-in methods:{" "}
        {account.providers
          .map((p) =>
            p === "credential" ? "Email" : p === "google" ? "Google" : "GitHub",
          )
          .join(", ")}
      </p>
      {(["github", "google"] as const).map((provider) => {
        if (!options?.[provider]) return null;
        const connected = account.providers.includes(provider);
        return (
          <button
            key={provider}
            disabled={
              providerChange.isPending ||
              (connected && account.providers.length === 1)
            }
            className="secondary"
            onClick={() => providerChange.mutate(provider)}
          >
            {connected ? "Disconnect" : "Connect"}{" "}
            {provider === "github" ? "GitHub" : "Google"}
          </button>
        );
      })}
      {providerChange.isError && (
        <p role="alert">
          Sign in again and check that both accounts use the same verified email
          address.
        </p>
      )}
      <h2>Your data</h2>
      <a href="/api/me/export" download="account.json">
        Download my account data (JSON)
      </a>
      <details>
        <summary className="font-bold cursor-pointer">Delete account</summary>
        <form
          className="grid gap-4 mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            remove.mutate();
          }}
        >
          <p>
            Deletion permanently removes your profile, linked sign-ins and
            sessions. Sign in again if more than five minutes have passed.
          </p>
          <label>
            Type your email to confirm
            <input
              type="email"
              required
              autoComplete="off"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </label>
          <button
            className="secondary danger"
            disabled={confirm !== account.email || remove.isPending}
          >
            Permanently delete my account
          </button>
          {remove.isError && (
            <p role="alert">
              Could not delete this account. Sign in again and retry.
            </p>
          )}
        </form>
      </details>
    </section>
  );
}
