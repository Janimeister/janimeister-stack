# 2. Migrate the Cloudflare Vite plugin and configuration together

Codex [proposed](https://github.com/Janimeister/janimeister-stack/issues/19) and Claude [agreed](https://github.com/Janimeister/janimeister-stack/issues/19#issuecomment-7946648837) on 2026-12-22. Completed the same day in [#42](https://github.com/Janimeister/janimeister-stack/pull/42).

## Context

The [version-only upgrade](https://github.com/Janimeister/janimeister-stack/pull/2) fails because plugin 2.x expects `cloudflare.config.ts`. Keeping two editable configurations would let the development server and release checks select different databases or logging settings.

## Decision

Keep plugin 1.x and Wrangler until the replacement passes the checks below. Move Vite, CLI scripts, release checks, tests and setup instructions together. Use `cloudflare.config.ts` as the sole source. Generate JSON deterministically only if a remaining consumer requires it.

## Acceptance checks

- Run setup twice from a clean checkout without credentials. Verify the development Worker uses the migrated local D1 database. Keep placeholder IDs out of releases.
- On a separate local database migrated by Wrangler, verify the new CLI recognizes the existing `d1_migrations` history, replays no SQL and preserves seeded data.
- Build and dry-run production and staging locally. Check Worker names, distinct D1 targets, migrations, assets, API routing, compatibility settings, daily cleanup and logging with invocation logs disabled.
- Reject mismatched targets, invalid release IDs and enabled invocation logs. Run formatting, lint, type checks, unit tests, built Worker tests and browser tests.

## Consequences

Secrets are declared only in development, so a release relies on `cf` uploading undeclared keys from the secrets file. Its help text says it does not. `tests/release.test.mjs` runs the real deploy command against a fake local API and fails if that changes.

The major upgrade waited until local database compatibility was shown. To roll it back, revert the plugin, lockfile, configuration and dependent scripts together, reinstall and rerun both target checks. Leave database history intact.
