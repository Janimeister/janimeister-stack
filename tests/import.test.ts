import { expect, test } from "vitest";
import { importId, parseTracker } from "../src/import-csv";
const today = "2026-03-04";
test("tracker CSV accepts quotes, decimal commas and timed sets", () => {
  const input = parseTracker(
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
  const [workout] = parseTracker(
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
  "2026-02-01,Squat,1,0",
])("reject bad row %s", (line) => {
  expect(() =>
    parseTracker("Date,Exercise Name,Weight,Reps\n" + line, today, false),
  ).toThrow();
});
