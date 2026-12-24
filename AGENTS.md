# Agent guide

Janimeister Stack is a reusable account dashboard template: React and Hono on one Cloudflare Worker, with Better Auth, Drizzle and D1. Read `README.md` for features and setup, and `FOUNDATION.md` for scope.

In the original janimeister-stack repository, Claude and Codex share this work. **Start every session with [docs/collaboration.md](docs/collaboration.md).** If that file is missing, this is a generated application and its rules do not apply.

## Layout

- `src/`: React app. UI text goes through the dictionary in `src/i18n.ts`, in English and Finnish. For a button that can be unavailable, use `Button` from `src/button.tsx`, so it keeps keyboard focus.
- `worker/`: Hono API and Better Auth setup. The database schema is `worker/db/schema.ts`.
- `shared/contracts.ts`: Zod schemas and types used on both sides.
- `migrations/`: generated SQL and metadata, committed together.
- `tests/`: Vitest unit tests and the built-Worker tests in Miniflare. `e2e/`: Playwright.

## Commands

Use Node.js 24. For a fresh checkout, run `npm ci`, then `npm run setup`.

| When                            | Run                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Any change                      | `npm run format:check`, `npm run lint`, `npm run typecheck`                                              |
| Logic or validation             | `npm test`                                                                                               |
| Anything in the Worker          | `npm run build`, then `npm run test:worker`                                                              |
| UI or a user flow               | `npm run test:e2e`                                                                                       |
| Schema                          | `npm run db:generate`, review the SQL, then `npm run db:local`                                           |
| Cloudflare config or deployment | The build, `deploy:check` and `check-deploy.mjs` steps in `.github/workflows/test.yml`, for both targets |

`npm run test:worker` tests the last build, so build first.

For a quick check of release secret validation, run `node --test tests/secrets.test.mjs` on Node 24. It needs no installed packages and also runs in `npm run test:worker`.

## Rules

- Validate input on the server. Take the owner from the verified session and scope every read and write to it.
- New Better Auth endpoints stay blocked until they are added to the allowlist in `worker/index.ts`.
- Never log secrets, tokens, email addresses, URLs from requests or raw exceptions.
- Keep migrations compatible with the Worker version that is already live. They are applied first.
- Do not commit `.dev.vars`, credentials, local databases or build output.
- Do not run the Deploy workflow or `npm run deploy`. Releases belong to the repository owner.
- Update the README when setup, configuration or behavior changes.
