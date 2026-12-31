import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Plus, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Account } from "../shared/contracts";
import type { Advice, Effort, Kind, Training } from "../shared/training";
import { maxSets } from "../shared/app";
import { RequestError } from "./api";
import { SaveTemplate } from "./templates";
import { Button } from "./button";
import {
  clearDraft,
  elapsed,
  emptySet,
  loadDraft,
  localToday,
  newDraft,
  readSet,
  saveDraft,
  toDraft,
  toInput,
  type Draft,
  type DraftExercise,
  type DraftSet,
} from "./draft";
import { enqueue, forgetPending, offlineUser } from "./offline";
import { clock, parseSeconds, secondsText } from "./units";
import { t } from "./i18n";
import {
  bestsKey,
  newBests,
  trainingQuery,
  refreshTraining,
  send,
  setOutcome,
  workoutQuery,
  type Outcome,
} from "./training-api";
import { dateText, fill, sets } from "./training-format";

const adviceText = {
  heavier: "Last time went well, so this adds a little weight.",
  reps: "One more rep than last time.",
  longer: "Last time felt easy, so this is a little longer.",
  repeat: "Same as last time.",
  ease: "It has been a while, so this starts a little lighter.",
} as const satisfies Record<Advice, string>;
const effortText = {
  easy: "Easy",
  right: "Just right",
  hard: "Hard",
} as const satisfies Record<Effort, string>;
const efforts = Object.keys(effortText) as Effort[];
const starters: [Parameters<typeof t>[0], Kind][] = [
  ["Squat", "strength"],
  ["Bench press", "strength"],
  ["Deadlift", "strength"],
  ["Overhead press", "strength"],
  ["Barbell row", "strength"],
  ["Pull-up", "strength"],
  ["Push-up", "strength"],
  ["Plank", "endurance"],
  ["Running", "endurance"],
  ["Walking", "endurance"],
  ["Cycling", "endurance"],
  ["Swimming", "endurance"],
];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const nameOf = (text: string) => text.replace(/\s+/g, " ").trim();

