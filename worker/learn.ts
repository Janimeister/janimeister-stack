import type {
  Advice,
  Effort,
  EnduranceSet,
  ExerciseSummary,
  Insight,
  InsightKind,
  Performed,
  StrengthSet,
  Suggestion,
  Training,
  Unit,
} from "../shared/training";
import { insightKinds } from "../shared/training";

// Everything here is worked out from the member's own workouts each time, so
// a corrected or deleted workout changes what the app has learned right away.

/** One workout, with an exercise's ID next to what was done. */
export type Session = {
  date: string;
  effort: Effort | null;
  exercises: { id: string; performed: Performed }[];
};
type Past = { date: string; effort: Effort | null; performed: Performed };

export const dayNumber = (date: string) => Date.parse(date) / 86_400_000;
const dateOf = (day: number) =>
  new Date(day * 86_400_000).toISOString().slice(0, 10);
/** 0 is Monday. */
const weekday = (day: number) => (day + 3) % 7;
const week = (day: number) => Math.floor((day + 3) / 7);
const round = (value: number, step: number) => Math.round(value / step) * step;
/** The lower of the two middle values, so the result is one that happened. */
function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number | undefined;
}
const gaps = (days: number[]) =>
  days.slice(1).map((day, i) => Math.abs(day - days[i]));
const average = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Epley's estimate of the heaviest single lift, in kilograms. */
const oneRepMax = ({ grams, reps }: StrengthSet) =>
  (grams / 1000) * (reps === 1 ? 1 : 1 + reps / 30);

/** One number per workout, in whichever unit the member mostly records. */
export function progress(past: Past[]): ExerciseSummary["progress"] {
  const values = past.map(({ date, performed }) => {
    if (performed.kind === "strength")
      return {
        date,
        main: Math.max(...performed.sets.map(oneRepMax)),
        other: Math.max(...performed.sets.map((set) => set.reps)),
      };
    const sum = (key: keyof EnduranceSet) =>
      performed.sets.reduce((total, set) => total + set[key], 0);
    return { date, main: sum("meters") / 1000, other: sum("seconds") / 60 };
  });
  const main = values.filter((v) => v.main > 0).length * 2 >= values.length;
  const units: [Unit, Unit] =
    past[0].performed.kind === "strength" ? ["kg", "reps"] : ["km", "min"];
  return {
    unit: units[main ? 0 : 1],
    points: values
      .map((v) => ({
        date: v.date,
        value: Math.round((main ? v.main : v.other) * 10) / 10,
      }))
      .filter((point) => point.value > 0),
  };
}

const heaviest = (sets: StrengthSet[]) =>
  Math.max(...sets.map((set) => set.grams));
const fewestReps = (sets: StrengthSet[]) => {
  const top = heaviest(sets);
  return Math.min(...sets.filter((s) => s.grams === top).map((s) => s.reps));
};

/** How this member usually adds weight, from the times they did. */
function habits(sessions: StrengthSet[][]) {
  const steps: number[] = [];
  const stays: number[] = [];
  const reps: number[] = [];
  let stay = 1;
  for (let i = 1; i < sessions.length; i++) {
    const change = heaviest(sessions[i]) - heaviest(sessions[i - 1]);
    if (change > 0) {
      steps.push(change);
      stays.push(stay);
      reps.push(fewestReps(sessions[i - 1]));
    }
    stay = change === 0 ? stay + 1 : 1;
  }
  const top = heaviest(sessions[sessions.length - 1]);
  const usual = median(steps) ?? (top < 20_000 ? 1000 : 2500);
  const most = Math.max(Math.floor(top / 5000) * 500, 2500);
  return {
    step: Math.min(usual, most),
    // How many workouts they do with one weight before adding more.
    patience: median(stays) ?? 2,
    // A missed target must not lower the target for that same workout.
    goal:
      median(reps) ??
      median(sessions.slice(-7, -1).map(fewestReps)) ??
      fewestReps(sessions[0]),
    stay,
  };
}

function nextStrength(
  past: { effort: Effort | null; sets: StrengthSet[] }[],
): [Advice, StrengthSet[]] {
  const { effort, sets } = past[past.length - 1];
  if (effort === "hard") return ["repeat", sets];
  const top = heaviest(sets);
  const fewest = fewestReps(sets);
  if (top > 0) {
    const { step, patience, goal, stay } = habits(past.map((p) => p.sets));
    if (fewest >= goal) {
      if (stay < patience && effort !== "easy") return ["repeat", sets];
      return [
        "heavier",
        sets.map((s) => (s.grams === top ? { ...s, grams: top + step } : s)),
      ];
    }
  }
  // One more in the first of the weakest sets.
  const weakest = sets.findIndex((s) => s.grams === top && s.reps === fewest);
  return [
    "reps",
    sets.map((s, i) => (i === weakest ? { ...s, reps: s.reps + 1 } : s)),
  ];
}

const scaled = (sets: EnduranceSet[], by: number) =>
  sets.map(({ seconds, meters }) => ({
    seconds: Math.max(round(seconds * by, seconds < 600 ? 5 : 60), 1),
    meters: round(meters * by, meters < 1000 ? 10 : 100),
  }));

