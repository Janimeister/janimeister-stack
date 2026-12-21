import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Laptop, LogOut, UserRound, MonitorSmartphone } from "lucide-react";
import { profile, type Account } from "../shared/contracts";
import { auth, accountQuery } from "./api";

function Profile({ account }: { account: Account }) {
  const client = useQueryClient();
  const [name, setName] = useState(account.name);
  const save = useMutation({
    mutationFn: async () => {
      const input = profile.parse({ name });
      const result = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!result.ok) throw new Error();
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
            !name.trim() || name.trim() === account.name || save.isPending
          }
        >
          Save changes
        </button>
        {save.isSuccess && <span role="status">Profile saved</span>}
        {save.isError && <span role="alert">Could not save your profile.</span>}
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
  sessions,
}: {
  account: Account;
  sessions: boolean;
}) {
  const logout = useMutation({
    mutationFn: async () => {
      if ((await auth.signOut()).error) throw new Error();
      location.replace("/login");
    },
  });
  return (
    <main className="dashboard">
      <div className="banner">
        <h1>{account.name}</h1>
        <span>
          Member since {new Date(account.joined).toLocaleDateString()}
        </span>
      </div>
      <div className="workspace">
        <nav aria-label="Account">
          <Link to="/dashboard">
            <UserRound /> Profile
          </Link>
          <Link to="/settings/sessions">
            <MonitorSmartphone /> Sessions
          </Link>
          <button onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut /> Sign out
          </button>
          {logout.isError && <p role="alert">Sign out failed. Try again.</p>}
        </nav>
        {sessions ? (
          <Sessions account={account} />
        ) : (
          <Profile account={account} />
        )}
      </div>
    </main>
  );
}
