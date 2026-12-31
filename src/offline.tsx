import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { WorkoutInput } from "../shared/training";
import { refreshTraining, send } from "./training-api";
import { RequestError } from "./api";
import { t } from "./i18n";
import { dateText, fill, sets } from "./training-format";

const owner = "treeni-offline";
const root = "treeni-pending:";
const prefix = (user: string) => root + user + ":";

type Pending = {
  input: WorkoutInput;
  /** The Worker may already have an older version, from a save without answer. */
  sent: boolean;
};

export function offlineUser() {
  try {
    return localStorage.getItem(owner);
  } catch {
    return null;
  }
}
function pending(user: string) {
  try {
    return Object.keys(localStorage).filter((key) =>
      key.startsWith(prefix(user)),
    );
  } catch {
    return [];
  }
}
function readPending(key: string): Pending | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Pending;
    return Array.isArray(saved?.input?.exercises) ? saved : null;
  } catch {
    return null;
  }
}
export function forgetOffline(user: string, remove = false) {
  if (offlineUser() === user) localStorage.removeItem(owner);
  if (remove) for (const key of pending(user)) localStorage.removeItem(key);
}
export function enqueue(
  user: string,
  id: string,
  input: WorkoutInput,
  sent: boolean,
) {
  if (offlineUser() !== user) throw new Error();
  const value: Pending = { input, sent };
  localStorage.setItem(prefix(user) + id, JSON.stringify(value));
}
/** A newer version was saved or deleted, so the waiting one must not return. */
export function forgetPending(id: string) {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(root) && key.endsWith(":" + id))
        localStorage.removeItem(key);
  } catch {
    // Nothing could be waiting there either.
  }
}

/** Sends what was saved offline, and shows only what is still waiting. */
export function Sync({ user }: { user: string }) {
  const client = useQueryClient();
  const [waiting, setWaiting] = useState(() => pending(user));
  const [refused, setRefused] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    let busy = false;
    const sync = async () => {
      if (!active || busy || !navigator.onLine) return;
      busy = true;
      let changed = false;
      let stopped = false;
      const rejected: string[] = [];
      for (const key of pending(user)) {
        if (!active) break;
        const value = localStorage.getItem(key);
        const saved = readPending(key);
        if (!saved) {
          rejected.push(key);
          continue;
        }
        const path = "/workouts/" + key.slice(prefix(user).length);
        try {
          await send("PUT", path, saved.input, user, !saved.sent);
        } catch (error) {
          const status = error instanceof RequestError ? error.status : 0;
          // One that the Worker will never accept must not hold up the others.
          if (status === 400 || status === 404) {
            rejected.push(key);
            continue;
          }
          // An earlier attempt was saved, although its answer was lost. The
          // member may have changed it since, so it isn't sent again.
          if (status !== 412) {
            stopped = true;
            break;
          }
        }
        if (localStorage.getItem(key) === value) localStorage.removeItem(key);
        changed = true;
      }
      busy = false;
      if (active) {
        setFailed(stopped);
        setRefused(rejected);
        setWaiting(pending(user));
      }
      if (changed) await refreshTraining(client);
    };
    void sync();
    window.addEventListener("online", sync);
    return () => {
      active = false;
      window.removeEventListener("online", sync);
    };
  }, [user, client, attempt]);
  if (!waiting.length) return null;
  const left = waiting.filter((key) => !refused.includes(key)).length;
  return (
    <section className="card">
      <h2>{t("Workouts on this device")}</h2>
      {left > 0 && (
        <p role="status">
          {fill("Saved on this device, waiting to sync: {count}", {
            count: left,
          })}
        </p>
      )}
      {failed && (
        <>
          <p role="alert">
            {t(
              "Could not sync. Check your connection and sign in again if needed.",
            )}
          </p>
          <button className="secondary" onClick={() => retry((n) => n + 1)}>
            {t("Retry")}
          </button>
        </>
      )}
      {refused.length > 0 && (
        <>
          <p role="alert">
            {t(
              "These workouts could not be accepted. Log them again if you need them, then remove them from this device.",
            )}
          </p>
          <ul className="grid gap-3 wrap-anywhere">
            {refused.map((key) => {
              const input = readPending(key)?.input;
              return (
                <li key={key}>
                  {input ? (
                    <>
                      <strong>{dateText(input.date)}</strong>
                      {input.exercises.map((performed, i) => (
                        <span className="block text-sm" key={i}>
                          {performed.name}: {sets(performed)}
                        </span>
                      ))}
                    </>
                  ) : (
                    t("This workout could not be read.")
                  )}
                </li>
              );
            })}
          </ul>
          <button
            className="secondary danger"
            onClick={() => {
              if (!window.confirm(t("Remove these workouts from this device?")))
                return;
              for (const key of refused) localStorage.removeItem(key);
              setRefused([]);
              setWaiting(pending(user));
            }}
          >
            {t("Remove from this device")}
          </button>
        </>
      )}
    </section>
  );
}

export function OfflineSetting({ user }: { user: string }) {
  const [enabled, setEnabled] = useState(() => offlineUser() === user);
  const [failed, setFailed] = useState(false);
  return (
    <section className="grid gap-4">
      <h2>{t("Offline logging")}</h2>
      <p>
        {t(
          "Use only on a private device. Anyone using this browser offline can open the unfinished workout. New workouts sync when you return to Workouts online.",
        )}
      </p>
      <button
        className="secondary justify-self-start"
        onClick={() => {
          try {
            if (enabled) forgetOffline(user);
            else localStorage.setItem(owner, user);
            setEnabled(!enabled);
            setFailed(false);
          } catch {
            setFailed(true);
          }
        }}
      >
        {enabled ? t("Disable offline logging") : t("Enable offline logging")}
      </button>
      {failed && (
        <p role="alert">{t("This browser does not allow saving on it.")}</p>
      )}
    </section>
  );
}
