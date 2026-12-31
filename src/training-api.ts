import {
  infiniteQueryOptions,
  queryOptions,
  type QueryClient,
} from "@tanstack/react-query";
import type { Training, Workout, WorkoutPage } from "../shared/training";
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
) {
  const response = await fetch(root + path, {
    method,
    headers: {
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
  Promise.all([
    client.invalidateQueries({ queryKey: ["training", "overview"] }),
    client.invalidateQueries({ queryKey: historyQuery.queryKey }),
  ]);

// Tells the next page that a workout was saved or deleted.
const outcome = ["workout-outcome"];
export type Outcome = "Workout saved" | "Workout deleted";
export const setOutcome = (client: QueryClient, value: Outcome) =>
  client.setQueryData<Outcome>(outcome, value);
export const getOutcome = (client: QueryClient) =>
  client.getQueryData<Outcome>(outcome);
export const forgetOutcome = (client: QueryClient) =>
  client.removeQueries({ queryKey: outcome });
