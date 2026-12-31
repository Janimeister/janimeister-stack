import { useState } from "react";
import type { ExerciseSummary } from "../shared/training";
import { t } from "./i18n";
import { fill } from "./training-format";
const groups = [
  "Legs",
  "Chest",
  "Back",
  "Shoulders",
  "Arms",
  "Core",
  "Glutes",
  "Full body",
  "Unassigned",
] as const;
type Group = (typeof groups)[number];
function suggested(name: string): Group {
  switch (name.toLowerCase()) {
    case "squat":
    case "kyykky":
      return "Legs";
    case "bench press":
    case "penkkipunnerrus":
    case "push-up":
    case "punnerrus":
      return "Chest";
    case "barbell row":
    case "kulmasoutu":
    case "pull-up":
    case "leuanveto":
      return "Back";
    case "overhead press":
    case "pystypunnerrus":
      return "Shoulders";
    case "deadlift":
    case "maastaveto":
      return "Full body";
    default:
      return "Unassigned";
  }
}
function read(key: string): Record<string, Group> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}
export const muscleKey = (user: string) => "treeni-groups:" + user;
export function Muscles({
  exercises,
  user,
}: {
  exercises: ExerciseSummary[];
  user: string;
}) {
  const key = muscleKey(user);
  const [choices, setChoices] = useState(() => read(key));
  const [warning, warn] = useState(false);
  const rows = exercises.filter(
    (e) => e.last.exercise.kind === "strength" && e.recentSets > 0,
  );
  if (!rows.length) return null;
  const chosen = (e: ExerciseSummary) =>
    groups.includes(choices[e.id])
      ? choices[e.id]
      : suggested(e.last.exercise.name);
  const total = rows.reduce((n, e) => n + e.recentSets, 0);
  const totals = groups
    .map((group) => ({
      group,
      count: rows.reduce(
        (n, e) => n + (chosen(e) === group ? e.recentSets : 0),
        0,
      ),
    }))
    .filter((r) => r.count)
    .sort((a, b) => b.count - a.count);
  return (
    <section className="card">
      <h2>{t("Muscle groups")}</h2>
      <p>
        {t(
          "Strength sets in the last 28 days. Each set counts toward one group.",
        )}
      </p>
      {totals.map(({ group, count }) => (
        <div key={group}>
          <div className="flex justify-between">
            <strong>{t(group)}</strong>
            <span>
              {fill("{count} sets · {percent}%", {
                count,
                percent: Math.round((100 * count) / total),
              })}
            </span>
          </div>
          <div className="muscle-bar">
            <div style={{ width: (100 * count) / total + "%" }} />
          </div>
        </div>
      ))}
      <details>
        <summary>{t("Adjust groups on this device")}</summary>
        {rows.map((e) => (
          <label key={e.id} className="mt-3 wrap-anywhere">
            {e.last.exercise.name}
            <select
              value={chosen(e)}
              onChange={(event) => {
                const next = {
                  ...choices,
                  [e.id]: event.target.value as Group,
                };
                setChoices(next);
                try {
                  localStorage.setItem(key, JSON.stringify(next));
                  warn(false);
                } catch {
                  warn(true);
                }
              }}
            >
              {groups.map((g) => (
                <option key={g} value={g}>
                  {t(g)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {warning && (
          <p role="alert">{t("Group choices could not be saved.")}</p>
        )}
      </details>
    </section>
  );
}
