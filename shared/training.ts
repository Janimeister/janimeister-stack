import { z } from "zod";
import { maxSets } from "./app";

export const efforts = ["easy", "right", "hard"] as const;
export type Effort = (typeof efforts)[number];

// Whole grams, seconds and meters, so that nothing is lost to rounding.
const strengthSet = z.strictObject({
  reps: z.int().min(1).max(1000),
  // Zero for the weight of your own body.
  grams: z.int().min(0).max(1_000_000),
});
const enduranceSet = z.strictObject({
  seconds: z.int().min(1).max(360_000),
  // Zero when there is no distance.
  meters: z.int().min(0).max(1_000_000),
});
export type StrengthSet = z.infer<typeof strengthSet>;
export type EnduranceSet = z.infer<typeof enduranceSet>;

const exerciseName = z
  .string()
  .transform((name) => name.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1).max(60));
export const exerciseRename = z.strictObject({ name: exerciseName });

export const workoutInput = z
  .strictObject({
    date: z.iso.date(),
    effort: z.enum(efforts).nullable(),
    durationSeconds: z.int().min(0).max(604800).optional(),
    note: z.string().trim().max(500),
    exercises: z
      .array(
        z.discriminatedUnion("kind", [
          z.strictObject({
            kind: z.literal("strength"),
            name: exerciseName,
            sets: z.array(strengthSet).min(1),
          }),
          z.strictObject({
            kind: z.literal("endurance"),
            name: exerciseName,
            sets: z.array(enduranceSet).min(1),
          }),
        ]),
      )
      .min(1)
      .max(30),
  })
  .refine(
    ({ exercises }) =>
      exercises.reduce((sum, { sets }) => sum + sets.length, 0) <= maxSets,
  );
export type WorkoutInput = z.infer<typeof workoutInput>;
export type Performed = WorkoutInput["exercises"][number];
export type Kind = Performed["kind"];
export type Workout = WorkoutInput & { id: string };

export type WorkoutPage = { workouts: Workout[]; next: number | null };
export const workoutPage = z.strictObject({
  page: z.coerce.number().int().min(0).max(1e6).default(0),
});
/** The date where the member is, which the Worker cannot know. */
export const localDate = z.strictObject({ today: z.iso.date() });

export const insightKinds = [
  "tired",
  "jump",
  "record",
  "plateau",
  "overdue",
  "progress",
  "streak",
  "rhythm",
] as const;
export type InsightKind = (typeof insightKinds)[number];
export type Unit = "kg" | "reps" | "km" | "min";
export type Insight =
  | { kind: "tired" }
  | { kind: "jump"; percent: number }
  | {
      kind: "record";
      exercise: string;
      unit: Unit;
      value: number;
      previous: number;
    }
  | { kind: "plateau"; exercise: string; weeks: number }
  | { kind: "overdue"; exercise: string; days: number }
  | { kind: "progress"; exercise: string; percent: number; weeks: number }
  | { kind: "streak"; weeks: number }
  // 0 is Monday.
  | { kind: "rhythm"; days: number[] };

/** Why the next sets are what they are. */
export type Advice = "heavier" | "reps" | "longer" | "repeat" | "ease";

export type ExerciseSummary = {
  id: string;
  recentSets: number;
  sessions: number;
  last: { date: string; exercise: Performed };
  next: { advice: Advice; exercise: Performed };
  progress: { unit: Unit; points: { date: string; value: number }[] };
};
export type Suggestion = {
  exercises: string[];
  reason:
    | { kind: "weekday" }
    | { kind: "gap"; days: number; usual: number }
    | { kind: "last" };
};
export type CoachReview = {
  created: string;
  summary: string;
  tips: { title: string; detail: string }[];
};
export type Training = {
  // The likeliest choices for today first.
  exercises: ExerciseSummary[];
  suggestion: Suggestion | null;
  insights: Insight[];
  hidden: InsightKind[];
  stats: {
    total: number;
    days: Record<string, number>;
    trainedToday: boolean;
    thisWeek: number;
    // Null until there are two full weeks to learn from.
    usual: number | null;
    streak: number;
    weeks: { start: string; workouts: number }[];
  };
  // Null unless an administrator has turned the AI coach on.
  coach: { left: number; review: CoachReview | null } | null;
};

export const templateInput = z
  .strictObject({ name: exerciseName, exercises: workoutInput.shape.exercises })
  .refine(
    ({ exercises }) =>
      exercises.reduce((n, e) => n + e.sets.length, 0) <= maxSets,
  );
export type Template = z.infer<typeof templateInput>;
