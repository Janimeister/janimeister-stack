import type { Effort, Kind, Performed, WorkoutInput } from "../shared/training";
import { locale } from "./i18n";
import {
  numberText,
  parseKilometers,
  parseKilos,
  parseReps,
  parseSeconds,
  secondsText,
} from "./units";

/** What is typed in the two fields of a set, before it is checked. */
export type DraftSet = {
  done?: boolean;
  key: string;
  first: string;
  second: string;
};
export type DraftExercise = {
  key: string;
  name: string;
  kind: Kind;
  sets: DraftSet[];
};
export type Draft = {
  /** A save was tried, so the Worker may have it even without an answer. */
  sent?: boolean;
  startedAt?: number;
  durationSeconds?: number;
  restSeconds?: number;
  rest?: { set: string; until: number };
  id: string;
  date: string;
  effort: Effort | null;
  note: string;
  exercises: DraftExercise[];
};

/** The date where the member is, and not in UTC. */
export function localToday(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

// Zero is shown as an empty field, which means the same.
const optional = (value: number) =>
  value ? numberText(value / 1000, locale) : "";

export function toDraft(performed: Performed): DraftExercise {
  const pairs =
    performed.kind === "strength"
      ? performed.sets.map((s) => [optional(s.grams), String(s.reps)])
      : performed.sets.map((s) => [secondsText(s.seconds), optional(s.meters)]);
  return {
    key: crypto.randomUUID(),
    name: performed.name,
    kind: performed.kind,
    sets: pairs.map(([first, second]) => ({
      key: crypto.randomUUID(),
      first,
      second,
    })),
  };
}

export const emptySet = (): DraftSet => ({
  key: crypto.randomUUID(),
  first: "",
  second: "",
});

export const newDraft = (exercises: DraftExercise[] = []): Draft => ({
  id: crypto.randomUUID(),
  date: localToday(),
  effort: null,
  note: "",
  exercises,
});

/** Null for a field that has to be corrected. */
export function readSet(kind: Kind, set: DraftSet) {
  if (kind === "strength") {
    const grams = parseKilos(set.first);
    const reps = parseReps(set.second);
    return {
      first: grams !== null && grams <= 1_000_000 ? grams : null,
      second: reps && reps <= 1000 ? reps : null,
    };
  }
  const seconds = parseSeconds(set.first);
  const meters = parseKilometers(set.second);
  return {
    first: seconds && seconds <= 360_000 ? seconds : null,
    second: meters !== null && meters <= 1_000_000 ? meters : null,
  };
}

export function elapsed(draft: Draft, now = Date.now()) {
  if (draft.startedAt === undefined) return draft.durationSeconds;
  return (
    (draft.durationSeconds ?? 0) +
    Math.max(0, Math.floor((now - draft.startedAt) / 1000))
  );
}

/** Null if a field has to be corrected. */
export function toInput(draft: Draft): WorkoutInput | null {
  const exercises: Performed[] = [];
  const tracking = draft.exercises.some((e) => e.sets.some((s) => s.done));
  for (const { name, kind, sets } of draft.exercises) {
    const included = tracking ? sets.filter((s) => s.done) : sets;
    if (!included.length) continue;
    const read = included.map((set) => readSet(kind, set));
    if (read.some((s) => s.first === null || s.second === null)) return null;
    exercises.push(
      kind === "strength"
        ? {
            kind,
            name,
            sets: read.map((s) => ({ grams: s.first!, reps: s.second! })),
          }
        : {
            kind,
            name,
            sets: read.map((s) => ({ seconds: s.first!, meters: s.second! })),
          },
    );
  }
  const { date, effort, note } = draft;
  const timed = elapsed(draft);
  // A stopwatch that has barely run means that the workout was logged later.
  const durationSeconds =
    draft.startedAt !== undefined && timed! < 60 ? undefined : timed;
  if (durationSeconds !== undefined && durationSeconds > 604800) return null;
  return { date, effort, note: note.trim(), exercises, durationSeconds };
}

// An unsaved workout survives a reload, or a phone that closes the page during
// a long rest. Another member on the same device does not see it.
const prefix = "workout-draft:";
let kept: { user: string; draft: Draft } | null = null;

export function loadDraft(user: string): Draft | null {
  if (kept?.user === user) return kept.draft;
  try {
    const saved = localStorage.getItem(prefix + user);
    const draft = saved ? (JSON.parse(saved) as Draft) : null;
    return Array.isArray(draft?.exercises) ? draft : null;
  } catch {
    // Browser policy can block storage. The one in memory still works.
    return null;
  }
}

export function saveDraft(user: string, draft: Draft) {
  kept = { user, draft };
  try {
    localStorage.setItem(prefix + user, JSON.stringify(draft));
  } catch {
    // It stays in memory.
  }
}

export function clearDraft(user: string) {
  kept = null;
  try {
    localStorage.removeItem(prefix + user);
  } catch {
    // Nothing could be saved there either.
  }
}