export function nextSets(past: Past[], today: string): ExerciseSummary["next"] {
  const last = past[past.length - 1];
  const { performed } = last;
  const usual = median(gaps(past.map((p) => dayNumber(p.date)))) ?? 7;
  const away = dayNumber(today) - dayNumber(last.date);
  const ease = away > Math.max(21, usual * 3);
  if (performed.kind === "endurance") {
    const longer = !ease && last.effort === "easy";
    return {
      advice: ease ? "ease" : longer ? "longer" : "repeat",
      exercise: {
        ...performed,
        sets:
          ease || longer
            ? scaled(performed.sets, ease ? 0.8 : 1.1)
            : performed.sets,
      },
    };
  }
  if (ease)
    return {
      advice: "ease",
      exercise: {
        ...performed,
        sets: performed.sets.map((s) =>
          s.grams
            ? { ...s, grams: round(s.grams * 0.9, 500) }
            : { ...s, reps: Math.max(Math.floor(s.reps * 0.8), 1) },
        ),
      },
    };
  const [advice, sets] = nextStrength(
    past.flatMap(({ effort, performed }) =>
      performed.kind === "strength" ? [{ effort, sets: performed.sets }] : [],
    ),
  );
  return { advice, exercise: { ...performed, sets } };
}

/**
 * Groups similar workouts into routines and picks the one that fits today best:
 * one that is usually done on this weekday, or whose usual rest has passed.
 */
export function suggest(sessions: Session[], today: string): Suggestion | null {
  const now = dayNumber(today);
  const recent = sessions
    .filter((s) => now - dayNumber(s.date) <= 120)
    .reverse();
  const newest = recent[0];
  if (!newest || newest.date >= today) return null;
  const routines: { exercises: string[]; days: number[] }[] = [];
  for (const session of recent) {
    const ids = [...new Set(session.exercises.map((e) => e.id))];
    const day = dayNumber(session.date);
    const match = routines.find(({ exercises }) => {
      const shared = ids.filter((id) => exercises.includes(id)).length;
      return shared * 2 >= new Set([...ids, ...exercises]).size;
    });
    if (match) match.days.push(day);
    else routines.push({ exercises: ids, days: [day] });
  }
  const scored = routines.map(({ exercises, days }) => {
    const passed = now - days[0];
    const usual = Math.max(median(gaps(days)) ?? 7, 1);
    const same = days.filter((d) => weekday(d) === weekday(now)).length;
    const share = days.length < 3 ? 0 : same / days.length;
    // One that was given up long ago should not come back.
    const old = passed > Math.max(45, usual * 4) ? 2 : 0;
    const often = days.length / recent.length;
    return {
      exercises,
      score: Math.min(passed / usual, 1.5) + share + often / 2 - old,
      reason: (share >= 0.5
        ? { kind: "weekday" }
        : days.length > 1
          ? { kind: "gap", days: passed, usual }
          : { kind: "last" }) satisfies Suggestion["reason"],
    };
  });
  const { exercises, reason } = scored.reduce((best, next) =>
    next.score > best.score ? next : best,
  );
  return { exercises, reason };
}

