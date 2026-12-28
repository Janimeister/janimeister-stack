import { workerSecretNames } from "../worker-secret-names.ts";

const knownNames = new Set(workerSecretNames);

export function checkSecrets(secrets) {
  if (
    !secrets ||
    Array.isArray(secrets) ||
    typeof secrets !== "object" ||
    Object.values(secrets).some(
      (value) => typeof value !== "string" || !value.trim(),
    )
  )
    throw new Error(
      "Use non-empty strings in WORKER_SECRETS and omit unused keys.",
    );
  const unknownNames = Object.keys(secrets).filter(
    (name) => !knownNames.has(name),
  );
  if (unknownNames.length)
    throw new Error(
      "Unknown settings in WORKER_SECRETS: " +
        unknownNames.map((name) => JSON.stringify(name)).join(", ") +
        ". Check worker-secret-names.ts.",
    );
  if (
    secrets.BETTER_AUTH_URL === "https://app.example" ||
    ["GITHUB", "GOOGLE"].some(
      (key) =>
        secrets[key + "_CLIENT_ID"]?.trim() === "<client ID>" ||
        secrets[key + "_CLIENT_SECRET"]?.trim() === "<client secret>",
    )
  )
    throw new Error(
      "Replace the placeholders from docs/deploy.md in WORKER_SECRETS.",
    );
  for (const [left, right] of [
    ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"],
    ["EMAIL_FROM", "RESEND_API_KEY"],
    ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  ]) {
    if (Boolean(secrets[left]) !== Boolean(secrets[right]))
      throw new Error(
        "Provide both " + left + " and " + right + " or omit both.",
      );
  }
  if (
    secrets.AUDIT_RETENTION_DAYS !== undefined &&
    !/^[1-9]\d{0,4}$/.test(secrets.AUDIT_RETENTION_DAYS)
  )
    throw new Error(
      "Set AUDIT_RETENTION_DAYS to a positive whole number of days or omit it.",
    );
  if (
    secrets.ADMIN_MFA_RESET !== undefined &&
    secrets.ADMIN_MFA_RESET !== "true"
  )
    throw new Error('Set ADMIN_MFA_RESET to "true" or omit it.');
  const url = secrets.BETTER_AUTH_URL;
  if (
    typeof url !== "string" ||
    !URL.canParse(url) ||
    !url.startsWith("https://") ||
    new URL(url).origin !== url
  )
    throw new Error(
      "Set BETTER_AUTH_URL to the exact HTTPS origin without a trailing slash.",
    );
  if (
    typeof secrets.BETTER_AUTH_SECRET !== "string" ||
    secrets.BETTER_AUTH_SECRET.trim().length < 32
  )
    throw new Error("Use a random BETTER_AUTH_SECRET of 32+ characters.");
  if (
    !(secrets.EMAIL_FROM && secrets.RESEND_API_KEY) &&
    !["GITHUB", "GOOGLE"].some(
      (key) => secrets[key + "_CLIENT_ID"] && secrets[key + "_CLIENT_SECRET"],
    )
  )
    throw new Error("Configure at least one sign-in provider.");
}
