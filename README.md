# Janimeister Stack

A reusable TypeScript account dashboard for Cloudflare Workers. A single deployment serves a React app and a Hono API on the same origin. Better Auth manages sign-in and database sessions. Drizzle defines the Cloudflare D1 schema.

![The Security page with two-factor authentication and passkeys](docs/screenshot.webp)

- **Sign-in:** email and password, GitHub, Google and passkeys, with an optional second factor from an authenticator app. In production, email and password sign-in needs a [Resend](https://resend.com) key and [Cloudflare's paid Workers plan](#email-registration-and-password-recovery). GitHub and Google need their own keys.
- **Account pages:** members edit their profile, add or change their password, change their email address, see and sign out their devices, download their data and delete their account.
- **Security:** when email is set up, members get a message if their password or sign-in methods change, and passwords known from data leaks are refused.
- **Administration:** see and suspend members, close registration and read the history of these actions. Administrators need a second factor.
- **Interface:** English and Finnish, light and dark themes, for phones and computers. Tests check it for accessibility problems.
- **Releases:** GitHub Actions tests every pull request. You start each release to staging or production by hand.

This is a starting point. Your product's own features are yours to add.

## Run locally

Use Node.js 24 LTS (24.14 or newer) and npm. From the repository root, run

```sh
npm ci
npm run setup
npm run dev
```

Open [localhost:5173](http://localhost:5173), choose **Create account** and use a test email and a password of at least 12 characters. No Cloudflare account or provider keys are needed locally. Try signing in again from an incognito window, then open **Sessions** in the first window and sign out the other session.

- Setup generates a random secret in the ignored `.dev.vars` file and applies migrations to local D1. Repeating setup preserves that file. If `.dev.vars` is empty, move it aside and rerun `npm run setup` to generate fresh settings. If `.dev.vars` is a directory or a broken link, move the directory aside or repair the link before retrying. If setup cannot find a regular file at `.dev.vars.example`, restore the example from version control or repair its link. If you customize `.dev.vars.example`, save it as UTF-8 without NUL bytes and keep exactly one line containing only `BETTER_AUTH_SECRET=` so setup can fill it. Setup strips a leading UTF-8 byte order mark from the example when creating `.dev.vars`. Keep the dev server on loopback.
- Unverified password sign-up and sign-in are enabled only by a development build on the exact origin `http://localhost:5173`. There is no email delivery or password recovery in development.
- Production supports Google, GitHub and verified email. Register separate OAuth clients for local testing and add both values for each provider in `.dev.vars`. Use the callback paths below with the local origin.
- Never commit secrets, local databases or build output. The Worker build directory can contain a copy of local secrets.

## Create an application

1. Choose **Use this template → Create a new repository** on GitHub and copy the default branch. Each generated repository has independent history.
2. Rename the package in `package.json`, run `npm install --package-lock-only`, and set both Worker names and both D1 database names in `cloudflare.config.ts`. Keep the binding named `DB`.
3. Set the product name and description in `shared/app.ts`. The name is used in page titles, the header, email subjects, authenticator apps and passkeys. Search engines and link previews can show the description. Customize the artwork in `public/` and colors in `src/style.css`.
4. Remove the instructions specific to this repository.
   - Rewrite the first lines of `README.md` and `AGENTS.md` to describe your application. Replace or delete `docs/screenshot.webp`.
   - Delete `docs/collaboration.md` and `.github/ISSUE_TEMPLATE/jani.md`.
   - If you keep `AGENTS.md`, remove the entire **Before using the shared status board** section and keep **Layout** and everything below it.
   - In `.github/ISSUE_TEMPLATE/task.md` and `.github/pull_request_template.md`, remove the two agent signature lines. Rewrite the task description for your team and remove the reviewer merge instructions from the PR template.
   - In `.prettierignore`, remove the comment `# Keep both agent signature lines adjacent in GitHub templates.` and the three paths immediately below it. Run `npx prettier --write .github/ISSUE_TEMPLATE/task.md .github/pull_request_template.md` to format the two remaining templates.
5. Add your first product feature under `src/` and its server routes under `worker/`. Validate inputs on the server. Derive ownership from a verified session and scope each read and write to that owner. See `/api/me` and the two-account test.

## Deploy an application

The template deliberately starts with a placeholder database ID and a manual release workflow. Merging a pull request does not publish an application.

1. Choose separate HTTPS origins for staging and production. Create two D1 databases in Cloudflare. In `cloudflare.config.ts`, enter each database UUID in `targets.production.id` or `targets.staging.id`. Give each Worker and each database a distinct name. Review the changes in the generated repository.
2. For social login, register at least one [GitHub OAuth app](https://github.com/settings/developers) or [Google web client](https://console.cloud.google.com/auth/clients). Replace `https://app.example` with that origin in the table below. Use GitHub's email permission. Accounts with matching addresses from different providers are not linked automatically.
3. Create GitHub Actions environments named `staging` and `production`. Restrict both to the default branch and enable production approval where available. In each environment, configure its own credentials. Set the environment variable `CLOUDFLARE_ACCOUNT_ID` and secret `CLOUDFLARE_API_TOKEN`. Scope the token to the target account with Worker script and D1 edit permissions. See [Cloudflare's GitHub Actions guide](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/).
4. Store the JSON object below as the environment secret `WORKER_SECRETS` in each environment. Use separate origins, secrets and OAuth apps per environment. Replace every placeholder, removing both keys for unused providers. Generate an independent random secret for each application, for example with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. The release check requires at least 32 characters excluding leading and trailing whitespace. It leaves the supplied value unchanged. Retain the secret across deployments because it also encrypts authenticator secrets and recovery codes. With a different secret, members with two-factor authentication cannot finish signing in.
5. Run **Actions → Deploy → Run workflow** on the default branch. Select **staging** first. Tests run first. The deploy job checks configuration, applies remote migrations and uploads the Worker, assets and secrets together. Check `/api/health`, then sign in and out with each enabled provider on your configured origin. Exercise recovery, passkey enrollment and admin access using test accounts. Finish the [privacy and terms pages](#privacy-and-terms-pages) before the last staging run. After staging passes, run the workflow again for **production** from the same reviewed revision.

| Provider | Callback URL                                   |
| -------- | ---------------------------------------------- |
| GitHub   | `https://app.example/api/auth/callback/github` |
| Google   | `https://app.example/api/auth/callback/google` |

```json
{
  "BETTER_AUTH_URL": "https://app.example",
  "BETTER_AUTH_SECRET": "<random secret>",
  "GITHUB_CLIENT_ID": "<client ID>",
  "GITHUB_CLIENT_SECRET": "<client secret>",
  "GOOGLE_CLIENT_ID": "<client ID>",
  "GOOGLE_CLIENT_SECRET": "<client secret>"
}
```

GitHub and Google are used only to sign in, so their tokens and picture addresses are not saved. To call their APIs for a member, remove `noTokens` from `worker/auth.ts` and the tokens from the cleanup in `worker/provider-data.ts`. Then request the scopes you need, mention the tokens in the privacy notice and ask members to sign in again. Tokens are encrypted with `BETTER_AUTH_SECRET`. See [the decision record](docs/decisions/0007-provider-data.md).

Before applying migrations, the workflow rejects the sample origin and OAuth placeholders shown above. Use the exact origin without a trailing slash. Additional hostnames will not accept sign-in. When removing a provider, also remove its secrets from the Worker in Cloudflare. Omitting keys from a deployment may leave existing secrets in place.

## HTTPS

Pages and API responses tell browsers to use only HTTPS on the application's hostname for 180 days (`Strict-Transport-Security`). Browsers remember this even after the header is removed, so keep HTTPS working on that hostname. Other subdomains are not affected. To cover them too, add `includeSubDomains` in both `public/_headers` and `worker/index.ts`, but only when every subdomain supports HTTPS.

## Email registration and password recovery

To enable production password accounts, include both `RESEND_API_KEY` and `EMAIL_FROM` in the same `WORKER_SECRETS` JSON. Use a sending-only Resend key and a sender on a verified domain. At least one complete provider (email, Google or GitHub) is required. Leave both mail keys out for local development and automated tests.

Each verification or password reset email request to Resend times out after eight seconds. The Worker does not retry automatically.

Sign-in requires verification when mail is enabled. Signing in again with valid credentials resends the verification link for unverified accounts. The page says so after registration. Registering with an address that already has an account gives the same answer as a new one, and the address gets a message that it already has an account. Recovery links go to every account with a password and expire after 15 minutes. Links that verify or change an address expire after an hour. Each message says how long its link works, and `linkMinutes` in `worker/mail.ts` sets it. A successful reset signs out existing sessions. It also verifies the address, because the link was sent there. This lets people recover an account that was never verified, including one that someone else registered with their address. Keep recovery URLs out of analytics, logs and email tracking.

When mail is enabled, users can change their address under **Account**. Both the old and the new mailbox confirm it, unless the user has just completed a second factor that has been on for at least seven days. Test both paths with real mailboxes before launch. See [the decision record](docs/decisions/0004-email-changes.md).

Users with a verified address also get a message when their password, authenticator, recovery codes, passkeys, linked sign-in methods or email address change, or their account is deleted. It is sent after the change and never blocks it. They also get one, in both languages, when ten wrong codes lock their second factor, because only someone who completed the first step of a sign-in can do that. A successful sign-in with a recovery code also sends one bilingual message. It includes the number of unused codes when available, never the codes themselves. A failed delivery logs `mail.notice_failed` without details and is not retried. Edit the text in `worker/notices.ts`. See [the decision record](docs/decisions/0003-security-emails.md).

When mail is enabled, passwords known from data leaks are refused at registration, at reset and when one is added or changed. The Worker sends the first five characters of the password's SHA-1 hash to [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords), never the password or anything about the member. If the service does not answer within three seconds, the password is accepted and `password.check_failed` is logged. Existing passwords keep working. To remove the check, delete its lines in the `before` hook in `worker/auth.ts` and in `worker/add-password.ts`. See [the decision record](docs/decisions/0008-leaked-passwords.md).

Password accounts need the Workers Paid plan. Checking one password takes about 60 ms of CPU time, because a slow hash protects stolen passwords. Workers Free [allows 10 ms per request](https://developers.cloudflare.com/workers/platform/limits/), so password sign-in can fail there with error 1102. Local development does not enforce this limit. GitHub, Google and passkey sign-in do not hash a password.

Test deliverability and Worker CPU usage on your chosen plan before launch.

## Abuse controls

Better Auth rate limits use D1 storage and Cloudflare's connecting IP in production. For public email forms, register a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) restricted to the intended hostname. Add both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` to that environment's `WORKER_SECRETS`. The site key is public. Omit both keys to skip the widget. Removing a key also requires deleting the old secret from the Worker.

Email registration, email sign-in and password reset requests then require a fresh challenge. The Worker checks [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), the hostname and the form action. Verification errors block the request. Before launch, test the real widget, review edge rate limits for the API, monitor delivery volumes and update the privacy notice for the providers in use.

## Worker error logs

Production and staging enable Workers Logs with automatic invocation logs off. For an unexpected Hono 500, use the response’s `X-Request-Id` to find the matching `worker.request_failed` event by `requestId`. Unexpected auth route failures use the same handler. For background and handled errors, the Better Auth logger emits `auth.error` with its own independent ID. Its logger drops messages, arguments and lower levels. Handled responses may have no event.

These two events contain only the event name and a generated UUID. [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) can attach platform metadata and collect other console output or uncaught exceptions. Restrict log access and review retention and third-party logging before release. Never add request data or raw errors to console output.

Run `npm test -- tests/worker-errors.test.ts` for synthetic failures. The release checks below verify logging in both source and built configurations for each target.

## Release checks

CI builds and dry-runs both Worker targets. Use `npm run build -- --mode staging` for staging and `npm run build` for production. The Cloudflare CLI uses that prebuilt output with automatic provisioning disabled. The deploy workflow validates the generated Worker and D1 binding against the selected environment before applying migrations. A missing database ID, a shared database, an invalid origin or an incomplete credential pair stops deployment. Keep real credentials out of CI test jobs.

To reproduce the **Build staging with Vite’s native config loader** step in Test, run this from the repository root after `npm ci`:

```sh
npm exec -- vite build --configLoader native --mode staging
```

This runs the Vite build directly. In Test, the earlier `npm run build` already runs the TypeScript check. The staging release command above uses Vite’s default loader.

See [the foundation checklist](FOUNDATION.md) for the template's scope.

## Development checks

| Command                                   | What it checks                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------ |
| `npm run format:check` and `npm run lint` | Prettier and ESLint                                                                  |
| `npm test`                                | Provider restrictions and strict input validation in Vitest                          |
| `npm run build`                           | TypeScript and the Vite production build                                             |
| `npm run test:worker`                     | Built Worker in Miniflare with fresh D1, and a release against a fake Cloudflare API |
| `npm run deploy:check`                    | Cloudflare CLI dry run after building                                                |
| `npm run test:e2e`                        | Local browser sign-in, session revocation, user isolation and accessibility          |

Run setup before the browser tests, stop any running dev server and install Chromium once with `npx playwright install chromium --only-shell`. Playwright starts its own server. Test users remain in the local development database. The mail test intercepts outgoing mail in Miniflare. The OAuth test uses dummy IDs and stops before contacting external providers.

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

Cloudflare Vite plugin 2.x and the `cf` CLI share `cloudflare.config.ts`. Local setup uses a reserved development UUID and `.cloudflare/state`. Keep that UUID out of both release targets. The development server only reads settings from `.dev.vars` that are also declared under `env` in `cloudflare.config.ts`, so add new ones to both. The CLI reads `migrations/` and tracks applied files in `d1_migrations`.

When upgrading from 1.x, expect an empty local database. The old `.wrangler/state` stays in place. Export any needed development data using the old checkout first. To roll back, restore the previous revision as a unit (including the lockfile, Wrangler config, scripts and workflows), then run `npm ci` and `npm run setup` again. Neither state directory imports changes from the other.

The esbuild override updates a transitive dependency of Drizzle Kit's legacy loader.

## Before opening registration

No account is an administrator by default. Before opening registration to the public, review your privacy and retention requirements, configure abuse controls, and test the live OAuth consent and callback flows.

## Account controls

Choose a preset avatar or set a unique, case-insensitive username under **Profile**. Under **Account**, you can link another configured provider using the same verified email address, download a JSON copy of your data, or delete your account. The export has the profile, passkeys, sign-in methods with their provider account IDs, and active sessions with their IP addresses. It excludes tokens, password hashes, authentication secrets and administrator actions. Linking, unlinking and deletion require a session less than five minutes old. Deletion also requires typing the full email address and removes linked identities and sessions. Closing the deletion panel clears the confirmation address. Extend these operations when adding product data.

Sign-ins last seven days and are renewed by use, at most once a day. If you open a settings page or **Administration** while signed out, sign-in returns you there. The tab remembers only that page, and new pages need adding to `src/return.ts`. If the tab cannot save a new destination, the app tries to clear the old one so sign-in opens the profile. Sensitive changes need a sign-in from the last five minutes. If it is older, **Sign in again** next to the error signs you out and returns you to the same page. If the server or the connection fails when you try to change a setting, the page asks you to try again later. If a change or a sign-in hits a rate limit, the page asks you to wait before trying again. Under **Sessions**, sign out one other device or all of them at once. The browser and system names come from what the browser reports, so an iPad usually shows as a Mac.

Accounts with a password can change it under **Security** within five minutes of sign-in. It requires the current password and, if enrolled, a completed second factor. All other devices are signed out.

Members who signed up with GitHub or Google can add a password there under the same conditions, if mail is enabled and their address is verified. They can then sign in with their address too, and disconnect the provider. Other devices stay signed in. See [the decision record](docs/decisions/0009-add-password.md).

## Authenticators and passkeys

Open **Security** within five minutes of sign-in. Scan the locally generated QR code with a TOTP app, save your recovery codes offline and confirm one code. On a phone, open the app with the link below the QR code or copy the setup key. Password sign-ins use Better Auth's challenge. OAuth and passkey sessions must also complete a second factor before protected data or session management is available if enrolled. Store your recovery codes separately from your authenticator.

- **Lost your authenticator?** Sign in as usual, choose **Use recovery code** at the second-factor prompt and enter one unused code. Each code works once, and **Security** shows how many are left. Members can then use **Disable authenticator** under **Security** and set up a replacement. Administrators must keep two-factor authentication enabled while assigned.
- **Entered ten wrong codes in a row?** The second factor is locked for 15 minutes, however you signed in. During that time, the right code and recovery codes don't work either. If mail is enabled, users with a verified address get a message about it. See [the decision record](docs/decisions/0006-second-factor-lock.md).
- **Lost or used up your recovery codes?** Sign in with your authenticator. Within five minutes of sign-in, open **Security** and choose **Create new recovery codes**. Save the new set offline. This also works for administrators and invalidates all previous codes.
- **Lost both?** A password reset leaves two-factor authentication enabled. Without an authenticator or an unused recovery code, you cannot complete a new sign-in. An administrator can turn it off for a member only if the site owner has allowed that, see [Administration](#administration). Administrators have no way back in inside the application.

Passkeys require a compatible authenticator and a stable HTTPS host (or localhost in development). The configured origin determines the relying party ID. Changing domains can require enrolling new passkeys. The browser test uses a virtual WebAuthn authenticator with user verification. It exercises enrollment, sign-in, a second-factor challenge and removal. New passkeys carry the account's email address, which phones and password managers show at sign-in. They keep the old address after an email change. **Security** lists each passkey with its password manager, if known, and the time and browser it was added with.

## Administration

There is no first-user promotion. To designate an administrator, first create a normal account, enroll MFA and save the recovery codes. Verify the account ID using the private account export and the database. Set `ADMIN_USER_IDS` to a comma-separated list of those exact IDs in your Worker secrets, then sign in again. For local testing, set it only in `.dev.vars` and restart Vite. Remove the binding from the Worker to revoke all roles, or replace its value to revoke selected IDs.

The Worker checks role membership, active status, MFA enrollment and second-factor completion for the session on every admin request. Administrators cannot suspend another administrator or disable their own MFA while assigned. **Administration** shows counts, accounts you can search by name, email or username, and the history of administrator actions, 50 at a time. Each account says if it is suspended or its email address isn't confirmed, the usual reasons why a member can't sign in. Suspension signs out all devices. After that, a correct password, passkey or provider sign-in shows that the account is suspended, while a wrong password gets the usual answer. Reactivation allows a new sign-in. Disabling registration prevents new accounts through both email and OAuth. The sign-in and registration pages then say that registration is closed, and so does a sign-in with GitHub or Google that has no account yet. Email sign-up reports it for every address, without sending mail. Existing members can still sign in. The preview switch changes a banner for signed-in users.

By default, nobody can help a member who has lost both their authenticator and their recovery codes. If you have a way to check who is asking outside the site, add `ADMIN_MFA_RESET` with the value `"true"` to `WORKER_SECRETS`. **Administration** then has a **Turn off two-factor** button for active members, but not for administrators. It needs a second factor from the last five minutes, signs the member out everywhere, cancels a pending email change and sends them a security message. Any other value stops the deployment. To turn the feature off again, also delete the setting from the Worker in Cloudflare. See [the decision record](docs/decisions/0005-reset-two-factor.md).

Admin changes and audit records are committed together. Audit rows contain account IDs, action, target and time and survive account deletion. See [Data cleanup](#data-cleanup) to limit how long they are kept.

## Data cleanup

A scheduled handler runs every day at 03:23 UTC in both production and staging. It deletes expired sessions, expired verification records and rate-limit records that were last used more than a day ago. They can hold IP addresses, browser details and sign-in data. It also clears GitHub and Google tokens and picture addresses that an older version saved. Change the time under `triggers` in `cloudflare.config.ts`.

When mail is enabled, it also deletes accounts whose email address was not confirmed within 30 days of registration. Their owners cannot sign in, so they cannot delete them either. Accounts with a GitHub or Google sign-in and suspended accounts are kept. Without mail, as in local development, it deletes no accounts, because nobody has to confirm their address there. If you let members sign in without confirming their address, remove this from `worker/cleanup.ts` first, because it would delete their accounts.

Audit history is kept forever by default. To delete older records, add `AUDIT_RETENTION_DAYS` to `WORKER_SECRETS` as a string with a whole number of days from 1 to 99999, for example `"365"`. An invalid value stops the deployment. If one reaches the Worker another way, all history is kept and `cleanup.invalid_retention` is logged. To keep everything again, also delete the setting from the Worker in Cloudflare. Deleted records can only be recovered from a database backup.

A failed run logs `cleanup.failed` without details and is retried the next day. See [the decision record](docs/decisions/0001-scheduled-cleanup.md).

## Privacy and terms pages

Both pages in `src/information.tsx` are drafts in English and Finnish, and say so at the top. Before launch, replace the site owner checklists, remove the notice and check that every sentence is true for your application. These are facts about the template, not legal advice.

| What is stored                                                 | How long                                                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Profile, sign-in methods, passkeys and authenticator           | Until the member removes them or deletes the account                                                                     |
| Accounts with an unconfirmed address, when mail is enabled     | 30 days, then until the next daily run. Set by `unconfirmedDays` in `shared/app.ts`. See [the exceptions](#data-cleanup) |
| Sessions with the IP address and browser details               | Seven days after the last renewal, or until sign-out. Expired ones go in the next daily run                              |
| One-time links and codes, which can include an email address   | At most an hour, then until the next daily run                                                                           |
| Rate limits with the IP address                                | One to two days after the last request                                                                                   |
| Administrator actions with account IDs                         | Forever, unless you set `AUDIT_RETENTION_DAYS`                                                                           |
| Language and theme, and the page to return to after signing in | In the member's browser                                                                                                  |

Deleted rows can still be restored from [Cloudflare's database backups](https://developers.cloudflare.com/d1/reference/time-travel/) for 7 days on Workers Free and 30 days on Workers Paid.

| Who receives data | What they get                                                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare        | Every request, and everything stored above except what stays in the browser, because it runs the Worker and the database. If you use Turnstile, its script also runs in the visitor's browser on the email forms |
| GitHub and Google | Members who choose them sign in on their pages                                                                                                                                                                   |
| Resend            | The address and text of each message, when mail is enabled                                                                                                                                                       |
| Pwned Passwords   | Five characters of a password's hash, when mail is enabled. The Worker sends them, so the service doesn't see the member's IP address                                                                            |

The template sets cookies only for signing in and has no analytics.

## Keyboard navigation

On a fresh page, press Tab to reveal **Skip to content** and Enter to move focus past the header. Press Tab again to reach the first control in the page content. If you skip while your account is loading, focus follows the new content unless you move elsewhere first.

## Language and appearance

On the first visit, the page uses the first of the browser's preferred languages that the application has, or English. The header switches between English and Finnish and offers system, light and dark themes. Preferences stay in this browser, and a chosen language always wins. If a saved theme is unrecognized, the page follows the system theme until you choose another. If the browser blocks storage, the app starts in the browser's language with the system theme. If saving fails, the page tells you. The new theme still applies until you reload, but switching languages requires saving the preference. Switching language reloads the page, so save edits first. Edit the UI dictionary in `src/i18n.ts`. The two messages for a page that can't start are in `index.html`, in both languages. One is for browsers with JavaScript turned off. The other appears if the app hasn't started after 8 seconds, with a link to reload. Verification and password reset emails follow the language chosen in the browser that requested them. Edit their text in `worker/mail.ts`. Unknown languages fall back to English.
