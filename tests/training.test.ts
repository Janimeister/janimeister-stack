import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { AppEnv } from "../worker/index";
import type { Training, WorkoutInput, WorkoutPage } from "../shared/training";
import { reviewsPerDay } from "../worker/coach";
import { exportTraining, training } from "../worker/training";
import { migratedD1 } from "./d1";

let d1: Awaited<ReturnType<typeof migratedD1>>;
beforeAll(async () => {
  d1 = await migratedD1();
}, 30_000);
afterAll(() => d1.dispose());

const app = new Hono<AppEnv>();
app.use("*", async (c, next) => {
  const id = c.req.header("test-user")!;
  c.set("identity", { user: { id } } as AppEnv["Variables"]["identity"]);
  await next();
});
app.route("/", training);

const today = new Date().toISOString().slice(0, 10);
let me: string;
let other: string;
beforeEach(async () => {
  [me, other] = [randomUUID(), randomUUID()];
  for (const id of [me, other])
    await d1.DB.prepare(
      "INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?1, 'Secret Name', ?1 || '@example.test', 0, 0)",
    )
      .bind(id)
      .run();
  await d1.DB.prepare("DELETE FROM feature_flag").run();
});

async function call(
  method: string,
  path: string,
  body?: unknown,
  {
    user = me,
    key,
    owner,
  }: { user?: string; key?: string; owner?: string } = {},
) {
  const tasks: Promise<unknown>[] = [];
  const response = await app.request(
    path,
    {
      method,
      headers: {
        ...(owner && { "X-Workout-Owner": owner }),
        "test-user": user,
        "x-language": "fi",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { DB: d1.DB, ANTHROPIC_API_KEY: key },
    {
      waitUntil: (task: Promise<unknown>) => void tasks.push(task),
      passThroughOnException() {},
      props: {},
    } as unknown as ExecutionContext,
  );
  await Promise.all(tasks);
  return response;
}
const overview = async (options?: { user?: string; key?: string }) =>
  (await call("GET", "/?today=" + today, undefined, options)).json<Training>();

const squat = {
  kind: "strength" as const,
  name: "Squat",
  sets: [
    { reps: 5, grams: 60_000 },
    { reps: 5, grams: 62_500 },
  ],
};
const example: WorkoutInput = {
  date: today,
  effort: "right",
  note: "Felt good",
  exercises: [
    squat,
    { kind: "endurance", name: "Run", sets: [{ seconds: 1800, meters: 5000 }] },
  ],
};

test("a workout can be saved twice, changed and deleted", async () => {
  const id = randomUUID();
  const path = "/workouts/" + id;
  for (let i = 0; i < 2; i++)
    expect((await call("PUT", path, example)).status).toBe(204);
  expect(await (await call("GET", path)).json()).toEqual({ id, ...example });
  expect((await overview()).stats).toMatchObject({ total: 1, thisWeek: 1 });

  const changed = { ...example, effort: null, note: "", exercises: [squat] };
  expect((await call("PUT", path, changed)).status).toBe(204);
  expect(await (await call("GET", "/workouts")).json()).toEqual({
    workouts: [{ id, ...changed }],
    next: null,
  });
  // The run is gone, so it is not offered any more.
  expect((await overview()).exercises.map((e) => e.last.exercise.name)).toEqual(
    ["Squat"],
  );

  expect((await call("DELETE", path)).status).toBe(204);
  expect((await call("DELETE", path)).status).toBe(404);
  expect((await overview()).exercises).toEqual([]);
  expect(
    await d1.DB.prepare("SELECT 1 FROM exercise WHERE user_id = ?1")
      .bind(me)
      .first(),
  ).toBeNull();
});

test("nobody can read or change another member's training", async () => {
  const id = randomUUID();
  const path = "/workouts/" + id;
  await call("PUT", path, example);
  const [{ id: exercise }] = (await overview()).exercises;
  const theirs = { user: other };
  for (const [method, target, body] of [
    ["GET", path],
    ["PUT", path, { ...example, note: "Taken" }],
    ["DELETE", path],
    ["PATCH", "/exercises/" + exercise, { name: "Taken" }],
  ] as const)
    expect((await call(method, target, body, theirs)).status).toBe(404);
  await call("PUT", "/hidden/streak", undefined, theirs);
  expect(await (await call("GET", path)).json()).toEqual({ id, ...example });
  expect((await overview()).hidden).toEqual([]);
  expect(await overview(theirs)).toMatchObject({
    exercises: [],
    stats: { total: 0 },
  });
  expect(await exportTraining(d1.DB, other)).toEqual({
    workouts: [],
    templates: [],
    hiddenInsights: ["streak"],
    coachReview: null,
  });
  // Both can use the same name.
  await call("PUT", "/workouts/" + randomUUID(), example, theirs);
  expect((await overview(theirs)).exercises[0].id).not.toBe(exercise);
});

test("invalid workouts are refused", async () => {
  const id = randomUUID();
  const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const sets = (set: object) => ({ exercises: [{ ...squat, sets: [set] }] });
  for (const change of [
    { date: "2026-02-30" },
    { date: future.slice(0, 10) },
    { effort: "extreme" },
    { exercises: [] },
    { exercises: [{ ...squat, name: "  " }] },
    { exercises: [{ ...squat, sets: [] }] },
    { exercises: [{ ...squat, sets: Array(201).fill(squat.sets[0]) }] },
    sets({ reps: 0, grams: 0 }),
    sets({ reps: 5, grams: -1 }),
    sets({ reps: 5, grams: 0.5 }),
    sets({ seconds: 60, meters: 0 }),
    { userId: other },
  ])
    expect(
      (await call("PUT", "/workouts/" + id, { ...example, ...change })).status,
      JSON.stringify(change).slice(0, 80),
    ).toBe(400);
  expect((await call("PUT", "/workouts/nope", example)).status).toBe(400);
  expect((await call("GET", "/?today=today")).status).toBe(400);
  expect((await call("PUT", "/hidden/everything")).status).toBe(404);
});

test("the largest workout fits, in order", async () => {
  const exercises = Array.from({ length: 30 }, (_, i) => ({
    ...squat,
    name: "Exercise " + i,
    sets: Array.from({ length: 6 }, (_, n) => ({ reps: n + 1, grams: i })),
  }));
  const id = randomUUID();
  const input = { ...example, exercises };
  expect((await call("PUT", "/workouts/" + id, input)).status).toBe(204);
  expect(await (await call("GET", "/workouts/" + id)).json()).toEqual({
    id,
    ...input,
  });
});

test("an exercise keeps one name in every spelling, and can be renamed", async () => {
  const named = (name: string) => ({
    ...example,
    exercises: [{ ...squat, name }],
  });
  await call("PUT", "/workouts/" + randomUUID(), named("Penkki"));
  await call("PUT", "/workouts/" + randomUUID(), named("  PENKKI "));
  await call("PUT", "/workouts/" + randomUUID(), named("Ylätalja"));
  const { exercises } = await overview();
  const found = exercises.find((e) => e.sessions === 2)!;
  expect(found.last.exercise.name).toBe("Penkki");
  const rename = (name: string) =>
    call("PATCH", "/exercises/" + found.id, { name });
  expect((await rename("YLÄTALJA")).status).toBe(409);
  expect((await rename("")).status).toBe(400);
  expect((await rename("Penkkipunnerrus")).status).toBe(204);
  expect(
    (await overview()).exercises.map((e) => e.last.exercise.name).sort(),
  ).toEqual(["Penkkipunnerrus", "Ylätalja"]);
});

test("the history has pages, newest first", async () => {
  for (let i = 1; i <= 21; i++)
    await call("PUT", "/workouts/" + randomUUID(), {
      ...example,
      date: `2025-01-${String(i).padStart(2, "0")}`,
    });
  const first = await (await call("GET", "/workouts")).json<WorkoutPage>();
  expect(first.workouts).toHaveLength(20);
  expect(first.workouts[0].date).toBe("2025-01-21");
  expect(first.next).toBe(1);
  const last = await (
    await call("GET", "/workouts?page=1")
  ).json<WorkoutPage>();
  expect(last).toMatchObject({
    workouts: [{ date: "2025-01-01" }],
    next: null,
  });
});

test("hidden kinds of insights can be shown again", async () => {
  for (let i = 0; i < 2; i++)
    expect((await call("PUT", "/hidden/streak")).status).toBe(204);
  expect((await overview()).hidden).toEqual(["streak"]);
  await call("DELETE", "/hidden");
  expect((await overview()).hidden).toEqual([]);
});

test("deleting an account deletes its training", async () => {
  await call("PUT", "/workouts/" + randomUUID(), example);
  await call("PUT", "/hidden/streak");
  await d1.DB.prepare(
    "INSERT INTO coach_review (id, user_id, created_at) VALUES (?1, ?1, 0)",
  )
    .bind(me)
    .run();
  await d1.DB.prepare("DELETE FROM user WHERE id = ?1").bind(me).run();
  for (const table of ["workout", "exercise", "hidden_insight", "coach_review"])
    expect(
      await d1.DB.prepare(`SELECT 1 FROM ${table} WHERE user_id = ?1`)
        .bind(me)
        .first(),
    ).toBeNull();
});

const switchAi = () =>
  d1.DB.prepare("INSERT INTO feature_flag VALUES ('ai', 1)").run();
const key = "test-key";
const ask = () => call("POST", "/coach", { today }, { key });
const written = {
  summary: "Hyvä viikko.",
  tips: [{ title: "A", detail: "B" }],
};
const reply = (content: string, stop_reason = "end_turn") =>
  Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "test",
    content: [{ type: "text", text: content }],
    stop_reason,
    usage: { input_tokens: 1, output_tokens: 1 },
  });

