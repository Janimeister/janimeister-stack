# Janimeister Stack

A reusable TypeScript account dashboard for Cloudflare Workers. A single deployment serves a React app and a Hono API on the same origin. Better Auth manages sign-in and database sessions. Drizzle defines the Cloudflare D1 schema.

## Run locally

Use Node.js 24 LTS (24.14 or newer) and npm. From the repository root, run

```sh
npm ci
npm run setup
npm run dev
```

Open [localhost:5173](http://localhost:5173), choose **Create account** and use a test email and a password of at least 12 characters. No Cloudflare account or provider keys are needed locally. Try signing in again from an incognito window, then open **Sessions** in the first window and sign out the other session.

- Setup generates a random secret in the ignored `.dev.vars` file and applies migrations to local D1. Repeating setup preserves that file. Keep the dev server on loopback.
- Unverified password sign-up and sign-in are enabled only by a development build on the exact origin `http://localhost:5173`. There is no email delivery or password recovery in development.
- Production supports Google, GitHub and verified email. Register separate OAuth clients for local testing and add both values for each provider in `.dev.vars`. Use the callback paths below with the local origin.
- Never commit secrets, local databases or build output. The Worker build directory can contain a copy of local secrets.

## Create an application

1. Choose **Use this template → Create a new repository** on GitHub and copy the default branch. Each generated repository has independent history.
2. Rename the package in `package.json`, run `npm install --package-lock-only`, and set the Worker name and D1 database name in `wrangler.jsonc`. Keep the binding named `DB`.
3. Customize the product name in `index.html` and `src/main.tsx`, artwork in `public/` and colors in `src/style.css`.
4. Add your first product feature under `src/` and its server routes under `worker/`. Validate inputs on the server. Derive ownership from a verified session and scope each read and write to that owner. See `/api/me` and the two-account test.

## Deploy an application

The template deliberately starts with a placeholder database ID and a manual release workflow. Merging a pull request does not publish an application.

1. Choose a stable public HTTPS origin. Create a D1 database in Cloudflare and put its database ID in `wrangler.jsonc`. Keep local, staging and production data separate. Review the matching configuration change in your application repository.
2. For social login, register at least one [GitHub OAuth app](https://github.com/settings/developers) or [Google web client](https://console.cloud.google.com/auth/clients). Replace `https://app.example` with that origin in the table below. Use GitHub's email permission. Accounts with matching addresses from different providers are not linked automatically.
3. Create a GitHub Actions environment named `production` and restrict deployments to the default branch. Set the environment variable `CLOUDFLARE_ACCOUNT_ID` and secret `CLOUDFLARE_API_TOKEN`. Scope the token to the target account with Worker script and D1 edit permissions. See [Cloudflare's GitHub Actions guide](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/).
4. Store the JSON object below as the environment secret `WORKER_SECRETS`. Replace every placeholder, removing both keys for unused providers. Generate an independent random secret for each application, for example with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Retain the secret across deployments because it also protects stored OAuth tokens.
5. Run **Actions → Deploy → Run workflow** on the default branch. Tests run first. The deploy job checks configuration, applies remote migrations and uploads the Worker, assets and secrets together. Check `/api/health`, then sign in and out with each enabled provider on your configured origin.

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

Use the exact origin without a trailing slash. Additional hostnames will not accept sign-in. When removing a provider, also remove its secrets from the Worker in Cloudflare. Omitting keys from a deployment may leave existing secrets in place.

## Email registration and password recovery

To enable production password accounts, include both `RESEND_API_KEY` and `EMAIL_FROM` in the same `WORKER_SECRETS` JSON. Use a sending-only Resend key and a sender on a verified domain. At least one complete provider (email, Google or GitHub) is required. Leave both mail keys out for local development and automated tests.

Sign-in requires verification when mail is enabled. Signing in again with valid credentials resends the verification link for unverified accounts. Recovery links for verified password accounts expire after 15 minutes. A successful reset signs out existing sessions. Keep recovery URLs out of analytics, logs and email tracking. Test deliverability and Worker CPU usage on your chosen plan before launch.

See [the foundation checklist](FOUNDATION.md) for what remains.

## Development checks

| Command                                   | What it checks                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `npm run format:check` and `npm run lint` | Prettier and ESLint                                                                     |
| `npm test`                                | Provider restrictions and strict input validation in Vitest                             |
| `npm run build`                           | TypeScript and the Vite production build                                                |
| `npm run test:worker`                     | Built Worker in Miniflare with fresh D1, OAuth redirects and disabled local credentials |
| `npm run deploy:check`                    | Wrangler dry run after building                                                         |
| `npm run test:e2e`                        | Local browser sign-in, session revocation, user isolation and accessibility             |

Run setup before the browser tests, stop any running dev server and install Chromium once with `npx playwright install chromium --only-shell`. Playwright starts its own server. Test users remain in the local development database. The mail test intercepts outgoing mail in Miniflare. The OAuth test uses dummy IDs and stops before contacting external providers.

For schema changes, edit `worker/db/schema.ts`, run `npm run db:generate`, review the generated SQL, then run `npm run db:local`. Commit SQL and migration metadata together. Keep migrations compatible with the previous live Worker since migrations are applied first. Rolling back a Worker does not undo a database migration.

This project uses the Wrangler-compatible Cloudflare Vite plugin 1.x. Upgrading to 2.x requires migrating the configuration and deployment tooling together. The esbuild override updates a transitive dependency of Drizzle Kit's legacy loader.

## Scope and next steps

The starter includes responsive light and dark themes, local registration, OAuth, private profiles and active session management. It has no privileged user by default. Before opening registration to the public, review your privacy and retention requirements, configure abuse controls, and test the live OAuth consent and callback flows.

Product content belongs to each generated application.

## Account controls

Choose a preset avatar or set a unique, case-insensitive username under **Profile**. Under **Account**, you can link another configured provider using the same verified email address, download a JSON copy of your profile, sign-in methods and active sessions, or delete your account. The export excludes tokens, password hashes and authentication secrets. Linking, unlinking and deletion require a session less than five minutes old. Deletion also requires typing the full email address and removes linked identities and sessions. Extend these operations when adding product data.

## Authenticators and passkeys

Open **Security** within five minutes of sign-in. Scan the locally generated QR code with a TOTP app, save your recovery codes offline and confirm one code. Password sign-ins use Better Auth's challenge. OAuth and passkey sessions must also complete a second factor before protected data or session management is available if enrolled. Each recovery code works once. Keep your original login method and recovery codes available.

Passkeys require a compatible authenticator and a stable HTTPS host (or localhost in development). The configured origin determines the relying party ID. Changing domains can require enrolling new passkeys. The browser test uses a virtual WebAuthn authenticator with user verification. It exercises enrollment, sign-in, a second-factor challenge and removal.

## Administration

There is no first-user promotion. To designate an administrator, first create a normal account, enroll MFA and save the recovery codes. Verify the account ID using the private account export and the database. Set `ADMIN_USER_IDS` to a comma-separated list of those exact IDs in your Worker secrets, then sign in again. For local testing, set it only in `.dev.vars` and restart Vite. Remove the binding from the Worker to revoke all roles, or replace its value to revoke selected IDs.

The Worker checks role membership, active status, MFA enrollment and second-factor completion for the session on every admin request. Administrators cannot suspend another administrator or disable their own MFA while assigned. **Administration** shows counts, paginated accounts and the latest 50 audit records. Suspension signs out all devices. Reactivation allows a new sign-in. Disabling registration prevents new accounts through both email and OAuth. The preview switch changes a banner for signed-in users.

Admin changes and audit records are committed together. Audit rows contain account IDs, action, target and time and survive account deletion. Decide on a retention period and add cleanup appropriate to your deployment.

## Language and appearance

The header switches between English and Finnish and offers system, light and dark themes. Preferences stay in this browser. Switching language reloads the page, so save edits first. Edit the UI dictionary in `src/i18n.ts`. Customize both languages of the draft privacy and terms pages in `src/information.tsx` before launch. The mail templates are separate in `worker/mail.ts`.
