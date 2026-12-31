import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import {
  templateInput,
  exerciseRename,
  insightKinds,
  localDate,
  workoutInput,
  workoutPage,
  type Performed,
  type Training,
  type Workout,
  type WorkoutPage,
} from "../shared/training";
import { coachFor, review } from "./coach";
import {
  routine,
  exercise,
  hiddenInsight,
  workout,
  workoutSet,
} from "./db/training";
import type { AppEnv } from "./index";
import { dayNumber, learn, type Session } from "./learn";

/** The caller is checked in worker/index.ts, as for everything under /api/me. */
export const training = new Hono<AppEnv>();

const perPage = 20;
/** Two years say enough about someone's habits, and keep the query small. */
const learnedDays = 730;

const nameKey = (name: string) => name.toLowerCase();

const setColumns = {
  workoutId: workoutSet.workoutId,
  id: exercise.id,
  name: exercise.name,
  kind: exercise.kind,
  amount: workoutSet.amount,
  load: workoutSet.load,
};
type SetRow = Pick<typeof exercise.$inferSelect, "id" | "name" | "kind"> &
  Pick<typeof workoutSet.$inferSelect, "workoutId" | "amount" | "load">;

/** Puts sets, which are in order, back under their workouts and exercises. */
function group(rows: SetRow[]) {
  const workouts = new Map<string, Session["exercises"]>();
  for (const { workoutId, id, name, kind, amount, load } of rows) {
    const list = workouts.get(workoutId) ?? [];
    workouts.set(workoutId, list);
    if (list.at(-1)?.id !== id)
      list.push({ id, performed: { kind, name, sets: [] } });
    const { performed } = list[list.length - 1];
    if (performed.kind === "strength")
      performed.sets.push({ reps: amount, grams: load });
    else performed.sets.push({ seconds: amount, meters: load });
  }
  return workouts;
}

/** A member's workouts, oldest first. */
export async function loadSessions(
  binding: D1Database,
  userId: string,
  since = "",
): Promise<
  (Session & { id: string; note: string; durationSeconds: number | null })[]
> {
  const db = drizzle(binding);
  const mine = and(eq(workout.userId, userId), gte(workout.date, since));
  const [workouts, sets] = await db.batch([
    db
      // Only a full account export needs the member's notes.
      .select({
        id: workout.id,
        date: workout.date,
        effort: workout.effort,
        durationSeconds: workout.durationSeconds,
        note: since ? sql<string>`''` : workout.note,
      })
      .from(workout)
      .where(mine)
      .orderBy(asc(workout.date), asc(workout.createdAt)),
    db
      .select(setColumns)
      .from(workout)
      .innerJoin(workoutSet, eq(workoutSet.workoutId, workout.id))
      .innerJoin(exercise, eq(exercise.id, workoutSet.exerciseId))
      .where(mine)
      .orderBy(asc(workoutSet.workoutId), asc(workoutSet.position)),
  ]);
  const performed = group(sets);
  return workouts.map(({ id, date, effort, note, durationSeconds }) => ({
    id,
    date,
    effort,
    note,
    durationSeconds,
    exercises: performed.get(id) ?? [],
  }));
}

async function loadHidden(binding: D1Database, userId: string) {
  const rows = await drizzle(binding)
    .select({ kind: hiddenInsight.kind })
    .from(hiddenInsight)
    .where(eq(hiddenInsight.userId, userId));
  return rows.map((row) => row.kind);
}

const toWorkout = ({
  id,
  date,
  effort,
  note,
  durationSeconds,
  exercises,
}: Session & {
  id: string;
  note: string;
  durationSeconds: number | null;
}): Workout => ({
  id,
  date,
  effort,
  note,
  ...(durationSeconds !== null && { durationSeconds }),
  exercises: exercises.map((e) => e.performed),
});

function templates(binding: D1Database, userId: string) {
  return drizzle(binding)
    .select({ name: routine.name, exercises: routine.exercises })
    .from(routine)
    .where(eq(routine.userId, userId))
    .orderBy(routine.name);
}
training.get("/templates", async (c) =>
  c.json(await templates(c.env.DB, c.get("identity").user.id)),
);
training.put("/templates", async (c) => {
  const input = templateInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "Invalid template" }, 400);
  const userId = c.get("identity").user.id;
  const result = await drizzle(c.env.DB)
    .insert(routine)
    .values({ userId, ...input.data })
    .onConflictDoNothing()
    .returning({ name: routine.name });
  return result.length
    ? c.body(null, 204)
    : c.json({ error: "Name taken" }, 409);
});
training.delete("/templates", async (c) => {
  const input = exerciseRename.safeParse(c.req.query());
  if (!input.success) return c.json({ error: "Invalid template" }, 400);
  await drizzle(c.env.DB)
    .delete(routine)
    .where(
      and(
        eq(routine.userId, c.get("identity").user.id),
        eq(routine.name, input.data.name),
      ),
    );
  return c.body(null, 204);
});
/** What the account download has about training. */
export async function exportTraining(binding: D1Database, userId: string) {
  const [sessions, hiddenInsights, coach, savedTemplates] = await Promise.all([
    loadSessions(binding, userId),
    loadHidden(binding, userId),
    coachFor(binding, userId),
    templates(binding, userId),
  ]);
  return {
    templates: savedTemplates,
    workouts: sessions.map(toWorkout),
    hiddenInsights,
    coachReview: coach.review,
  };
}

