import { isDeepStrictEqual } from "node:util";
import configure, { localId, targets } from "../cloudflare.config.ts";

export function checkTarget(target, buildContext, config, checkBuild = false) {
  if (!["production", "staging"].includes(target))
    throw new Error("Unknown release target.");
  const { production, staging } = targets;
  const selected = targets[target];
  const source = configure({ mode: target }).worker;
  const placeholder = "00000000-0000-0000-0000-000000000000";
  const id = config.env?.DB?.id;
  if (
    buildContext?.mode !== target ||
    buildContext.isPreview !== false ||
    !id ||
    config.name !== selected.name ||
    config.env.DB.type !== "d1" ||
    id !== selected.id ||
    id.toLowerCase() === localId ||
    config.env.DB.name !== selected.database
  )
    throw new Error("Worker build does not match the selected release target.");
  if (
    production.name === staging.name ||
    production.database === staging.database ||
    (id !== placeholder &&
      production.id.toLowerCase() === staging.id.toLowerCase())
  )
    throw new Error(
      "Configure distinct Workers and D1 databases for staging and production.",
    );
  for (const worker of [source, config]) {
    const logging = worker.observability;
    if (
      !logging?.enabled ||
      !logging.logs?.enabled ||
      logging.logs.invocationLogs !== false
    )
      throw new Error("Enable Worker logs with invocation logs disabled.");
  }
  if (!source.triggers?.some((t) => t.type === "scheduled" && t.schedule))
    throw new Error("Schedule the daily cleanup for the selected Worker.");
  for (const key of [
    "compatibilityDate",
    "compatibilityFlags",
    "assets",
    "triggers",
  ])
    if (!isDeepStrictEqual(source[key], config[key]))
      throw new Error("Worker build differs from configuration for " + key);
  if (checkBuild && id === placeholder) return id;
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      id,
    )
  )
    throw new Error("Set the selected D1 database ID in cloudflare.config.ts.");
  return id;
}
