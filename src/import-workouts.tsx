import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "./button";
import { localToday } from "./draft";
import { t } from "./i18n";
import { importId, parseTracker, RowError } from "./import-csv";
import { fill, sets } from "./training-format";
import { refreshTraining, send } from "./training-api";
import { RequestError } from "./api";

export function ImportWorkouts({ user }: { user: string }) {
  const client = useQueryClient();
  const [file, select] = useState<File>();
  const [imperial, units] = useState(false);
  const [progress, setProgress] = useState(0);
  const preview = useMutation({
    mutationFn: async () => {
      if (!file || file.size > 2_000_000) throw new Error();
      return parseTracker(await file.text(), localToday(), imperial);
    },
  });
  const upload = useMutation({
    mutationFn: async () => {
      let added = 0,
        skipped = 0;
      setProgress(0);
      for (const { key, input } of preview.data?.workouts ?? []) {
        const id = await importId(user, key);
        try {
          await send("PUT", "/workouts/" + id, input, user, true);
          added++;
        } catch (error) {
          if (error instanceof RequestError && error.status === 412) skipped++;
          else throw error;
        }
        setProgress(added + skipped);
      }
      return { added, skipped };
    },
    onSettled: () => refreshTraining(client),
  });
  const reset = () => {
    preview.reset();
    upload.reset();
    setProgress(0);
  };
  const busy = preview.isPending || upload.isPending;
  return (
    <section className="grid gap-4">
      <h2>{t("Import workouts")}</h2>
      <p>
        {t(
          "CSV with one set per row. Use Date, Workout Name, Exercise Name, Weight, Reps, Seconds and Distance. Use YYYY-MM-DD or a start timestamp. Up to 250 workouts and 2 MB per file.",
        )}
      </p>
      <label>
        {t("Workout CSV")}
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(event) => {
            reset();
            select(event.target.files?.[0]);
          }}
        />
      </label>
      <label>
        {t("Units for Weight and Distance without labels")}
        <select
          disabled={busy}
          value={imperial ? "lb" : "kg"}
          onChange={(event) => {
            reset();
            units(event.target.value === "lb");
          }}
        >
          <option value="kg">kg / km</option>
          <option value="lb">lb / mi</option>
        </select>
      </label>
      <Button
        className="secondary"
        disabled={!file || busy}
        onClick={() => {
          upload.reset();
          preview.mutate();
        }}
      >
        {t("Preview CSV")}
      </Button>
      {preview.isError && (
        <p role="alert">
          {preview.error instanceof RowError
            ? fill(
                "Check the date, name and numbers on row {row}. Nothing was imported.",
                { row: preview.error.row },
              )
            : t(
                "Check that the file has the columns above and is within the limits. Nothing was imported.",
              )}
        </p>
      )}
      {preview.data && (
        <>
          <p>
            {t(
              "Matching start times and titles are grouped. Previously imported workouts are skipped. Notes are ignored.",
            )}
          </p>
          {preview.data.empty > 0 && (
            <p>
              {fill("Left out, because nothing was done: {count}", {
                count: preview.data.empty,
              })}
            </p>
          )}
          <ul className="max-h-64 overflow-auto wrap-anywhere" tabIndex={0}>
            {preview.data.workouts.map(({ key, input }) => (
              <li className="py-2" key={key}>
                <strong>{input.date}</strong>
                {input.exercises.map((e, i) => (
                  <p key={i}>
                    {e.name} · {sets(e)}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          <Button
            className="primary"
            disabled={busy || upload.isSuccess}
            onClick={() => upload.mutate()}
          >
            {fill("Import workouts ({count})", {
              count: preview.data.workouts.length,
            })}
          </Button>
          {upload.isPending && (
            <progress
              value={progress}
              max={preview.data.workouts.length}
              aria-label={t("Import workouts")}
            />
          )}
          {upload.data && (
            <p role="status">
              {fill("Imported: {added} · Skipped: {skipped}", upload.data)}
            </p>
          )}
          {upload.isError && (
            <p role="alert">
              {fill("Import stopped after {count}. Retry to resume.", {
                count: progress,
              })}
            </p>
          )}
        </>
      )}
    </section>
  );
}
