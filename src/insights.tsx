import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type {
  ExerciseSummary,
  InsightKind,
  Training,
  Unit,
} from "../shared/training";
import { failureText, RequestError } from "./api";
import { Button } from "./button";
import { Muscles } from "./muscles";
import { Chart } from "./chart";
import { localToday } from "./draft";
import { Toast } from "./feedback";
import { locale, t } from "./i18n";
import { InsightList } from "./insight-list";
import { refreshTraining, send } from "./training-api";
import { dateText, fill, sets, valueText } from "./training-format";
import { numberText } from "./units";

const shortDate = (date: string) =>
  dateText(date, { day: "numeric", month: "numeric" });

const measures = {
  kg: "Estimated one-rep max",
  reps: "Most reps in a set",
  km: "Distance",
  min: "Time",
} as const satisfies Record<Unit, string>;

function Learned({ data }: { data: Training }) {
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: (kind: InsightKind | null) =>
      kind ? send("PUT", "/hidden/" + kind) : send("DELETE", "/hidden"),
    onSuccess: () => refreshTraining(client),
  });
  return (
    <>
      {data.insights.length ? (
        <InsightList
          insights={data.insights}
          action={(kind, title) => (
            <Button
              className="quiet"
              disabled={change.isPending}
              aria-label={`${t("Don't show this kind")}: ${title}`}
              onClick={() => change.mutate(kind)}
            >
              {t("Don't show this kind")}
            </Button>
          )}
        />
      ) : (
        <p>
          {data.stats.total < 6
            ? t("Insights appear here once you have logged a few workouts.")
            : t(
                "Nothing new right now. Keep logging and check again after your next workout.",
              )}
        </p>
      )}
      {data.hidden.length > 0 && (
        <Button
          className="quiet justify-self-start"
          disabled={change.isPending}
          onClick={() => change.mutate(null)}
        >
          {t("Show hidden kinds again")}
        </Button>
      )}
      {change.isError && (
        <p role="alert">{t("Could not save your choice. Try again.")}</p>
      )}
    </>
  );
}

function RenameExercise({ exercise }: { exercise: ExerciseSummary }) {
  const client = useQueryClient();
  const current = exercise.last.exercise.name;
  const [name, setName] = useState(current);
  const rename = useMutation({
    mutationFn: () =>
      send("PATCH", "/exercises/" + exercise.id, { name: name.trim() }),
    onSuccess: () => refreshTraining(client),
  });
  return (
    <details>
      <summary>{t("Rename exercise")}</summary>
      <form
        className="grid gap-3 mt-3"
        onSubmit={(event) => {
          event.preventDefault();
          rename.mutate();
        }}
      >
        <label>
          {t("New name")}
          <input
            required
            maxLength={60}
            value={name}
            readOnly={rename.isPending}
            onChange={(event) => {
              rename.reset();
              setName(event.target.value);
            }}
          />
        </label>
        <Button
          className="secondary"
          disabled={!name.trim() || name.trim() === current || rename.isPending}
        >
          {t("Rename")}
        </Button>
        {rename.isError && (
          <p role="alert">
            {rename.error instanceof RequestError && rename.error.status === 409
              ? t("You already have an exercise with that name.")
              : t("Could not rename the exercise. Try again.")}
          </p>
        )}
        {rename.isSuccess && <Toast>{t("Exercise renamed")}</Toast>}
      </form>
    </details>
  );
}

