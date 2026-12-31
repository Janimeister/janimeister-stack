import { expect, test } from "vitest";
import type { Effort, Performed, StrengthSet } from "../shared/training";
import {
  dayNumber,
  learn,
  nextSets,
  suggest,
  type Session,
} from "../worker/learn";

const day = (start: string, add: number) =>
  new Date((dayNumber(start) + add) * 86_400_000).toISOString().slice(0, 10);
const lift = (name: string, kg: number, reps: number[]): Performed => ({
  kind: "strength",
  name,
  sets: reps.map((r) => ({ reps: r, grams: kg * 1000 })),
});
const run = (minutes: number, km: number): Performed => ({
  kind: "endurance",
  name: "Run",
  sets: [{ seconds: minutes * 60, meters: km * 1000 }],
});
const session = (
  date: string,
  performed: Performed[],
  effort: Effort | null = null,
): Session => ({
  date,
  effort,
  exercises: performed.map((p) => ({ id: p.name, performed: p })),
});
// A Monday.
const monday = "2026-10-05";

/** The advice after doing these, a few days apart. */
function advice(
  history: [kg: number, reps: number[], effort?: Effort][],
  away = 3,
) {
  const past = history.map(([kg, reps, effort], i) => ({
    date: day(monday, i * 3),
    effort: effort ?? null,
    performed: lift("Squat", kg, reps),
  }));
  const next = nextSets(past, day(monday, (history.length - 1) * 3 + away));
  const sets = next.exercise.sets as StrengthSet[];
  return [next.advice, sets.map((s) => [s.grams / 1000, s.reps])];
}

test("a first workout is repeated before adding weight", () => {
  expect(advice([[60, [8, 8]]])).toEqual([
    "repeat",
    [
      [60, 8],
      [60, 8],
    ],
  ]);
  expect(
    advice([
      [60, [8]],
      [60, [8]],
    ]),
  ).toEqual(["heavier", [[62.5, 8]]]);
  // A light weight goes up by less.
  expect(
    advice([
      [10, [8]],
      [10, [8]],
    ]),
  ).toEqual(["heavier", [[11, 8]]]);
});

test("a drop in reps does not lower its own target", () => {
  expect(
    advice([
      [100, [10]],
      [100, [5], "right"],
    ]),
  ).toEqual(["reps", [[100, 6]]]);
});

test("how the workout felt changes the advice", () => {
  expect(advice([[60, [8], "easy"]])).toEqual(["heavier", [[62.5, 8]]]);
  expect(
    advice([
      [60, [8]],
      [60, [8], "hard"],
    ]),
  ).toEqual(["repeat", [[60, 8]]]);
});

test("the step and the patience come from the member's own history", () => {
  // Adds 5 kg after every third workout.
  const steady: [number, number[]][] = [50, 55, 60].flatMap((kg) =>
    Array.from({ length: 3 }, (): [number, number[]] => [kg, [5, 5]]),
  );
  expect(advice(steady)).toEqual([
    "heavier",
    [
      [65, 5],
      [65, 5],
    ],
  ]);
  expect(advice(steady.slice(0, -1))[0]).toBe("repeat");
});

test("missing reps come before more weight", () => {
  expect(
    advice([
      [60, [8, 8]],
      [60, [8, 8]],
      [60, [8, 6]],
    ]),
  ).toEqual([
    "reps",
    [
      [60, 8],
      [60, 7],
    ],
  ]);
});

test("only the heaviest sets go up, and never by a huge jump", () => {
  const past = [60, 90].map((kg, i) => ({
    date: day(monday, i * 3),
    effort: "easy" as const,
    performed: {
      ...lift("Squat", kg, [5]),
      sets: [
        { reps: 5, grams: 40_000 },
        { reps: 5, grams: kg * 1000 },
      ],
    } as Performed,
  }));
  expect(nextSets(past, day(monday, 6)).exercise.sets).toEqual([
    { reps: 5, grams: 40_000 },
    { reps: 5, grams: 99_000 },
  ]);
});

test("a long break eases back in, by the member's own rhythm", () => {
  expect(
    advice(
      [
        [60, [8]],
        [60, [8]],
      ],
      30,
    ),
  ).toEqual(["ease", [[54, 8]]]);
  const monthly = [0, 30, 60].map((d) => ({
    date: day(monday, d),
    effort: null,
    performed: lift("Squat", 60, [8]),
  }));
  expect(nextSets(monthly, day(monday, 90)).advice).toBe("heavier");
});

test("body weight adds a rep and easy endurance goes longer", () => {
  expect(advice([[0, [8, 6, 6]]])).toEqual([
    "reps",
    [
      [0, 8],
      [0, 7],
      [0, 6],
    ],
  ]);
  const past = { date: monday, effort: "easy" as const, performed: run(30, 5) };
  expect(nextSets([past], day(monday, 2))).toMatchObject({
    advice: "longer",
    exercise: { sets: [{ seconds: 1980, meters: 5500 }] },
  });
});

const legs = [lift("Squat", 60, [5]), lift("Deadlift", 80, [5])];
const upper = [lift("Bench press", 50, [5]), lift("Row", 40, [8])];

