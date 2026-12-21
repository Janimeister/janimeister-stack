import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Security } from "./security";
import { Admin } from "./admin";
import { Users, Shield } from "lucide-react";
import { Privacy } from "./privacy";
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
import { avatars, profile, type Account } from "../shared/contracts";
import { auth, accountQuery } from "./api";

const icons = { mountains: MountainsIcon, forest: Trees, moon: Moon, sun: Sun };
function Profile({ account }: { account: Account }) {
  const client = useQueryClient();
  const [name, setName] = useState(account.name);
  const [username, setUsername] = useState(account.username ?? "");
  const [avatar, setAvatar] = useState(account.avatar);
  const save = useMutation({
    mutationFn: async () => {
      const input = profile.parse({
        name,
        username: username.trim() || null,
        avatar,
      });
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
      <h2>Profile</h2>
      <fieldset disabled={save.isPending}>
        <legend className="font-bold text-sm mb-2">Avatar</legend>
        <div className="flex flex-wrap gap-3">
          {avatars.map((key) => {
            const Icon = icons[key];
            return (
              <button
                className="icon secondary"
                type="button"
                aria-label={key}
                aria-pressed={key === avatar}
                key={key}
                onClick={() => {
                  save.reset();
                  setAvatar(key);
                }}
              >
                <Icon />
              </button>
            );
          })}
        </div>
      </fieldset>
      <label>
        Username
        <input
          name="username"
          value={username}
          disabled={save.isPending}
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
          Optional. Use 3–30 letters, numbers or underscores.
        </span>
      </label>
      <label>
        Display name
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
          disabled={save.isPending}
        />
      </label>
      <label>
        Email address
        <input readOnly value={account.email} />
      </label>
      <div className="flex items-center flex-wrap gap-3">
        <button
          className="primary"
          disabled={
            !name.trim() ||
            (name.trim() === account.name &&
              avatar === account.avatar &&
              username === (account.username ?? "")) ||
            save.isPending
          }
        >
          Save changes
        </button>
        {save.isSuccess && <span role="status">Profile saved</span>}
        {save.isError && (
          <span role="alert">
            {save.error.message === "taken"
              ? "That username is taken."
              : "Could not save your profile."}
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
  return (
    <section>
      <h2>Active sessions</h2>
      {account.sessions.map((session, index) => (
        <div className="session" key={session.created + index}>
          <Laptop aria-hidden="true" />
          <div>
            <strong>{session.current ? "This device" : "Other session"}</strong>
            <p>
              {session.agent?.match(/(Edg|Firefox|Chrome|Safari)\/\d+/)?.[0] ??
                "Unknown browser"}{" "}
              · Signed in {new Date(session.created).toLocaleString()}
            </p>
            <p>Expires {new Date(session.expires).toLocaleString()}</p>
          </div>
        </div>
      ))}
      <button
        className="secondary"
        disabled={account.sessions.length < 2 || revoke.isPending}
        onClick={() => revoke.mutate()}
      >
        Sign out other sessions
      </button>
      {revoke.isError && <p role="alert">Could not sign out other sessions.</p>}
      {revoke.isSuccess && <p role="status">Other sessions signed out.</p>}
    </section>
  );
}

export function Dashboard({
  account,
  page,
}: {
  account: Account;
  page: "dashboard" | "sessions" | "account" | "security" | "admin";
}) {
  const Avatar = icons[account.avatar];
  const logout = useMutation({
    mutationFn: async () => {
      if ((await auth.signOut()).error) throw new Error();
      location.replace("/login");
    },
  });
  return (
    <main className="dashboard">
      {account.preview && (
        <p role="status" className="mb-4">
          Preview · Features may change.
        </p>
      )}
      <div className="banner">
        <div className="flex gap-4 items-center">
          <Avatar aria-hidden="true" size={40} />
          <h1>{account.name}</h1>
        </div>
        {account.username && <div>@{account.username}</div>}
        <span>
          Member since {new Date(account.joined).toLocaleDateString()}
        </span>
      </div>
      <div className="workspace">
        <nav aria-label="Account">
          {account.admin && (
            <Link to="/admin">
              <Users /> Administration
            </Link>
          )}
          <Link to="/dashboard">
            <UserRound /> Profile
          </Link>
          <Link to="/settings/sessions">
            <MonitorSmartphone /> Sessions
          </Link>
          <Link to="/settings/security">
            <Shield /> Security
          </Link>
          <Link to="/settings/account">
            <Settings /> Account
          </Link>
          <button onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut /> Sign out
          </button>
          {logout.isError && <p role="alert">Sign out failed. Try again.</p>}
        </nav>
        {page === "admin" ? (
          <Admin />
        ) : page === "security" ? (
          <Security account={account} />
        ) : page === "account" ? (
          <Privacy account={account} />
        ) : page === "sessions" ? (
          <Sessions account={account} />
        ) : (
          <Profile account={account} />
        )}
      </div>
    </main>
  );
}
