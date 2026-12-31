import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  efforts,
  insightKinds,
  type Performed,
  type Kind,
} from "../../shared/training";
import { user } from "./schema";

const date = (key: string) => integer(key, { mode: "timestamp_ms" });
const owner = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const exercise = sqliteTable(
  "exercise",
  {
    id: text("id").primaryKey(),
    userId: owner(),
    name: text("name").notNull(),
    // The name in lower case, so that "Squat" and "squat" are the same.
    nameKey: text("name_key").notNull(),
    kind: text("kind").$type<Kind>().notNull(),
  },
  (t) => [uniqueIndex("exercise_name").on(t.userId, t.nameKey, t.kind)],
);

export const workout = sqliteTable(
  "workout",
  {
    id: text("id").primaryKey(),
    userId: owner(),
    // The member's own calendar date, such as 2026-12-30.
    date: text("date").notNull(),
    effort: text("effort", { enum: efforts }),
    note: text("note").notNull(),
    durationSeconds: integer("duration_seconds"),
    createdAt: date("created_at").notNull(),
  },
  (t) => [index("workout_user_date").on(t.userId, t.date)],
);

export const workoutSet = sqliteTable(
  "workout_set",
  {
    workoutId: text("workout_id")
      .notNull()
      .references(() => workout.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    exerciseId: text("exercise_id")
      .notNull()
      .references(() => exercise.id, { onDelete: "cascade" }),
    // Reps and grams for strength, or seconds and meters for endurance.
    amount: integer("amount").notNull(),
    load: integer("load").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workoutId, t.position] }),
    index("workout_set_exercise").on(t.exerciseId),
  ],
);

/** Kinds of insights that the member does not want to see. */
export const hiddenInsight = sqliteTable(
  "hidden_insight",
  { userId: owner(), kind: text("kind", { enum: insightKinds }).notNull() },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

export const coachReview = sqliteTable(
  "coach_review",
  {
    id: text("id").primaryKey(),
    userId: owner(),
    createdAt: date("created_at").notNull(),
    // Empty while the answer is being written, or if there was none.
    content: text("content", { mode: "json" }).$type<{
      summary: string;
      tips: { title: string; detail: string }[];
    }>(),
  },
  (t) => [index("coach_review_user").on(t.userId, t.createdAt)],
);

export const routine = sqliteTable(
  "routine",
  {
    userId: owner(),
    name: text("name").notNull(),
    exercises: text("exercises", { mode: "json" })
      .$type<Performed[]>()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.name] })],
);
