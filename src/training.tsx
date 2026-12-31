import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { Trophy, ChevronRight, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { Account } from "../shared/contracts";
import type { Suggestion, Training, Workout } from "../shared/training";
import { Button } from "./button";
import { dateText, fill, sets, valueText } from "./training-format";
import { loadDraft, newDraft, saveDraft, toDraft } from "./draft";
import { clock } from "./units";
import { Templates } from "./templates";
import { ImportWorkouts } from "./import-workouts";
import { Sync } from "./offline";
import { Toast } from "./feedback";
import { t } from "./i18n";
import { InsightList } from "./insight-list";
import { Insights } from "./insights";
import { MainNav } from "./main-nav";
import { forgetPage } from "./return";
import {
  bestsKey,
  type newBests,
  forgetOutcome,
  getOutcome,
  historyQuery,
  trainingQuery,
} from "./training-api";
import { EditWorkout, NewWorkout } from "./workout-form";

function reasonText(reason: Suggestion["reason"]) {
  if (reason.kind === "weekday")
    return t("You usually do this on this day of the week.");
  if (reason.kind === "gap")
    return fill(
      "You did this {days} days ago, and usually repeat it after {usual}.",
      {
        days: reason.days,
        usual: reason.usual,
      },
    );
  return t("Based on your latest workout.");
}

function Start({ account, data }: { account: Account; data: Training }) {
  const navigate = useNavigate();
  const { suggestion, stats, exercises } = data;
  const [unfinished] = useState(() => loadDraft(account.id)?.exercises.length);
  const suggested = (suggestion?.exercises ?? []).flatMap(
    (id) => exercises.find((e) => e.id === id) ?? [],
  );
  const open = () => navigate({ to: "/workouts/new" });
  const start = (filled: boolean) => {
    saveDraft(
      account.id,
      newDraft(filled ? suggested.map((e) => toDraft(e.next.exercise)) : []),
    );
    void open();
  };
  if (unfinished)
    return (
      <section className="hero">
        <h2>{t("Unfinished workout")}</h2>
        <p>{t("You have a workout that is not saved yet.")}</p>
        <button className="primary" onClick={open}>
          {t("Continue")}
        </button>
      </section>
    );
  if (!stats.total)
    return (
      <section className="hero">
        <h2>{t("Log your first workout")}</h2>
        <p>
          {t(
            "Pick an exercise and write down what you did. The app learns your routine and suggests the next workout.",
          )}
        </p>
        <button className="primary" onClick={() => start(false)}>
          <Plus aria-hidden />
          {t("Log a workout")}
        </button>
      </section>
    );
  if (!suggested.length && !stats.trainedToday)
    return (
      <section className="hero">
        <h2>{t("Welcome back")}</h2>
        <p>{t("Log a workout to start getting suggestions again.")}</p>
        <button className="primary" onClick={() => start(false)}>
          <Plus aria-hidden />
          {t("Log a workout")}
        </button>
      </section>
    );
  if (!suggested.length)
    return (
      <section className="hero">
        <h2>{t("Done for today")}</h2>
        <p>{t("Rest well. Your next suggestion is ready tomorrow.")}</p>
        <button className="secondary" onClick={() => start(false)}>
          <Plus aria-hidden />
          {t("Log another workout")}
        </button>
      </section>
    );
  return (
    <section className="hero">
      <h2>{t("Suggested for today")}</h2>
      <p>{reasonText(suggestion!.reason)}</p>
      <ul>
        {suggested.map(({ id, next }) => (
          <li key={id}>
            <strong>{next.exercise.name}</strong> {sets(next.exercise)}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <button className="primary" onClick={() => start(true)}>
          {t("Start this workout")}
        </button>
        <button className="secondary" onClick={() => start(false)}>
          {t("Start empty")}
        </button>
      </div>
    </section>
  );
}

function WorkoutRow({ workout }: { workout: Workout }) {
  return (
    <li>
      <Link
        className="workout-row"
        to="/workouts/$id"
        params={{ id: workout.id }}
      >
        <span className="min-w-0">
          <strong>{dateText(workout.date)}</strong>
          {workout.durationSeconds !== undefined && (
            <span> · {clock(workout.durationSeconds)}</span>
          )}
          {workout.exercises.map((performed, i) => (
            <span className="block text-sm" key={i}>
              {performed.name}: {sets(performed)}
            </span>
          ))}
        </span>
        <ChevronRight aria-hidden size={18} />
      </Link>
    </li>
  );
}

function History() {
  const history = useInfiniteQuery(historyQuery);
  const workouts = history.data?.pages.flatMap((page) => page.workouts);
  if (workouts && !workouts.length) return null;
  return (
    <section className="card">
      <h2>{t("Recent workouts")}</h2>
      {history.isPending && <p role="status">{t("Loading workouts…")}</p>}
      <ul>
        {workouts?.map((workout) => (
          <WorkoutRow key={workout.id} workout={workout} />
        ))}
      </ul>
      {history.isError && (
        <p role="alert">{t("Could not load your workouts.")}</p>
      )}
      {history.isLoadingError ? (
        <button className="secondary" onClick={() => history.refetch()}>
          {t("Retry")}
        </button>
      ) : (
        // It stays after the last page, so that it keeps keyboard focus.
        (history.hasNextPage || history.data?.pages[1]) && (
          <Button
            className="secondary"
            disabled={!history.hasNextPage || history.isFetching}
            onClick={() => history.fetchNextPage()}
          >
            {t("Show older")}
          </Button>
        )
      )}
    </section>
  );
}

function Home({ account, data }: { account: Account; data: Training }) {
  const client = useQueryClient();
  const [outcome] = useState(() => getOutcome(client));
  const [bests] = useState(
    () =>
      client.getQueryData<ReturnType<typeof newBests>>(bestsKey(account.id)) ??
      [],
  );
  useEffect(() => {
    forgetOutcome(client);
    client.removeQueries({ queryKey: bestsKey(account.id) });
  }, [client, account.id]);
  const { total, thisWeek, usual, streak } = data.stats;
  return (
    <>
      <div>
        <h1>{fill("Hi, {name}", { name: account.name })}</h1>
        {total > 0 && (
          <p>
            {usual
              ? fill("{count} of your usual {usual} workouts this week", {
                  count: thisWeek,
                  usual,
                })
              : fill("Workouts this week: {count}", { count: thisWeek })}
            {streak > 1 &&
              " · " + fill("{count} weeks in a row", { count: streak })}
          </p>
        )}
      </div>
      {bests.length > 0 && (
        <section className="card celebration" role="status">
          <Trophy aria-hidden />
          <h2>{t("Personal best!")}</h2>
          {bests.map(({ name, value, unit }, i) => (
            <p key={i}>
              {name} · {valueText(value, unit)}{" "}
              {unit === "kg" && t("(estimated one-rep max)")}
            </p>
          ))}
        </section>
      )}
      <Start account={account} data={data} />
      <InsightList insights={data.insights.slice(0, 1)} />
      <Templates user={account.id} />
      <History />
      <ImportWorkouts user={account.id} />
      <Sync user={account.id} />
      {outcome && <Toast>{t(outcome)}</Toast>}
    </>
  );
}

function EditPage({ data }: { data: Training }) {
  const { id } = useParams({ strict: false });
  return <EditWorkout key={id} id={id!} training={data} />;
}

export type TrainingPage = "workouts" | "new" | "edit" | "insights";

export function TrainingPages({
  account,
  page,
}: {
  account: Account;
  page: TrainingPage;
}) {
  const training = useQuery(trainingQuery(account.id));
  // The visitor has arrived, so the next sign-in opens the first page again.
  useEffect(forgetPage, []);
  return (
    <main className="dashboard training">
      <MainNav current={page === "insights" ? "insights" : "workouts"} />
      {training.data ? (
        page === "new" ? (
          <NewWorkout account={account} training={training.data} />
        ) : page === "insights" ? (
          <Insights data={training.data} user={account.id} />
        ) : page === "edit" ? (
          <EditPage data={training.data} />
        ) : (
          <Home account={account} data={training.data} />
        )
      ) : training.isError ? (
        <section className="card">
          <p role="alert">{t("Could not load your workouts.")}</p>
          <button className="secondary" onClick={() => training.refetch()}>
            {t("Retry")}
          </button>
        </section>
      ) : (
        <p role="status">{t("Loading workouts…")}</p>
      )}
    </main>
  );
}
