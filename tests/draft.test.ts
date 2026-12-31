import { expect, test, vi } from "vitest";
import { newDraft, toDraft, toInput } from "../src/draft";

// The dictionary sets the language of the page, which these tests lack.
vi.mock("../src/i18n", () => ({ locale: "en" }));

const squat = toDraft({
  kind: "strength",
  name: "Squat",
  sets: [{ reps: 5, grams: 60_000 }],
});

test("only a workout that was timed gets a duration", () => {
  vi.useFakeTimers();
  try {
    const draft = newDraft([squat]);
    vi.advanceTimersByTime(3_600_000);
    expect(toInput(draft)?.durationSeconds).toBeUndefined();

    const timed = { ...draft, startedAt: Date.now() };
    vi.advanceTimersByTime(59_000);
    // Someone who checks the sets afterwards takes seconds, not a workout.
    expect(toInput(timed)?.durationSeconds).toBeUndefined();
    vi.advanceTimersByTime(1_000);
    expect(toInput(timed)?.durationSeconds).toBe(60);
    expect(toInput({ ...timed, durationSeconds: 600 })?.durationSeconds).toBe(
      660,
    );
    // A typed duration is kept as it is.
    expect(toInput({ ...draft, durationSeconds: 30 })?.durationSeconds).toBe(
      30,
    );
  } finally {
    vi.useRealTimers();
  }
});
