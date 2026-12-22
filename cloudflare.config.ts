import { bindings, defineConfig, triggers } from "cf/config";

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
          ? {
              BETTER_AUTH_URL: bindings.secret(),
              BETTER_AUTH_SECRET: bindings.secret(),
              ADMIN_USER_IDS: bindings.secret(),
              ADMIN_MFA_RESET: bindings.secret(),
              AUDIT_RETENTION_DAYS: bindings.secret(),
              TURNSTILE_SITE_KEY: bindings.secret(),
              TURNSTILE_SECRET_KEY: bindings.secret(),
              EMAIL_FROM: bindings.secret(),
              RESEND_API_KEY: bindings.secret(),
              GITHUB_CLIENT_ID: bindings.secret(),
              GITHUB_CLIENT_SECRET: bindings.secret(),
              GOOGLE_CLIENT_ID: bindings.secret(),
              GOOGLE_CLIENT_SECRET: bindings.secret(),
            }
          : {}),
        DB: bindings.d1({
          name: database,
          id: mode === "development" ? localId : id,
        }),
      },
    },
  };
});
