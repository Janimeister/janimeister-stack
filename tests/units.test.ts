import { expect, test } from "vitest";
import {
  parseKilos,
  parseReps,
  parseSeconds,
  secondsText,
  setsText,
} from "../src/units";

test.each([
  ["62.5", 62_500],
  [" 62,5 ", 62_500],
  ["", 0],
  ["0", 0],
  ["-5", null],
  ["1e3", null],
  ["1,000.5", null],
  ["heavy", null],
])("%j kilograms is %j grams", (text, grams) => {
  expect(parseKilos(text)).toBe(grams);
});

test.each([
  ["25", 1500],
  ["25,5", 1530],
  ["25:30", 1530],
  ["1:05:00", 3900],
  ["75:00", 4500],
  ["25:3", null],
  ["1:75:00", null],
  ["", null],
  [":30", null],
])("%j minutes is %j seconds", (text, seconds) => {
  expect(parseSeconds(text)).toBe(seconds);
});

test("a shown time can be read again", () => {
  for (const seconds of [5, 60, 1530, 3900, 7265])
    expect(parseSeconds(secondsText(seconds))).toBe(seconds);
  expect(parseReps("8,5")).toBeNull();
});

test("sets with the same weight share a line", () => {
  const words = { reps: "toistoa" };
  const sets = [60, 60, 52.5, 0].map((kg, i) => ({
    reps: 8 - i,
    grams: kg * 1000,
  }));
  expect(setsText({ kind: "strength", name: "Squat", sets }, "fi", words)).toBe(
    "60 kg × 8, 7 · 52,5 kg × 6 · 5 toistoa",
  );
});
