import { forgetOffline } from "./offline";
import { Button } from "./button";
import { Toast } from "./feedback";
import { t, locale } from "./i18n";

import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Security } from "./security";
import { lazy, Suspense, useEffect, useState } from "react";

import { Dumbbell, Users, Shield } from "lucide-react";
import { Privacy } from "./privacy";
import { TrainingSettings } from "./training-settings";
import {
  Mountain as MountainsIcon,
  Trees,
  Moon,
  Sun,
  Settings,
  Laptop,
  LogOut,
  UserRound,
  MonitorSmartphone,
} from "lucide-react";
import type { Account, Avatar } from "../shared/contracts";
import { auth, accountQuery } from "./api";
import { browserName } from "./browser";
import { clearDraft } from "./draft";
import { MainNav } from "./main-nav";
import { forgetPage } from "./return";

const Admin = lazy(() =>
  import("./admin").then((module) => ({ default: module.Admin })),
);
const icons = { mountains: MountainsIcon, forest: Trees, moon: Moon, sun: Sun };
function Profile({ account }: { account: Account }) {
  const client = useQueryClient();
  const [name, setName] = useState(account.name);
  const [username, setUsername] = useState(account.username ?? "");
  const [avatar, setAvatar] = useState(account.avatar);
  const save = useMutation({
    mutationFn: async () => {
      const input = {
        name: name.trim(),
        username: username.toLowerCase() || null,
        avatar,
      };
      const result = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (result.status === 409) throw new Error("taken");
      if (!result.ok) throw new Error();
      setUsername(input.username ?? "");
      setName(input.name);
    },
    onSettled: () => client.invalidateQueries(accountQuery),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      className="grid gap-5"
    >
      <h2>{t("Profile")}</h2>
      <fieldset>
        <legend className="font-bold text-sm mb-2">{t("Avatar")}</legend>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(icons) as Avatar[]).map((key) => {
            const Icon = icons[key];
            return (
              <Button
                className="icon secondary"
                type="button"
                disabled={save.isPending}
                aria-label={t(key)}
                aria-pressed={key === avatar}
                key={key}
                onClick={() => {
                  save.reset();
                  setAvatar(key);
                }}
              >
                <Icon />
              </Button>
            );
          })}
        </div>
      </fieldset>
      <label>
        {t("Username")}
        <input
          name="username"
          value={username}
          readOnly={save.isPending}
          autoComplete="username"
          onChange={(event) => {
            save.reset();
            setUsername(event.target.value);
          }}
          pattern="[a-zA-Z0-9_]{3,30}"
          maxLength={30}
          aria-describedby="handle-help"
        />
        <span className="block mt-2 text-xs" id="handle-help">
          {t("Optional. Use 3–30 letters, numbers or underscores.")}
        </span>
      </label>
      <label>
        {t("Display name")}
        <input
          name="name"
          autoComplete="name"
          required
          maxLength={64}
          value={name}
          onChange={(event) => {
            save.reset();
            setName(event.target.value);
          }}
          readOnly={save.isPending}
        />
      </label>
      <label>
        {t("Email address")}
        <input readOnly value={account.email} />
      </label>
      <div className="flex items-center flex-wrap gap-3">
        <Button
          className="primary"
          disabled={
            !name.trim() ||
            (name.trim() === account.name &&
              avatar === account.avatar &&
              username === (account.username ?? "")) ||
            save.isPending
          }
        >
          {t("Save changes")}
        </Button>
        {save.isSuccess && <Toast>{t("Profile saved")}</Toast>}
        {save.isError && (
          <span role="alert">
            {save.error.message === "taken"
              ? t("That username is taken.")
              : t("Could not save your profile.")}
          </span>
        )}
      </div>
    </form>
  );
}