test("the suggestion follows weekdays", () => {
  const sessions = [0, 1, 2, 3].flatMap((w) => [
    session(day(monday, w * 7), legs),
    session(day(monday, w * 7 + 3), upper),
  ]);
  expect(suggest(sessions, day(monday, 28))).toEqual({
    exercises: ["Squat", "Deadlift"],
    reason: { kind: "weekday" },
  });
  expect(suggest(sessions, day(monday, 31))?.exercises).toEqual([
    "Bench press",
    "Row",
  ]);
  // Nothing more on a day that already has a workout.
  expect(suggest(sessions, day(monday, 24))).toBeNull();
  expect(suggest([], monday)).toBeNull();
});

test("the suggestion follows a rotation without fixed weekdays", () => {
  const sessions = [0, 2, 4, 6, 8, 10].map((d, i) =>
    session(day(monday, d), i % 2 ? upper : legs),
  );
  expect(suggest(sessions, day(monday, 12))).toEqual({
    exercises: ["Squat", "Deadlift"],
    reason: { kind: "gap", days: 4, usual: 4 },
  });
});

test("small changes to a routine keep it, and an old routine stays away", () => {
  const sessions = [
    session(day(monday, 0), [run(30, 5)]),
    session(day(monday, 7), [run(30, 5)]),
    ...[60, 64, 68].map((d) => session(day(monday, d), legs)),
    session(day(monday, 72), [...legs, lift("Plank", 0, [1])]),
  ];
  expect(suggest(sessions, day(monday, 74))?.exercises).toEqual([
    "Squat",
    "Deadlift",
    "Plank",
  ]);
});

const kinds = (sessions: Session[], today: string) =>
  learn(sessions, today, []).insights.map((i) => i.kind);

test("too few workouts give no insights", () => {
  expect(kinds([], monday)).toEqual([]);
  expect(
    kinds(
      [session(monday, legs), session(day(monday, 2), legs)],
      day(monday, 3),
    ),
  ).toEqual([]);
});

test("insights tell a record from a plateau", () => {
  const weekly = (weights: number[]) =>
    weights.map((kg, w) =>
      session(day(monday, w * 7), [lift("Squat", kg, [5])]),
    );
  const today = day(monday, 36);
  expect(learn(weekly([50, 52, 54, 56, 58, 60]), today, []).insights).toEqual([
    {
      kind: "record",
      exercise: "Squat",
      unit: "kg",
      value: 70,
      previous: 67.7,
    },
    { kind: "streak", weeks: 6 },
    { kind: "rhythm", days: [0] },
  ]);
  const flat = weekly([60, 60, 60, 60, 60, 60]);
  expect(learn(flat, today, []).insights[0]).toEqual({
    kind: "plateau",
    exercise: "Squat",
    weeks: 5,
  });
  // A hidden kind stays away.
  expect(learn(flat, today, ["plateau"]).insights.map((i) => i.kind)).toEqual([
    "streak",
    "rhythm",
  ]);
});

test("insights notice a forgotten exercise, a hard spell and a sudden jump", () => {
  const sets = [5, 5, 5, 5];
  const base = [0, 1, 2, 3].flatMap((w) => [
    session(day(monday, w * 7), [lift("Squat", 60, sets)]),
    session(day(monday, w * 7 + 3), [lift("Row", 40, sets)]),
  ]);
  const later = [28, 29, 30, 31].map((d) =>
    session(day(monday, d), [lift("Squat", 60, sets)], "hard"),
  );
  const found = learn([...base, ...later], day(monday, 45), []).insights;
  expect(found).toContainEqual({ kind: "overdue", exercise: "Row", days: 21 });
  expect(kinds([...base, ...later], day(monday, 32)).slice(0, 2)).toEqual([
    "tired",
    "jump",
  ]);
});

test("weeks start on Monday, and this week cannot break a streak yet", () => {
  const sessions = [0, 6, 7, 9, 14].map((d) => session(day(monday, d), legs));
  const { stats } = learn(sessions, day(monday, 21), []);
  expect(stats).toMatchObject({ thisWeek: 0, usual: 2, streak: 3 });
  expect(stats.weeks.at(-1)).toEqual({ start: "2026-10-26", workouts: 0 });
  expect(stats.weeks.slice(-4, -1).map((w) => w.workouts)).toEqual([2, 2, 1]);
});

test("progress uses the unit that most workouts have", () => {
  const learned = learn(
    [
      session(monday, [run(30, 5), lift("Pull-up", 0, [6, 8])]),
      session(day(monday, 2), [run(20, 0), lift("Pull-up", 5, [5])]),
      session(day(monday, 4), [run(35, 6), lift("Pull-up", 0, [9])]),
    ],
    day(monday, 5),
    [],
  );
  expect(learned.exercises.map((e) => e.progress)).toEqual([
    {
      unit: "km",
      points: [
        { date: monday, value: 5 },
        { date: "2026-10-09", value: 6 },
      ],
    },
    {
      unit: "reps",
      points: [
        { date: monday, value: 8 },
        { date: "2026-10-07", value: 5 },
        { date: "2026-10-09", value: 9 },
      ],
    },
  ]);
});

test("the calendar counts multiple workouts on the same local day", () => {
  const a = session(monday, [lift("Squat", 50, [5])]);
  expect(learn([a, a], monday, []).stats.days).toEqual({ [monday]: 2 });
});