test("the coach needs the switch, a key and a workout", async () => {
  const fetched = vi.spyOn(globalThis, "fetch");
  try {
    await call("PUT", "/workouts/" + randomUUID(), example);
    // A key alone sends nothing.
    expect((await overview({ key })).coach).toBeNull();
    expect((await ask()).status).toBe(404);
    await switchAi();
    expect((await overview()).coach).toBeNull();
    expect((await call("POST", "/coach", { today })).status).toBe(404);
    expect((await overview({ key })).coach).toEqual({
      left: reviewsPerDay,
      review: null,
    });
    const empty = await call("POST", "/coach", { today }, { key, user: other });
    expect(empty.status).toBe(400);
    expect(fetched).not.toHaveBeenCalled();
  } finally {
    fetched.mockRestore();
  }
});

test("the coach gets only the training log, and has a daily limit", async () => {
  await switchAi();
  await call("PUT", "/workouts/" + randomUUID(), example);
  const requests: Request[] = [];
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      requests.push(new Request(input as string, init as RequestInit));
      return reply(JSON.stringify(written));
    });
  try {
    // Together, so that a check before the write is not enough.
    const answers = await Promise.all(
      Array.from({ length: reviewsPerDay + 2 }, ask),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([
      ...Array(reviewsPerDay).fill(204),
      429,
      429,
    ]);
    expect(requests).toHaveLength(reviewsPerDay);
    expect(requests[0].url).toContain("https://api.anthropic.com/v1/messages");
    expect(requests[0].headers.get("authorization")).toBe("Bearer " + key);
    const text = await requests[0].text();
    expect(text).toContain("Squat");
    expect(text).toContain("Write in Finnish");
    for (const secret of ["Felt good", "Secret Name", "example.test", me])
      expect(text).not.toContain(secret);
    expect((await overview({ key })).coach).toMatchObject({
      left: 0,
      review: written,
    });
    const counts = await d1.DB.prepare(
      "SELECT count(*) AS requests, count(content) AS reviews FROM coach_review WHERE user_id = ?",
    )
      .bind(me)
      .first();
    expect(counts).toEqual({ requests: reviewsPerDay, reviews: 1 });
    // Turning it off hides the review, but the download still has it.
    await d1.DB.prepare("DELETE FROM feature_flag").run();
    expect((await overview({ key })).coach).toBeNull();
    expect((await exportTraining(d1.DB, me)).coachReview).toMatchObject(
      written,
    );
  } finally {
    fetched.mockRestore();
  }
});

