import {
  infiniteQueryOptions,
  queryOptions,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  Template,
  Training,
  Workout,
  WorkoutPage,
} from "../shared/training";
import { refused } from "./api";
import { localToday } from "./draft";
import { locale } from "./i18n";

const root = "/api/me/training";

/** Sends a change and throws if the Worker refuses it. */
export async function send(
  method: string,
  path: string,
  body?: unknown,
  owner?: string,
  createOnly = false,
) {
  const response = await fetch(root + path, {
    method,
    headers: {
      ...(createOnly && { "If-None-Match": "*" }),
      ...(owner && { "X-Workout-Owner": owner }),
      "Content-Type": "application/json",
      "X-Language": locale,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw await refused(response);
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(root + path, { signal });
  if (!response.ok) throw await refused(response);
  return response.json();
}

export const trainingQuery = (userId: string) => {
  const today = localToday();
  return queryOptions({
    queryKey: ["training", "overview", userId, today],
    // Reuse the overview across quick page changes. Writes invalidate it immediately.
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    queryFn: ({ signal }) => read<Training>("?today=" + today, signal),
    retry: false,
    // A form that is open at midnight must stay.
    placeholderData: (data, previous) =>
      previous?.queryKey[2] === userId ? data : undefined,
  });
};

export const historyQuery = infiniteQueryOptions({
  queryKey: ["training", "history"],
  queryFn: ({ pageParam, signal }) =>
    read<WorkoutPage>("/workouts?page=" + pageParam, signal),
  initialPageParam: 0,
  getNextPageParam: (last) => last.next,
  retry: false,
});

export const workoutQuery = (id: string) =>
  queryOptions({
    queryKey: ["training", "workout", id],
    queryFn: ({ signal }) =>
      read<Workout>("/workouts/" + encodeURIComponent(id), signal),
    retry: false,
    // Always from the Worker, and never replaced while someone is typing.
    gcTime: 0,
    staleTime: Infinity,
  });

/** One change can affect everything that the app has learned. */
export const refreshTraining = (client: QueryClient) =>
  Promise.all(
    [["training", "overview"], historyQuery.queryKey].map(async (queryKey) => {
      // A first load that began before the change would otherwise be kept,
      // although its answer is already old.
      await client.cancelQueries({ queryKey });
      await client.invalidateQueries({ queryKey });
    }),
  );

// Tells the next page that a workout was saved or deleted.
const outcome = ["workout-outcome"];
export type Outcome = "Workout saved" | "Workout deleted";
export const setOutcome = (client: QueryClient, value: Outcome) =>
  client.setQueryData<Outcome>(outcome, value);
export const getOutcome = (client: QueryClient) =>
  client.getQueryData<Outcome>(outcome);
export const forgetOutcome = (client: QueryClient) =>
  client.removeQueries({ queryKey: outcome });

// Only celebrate a new point. A changed unit or a stale overview isn't a record.
export function newBests(before: Training, after: Training, date: string) {
  if (after.hidden.includes("record")) return [];
  return after.exercises.flatMap(({ id, last, progress }) => {
    const prior = before.exercises.find((e) => e.id === id)?.progress;
    const point = progress.points.at(-1);
    if (
      !prior?.points.length ||
      prior.unit !== progress.unit ||
      progress.points.length !== prior.points.length + 1 ||
      point?.date !== date ||
      last.date !== date ||
      prior.points.some((p) => p.value >= point.value)
    )
      return [];
    return [
      { name: last.exercise.name, unit: progress.unit, value: point.value },
    ];
  });
}
export const bestsKey = (user: string) => ["workout-bests", user];

export const templatesQuery = (user: string) =>
  queryOptions({
    queryKey: ["templates", user],
    queryFn: ({ signal }) => read<Template[]>("/templates", signal),
    retry: false,
  });
