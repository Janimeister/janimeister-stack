import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { WorkoutInput } from "../shared/training";
import { refreshTraining, send } from "./training-api";
import { t } from "./i18n";
import { fill } from "./training-format";
import { Button } from "./button";

const owner = "treeni-offline";
const prefix = (user: string) => "treeni-pending:" + user + ":";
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
export function forgetOffline(user: string, remove = false) {
  if (offlineUser() === user) localStorage.removeItem(owner);
  if (remove) for (const key of pending(user)) localStorage.removeItem(key);
}
export function enqueue(user: string, id: string, input: WorkoutInput) {
  if (offlineUser() !== user) throw new Error();
  localStorage.setItem(prefix(user) + id, JSON.stringify(input));
}
export function Sync({ user }: { user: string }) {
  const client = useQueryClient();
  const [count, setCount] = useState(() => pending(user).length);
  const [enabled, setEnabled] = useState(() => offlineUser() === user);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    let busy = false;
    const sync = async () => {
      if (!active || busy || !navigator.onLine) return;
      busy = true;
      let changed = false;
      try {
        for (const key of pending(user)) {
          if (!active) break;
          const id = key.slice(prefix(user).length);
          const value = localStorage.getItem(key);
          if (!value || !/^[a-f0-9-]{36}$/.test(id)) continue;
          await send("PUT", "/workouts/" + id, JSON.parse(value), user);
          if (localStorage.getItem(key) === value) localStorage.removeItem(key);
          changed = true;
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        busy = false;
        if (active) setCount(pending(user).length);
        if (changed) await refreshTraining(client);
      }
    };
    void sync();
    window.addEventListener("online", sync);
    return () => {
      active = false;
      window.removeEventListener("online", sync);
    };
  }, [user, client, attempt]);
  return (
    <section className="card">
      <h2>{t("Offline logging")}</h2>
      <p>
        {t(
          "Use only on a private device. Anyone using this browser offline can open the unfinished workout. New workouts sync when you return to Workouts online.",
        )}
      </p>
      {count > 0 && (
        <p role="status">
          {fill("Saved on this device, waiting to sync: {count}", { count })}
        </p>
      )}
      {failed && (
        <p role="alert">
          {t(
            "Could not sync. Check your connection and sign in again if needed.",
          )}
        </p>
      )}
      {count > 0 && (
        <button
          className="secondary"
          onClick={() => {
            setFailed(false);
            retry((n) => n + 1);
          }}
        >
          {t("Retry")}
        </button>
      )}
      <Button
        className="secondary"
        disabled={count > 0}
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
      </Button>
    </section>
  );
}