function Sessions({ account }: { account: Account }) {
  const client = useQueryClient();
  const revoke = useMutation({
    mutationFn: async () => {
      if ((await auth.revokeOtherSessions()).error) throw new Error();
    },
    onSettled: () => client.invalidateQueries(accountQuery),
  });
  const revokeOne = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch("/api/me/sessions/" + id, {
        method: "DELETE",
      });
      // A missing session has already ended.
      if (!response.ok && response.status !== 404) throw new Error();
    },
    onSettled: () => client.invalidateQueries(accountQuery),
  });
  const pending = revoke.isPending || revokeOne.isPending;
  return (
    <section>
      <h2>{t("Active sessions")}</h2>
      {account.sessions.map((session) => {
        const browser = browserName(session.agent) ?? t("Unknown browser");
        return (
          <div className="session" key={session.id}>
            <Laptop aria-hidden="true" />
            <div>
              <strong>
                {session.current ? t("This device") : t("Other session")}
              </strong>
              <p>
                {browser} {t("· Signed in")}{" "}
                {new Date(session.created).toLocaleString(locale)}
              </p>
              <p>
                {t("Expires")}{" "}
                {new Date(session.expires).toLocaleString(locale)}
              </p>
              {!session.current && (
                <Button
                  className="secondary mt-3"
                  aria-label={`${t("Sign out session")}: ${browser}, ${new Date(session.created).toLocaleString(locale)}`}
                  disabled={pending}
                  onClick={() => {
                    revoke.reset();
                    revokeOne.mutate(session.id);
                  }}
                >
                  {t("Sign out session")}
                </Button>
              )}
              {revokeOne.isError && revokeOne.variables === session.id && (
                <p role="alert">{t("Could not sign out the session.")}</p>
              )}
            </div>
          </div>
        );
      })}
      <Button
        className="secondary"
        disabled={account.sessions.length < 2 || pending}
        onClick={() => {
          revokeOne.reset();
          revoke.mutate();
        }}
      >
        {t("Sign out other sessions")}
      </Button>
      {revoke.isError && (
        <p role="alert">{t("Could not sign out other sessions.")}</p>
      )}
      {revoke.isSuccess && <Toast>{t("Other sessions signed out.")}</Toast>}
      {revokeOne.isSuccess && (
        <Toast key={revokeOne.variables}>{t("Session signed out.")}</Toast>
      )}
    </section>
  );
}

export function Dashboard({
  account,
  page,
}: {
  account: Account;
  page: "profile" | "training" | "sessions" | "account" | "security" | "admin";
}) {
  const Avatar = icons[account.avatar];
  // The visitor has arrived, so the next sign-in opens the first page again.
  useEffect(forgetPage, []);
  const logout = useMutation({
    mutationFn: async () => {
      if ((await auth.signOut()).error) throw new Error();
      // Someone else may use this device next.
      clearDraft(account.id);
      forgetOffline(account.id, false);
      location.replace("/login");
    },
  });
  return (
    <main className="dashboard">
      <MainNav current="settings" />
      {account.preview && (
        <p role="status" className="mb-4">
          {t("Preview · Features may change.")}
        </p>
      )}
      <div className="banner">
        <div className="flex gap-4 items-center">
          <Avatar aria-hidden="true" className="shrink-0" size={40} />
          <h1>{account.name}</h1>
        </div>
        {account.username && <div>@{account.username}</div>}
        <span>
          {t("Member since")}{" "}
          {new Date(account.joined).toLocaleDateString(locale)}
        </span>
      </div>
      <div className="workspace">
        <nav aria-label={t("Account")}>
          {account.admin && (
            <Link to="/admin">
              <Users />
              {t("Administration")}
            </Link>
          )}
          <Link to="/settings/profile">
            <UserRound />
            {t("Profile")}
          </Link>
          <Link to="/settings/training">
            <Dumbbell />
            {t("Workout data")}
          </Link>
          <Link to="/settings/sessions">
            <MonitorSmartphone />
            {t("Sessions")}
          </Link>
          <Link to="/settings/security">
            <Shield />
            {t("Security")}
          </Link>
          <Link to="/settings/account">
            <Settings />
            {t("Account")}
          </Link>
          <Button onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut />
            {t("Sign out")}
          </Button>
          {logout.isError && (
            <p role="alert">{t("Sign out failed. Try again.")}</p>
          )}
        </nav>
        {page === "admin" ? (
          <Suspense
            fallback={<p role="status">{t("Loading administration…")}</p>}
          >
            <Admin />
          </Suspense>
        ) : page === "security" ? (
          <Security account={account} />
        ) : page === "account" ? (
          <Privacy account={account} />
        ) : page === "training" ? (
          <TrainingSettings user={account.id} />
        ) : page === "sessions" ? (
          <Sessions account={account} />
        ) : (
          <Profile account={account} />
        )}
      </div>
    </main>
  );
}
