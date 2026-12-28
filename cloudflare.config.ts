import { bindings, defineConfig, triggers } from "cf/config";
import { workerSecretNames } from "./worker-secret-names.ts";

export const localId = "22efbcd4-14ac-46e7-9e90-37675ea825a4";
export const targets = {
  production: {
    name: "janimeister-stack",
    database: "janimeister-stack",
    id: "00000000-0000-0000-0000-000000000000",
  },
  staging: {
    name: "janimeister-stack-staging",
    database: "janimeister-stack-staging",
    id: "00000000-0000-0000-0000-000000000000",
  },
};

export default defineConfig(({ mode }) => {
  const { name, database, id } =
    mode === "staging" ? targets.staging : targets.production;
  if (Object.values(targets).some((t) => t.id.toLowerCase() === localId))
    throw new Error("The local D1 ID is reserved for development.");
  return {
    worker: {
      name,
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint: "./worker/index.ts",
      observability: {
        enabled: true,
        logs: { enabled: true, invocationLogs: false },
      },
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api", "/api/*"],
      },
      triggers: [triggers.scheduled({ schedule: "23 3 * * *" })],
      env: {
        // Plugin 2 only forwards declared .dev.vars keys. Never bundle values.
        ...(mode === "development"
          ? Object.fromEntries(
              workerSecretNames.map((name) => [name, bindings.secret()]),
            )
          : {}),
        DB: bindings.d1({
          name: database,
          id: mode === "development" ? localId : id,
        }),
      },
    },
  };
});