export function weeklyStats(
  sessions: Session[],
  today: string,
): Omit<Training["stats"], "total"> {
  const now = week(dayNumber(today));
  const days: Record<string, number> = {};
  const counts = new Map<number, number>();
  for (const { date } of sessions) {
    days[date] = (days[date] ?? 0) + 1;
    const w = week(dayNumber(date));
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const at = (w: number) => counts.get(w) ?? 0;
  const first = sessions.length ? week(dayNumber(sessions[0].date)) : now;
  // This week is not over, so it cannot say what is usual yet.
  const full = Array.from(
    { length: Math.min(now - first, 8) },
    (_, i) => now - 1 - i,
  );
  let streak = 0;
  for (let w = at(now) ? now : now - 1; at(w); w--) streak++;
  return {
    days,
    trainedToday: sessions.some((s) => s.date === today),
    thisWeek: at(now),
    usual: full.length < 2 ? null : median(full.map(at)) || null,
    streak,
    weeks: Array.from({ length: 12 }, (_, i) => {
      const w = now - 11 + i;
      return { start: dateOf(w * 7 - 3), workouts: at(w) };
    }),
  };
}

function exerciseInsight(
  name: string,
  { unit, points }: ExerciseSummary["progress"],
  now: number,
): Insight[] {
  const found: Insight[] = [];
  if (points.length < 4) return found;
  const days = points.map((p) => dayNumber(p.date));
  const last = points[points.length - 1];
  const since = now - days[days.length - 1];
  const previous = Math.max(...points.slice(0, -1).map((p) => p.value));
  if (since <= 14 && last.value > previous)
    found.push({
      kind: "record",
      exercise: name,
      unit,
      value: last.value,
      previous,
    });
  const usual = median(gaps(days))!;
  if (since > Math.max(14, usual * 2.5) && since <= 90)
    found.push({ kind: "overdue", exercise: name, days: since });
  // A trend needs enough workouts, spread over at least three weeks.
  const window = points.filter((_, i) => now - days[i] <= 42);
  if (window.length < 4 || since > 14) return found;
  const span = dayNumber(last.date) - dayNumber(window[0].date);
  if (span < 21) return found;
  const weeks = Math.round(span / 7);
  const values = window.map((p) => p.value);
  const half = Math.ceil(values.length / 2);
  const percent = Math.round(
    (average(values.slice(-2)) / average(values.slice(0, 2)) - 1) * 100,
  );
  if (percent >= 5)
    found.push({ kind: "progress", exercise: name, percent, weeks });
  else if (
    Math.max(...values.slice(half)) <= Math.max(...values.slice(0, half))
  )
    found.push({ kind: "plateau", exercise: name, weeks });
  return found;
}

const setCount = (session: Session) =>
  session.exercises.reduce((sum, e) => sum + e.performed.sets.length, 0);

export function insights(
  sessions: Session[],
  exercises: { name: string; progress: ExerciseSummary["progress"] }[],
  today: string,
  hidden: InsightKind[],
): Insight[] {
  const now = dayNumber(today);
  const all = exercises.flatMap(({ name, progress }) =>
    exerciseInsight(name, progress, now),
  );
  const rated = sessions
    .filter((s) => s.effort && now - dayNumber(s.date) <= 14)
    .slice(-3);
  if (rated.length === 3 && rated.every((s) => s.effort === "hard"))
    all.push({ kind: "tired" });

  const inWeek = (back: number) =>
    sessions.filter((s) => week(dayNumber(s.date)) === week(now) - back);
  const sets = (back: number) =>
    inWeek(back).reduce((sum, s) => sum + setCount(s), 0);
  const before = [1, 2, 3, 4].map(sets);
  const normal = average(before);
  if (before.filter(Boolean).length >= 3 && normal >= 8) {
    const percent = Math.round((sets(0) / normal - 1) * 100);
    if (percent >= 50) all.push({ kind: "jump", percent });
  }

  const { streak } = weeklyStats(sessions, today);
  if (streak >= 3) all.push({ kind: "streak", weeks: streak });

  // Whole weeks before this one, so that each weekday has had its turn.
  const past = sessions.filter((s) => {
    const back = week(now) - week(dayNumber(s.date));
    return back >= 1 && back <= 8;
  });
  const active = new Set(past.map((s) => week(dayNumber(s.date)))).size;
  if (active >= 3) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter(
      (d) =>
        new Set(
          past
            .filter((s) => weekday(dayNumber(s.date)) === d)
            .map((s) => s.date),
        ).size *
          2 >
        active,
    );
    if (days.length && days.length < 6) all.push({ kind: "rhythm", days });
  }

  // The most useful first, two of a kind at most, and one for each exercise.
  const shown: Insight[] = [];
  for (const kind of insightKinds) {
    if (hidden.includes(kind)) continue;
    let count = 0;
    for (const item of all) {
      if (item.kind !== kind || count === 2) continue;
      if (
        "exercise" in item &&
        shown.some((s) => "exercise" in s && s.exercise === item.exercise)
      )
        continue;
      shown.push(item);
      count++;
    }
  }
  return shown.slice(0, 6);
}

/** Everything the app has learned. The sessions are in order, oldest first. */
export function learn(
  sessions: Session[],
  today: string,
  hidden: InsightKind[],
): Omit<Training, "coach" | "stats"> & {
  stats: Omit<Training["stats"], "total">;
} {
  const now = dayNumber(today);
  const byExercise = new Map<string, Past[]>();
  for (const { date, effort, exercises } of sessions)
    for (const { id, performed } of exercises) {
      const past = byExercise.get(id) ?? [];
      past.push({ date, effort, performed });
      byExercise.set(id, past);
    }
  // Recent workouts count more, and so do those on the same day of the week.
  const likely = (past: Past[]) =>
    past.reduce((sum, { date }) => {
      const day = dayNumber(date);
      const same = weekday(day) === weekday(now) ? 2 : 1;
      return sum + same * 0.5 ** (Math.max(now - day, 0) / 30);
    }, 0);
  const exercises = [...byExercise]
    .map(([id, past]) => {
      const last = past[past.length - 1];
      return {
        score: likely(past),
        summary: {
          id,
          recentSets: past.reduce((total, row) => {
            const age = now - dayNumber(row.date);
            return (
              total + (age >= 0 && age < 28 ? row.performed.sets.length : 0)
            );
          }, 0),
          sessions: past.length,
          last: { date: last.date, exercise: last.performed },
          next: nextSets(past, today),
          progress: progress(past),
        },
      };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ summary }) => summary);
  return {
    exercises,
    suggestion: suggest(sessions, today),
    insights: insights(
      sessions,
      exercises.map((e) => ({
        name: e.last.exercise.name,
        progress: e.progress,
      })),
      today,
      hidden,
    ),
    hidden,
    stats: weeklyStats(sessions, today),
  };
}
