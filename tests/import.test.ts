import { expect, test } from "vitest";
import { importId, parseTracker, RowError } from "../src/import-csv";
const today = "2026-03-04";
test("tracker CSV accepts quotes, decimal commas and timed sets", () => {
  const { workouts: input } = parseTracker(
    'start_time;title;exercise_title;weight_kg;reps;duration_seconds;distance_meters\r\n2 Mar 2026 10:00;A;"Squat, wide";62,5;6;;\r\n2 Mar 2026 10:00;A;Running;;;900;2400',
    today,
    true,
  );
  expect(input).toHaveLength(1);
  expect(input[0].input).toMatchObject({
    date: "2026-03-02",
    exercises: [
      { name: "Squat, wide", sets: [{ grams: 62500, reps: 6 }] },
      { name: "Running", sets: [{ seconds: 900, meters: 2400 }] },
    ],
  });
});
test("imperial weights and per-account import keys", async () => {
  const {
    workouts: [workout],
  } = parseTracker(
    "Date,Exercise Name,Weight,Reps\n2026-02-01,Squat,100,6",
    today,
    true,
  );
  expect(workout.input.exercises[0].sets[0]).toEqual({ grams: 45359, reps: 6 });
  const id = await importId("alice", workout.key);
  expect(await importId("alice", workout.key)).toBe(id);
  expect(await importId("bob", workout.key)).not.toBe(id);
});
test.each([
  "2026-02-30,Squat,1,6",
  "2026-02-01,Squat,1,-1",
  "2027-01-01,Squat,1,6",
])("reject bad row %s", (line) => {
  let error: unknown;
  try {
    parseTracker(
      "Date,Exercise Name,Weight,Reps\n2026-02-01,Squat,1,5\n\n" + line,
      today,
      false,
    );
  } catch (thrown) {
    error = thrown;
  }
  // The header is row 1, and the empty row counts too.
  expect(error).toBeInstanceOf(RowError);
  expect((error as RowError).row).toBe(4);
});

test("sets where nothing was done are left out and counted", () => {
  const head = "Date,Exercise Name,Weight,Reps,Seconds,Distance\n";
  const { workouts, empty } = parseTracker(
    head + "2026-02-01,Squat,75,5,0,0\n2026-02-01,Squat,75,0,0,0",
    today,
    false,
  );
  expect(empty).toBe(1);
  expect(workouts).toHaveLength(1);
  expect(workouts[0].input.exercises[0].sets).toEqual([
    { grams: 75000, reps: 5 },
  ]);
  // A distance without a time is something, so it isn't dropped quietly.
  expect(() =>
    parseTracker(head + "2026-02-01,Running,0,0,0,5", today, false),
  ).toThrow(RowError);
});

test.each([
  ["no sets", "Date,Exercise Name,Reps\n2026-02-01,Squat,0"],
  ["a missing column", "Day,Exercise Name,Reps\n2026-02-01,Squat,5"],
  [
    "too many sets",
    "Date,Exercise Name,Reps" + "\n2026-02-01,Squat,5".repeat(500),
  ],
])("a file with %s is not blamed on one row", (_, text) => {
  expect(() => parseTracker(text, today, false)).toThrow();
  expect(() => parseTracker(text, today, false)).not.toThrow(RowError);
});
