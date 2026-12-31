# Agent guide

Treeni is a workout log that learns the member's routine: React and Hono on one Cloudflare Worker, with Better Auth, Drizzle and D1. It is made from the Janimeister Stack template. Read `README.md` for features and setup, and the guide in `docs/` that covers your task.

## Layout

- `src/`: React app. UI text goes through the dictionary in `src/i18n.ts`, in English and Finnish. The training pages have theirs in `src/training-text.ts`. For a button that can be unavailable, use `Button` from `src/button.tsx`, so it keeps keyboard focus.
- `worker/`: Hono API and Better Auth setup. The database schema is `worker/db/schema.ts` for accounts and `worker/db/training.ts` for workouts.
- `worker/learn.ts`: suggestions and insights, as functions without a database. `worker/coach.ts` is the only code that uses AI. See `docs/training.md`.
- `shared/contracts.ts` and `shared/training.ts`: Zod schemas for the Worker and types for both sides. The browser imports only the types.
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

`npm run test:worker` and `e2e/offline.spec.ts` test the last build, so build first.

For a quick check of release secret validation, run `node --test tests/secrets.test.mjs` on Node 24. It needs no installed packages and also runs in `npm run test:worker`.

## Rules

- Validate input on the server. Take the owner from the verified session and scope every read and write to it.
- New Better Auth endpoints stay blocked until they are added to the allowlist in `worker/index.ts`.
- Never log secrets, tokens, email addresses, URLs from requests or raw exceptions.
- Keep the AI coach optional. Every other feature works without it, and nothing is sent to it unless the member asks.
- Keep migrations compatible with the Worker version that is already live. They are applied first.
- Do not commit `.dev.vars`, credentials, local databases or build output.
- Do not run the Deploy workflow or `npm run deploy`. Releases belong to the repository owner.
- When setup, configuration or behavior changes, update the guide that covers it: `docs/deploy.md`, `docs/operate.md`, `docs/accounts.md`, `docs/develop.md`, `docs/training.md` or `docs/update.md`. Keep `README.md` short: what the application is and the first steps.