test("a failed review keeps the old one and logs no details", async () => {
  await switchAi();
  await call("PUT", "/workouts/" + randomUUID(), example);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetched = vi.spyOn(globalThis, "fetch");
  try {
    fetched.mockImplementation(async () => reply(JSON.stringify(written)));
    expect((await ask()).status).toBe(204);
    // Refused before any work, so it does not use up a try.
    fetched.mockImplementation(async () =>
      Response.json(
        {
          type: "error",
          error: { type: "authentication_error", message: key },
        },
        { status: 401 },
      ),
    );
    expect((await ask()).status).toBe(502);
    expect((await overview({ key })).coach?.left).toBe(reviewsPerDay - 1);
    for (const [content, stop] of [
      ["", "refusal"],
      ['{"summary": "Cut', "max_tokens"],
    ]) {
      fetched.mockImplementation(async () => reply(content, stop));
      expect((await ask()).status).toBe(502);
    }
    expect((await overview({ key })).coach).toMatchObject({
      left: 0,
      review: written,
    });
    expect(logged.mock.calls).toEqual(
      Array(3).fill([{ event: "coach.failed" }]),
    );
  } finally {
    fetched.mockRestore();
    logged.mockRestore();
  }
});

test("workout duration survives edits and exports", async () => {
  const path = "/workouts/" + randomUUID();
  expect(
    (await call("PUT", path, { ...example, durationSeconds: -1 })).status,
  ).toBe(400);
  for (const durationSeconds of [123, 456]) {
    expect(
      (await call("PUT", path, { ...example, durationSeconds })).status,
    ).toBe(204);
    expect(await (await call("GET", path)).json()).toMatchObject({
      durationSeconds,
    });
    expect((await exportTraining(d1.DB, me)).workouts[0].durationSeconds).toBe(
      durationSeconds,
    );
  }
});

test("a queued workout cannot sync into another account", async () => {
  const path = "/workouts/" + randomUUID();
  expect((await call("PUT", path, example, { owner: other })).status).toBe(409);
  expect((await call("GET", path)).status).toBe(404);
  expect((await call("PUT", path, example, { owner: me })).status).toBe(204);
});

test("templates are scoped to their owner and exported", async () => {
  const item = { name: "Legs", exercises: [squat] };
  expect((await call("PUT", "/templates", item)).status).toBe(204);
  expect((await call("PUT", "/templates", item)).status).toBe(409);
  expect(
    await (await call("GET", "/templates", undefined, { user: other })).json(),
  ).toEqual([]);
  await call("DELETE", "/templates?name=Legs", undefined, { user: other });
  expect((await exportTraining(d1.DB, me)).templates).toEqual([item]);
  await call("DELETE", "/templates?name=Legs");
  expect((await exportTraining(d1.DB, me)).templates).toEqual([]);
});