function Picker({
  training,
  taken,
  onAdd,
}: {
  training: Training;
  taken: DraftExercise[];
  onAdd: (exercise: DraftExercise) => void;
}) {
  const [search, setSearch] = useState("");
  const name = nameOf(search);
  const known = training.exercises.map((e) => ({
    name: e.last.exercise.name,
    kind: e.last.exercise.kind,
    draft: () => toDraft(e.next.exercise),
  }));
  const fresh = (name: string, kind: Kind): DraftExercise => ({
    key: crypto.randomUUID(),
    name,
    kind,
    sets: [emptySet()],
  });
  const choices = [
    ...known,
    ...starters
      .map(([key, kind]) => ({ name: t(key), kind }))
      .filter((s) => !known.some((k) => same(k.name, s.name)))
      .map((s) => ({ ...s, draft: () => fresh(s.name, s.kind) })),
  ];
  const free = choices.filter(
    (choice) =>
      !taken.some((e) => same(e.name, choice.name) && e.kind === choice.kind),
  );
  const matches = free
    .filter((c) => c.name.toLowerCase().includes(name.toLowerCase()))
    .slice(0, name ? 12 : 8);
  const exact = [...choices, ...taken].some((c) => same(c.name, name));
  const add = (exercise: DraftExercise) => {
    setSearch("");
    onAdd(exercise);
  };
  return (
    <section className="card">
      <h2>{t("Add an exercise")}</h2>
      <label>
        {t("Search or type a new name")}
        <input
          type="search"
          value={search}
          maxLength={60}
          autoComplete="off"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            // Enter would save the whole workout.
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (name && matches[0]) add(matches[0].draft());
          }}
        />
      </label>
      {known.length > 0 && !name && (
        <p className="text-sm">{t("Your usual choices come first.")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {matches.map((choice) => (
          <button
            type="button"
            className="secondary chip"
            key={choice.kind + choice.name}
            onClick={() => add(choice.draft())}
          >
            <Plus aria-hidden />
            {choice.name}
          </button>
        ))}
        {name &&
          !exact &&
          (["strength", "endurance"] as const).map((kind) => (
            <button
              type="button"
              className="secondary chip"
              key={kind}
              onClick={() => add(fresh(name, kind))}
            >
              <Plus aria-hidden />
              {fill(
                kind === "strength"
                  ? "Add “{name}” with weight and reps"
                  : "Add “{name}” with time and distance",
                { name },
              )}
            </button>
          ))}
      </div>
    </section>
  );
}

function ExerciseCard({
  exercise,
  training,
  checked,
  tracking,
  full,
  onChange,
  onRemove,
}: {
  exercise: DraftExercise;
  training?: Training;
  checked: boolean;
  tracking: boolean;
  full: boolean;
  onChange: (sets: DraftSet[]) => void;
  onRemove: () => void;
}) {
  const { name, kind, sets: rows } = exercise;
  const help = useId();
  const known = training?.exercises.find(
    ({ last }) => same(last.exercise.name, name) && last.exercise.kind === kind,
  );
  const [first, second] =
    kind === "strength"
      ? ([t("Weight (kg)"), t("Reps")] as const)
      : ([t("Time (min)"), t("Distance (km)")] as const);
  const change = (key: string, value: Partial<DraftSet>) =>
    onChange(rows.map((set) => (set.key === key ? { ...set, ...value } : set)));
  return (
    <section className="card">
      <div className="flex justify-between items-start gap-3">
        <h2 className="min-w-0" id={exercise.key} tabIndex={-1}>
          {name}
        </h2>
        <button
          type="button"
          className="icon shrink-0"
          aria-label={`${t("Remove exercise")}: ${name}`}
          onClick={onRemove}
        >
          <Trash2 />
        </button>
      </div>
      {known && (
        <p className="text-sm">
          {t("Last time:")} {sets(known.last.exercise)} (
          {dateText(known.last.date, { day: "numeric", month: "short" })}).{" "}
          {t(adviceText[known.next.advice])}
        </p>
      )}
      <div className={training ? "sets live-sets" : "sets"}>
        <div className="set-row" aria-hidden="true">
          <span>{t("Set")}</span>
          <span>{first}</span>
          <span>{second}</span>
        </div>
        {rows.map((set, i) => {
          const read = readSet(kind, set);
          const last = known?.last.exercise;
          const previous =
            last?.sets[i] &&
            (last.kind === "strength"
              ? sets({ kind: "strength", name, sets: [last.sets[i]] })
              : sets({ kind: "endurance", name, sets: [last.sets[i]] }));
          const context = [!i && help, previous && set.key]
            .filter(Boolean)
            .join(" ");
          const field = (key: "first" | "second", label: string) => (
            <input
              // A time can have a colon, which number keyboards on phones lack.
              inputMode={label === t("Time (min)") ? "text" : "decimal"}
              autoComplete="off"
              maxLength={10}
              aria-label={`${name}, ${t("Set").toLowerCase()} ${i + 1}, ${label}`}
              aria-describedby={context || undefined}
              aria-invalid={
                checked &&
                (!tracking || Boolean(set.done)) &&
                read[key] === null
              }
              value={set[key]}
              onChange={(event) =>
                change(set.key, { [key]: event.target.value })
              }
            />
          );
          return (
            <div className="set-row" data-done={set.done} key={set.key}>
              <span aria-hidden="true">{i + 1}</span>
              {field("first", first)}
              {field("second", second)}
              {training && (
                <label className="set-check">
                  <input
                    type="checkbox"
                    aria-label={fill("Completed set {n} of {name}", {
                      n: i + 1,
                      name,
                    })}
                    checked={Boolean(set.done)}
                    onChange={(event) =>
                      change(set.key, { done: event.target.checked })
                    }
                  />
                </label>
              )}
              <Button
                type="button"
                className="icon"
                disabled={rows.length === 1}
                aria-label={`${t("Remove set")} ${i + 1}: ${name}`}
                onClick={() => onChange(rows.filter((s) => s.key !== set.key))}
              >
                <X />
              </Button>
              {previous && (
                <span className="previous-set" id={set.key}>
                  {t("Last workout ·")} {previous}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-sm" id={help}>
        {kind === "strength"
          ? t("Leave the weight empty for body weight.")
          : t("The distance is optional.")}
      </p>
      <Button
        type="button"
        className="secondary"
        disabled={full}
        aria-label={`${t("Add set")}: ${name}`}
        onClick={() =>
          onChange([
            ...rows,
            { ...rows[rows.length - 1], key: emptySet().key, done: false },
          ])
        }
      >
        <Plus aria-hidden />
        {t("Add set")}
      </Button>
    </section>
  );
}

function Duration({
  draft,
  edit,
  live,
}: {
  draft: Draft;
  edit: (change: Partial<Draft>) => void;
  live: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const running = draft.startedAt !== undefined;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  const seconds = elapsed(draft, now);
  return (
    <div className="flex flex-wrap gap-3 items-center">
      {running ? (
        <strong className="tabular-nums">
          {t("Duration")} {clock(seconds ?? 0)}
        </strong>
      ) : (
        <label className="date-field">
          {t("Duration (min)")}
          <input
            type="text"
            inputMode="text"
            placeholder="45:00"
            defaultValue={seconds === undefined ? "" : secondsText(seconds)}
            onChange={(event) => {
              const value = event.target.value.trim();
              edit({
                durationSeconds: value
                  ? (parseSeconds(value) ?? -1)
                  : undefined,
              });
            }}
          />
        </label>
      )}
      {live && (
        <Button
          type="button"
          className="secondary chip"
          disabled={!running && (seconds ?? 0) < 0}
          onClick={() =>
            edit(
              running
                ? { durationSeconds: elapsed(draft), startedAt: undefined }
                : { startedAt: Date.now() },
            )
          }
        >
          {running ? t("Pause timing") : t("Start timing")}
        </Button>
      )}
      {seconds !== undefined && (seconds < 0 || seconds > 604800) && (
        <p role="alert">{t("Enter a duration of at most seven days.")}</p>
      )}
    </div>
  );
}
function Rest({
  until,
  extend,
  skip,
}: {
  until: number;
  extend: () => void;
  skip: () => void;
}) {
  const remaining = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(left);
      if (!left) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [until]);
  return (
    <div className="rest-bar">
      {seconds ? (
        <strong role="timer">
          {t("Rest")} {Math.floor(seconds / 60)}:
          {String(seconds % 60).padStart(2, "0")}
        </strong>
      ) : (
        <strong role="status">{t("Rest over")}</strong>
      )}
      <button type="button" className="secondary chip" onClick={extend}>
        +30 s
      </button>
      <button type="button" className="secondary chip" onClick={skip}>
        {seconds ? t("Skip rest") : t("Dismiss")}
      </button>
    </div>
  );
}

function WorkoutForm({
  user,
  title,
  filled,
  initial,
  training,
  hints,
  onEdit,
  onDone,
  onLeave,
  remove,
}: {
  user?: string;
  title: string;
  filled?: boolean;
  initial: Draft;
  training: Training;
  hints: boolean;
  onEdit?: (draft: Draft) => void;
  onDone: () => void;
  onLeave?: () => void;
  remove: { label: string; question: string; saved: boolean };
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState("");
  const [added, setAdded] = useState("");
  // The new exercise appears above the button that was pressed.
  useEffect(() => {
    if (added) document.getElementById(added)?.focus();
  }, [added]);
  const edit = (change: Partial<Draft>) => {
    const next = { ...draft, ...change };
    if (hints && change.exercises) {
      const previouslyDone = new Set(
        draft.exercises.flatMap((e) =>
          e.sets.filter((s) => s.done).map((s) => s.key),
        ),
      );
      const done = change.exercises.flatMap((e) =>
        e.sets.filter((s) => s.done),
      );
      const added = done.find((s) => !previouslyDone.has(s.key));
      // The first finished set of today's workout starts the stopwatch.
      if (
        added &&
        !previouslyDone.size &&
        draft.date === localToday() &&
        elapsed(draft) === undefined
      )
        next.startedAt = Date.now();
      const seconds = draft.restSeconds ?? 90;
      if (added && seconds)
        next.rest = { set: added.key, until: Date.now() + seconds * 1000 };
      else if (!done.some((s) => s.key === draft.rest?.set))
        next.rest = undefined;
    }
    setDraft(next);
    onEdit?.(next);
  };
  const leave = async (outcome?: Outcome) => {
    onDone();
    if (outcome) setOutcome(client, outcome);
    // The next page then starts with what this workout changed.
    await refreshTraining(client);
    if (user && outcome === "Workout saved") {
      const after = client.getQueryData(trainingQuery(user).queryKey);
      if (after)
        client.setQueryData(
          bestsKey(user),
          newBests(training, after, draft.date),
        );
    }
    await navigate({ to: "/dashboard" });
    onLeave?.();
  };
  const path = "/workouts/" + draft.id;
  const [queued, setQueued] = useState(false);
  useEffect(() => {
    if (!queued) return;
    const resume = () => location.assign("/dashboard");
    window.addEventListener("online", resume);
    return () => window.removeEventListener("online", resume);
  }, [queued]);
  const save = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const input = toInput(draft);
      if (!input) throw new Error();
      if (user && !navigator.onLine) {
        enqueue(user, draft.id, input, Boolean(draft.sent));
        return true;
      }
      if (user) edit({ sent: true });
      await send("PUT", path, input, user);
      forgetPending(draft.id);
      return false;
    },
    onSuccess: (local) => {
      if (!local) return leave("Workout saved");
      onDone();
      setQueued(true);
    },
  });
  const discard = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      if (remove.saved)
        await send("DELETE", path).catch((error) => {
          // Someone who pressed twice, or on another device, has the same wish.
          if (!(error instanceof RequestError && error.status === 404))
            throw error;
        });
      forgetPending(draft.id);
    },
    onSuccess: () => leave(remove.saved ? "Workout deleted" : undefined),
  });
  if (queued)
    return (
      <section className="card">
        <h1>{t("Saved on this device")}</h1>
        <p>{t("Open Workouts online to sync.")}</p>
        <button
          className="primary"
          onClick={() => location.assign("/dashboard")}
        >
          {t("Workouts")}
        </button>
      </section>
    );
  const busy = save.isPending || discard.isPending;
  const count = draft.exercises.reduce((sum, e) => sum + e.sets.length, 0);
  const completed = draft.exercises.reduce(
    (sum, e) => sum + e.sets.filter((s) => s.done).length,
    0,
  );
  const full = count >= maxSets;
  const submit = () => {
    if (busy) return;
    save.reset();
    if (!draft.exercises.length)
      return setProblem(t("Add at least one exercise first."));
    if (!draft.date || draft.date > localToday())
      return setProblem(t("Choose a date that is not in the future."));
    const seconds = elapsed(draft);
    if (seconds !== undefined && (seconds < 0 || seconds > 604800))
      return setProblem(t("Enter a duration of at most seven days."));
    if (!toInput(draft)) {
      setProblem(
        t(
          "Check the marked fields. Use numbers such as 62.5, or 25:30 for a time.",
        ),
      );
      // After the fields have been marked.
      requestAnimationFrame(() =>
        form.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    if (
      completed &&
      completed < count &&
      !window.confirm(
        t("Save only the checked sets? Unchecked sets will be discarded."),
      )
    )
      return;
    setProblem("");
    save.mutate();
  };
  return (
    <form
      ref={form}
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h1>{title}</h1>
      {filled && (
        <p>
          {t(
            "Filled in from what you did before. Change anything that went differently.",
          )}
        </p>
      )}
      <fieldset disabled={busy} className="contents">
        <label className="date-field">
          {t("Date")}
          <input
            type="date"
            required
            max={localToday()}
            value={draft.date}
            onChange={(event) => edit({ date: event.target.value })}
          />
        </label>
        <Duration draft={draft} edit={edit} live={hints} />
        {hints && count > 0 && (
          <div>
            <strong role="status">
              {fill("{done} of {total} sets complete", {
                done: completed,
                total: count,
              })}
            </strong>
            <p className="text-sm">
              {t(
                "Check sets as you go to save only those sets. Leave all unchecked to log every set.",
              )}
            </p>
          </div>
        )}
        {hints && (completed > 0 || draft.restSeconds !== undefined) && (
          <label className="date-field">
            {t("Rest after each set")}
            <select
              value={draft.restSeconds ?? 90}
              onChange={(event) =>
                edit({
                  restSeconds: Number(event.target.value),
                  rest: undefined,
                })
              }
            >
              {[0, 30, 60, 90, 120, 180, 300].map((s) => (
                <option key={s} value={s}>
                  {s ? s + " s" : t("Off")}
                </option>
              ))}
            </select>
          </label>
        )}
        {draft.rest && (
          <Rest
            key={draft.rest.until}
            until={draft.rest.until}
            skip={() => edit({ rest: undefined })}
            extend={() => {
              if (draft.rest)
                edit({
                  rest: {
                    ...draft.rest,
                    until: Math.max(Date.now(), draft.rest.until) + 30000,
                  },
                });
            }}
          />
        )}
        {draft.exercises.map((exercise) => (
          <ExerciseCard
            key={exercise.key}
            exercise={exercise}
            training={hints ? training : undefined}
            checked={Boolean(problem)}
            tracking={completed > 0}
            full={full}
            onChange={(sets) =>
              edit({
                exercises: draft.exercises.map((e) =>
                  e.key === exercise.key ? { ...e, sets } : e,
                ),
              })
            }
            onRemove={() =>
              edit({
                exercises: draft.exercises.filter(
                  (e) => e.key !== exercise.key,
                ),
              })
            }
          />
        ))}
        {draft.exercises.length < 30 && !full && (
          <Picker
            training={training}
            taken={draft.exercises}
            onAdd={(exercise) => {
              setProblem("");
              edit({ exercises: [...draft.exercises, exercise] });
              setAdded(exercise.key);
            }}
          />
        )}
        {count > 0 && navigator.onLine && <SaveTemplate draft={draft} />}
        <section className="card">
          <fieldset>
            <legend className="font-bold text-sm mb-2">
              {t("How did it feel? (optional)")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {efforts.map((effort) => (
                <button
                  key={effort}
                  type="button"
                  className="secondary"
                  aria-pressed={draft.effort === effort}
                  onClick={() =>
                    edit({ effort: draft.effort === effort ? null : effort })
                  }
                >
                  {t(effortText[effort])}
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            {t("Note (optional)")}
            <textarea
              rows={2}
              maxLength={500}
              value={draft.note}
              onChange={(event) => edit({ note: event.target.value })}
            />
          </label>
        </section>
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <Button className="primary" disabled={busy}>
          {t("Save workout")}
        </Button>
        <Button
          type="button"
          className="secondary danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm(remove.question)) discard.mutate();
          }}
        >
          {remove.label}
        </Button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {save.isError && (
        <p role="alert">
          {t(
            "Could not save the workout. Your entries are still here, so try again.",
          )}
        </p>
      )}
      {discard.isError && (
        <p role="alert">{t("Could not delete the workout. Try again.")}</p>
      )}
    </form>
  );
}

export function NewWorkout({
  account,
  training,
  onLeave,
}: {
  account: Pick<Account, "id">;
  training: Training;
  onLeave?: () => void;
}) {
  const [initial] = useState(() => loadDraft(account.id) ?? newDraft());
  return (
    <WorkoutForm
      user={account.id}
      title={t("Log a workout")}
      filled={initial.exercises.length > 0}
      initial={initial}
      training={training}
      hints
      onEdit={(draft) => saveDraft(account.id, draft)}
      onDone={() => clearDraft(account.id)}
      onLeave={onLeave}
      remove={{
        label: t("Discard workout"),
        question: t("Discard this workout?"),
        saved: false,
      }}
    />
  );
}

export function EditWorkout({
  id,
  training,
}: {
  id: string;
  training: Training;
}) {
  const workout = useQuery(workoutQuery(id));
  if (workout.isPending) return <p role="status">{t("Loading workouts…")}</p>;
  if (workout.isError)
    return (
      <section className="card">
        <p role="alert">
          {workout.error instanceof RequestError && workout.error.status === 404
            ? t("This workout was not found.")
            : t("Could not load your workouts.")}
        </p>
        <button className="secondary" onClick={() => workout.refetch()}>
          {t("Retry")}
        </button>
      </section>
    );
  const { exercises, ...rest } = workout.data;
  return (
    <WorkoutForm
      title={t("Edit workout")}
      initial={{ ...rest, exercises: exercises.map(toDraft) }}
      training={training}
      hints={false}
      onDone={() => {}}
      remove={{
        label: t("Delete workout"),
        question: t("Delete this workout?"),
        saved: true,
      }}
    />
  );
}

export function OfflineWorkout() {
  const id = offlineUser();
  // Offline, the next page is this same form, so it has to start again.
  const [round, setRound] = useState(0);
  if (!id)
    return (
      <main className="notice">
        <h1>{t("Offline logging")}</h1>
        <p>{t("Enable offline logging in Settings while connected.")}</p>
      </main>
    );
  return (
    <main className="dashboard training">
      <p role="status">{t("Offline logging")}</p>
      <NewWorkout
        key={round}
        onLeave={() => setRound((n) => n + 1)}
        account={{ id }}
        training={{
          exercises: [],
          suggestion: null,
          coach: null,
          insights: [],
          hidden: [],
          stats: {
            total: 0,
            days: {},
            trainedToday: false,
            thisWeek: 0,
            usual: null,
            streak: 0,
            weeks: [],
          },
        }}
      />
    </main>
  );
}
