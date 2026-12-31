# Develop and test

Checks to run before a pull request, how to repeat a failed check, and notes on the database and tools.

## Development checks

| Command                                   | What it checks                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------ |
| `npm run format:check` and `npm run lint` | Prettier and ESLint                                                                  |
| `npm test`                                | Provider restrictions and strict input validation in Vitest                          |
| `npm run build`                           | TypeScript and the Vite production build                                             |
| `npm run test:worker`                     | Built Worker in Miniflare with fresh D1, and a release against a fake Cloudflare API |
| `npm run deploy:check`                    | Cloudflare CLI dry run after building                                                |
| `npm run test:e2e`                        | Local browser sign-in, session revocation, user isolation and accessibility          |

Run `npm run setup` before the browser tests, stop any running dev server and install Chromium once with `npx playwright install chromium --only-shell`. Playwright starts its own server. Test users remain in the local development database. The mail test intercepts outgoing mail in Miniflare. The OAuth test uses dummy IDs and stops before contacting external providers.

**Using an existing Chromium installation.** If the download fails or the launcher points to a missing binary, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to the full path of a compatible Chromium executable. Replace the example path with yours. In a POSIX shell, the override lasts for one command.

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm run test:e2e
```

In a fresh PowerShell session, clear the override after the run.

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = 'C:\Program Files\Chromium\Application\chrome.exe'
try {
  npm run test:e2e
} finally {
  Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
}
```

Include the browser version and test result in your handoff. If results differ from CI, rerun with Playwright's matching browser and the override unset.

CI tests Chromium only. After larger changes to the interface, start the **Other browsers** workflow on GitHub to run the same tests in Firefox and in WebKit, the engine of Safari. It skips passkeys, which only Chromium can simulate, so try those on a real device.

**Firefox and WebKit.** To reproduce an **Other browsers** failure, check out the commit shown on the run and repeat the setup above. Clear `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` first because Playwright uses the same launch path for all three browsers. Run `unset PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` in a POSIX shell or `Remove-Item Env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH -ErrorAction SilentlyContinue` in PowerShell.

```sh
npx playwright install --with-deps webkit firefox
npm run test:e2e -- --browser=webkit
npm run test:e2e -- --browser=firefox
```

Run each browser separately so a failure in one doesn't prevent testing the other. Firefox tests disable form history suggestions because the list can intercept a click. To check that interaction, repeat the steps manually with suggestions enabled. The application leaves that preference alone.

In your handoff, include the commit SHA (`git rev-parse HEAD`), browser name and version, and result for each browser. Link the workflow run and name any failing tests.

For schema changes, edit `worker/db/schema.ts`, run `npm run db:generate`, review the generated SQL, then run `npm run db:local`. Commit SQL and migration metadata together. Before local D1 setup, CI runs the generator and requires a no-change result and a clean `migrations/` directory. Resolve any column or table rename prompts locally. Keep migrations compatible with the previous live Worker since migrations are applied first. Rolling back a Worker does not undo a database migration.

Cloudflare Vite plugin 2.x and the `cf` CLI share `cloudflare.config.ts`. Local setup uses a reserved development UUID and `.cloudflare/state`. Keep that UUID out of both release targets. The development server only reads settings from `.dev.vars` that are also listed in `worker-secret-names.ts`, so add new ones to both. Releases check the same list. The CLI reads `migrations/` and tracks applied files in `d1_migrations`.

When upgrading from 1.x, expect an empty local database. The old `.wrangler/state` stays in place. Export any needed development data using the old checkout first. To roll back, restore the previous revision as a unit (including the lockfile, Wrangler config, scripts and workflows), then run `npm ci` and `npm run setup` again. Neither state directory imports changes from the other.

The esbuild override updates a transitive dependency of Drizzle Kit's legacy loader.

## Local settings

Setup writes `.dev.vars` from `.dev.vars.example`. If `.dev.vars` is empty, move it aside and rerun `npm run setup` to generate fresh settings. If `.dev.vars` is a directory or a broken link, move the directory aside or repair the link before retrying. If setup cannot find a regular file at `.dev.vars.example`, restore the example from version control or repair its link. If you customize `.dev.vars.example`, save it as UTF-8 without NUL bytes and keep exactly one line containing only `BETTER_AUTH_SECRET=` so setup can fill it. Setup strips a leading UTF-8 byte order mark from the example when creating `.dev.vars`.

### OAuth on localhost

Create a separate OAuth client for local testing with each provider you want to use. Register the callback URL and add the client's ID and secret to the ignored `.dev.vars` file.

- **GitHub:** `http://localhost:5173/api/auth/callback/github`. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
- **Google:** `http://localhost:5173/api/auth/callback/google`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Keep `BETTER_AUTH_URL=http://localhost:5173`, restart `npm run dev` if it is running, and open the app at that exact origin before selecting the provider on the sign-in page.

## Release checks

CI builds and dry-runs both Worker targets. Use `npm run build -- --mode staging` for staging and `npm run build` for production. The Cloudflare CLI uses that prebuilt output with automatic provisioning disabled. The release regression test consumes the existing bundle, so CI runs it once after the production build and again after the staging build; keep those builds outside the test. The deploy workflow validates the generated Worker and D1 binding against the selected environment before applying migrations. A missing database ID, a shared database, an invalid origin or an incomplete credential pair stops deployment. Keep real credentials out of CI test jobs.

To reproduce the **Build staging with Vite’s native config loader** step in Test, run this from the repository root after `npm ci`:

```sh
npm exec -- vite build --configLoader native --mode staging
```

This runs the Vite build directly. In Test, the earlier `npm run build` already runs the TypeScript check. The staging release command above uses Vite’s default loader.