function ExerciseProgress({ exercises }: { exercises: ExerciseSummary[] }) {
  const [chosen, setChosen] = useState("");
  // The first one is the likeliest, also if the chosen one was deleted.
  const exercise = exercises.find((e) => e.id === chosen) ?? exercises[0];
  const { unit, points } = exercise.progress;
  const measure = t(measures[unit]);
  return (
    <section className="card">
      <h2>{t("Progress")}</h2>
      <label>
        {t("Exercise")}
        <select
          value={exercise.id}
          onChange={(event) => setChosen(event.target.value)}
        >
          {exercises.map((e) => (
            <option key={e.id} value={e.id}>
              {e.last.exercise.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm">
        {measure}
        {unit !== "reps" && ` (${unit})`}
      </p>
      <Chart
        key={exercise.id}
        kind="line"
        title={`${exercise.last.exercise.name}, ${measure}`}
        labelHeading={t("Date")}
        points={points.slice(-30).map(({ date, value }) => ({
          label: dateText(date),
          short: shortDate(date),
          value,
        }))}
        format={(value) => valueText(value, unit)}
      />
      <p className="text-sm">
        {fill("Next time: {sets}", { sets: sets(exercise.next.exercise) })}
      </p>
      <RenameExercise key={"rename-" + exercise.id} exercise={exercise} />
    </section>
  );
}

function Coach({
  coach,
  empty,
}: {
  coach: NonNullable<Training["coach"]>;
  empty: boolean;
}) {
  const client = useQueryClient();
  const ask = useMutation({
    mutationFn: () => send("POST", "/coach", { today: localToday() }),
    onSettled: () => refreshTraining(client),
  });
  const { review, left } = coach;
  return (
    <section className="card">
      <h2>{t("AI coach")}</h2>
      {review ? (
        <>
          <p className="review">{review.summary}</p>
          <ul className="grid gap-3">
            {review.tips.map(({ title, detail }, i) => (
              <li key={i}>
                <h3>{title}</h3>
                <p>{detail}</p>
              </li>
            ))}
          </ul>
          <p className="text-sm">
            {fill(
              "Written by AI on {date}. It can be wrong, and it is not medical advice.",
              { date: new Date(review.created).toLocaleDateString(locale) },
            )}
          </p>
        </>
      ) : (
        <p>
          {t(
            "An AI model reads your latest workouts and writes a short review with ideas for the coming week.",
          )}
        </p>
      )}
      <p className="text-sm" id="coach-data">
        {t(
          "Asking sends your last 20 workouts to Anthropic: dates, exercise names, sets and how they felt. This includes suggestions, insights, workout frequency and streaks based on up to two years of training. Your notes, name and email address are not sent.",
        )}
      </p>
      <Button
        className="secondary"
        aria-describedby="coach-data"
        disabled={empty || !left || ask.isPending}
        onClick={() => ask.mutate()}
      >
        {t("Ask for a review")}
      </Button>
      <p role="status" className="text-sm">
        {ask.isPending
          ? t("Writing your review…")
          : fill("Reviews left today: {count}", { count: left })}
      </p>
      {ask.isError && (
        <p role="alert">
          {failureText(
            ask.error,
            t("The coach is not available right now. Try again later."),
          )}
        </p>
      )}
    </section>
  );
}

function Calendar({ days }: { days: Record<string, number> }) {
  const now = new Date();
  const current = now.getFullYear() * 12 + now.getMonth();
  const [month, select] = useState(current);
  const start = new Date(Date.UTC(Math.floor(month / 12), month % 12, 1));
  const length = new Date(
    Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0),
  ).getUTCDate();
  const first = start.toISOString().slice(0, 8);
  return (
    <section className="card">
      <h2>{t("Workout calendar")}</h2>
      <div className="flex items-center justify-between">
        <Button
          type="button"
          className="icon"
          aria-label={t("Previous month")}
          disabled={month <= current - 24}
          onClick={() => select(month - 1)}
        >
          ‹
        </Button>
        <strong role="status">
          {dateText(first + "01", { month: "long", year: "numeric" })}
        </strong>
        <Button
          type="button"
          className="icon"
          aria-label={t("Next month")}
          disabled={month >= current}
          onClick={() => select(month + 1)}
        >
          ›
        </Button>
      </div>
      <div className="calendar">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>
            {dateText("2024-01-0" + (i + 1), { weekday: "short" })}
          </span>
        ))}
        {Array.from({ length }, (_, i) => {
          const date = first + String(i + 1).padStart(2, "0");
          const count = days[date] ?? 0;
          const label = fill("{date} · Workouts: {count}", {
            date: dateText(date),
            count,
          });
          return (
            <span
              key={date}
              role="img"
              aria-label={label}
              title={label}
              style={{
                gridColumnStart:
                  i === 0 ? ((start.getUTCDay() + 6) % 7) + 1 : undefined,
              }}
              data-count={Math.min(3, count)}
            >
              {i + 1}
              {count > 0 && <b>{count}</b>}
            </span>
          );
        })}
      </div>
      <p className="text-sm">
        {t("Small numbers show workouts per day in the last two years.")}
      </p>
    </section>
  );
}
export function Insights({ data, user }: { data: Training; user: string }) {
  const { stats, exercises, coach } = data;
  return (
    <>
      <h1>{t("Insights")}</h1>
      <dl className="tiles">
        {(
          [
            ["This week", stats.thisWeek],
            ["Usual week", stats.usual ?? "–"],
            ["Weeks in a row", stats.streak],
            ["All workouts", stats.total],
          ] as const
        ).map(([label, value]) => (
          <div className="card" key={label}>
            <dt>{t(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Calendar days={stats.days} />
      <Muscles user={user} exercises={exercises} />
      <Learned data={data} />
      {coach && <Coach coach={coach} empty={!exercises.length} />}
      {exercises.length > 0 && (
        <>
          <ExerciseProgress exercises={exercises} />
          <section className="card">
            <h2>{t("Workouts per week")}</h2>
            <Chart
              kind="bars"
              title={t("Workouts per week")}
              labelHeading={t("Week")}
              points={stats.weeks.map(({ start, workouts }) => ({
                label: fill("Week from {date}", { date: dateText(start) }),
                short: shortDate(start),
                value: workouts,
              }))}
              format={(value) => numberText(value, locale)}
            />
          </section>
        </>
      )}
    </>
  );
}
