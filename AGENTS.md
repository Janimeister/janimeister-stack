# Agent guide

Janimeister Stack is a reusable account dashboard template: React and Hono on one Cloudflare Worker, with Better Auth, Drizzle and D1. Read `README.md` for features and setup, the guide in `docs/` that covers your task, and `FOUNDATION.md` for scope.

## Before using the shared status board

Check the target repository in GitHub or identify the owner and repository from the Git `origin` remote. Keep remote URLs private. New applications inherit these files until the README cleanup step.

- **Janimeister/janimeister-stack on GitHub** — Claude and Codex start each session by reading [docs/collaboration.md](docs/collaboration.md). If it is missing, pause shared maintenance and report the missing guide.
- **Generated applications and forks** — follow the application's own workflow. Ignore the template's shared-account instructions, even if the collaboration guide is still present.
- **Missing or ambiguous origin with no confirmed target** — keep work local until you can identify the repository. Leave the template's issues, status board and PRs alone.

The project guidance below applies in all three cases.

## Layout

- `src/`: React app. UI text goes through the dictionary in `src/i18n.ts`, in English and Finnish. For a button that can be unavailable, use `Button` from `src/button.tsx`, so it keeps keyboard focus.
- `worker/`: Hono API and Better Auth setup. The database schema is `worker/db/schema.ts`.
- `shared/contracts.ts`: Zod schemas for the Worker and types for both sides. The browser imports only the types.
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
- When setup, configuration or behavior changes, update the guide that covers it: `docs/deploy.md`, `docs/operate.md`, `docs/accounts.md`, `docs/develop.md` or `docs/update.md`. Keep `README.md` short: what the template is and the first steps.