/** What the app has learned by the member's own date. */
async function learned(binding: D1Database, userId: string, today: string) {
  const since = new Date((dayNumber(today) - learnedDays) * 86_400_000);
  const [sessions, hidden] = await Promise.all([
    loadSessions(binding, userId, since.toISOString().slice(0, 10)),
    loadHidden(binding, userId),
  ]);
  return { sessions, ...learn(sessions, today, hidden) };
}

training.get("/", async (c) => {
  const input = localDate.safeParse(c.req.query());
  if (!input.success) return c.json({ error: "Invalid date" }, 400);
  const me = c.get("identity").user.id;
  const [data, [{ total }], coach] = await Promise.all([
    learned(c.env.DB, me, input.data.today),
    drizzle(c.env.DB)
      .select({ total: count() })
      .from(workout)
      .where(eq(workout.userId, me)),
    coachFor(c.env.DB, me, c.env),
  ]);
  return c.json({
    exercises: data.exercises,
    suggestion: data.suggestion,
    insights: data.insights,
    hidden: data.hidden,
    stats: { ...data.stats, total },
    coach: coach.enabled ? { left: coach.left, review: coach.review } : null,
  } satisfies Training);
});

training.get("/workouts", async (c) => {
  const input = workoutPage.safeParse(c.req.query());
  if (!input.success) return c.json({ error: "Invalid page" }, 400);
  const { page } = input.data;
  const db = drizzle(c.env.DB);
  // One more than a page, to know if there are older ones.
  const found = await db
    .select()
    .from(workout)
    .where(eq(workout.userId, c.get("identity").user.id))
    .orderBy(desc(workout.date), desc(workout.createdAt), workout.id)
    .limit(perPage + 1)
    .offset(page * perPage);
  const shown = found.slice(0, perPage);
  const sets = shown.length
    ? await db
        .select(setColumns)
        .from(workoutSet)
        .innerJoin(exercise, eq(exercise.id, workoutSet.exerciseId))
        .where(
          inArray(
            workoutSet.workoutId,
            shown.map((w) => w.id),
          ),
        )
        .orderBy(asc(workoutSet.workoutId), asc(workoutSet.position))
    : [];
  const performed = group(sets);
  return c.json({
    workouts: shown.map((w) =>
      toWorkout({ ...w, exercises: performed.get(w.id) ?? [] }),
    ),
    next: found.length > perPage ? page + 1 : null,
  } satisfies WorkoutPage);
});

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

training.get("/workouts/:id", async (c) => {
  const db = drizzle(c.env.DB);
  const id = c.req.param("id");
  const mine = and(
    eq(workout.id, id),
    eq(workout.userId, c.get("identity").user.id),
  );
  const [[found], sets] = await db.batch([
    db.select().from(workout).where(mine),
    db
      .select(setColumns)
      .from(workout)
      .innerJoin(workoutSet, eq(workoutSet.workoutId, workout.id))
      .innerJoin(exercise, eq(exercise.id, workoutSet.exerciseId))
      .where(mine)
      .orderBy(asc(workoutSet.position)),
  ]);
  if (!found) return c.json({ error: "Not found" }, 404);
  return c.json(toWorkout({ ...found, exercises: group(sets).get(id) ?? [] }));
});

/** Exercises exist only as long as a workout has them. */
const removeUnused = (binding: D1Database, userId: string) =>
  drizzle(binding)
    .delete(exercise)
    .where(
      and(
        eq(exercise.userId, userId),
        sql`NOT EXISTS (SELECT 1 FROM ${workoutSet} WHERE ${workoutSet.exerciseId} = ${exercise.id})`,
      ),
    );

function chunks<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

