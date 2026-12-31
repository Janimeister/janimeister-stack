import { Button } from "./button";
import { Toast } from "./feedback";
import { t, locale } from "./i18n";
import { useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { z } from "zod";
import type {
  AdminActivity,
  AdminData,
  AdminMembers,
  adminChange,
} from "../shared/contracts";
import { accountQuery, failureText, refused, RequestError } from "./api";
import { SignInAgain } from "./sign-in-again";

function activitySummary(count: number, hasMore: boolean) {
  if (!count) return t("No changes yet.");
  const shown = t("{count} shown.").replace("{count}", String(count));
  return hasMore ? shown : shown + " " + t("End of history.");
}

function auditText(value: string) {
  if (value === "mfa-reset") return t("two-factor authentication turned off");
  const key = (
    [
      "enabled",
      "disabled",
      "suspended",
      "reactivated",
      "registration",
      "preview",
      "ai",
    ] as const
  ).find((k) => k === value);
  return key ? t(key) : value;
}

/**
 * Null when the Worker refuses access. As a result instead of an error, it
 * replaces what was loaded before, so a later failure cannot show that again.
 */
async function read<T>(path: string, init?: RequestInit): Promise<T | null> {
  const response = await fetch(path, init);
  if ([401, 403].includes(response.status)) return null;
  if (!response.ok) throw new Error();
  return response.json();
}

export function Admin() {
  const [query, setQuery] = useState({ search: "", page: 0 });
  const client = useQueryClient();
  const info = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => read<AdminData>("/api/admin"),
    retry: false,
    gcTime: 0,
  });
  const members = useQuery({
    queryKey: ["admin", "members", query],
    queryFn: () =>
      read<AdminMembers>("/api/admin/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(query),
      }),
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });
  const [activityOpen, setActivityOpen] = useState(false);
  const activity = useInfiniteQuery({
    queryKey: ["admin", "activity"],
    queryFn: ({ pageParam }) =>
      read<AdminActivity>(
        "/api/admin/activity" + (pageParam ? "?before=" + pageParam : ""),
      ),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last?.before,
    enabled: activityOpen,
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
      if (!response.ok) throw await refused(response);
    },
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["admin"] }),
        client.invalidateQueries({ queryKey: ["training", "overview"] }),
        client.invalidateQueries(accountQuery),
      ]),
  });
  // If a later refresh fails, the page stays, but not after access was refused.
  if (
    info.isLoadingError ||
    info.data === null ||
    members.data === null ||
    activity.data?.pages.includes(null)
  )
    return (
      <section className="grid gap-4">
        <p role="alert">
          {t(
            "Administration unavailable. Check your access and sign in again.",
          )}
        </p>
        <button
          className="secondary"
          onClick={() => {
            void client.invalidateQueries(accountQuery);
            // Also drops what was loaded before.
            void client.resetQueries({ queryKey: ["admin"] });
          }}
        >
          {t("Retry")}
        </button>
      </section>
    );
  if (!info.data)
    return <section role="status">{t("Loading administration…")}</section>;
  const { stats, flags, aiReady } = info.data;
  const events = activity.data?.pages.flatMap((page) => page?.events ?? []);
  const { users, total } = members.data ?? { users: [], total: 0 };
  // Shown next to what was pressed, because the list of members can be long.
  const failure =
    change.isError &&
    (change.error instanceof RequestError && change.error.signIn ? (
      <SignInAgain>
        {t(
          "Sign in again with your second factor and retry within five minutes.",
        )}
      </SignInAgain>
    ) : (
      <p role="alert">
        {failureText(change.error, t("Update failed. Please refresh."))}
      </p>
    ));
  const failedFor =
    change.variables && "id" in change.variables && change.variables.id;
  return (
    <section className="grid gap-6 min-w-0">
      <h2>{t("Administration")}</h2>
      {(info.isRefetchError ||
        members.isRefetchError ||
        activity.isRefetchError) && (
        <div className="grid gap-3">
          <p role="alert">
            {t("Could not refresh. This information may be out of date.")}
          </p>
          <button
            className="secondary"
            onClick={() => client.refetchQueries({ queryKey: ["admin"] })}
          >
            {t("Retry")}
          </button>
        </div>
      )}
      <dl className="flex flex-wrap gap-6">
        {Object.entries({
          [t("Members")]: stats.members,
          [t("Suspended")]: stats.suspended,
          [t("Active sessions")]: stats.activeSessions,
        }).map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="font-bold text-2xl">{n}</dd>
          </div>
        ))}
      </dl>
      <fieldset className="grid gap-2 min-w-0">
        <legend className="font-bold mb-3">{t("Feature flags")}</legend>
        {(["registration", "preview", "ai"] as const).map((key) => (
          <Button
            key={key}
            className="secondary"
            // Without a key it can still be turned off.
            disabled={
              change.isPending || (key === "ai" && !aiReady && !flags.ai)
            }
            aria-describedby={key === "ai" && !aiReady ? "ai-key" : undefined}
            aria-pressed={flags[key]}
            onClick={() =>
              change.mutate({ type: "flag", key, enabled: !flags[key] })
            }
          >
            {key === "registration"
              ? t("New registrations")
              : key === "ai"
                ? t("AI coach")
                : t("Preview banner")}{" "}
            · {flags[key] ? t("On") : t("Off")}
          </Button>
        ))}
        {!aiReady && (
          <p id="ai-key" className="text-sm">
            {t(
              "To turn on the AI coach, add ANTHROPIC_API_KEY to the Worker first.",
            )}
          </p>
        )}
      </fieldset>
      {change.variables?.type === "flag" && failure}
      {change.isSuccess && <Toast>{t("Update saved")}</Toast>}
      <h3 className="font-bold">{t("Members")}</h3>
      <form
        role="search"
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const search = String(
            new FormData(event.currentTarget).get("search"),
          ).trim();
          setQuery({ search, page: 0 });
        }}
      >
        <label>
          {t("Search by name, email or username")}
          <input
            name="search"
            type="search"
            maxLength={254}
            defaultValue={query.search}
          />
        </label>
        <button className="secondary">{t("Search")}</button>
      </form>
      <p role="status">
        {members.isPending
          ? t("Loading members…")
          : members.data &&
            (!total
              ? t("No members found.")
              : query.search && `${t("Members found:")} ${total}`)}
      </p>
      {members.isLoadingError && (
        <div className="grid gap-3">
          <p role="alert">{t("Could not load members.")}</p>
          <button className="secondary" onClick={() => members.refetch()}>
            {t("Retry")}
          </button>
        </div>
      )}
      <ul aria-busy={members.isPlaceholderData}>
        {users.map((u) => (
          <li key={u.id} className="admin-row">
            <div>
              <strong>{u.name}</strong>
              <p>{u.email}</p>
              <p>
                {[
                  u.username && "@" + u.username,
                  u.suspended && t("Account suspended"),
                  !u.emailVerified && t("Email address not confirmed"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {u.admin ? (
              <span>{t("Administrator")}</span>
            ) : (
              <div className="flex flex-wrap gap-2">
                {u.mfaReset && (
                  <Button
                    className="secondary"
                    disabled={change.isPending}
                    aria-label={t("Turn off two-factor") + ": " + u.email}
                    onClick={() => {
                      if (
                        window.confirm(
                          t("Turn off two-factor authentication for ") +
                            u.email +
                            "?\n\n" +
                            t(
                              "First check who is asking, outside this site. An email alone is not enough. The member is signed out everywhere.",
                            ),
                        )
                      )
                        change.mutate({ type: "mfa-reset", id: u.id });
                    }}
                  >
                    {t("Turn off two-factor")}
                  </Button>
                )}
                <Button
                  className="secondary"
                  disabled={change.isPending}
                  aria-label={
                    (u.suspended ? t("Reactivate") : t("Suspend")) +
                    ": " +
                    u.email
                  }
                  onClick={() => {
                    if (
                      window.confirm(
                        (u.suspended ? t("Reactivate ") : t("Suspend ")) +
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
                  {u.suspended ? t("Reactivate") : t("Suspend")}
                </Button>
              </div>
            )}
            {failedFor === u.id && failure && (
              <div className="basis-full">{failure}</div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          className="secondary"
          disabled={!query.page || members.isPlaceholderData}
          onClick={() => setQuery({ ...query, page: query.page - 1 })}
        >
          {t("Previous")}
        </Button>
        <Button
          className="secondary"
          disabled={total <= (query.page + 1) * 20 || members.isPlaceholderData}
          onClick={() => setQuery({ ...query, page: query.page + 1 })}
        >
          {t("Next")}
        </Button>
      </div>
      <details onToggle={(event) => setActivityOpen(event.currentTarget.open)}>
        <summary className="font-bold cursor-pointer">
          {t("Admin activity")}
        </summary>
        <ol>
          {events?.map((e) => (
            <li key={e.id} className="admin-row text-sm">
              <div>
                <strong>
                  {auditText(e.action)} · {e.targetName ?? auditText(e.target)}
                </strong>
                <p>
                  {new Date(e.createdAt).toLocaleString(locale)} ·{" "}
                  {e.actorName ?? e.actor}
                </p>
              </div>
            </li>
          ))}
        </ol>
        <p role="status">
          {activity.isLoading
            ? t("Loading activity…")
            : events && activitySummary(events.length, activity.hasNextPage)}
        </p>
        {(activity.isLoadingError || activity.isFetchNextPageError) && (
          <p role="alert">{t("Could not load activity. Try again.")}</p>
        )}
        {activity.isLoadingError ? (
          <button className="secondary" onClick={() => activity.refetch()}>
            {t("Retry")}
          </button>
        ) : (
          // It stays after the last page, so that it keeps keyboard focus.
          (activity.hasNextPage || activity.data?.pages[1]) && (
            <Button
              className="secondary mt-3"
              disabled={!activity.hasNextPage || activity.isFetching}
              onClick={() => activity.fetchNextPage()}
            >
              {t("Show older")}
            </Button>
          )
        )}
      </details>
    </section>
  );
}
