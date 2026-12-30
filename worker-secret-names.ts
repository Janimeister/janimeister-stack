// Add application-specific secrets here so development and releases agree.
export const workerSecretNames = [
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "ADMIN_USER_IDS",
  "ADMIN_MFA_RESET",
  "AUDIT_RETENTION_DAYS",
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET_KEY",
  "EMAIL_FROM",
  "RESEND_API_KEY",
  "ANTHROPIC_API_KEY",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
] as const;
