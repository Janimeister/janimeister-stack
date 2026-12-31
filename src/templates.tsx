import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "./button";
import { t } from "./i18n";
import { send, templatesQuery } from "./training-api";
import {
  type Draft,
  loadDraft,
  newDraft,
  saveDraft,
  toDraft,
  toInput,
} from "./draft";
import { RequestError } from "./api";
export function SaveTemplate({ draft }: { draft: Draft }) {
  const [name, setName] = useState("");
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async () => {
      const input = toInput({
        ...draft,
        exercises: draft.exercises.map((e) => ({
          ...e,
          sets: e.sets.map((s) => ({ ...s, done: false })),
        })),
      });
      if (!input) throw new Error();
      await send("PUT", "/templates", {
        name: name.trim(),
        exercises: input.exercises,
      });
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["templates"] }),
  });
  return (
    <details className="card">
      <summary>{t("Save as template")}</summary>
      <p>{t("Includes all sets, even unchecked ones. Use a unique name.")}</p>
      <label>
        {t("Template name")}
        <input
          value={name}
          maxLength={60}
          disabled={save.isPending}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          onChange={(e) => {
            save.reset();
            setName(e.target.value);
          }}
        />
      </label>
      <Button
        type="button"
        className="secondary"
        disabled={!name.trim() || save.isPending || save.isSuccess}
        onClick={() => save.mutate()}
      >
        {t("Create template")}
      </Button>
      {save.isSuccess && <p role="status">{t("Template saved")}</p>}
      {save.isError && (
        <p role="alert">
          {save.error instanceof RequestError && save.error.status === 409
            ? t("Choose another template name.")
            : t("Check the sets and try again.")}
        </p>
      )}
    </details>
  );
}
export function Templates({ user }: { user: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery(templatesQuery(user));
  const remove = useMutation({
    mutationFn: (name: string) =>
      send("DELETE", "/templates?name=" + encodeURIComponent(name)),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ["templates", user] }),
  });
  if (list.isError)
    return (
      <button className="secondary" onClick={() => list.refetch()}>
        {t("Retry loading templates")}
      </button>
    );
  if (!list.data?.length) return null;
  return (
    <section className="card">
      <h2>{t("My templates")}</h2>
      {list.data.map(({ name, exercises }) => (
        <div key={name}>
          <h3>{name}</h3>
          <p className="break-words">
            {exercises.map((e) => e.name).join(" · ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="secondary"
              onClick={() => {
                if (
                  loadDraft(user)?.exercises.length &&
                  !window.confirm(t("Replace the unfinished workout?"))
                )
                  return;
                saveDraft(user, newDraft(exercises.map(toDraft)));
                void navigate({ to: "/workouts/new" });
              }}
            >
              {t("Start template")}
            </button>
            <Button
              className="secondary danger"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(t("Delete this template?")))
                  remove.mutate(name);
              }}
            >
              {t("Delete template")}
            </Button>
          </div>
        </div>
      ))}
      {remove.isError && (
        <p role="alert">{t("Could not delete the template.")}</p>
      )}
    </section>
  );
}
