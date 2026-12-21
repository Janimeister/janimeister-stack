import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import type { AdminData, adminChange } from "../shared/contracts";
import { accountQuery } from "./api";

export function Admin() {
  const [page, setPage] = useState(0);
  const client = useQueryClient();
  const info = useQuery({
    queryKey: ["admin", page],
    queryFn: async (): Promise<AdminData> => {
      const response = await fetch("/api/admin?page=" + page);
      if (!response.ok) throw new Error();
      return response.json();
    },
    retry: false,
    gcTime: 0,
  });
  const change = useMutation({
    mutationFn: async (data: z.infer<typeof adminChange>) => {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error();
    },
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["admin"] }),
        client.invalidateQueries(accountQuery),
      ]),
  });
  if (info.isError)
    return (
      <section role="alert">
        Administration unavailable. Check your access and sign in again.
      </section>
    );
  if (!info.data)
    return <section role="status">Loading administration…</section>;
  const { stats, users, events, flags } = info.data;
  return (
    <section className="grid gap-6 min-w-0">
      <h2>Administration</h2>
      <dl className="flex flex-wrap gap-6">
        {Object.entries({
          Members: stats.members,
          Suspended: stats.suspended,
          "Active sessions": stats.activeSessions,
        }).map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="font-bold text-2xl">{n}</dd>
          </div>
        ))}
      </dl>
      <fieldset disabled={change.isPending} className="grid gap-2 min-w-0">
        <legend className="font-bold mb-3">Feature flags</legend>
        {(["registration", "preview"] as const).map((key) => (
          <button
            key={key}
            className="secondary"
            aria-pressed={flags[key]}
            onClick={() =>
              change.mutate({ type: "flag", key, enabled: !flags[key] })
            }
          >
            {key === "registration" ? "New registrations" : "Preview banner"} ·{" "}
            {flags[key] ? "On" : "Off"}
          </button>
        ))}
      </fieldset>
      {change.isError && (
        <span role="alert">Update failed. Please refresh.</span>
      )}
      {change.isSuccess && <span role="status">Update saved</span>}
      <h3 className="font-bold">Members</h3>
      <ul>
        {users.map((u) => (
          <li key={u.id} className="admin-row">
            <div>
              <strong>{u.name}</strong>
              <p>{u.email}</p>
            </div>
            {u.admin ? (
              <span>Administrator</span>
            ) : (
              <button
                className="secondary"
                disabled={change.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      (u.suspended ? "Reactivate " : "Suspend ") +
                        u.email +
                        "?",
                    )
                  )
                    change.mutate({
                      type: "status",
                      id: u.id,
                      suspended: !u.suspended,
                    });
                }}
              >
                {u.suspended ? "Reactivate" : "Suspend"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          className="secondary"
          disabled={!page}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </button>
        <button
          className="secondary"
          disabled={stats.members <= (page + 1) * 20}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
      </div>
      <details>
        <summary className="font-bold cursor-pointer">
          Recent admin activity
        </summary>
        <ol>
          {events.map((e) => (
            <li key={e.id} className="admin-row text-sm">
              <div>
                <strong>
                  {e.action} · {e.target}
                </strong>
                <p>
                  {new Date(e.createdAt).toLocaleString()} · {e.actor}
                </p>
              </div>
            </li>
          ))}
        </ol>
        {!events.length && <p>No changes yet.</p>}
      </details>
    </section>
  );
}