// The browser chooses the ID, so saving again after a lost answer changes
// nothing, and new and edited workouts are saved the same way.
training.put("/workouts/:id", async (c) => {
  const id = c.req.param("id");
  const input = workoutInput.safeParse(await c.req.json().catch(() => null));
  // The date can already be tomorrow in the time zones that are furthest ahead.
  const latest = new Date(Date.now() + 14 * 3_600_000).toISOString();
  if (!uuid.test(id) || !input.success || input.data.date > latest.slice(0, 10))
    return c.json({ error: "Invalid workout" }, 400);
  const me = c.get("identity").user.id;
  const db = drizzle(c.env.DB);
  const expected = c.req.header("X-Workout-Owner");
  if (expected !== undefined && expected !== me)
    return c.json({ error: "Account changed" }, 409);
  const existing = await db
    .select({ userId: workout.userId })
    .from(workout)
    .where(eq(workout.id, id))
    .get();
  if (existing && existing.userId !== me)
    return c.json({ error: "Not found" }, 404);
  if (existing && c.req.header("If-None-Match") === "*")
    return c.body(null, 412);
  const { date, effort, note, exercises, durationSeconds = null } = input.data;
  const names = exercises.map(({ name, kind }) => ({
    id: crypto.randomUUID(),
    userId: me,
    name,
    nameKey: nameKey(name),
    kind,
  }));
  const sets = exercises
    .flatMap((e: Performed) => {
      const pairs =
        e.kind === "strength"
          ? e.sets.map((s) => [s.reps, s.grams])
          : e.sets.map((s) => [s.seconds, s.meters]);
      return pairs.map(([amount, load]) => ({
        amount,
        load,
        // Read in the same transaction, because another request can rename or
        // remove an exercise at any time.
        exerciseId: sql`(SELECT id FROM exercise WHERE user_id = ${me} AND name_key = ${nameKey(e.name)} AND kind = ${e.kind})`,
      }));
    })
    .map((set, position) => ({ workoutId: id, position, ...set }));
  await db.batch([
    db
      .insert(workout)
      .values({
        id,
        userId: me,
        date,
        effort,
        note,
        durationSeconds,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: workout.id,
        set: { date, effort, note, durationSeconds },
        setWhere: eq(workout.userId, me),
      }),
    db.delete(workoutSet).where(eq(workoutSet.workoutId, id)),
    // D1 allows 100 parameters in a statement.
    ...chunks(names, 15).map((rows) =>
      db.insert(exercise).values(rows).onConflictDoNothing(),
    ),
    ...chunks(sets, 14).map((rows) => db.insert(workoutSet).values(rows)),
    removeUnused(c.env.DB, me),
  ]);
  return c.body(null, 204);
});

training.delete("/workouts/:id", async (c) => {
  const me = c.get("identity").user.id;
  const db = drizzle(c.env.DB);
  const [removed] = await db.batch([
    db
      .delete(workout)
      .where(and(eq(workout.id, c.req.param("id")), eq(workout.userId, me)))
      .returning({ id: workout.id }),
    removeUnused(c.env.DB, me),
  ]);
  if (!removed.length) return c.json({ error: "Not found" }, 404);
  return c.body(null, 204);
});

training.patch("/exercises/:id", async (c) => {
  const input = exerciseRename.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "Invalid name" }, 400);
  const { name } = input.data;
  try {
    const renamed = await drizzle(c.env.DB)
      .update(exercise)
      .set({ name, nameKey: nameKey(name) })
      .where(
        and(
          eq(exercise.id, c.req.param("id")),
          eq(exercise.userId, c.get("identity").user.id),
        ),
      )
      .returning({ id: exercise.id });
    if (!renamed.length) return c.json({ error: "Not found" }, 404);
  } catch (error) {
    if (
      error instanceof Error &&
      String(error.cause).includes("UNIQUE constraint failed")
    )
      return c.json({ error: "Name already in use" }, 409);
    throw error;
  }
  return c.body(null, 204);
});

training.put("/hidden/:kind", async (c) => {
  const kind = insightKinds.find((k) => k === c.req.param("kind"));
  if (!kind) return c.json({ error: "Not found" }, 404);
  await drizzle(c.env.DB)
    .insert(hiddenInsight)
    .values({ userId: c.get("identity").user.id, kind })
    .onConflictDoNothing();
  return c.body(null, 204);
});

training.delete("/hidden", async (c) => {
  await drizzle(c.env.DB)
    .delete(hiddenInsight)
    .where(eq(hiddenInsight.userId, c.get("identity").user.id));
  return c.body(null, 204);
});

training.post("/coach", async (c) => {
  const input = localDate.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "Invalid date" }, 400);
  const me = c.get("identity").user.id;
  const coach = await coachFor(c.env.DB, me, c.env);
  if (!coach.enabled) return c.json({ error: "Not found" }, 404);
  if (!coach.left) return c.json({ error: "Daily limit reached" }, 429);
  const data = await learned(c.env.DB, me, input.data.today);
  if (!data.sessions.length) return c.json({ error: "No workouts yet" }, 400);
  return review(c, data, input.data.today);
});
