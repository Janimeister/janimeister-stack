import { maxSets } from "../shared/app";
import type { WorkoutInput } from "../shared/training";

/** The row in the file, counted like a spreadsheet does. */
export class RowError extends Error {
  readonly row: number;
  constructor(row: number) {
    super();
    this.row = row;
  }
}

function rows(text: string) {
  const delim = text.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
  const result: { number: number; cells: string[] }[] = [];
  let number = 0;
  let row: string[] = [],
    value = "",
    quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? "\n";
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (char === delim || char === "\n")) {
      row.push(value.trim());
      value = "";
      if (char === "\n") {
        number++;
        if (row.some(Boolean)) result.push({ number, cells: row });
        row = [];
      }
    } else value += char;
  }
  if (quoted || result.length < 2) throw new Error();
  return result;
}
const dateColumns = ["date", "start_time"];
const nameColumns = ["exercise", "exercise_title", "exercise_name"];
const timeColumns = ["duration_seconds", "seconds", "duration_s"];

function dateOf(stamp: string) {
  const iso = stamp.match(/^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:[T ]|$)/);
  if (iso) return iso[1];
  const parts = stamp.match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})\b/);
  if (!parts) throw new Error();
  const month =
    "jan feb mar apr may jun jul aug sep oct nov dec"
      .split(" ")
      .indexOf(parts[2].slice(0, 3).toLowerCase()) + 1;
  return (
    parts[3] +
    "-" +
    String(month).padStart(2, "0") +
    "-" +
    parts[1].padStart(2, "0")
  );
}
export function parseTracker(text: string, today: string, imperial: boolean) {
  const [{ cells: head }, ...data] = rows(text.replace(/^\uFEFF/, ""));
  const columns = head.map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/_$/, ""),
  );
  const has = (...keys: string[]) => columns.some((c) => keys.includes(c));
  if (
    !has(...dateColumns) ||
    !has(...nameColumns) ||
    !has("reps", ...timeColumns)
  )
    throw new Error();
  const workouts = new Map<string, WorkoutInput>();
  let empty = 0;
  const num = (s: string) => {
    if (!s) return 0;
    if (!/^\d+([.,]\d+)?$/.test(s)) throw new Error();
    return Number(s.replace(",", "."));
  };
  const add = (row: string[]) => {
    if (row.length !== head.length) throw new Error();
    const field = (...keys: string[]) =>
      row[columns.findIndex((key) => keys.includes(key))] ?? "";
    const stamp = field(...dateColumns);
    const date = dateOf(stamp);
    if (
      date > today ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw new Error();
    const name = field(...nameColumns)
      .normalize("NFC")
      .replace(/\s+/g, " ");
    if (!name || name.length > 60) throw new Error();
    const key = JSON.stringify([
      stamp,
      field("title", "workout_name", "workout_id"),
    ]);
    const workout: WorkoutInput = workouts.get(key) ?? {
      date,
      note: "",
      effort: null,
      exercises: [],
    };
    const reps = num(field("reps"));
    const seconds = Math.round(num(field(...timeColumns)));
    const grams = Math.round(
      1000 * num(field("weight_kg")) +
        453.59237 * num(field("weight_lbs", "weight_lb")) +
        (imperial ? 453.59237 : 1000) * num(field("weight")),
    );
    const meters = Math.round(
      num(field("distance_meters", "distance_m")) +
        1000 * num(field("distance_km")) +
        1609.344 * num(field("distance_miles")) +
        (imperial ? 1609.344 : 1000) * num(field("distance")),
    );
    if (
      !Number.isInteger(reps) ||
      reps > 1000 ||
      seconds > 360000 ||
      grams > 1000000 ||
      meters > 1000000 ||
      (reps && (meters || seconds)) ||
      (!reps && seconds && grams) ||
      (!reps && !seconds && meters)
    )
      throw new Error();
    // Other apps also export sets that were planned or failed.
    if (!reps && !seconds) {
      empty++;
      return;
    }
    const kind = reps ? "strength" : "endurance";
    let exercise = workout.exercises.find(
      (e) => e.kind === kind && e.name.toLowerCase() === name.toLowerCase(),
    );
    if (!exercise) {
      exercise =
        kind === "strength"
          ? { kind, name, sets: [] }
          : { kind, name, sets: [] };
      workout.exercises.push(exercise);
    }
    if (exercise.kind === "strength") exercise.sets.push({ grams, reps });
    else exercise.sets.push({ seconds, meters });
    workouts.set(key, workout);
  };
  for (const { number, cells } of data) {
    try {
      add(cells);
    } catch {
      throw new RowError(number);
    }
    if (workouts.size > 250) throw new Error();
  }
  if (
    !workouts.size ||
    [...workouts.values()].some(
      ({ exercises }) =>
        exercises.length > 30 ||
        exercises.reduce((n, e) => n + e.sets.length, 0) > maxSets,
    )
  )
    throw new Error();
  return {
    workouts: [...workouts].map(([key, input]) => ({ key, input })),
    empty,
  };
}

// Stable IDs let an interrupted upload resume without replacing subsequent edits.
export async function importId(user: string, key: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(["treeni-csv", user, key])),
  );
  const hex = Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}
