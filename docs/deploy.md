# Deploy an application

How to put an application made from this template online, and what to set up before you let people register.

## Steps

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

GitHub and Google are used only to sign in, so their tokens and picture addresses are not saved. To call their APIs for a member, remove `noTokens` from `worker/auth.ts` and the tokens from the cleanup in `worker/provider-data.ts`. Then request the scopes you need, mention the tokens in the privacy notice and ask members to sign in again. Tokens are encrypted with `BETTER_AUTH_SECRET`. See [the decision record](decisions/0007-provider-data.md).

Before applying migrations, the workflow rejects the sample origin and OAuth placeholders shown above. Use the exact origin without a trailing slash. Additional hostnames will not accept sign-in. When removing a provider, also remove its secrets from the Worker in Cloudflare. Omitting keys from a deployment may leave existing secrets in place.

## HTTPS

Pages and API responses tell browsers to use only HTTPS on the application's hostname for 180 days (`Strict-Transport-Security`). Browsers remember this even after the header is removed, so keep HTTPS working on that hostname. Other subdomains are not affected. To cover them too, add `includeSubDomains` in both `public/_headers` and `worker/index.ts`, but only when every subdomain supports HTTPS.

## Email registration and password recovery

To enable production password accounts, include both `RESEND_API_KEY` and `EMAIL_FROM` in the same `WORKER_SECRETS` JSON. Use a sending-only Resend key and a sender on a verified domain. At least one complete provider (email, Google or GitHub) is required. Leave both mail keys out for local development and automated tests.

Each verification or password reset email request to Resend times out after eight seconds. The Worker does not retry automatically.

Sign-in requires verification when mail is enabled. Signing in again with valid credentials resends the verification link for unverified accounts. The page says so after registration. Registering with an address that already has an account gives the same answer as a new one, and the address gets a message that it already has an account. Recovery links go to every account with a password and expire after 15 minutes. Links that verify or change an address expire after an hour. Each message says how long its link works, and `linkMinutes` in `worker/mail.ts` sets it. A successful reset signs out existing sessions. It also verifies the address, because the link was sent there. This lets people recover an account that was never verified, including one that someone else registered with their address. Keep recovery URLs out of analytics, logs and email tracking.

When mail is enabled, users can change their address under **Account**. Both the old and the new mailbox confirm it, unless the user has just completed a second factor that has been on for at least seven days. Test both paths with real mailboxes before launch. See [the decision record](decisions/0004-email-changes.md).

Users with a verified address also get a message when their password, authenticator, recovery codes, passkeys, linked sign-in methods or email address change, or their account is deleted. It is sent after the change and never blocks it. They also get one, in both languages, when ten wrong codes lock their second factor, because only someone who completed the first step of a sign-in can do that. A successful sign-in with a recovery code also sends one bilingual message. It includes the number of unused codes when available, never the codes themselves. A failed delivery logs `mail.notice_failed` without details and is not retried. Edit the text in `worker/notices.ts`. See [the decision record](decisions/0003-security-emails.md).

When mail is enabled, passwords known from data leaks are refused at registration, at reset and when one is added or changed. The Worker sends the first five characters of the password's SHA-1 hash to [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords), never the password or anything about the member. If the service does not answer within three seconds, the password is accepted and `password.check_failed` is logged. Existing passwords keep working. To remove the check, delete its lines in the `before` hook in `worker/auth.ts` and in `worker/add-password.ts`. See [the decision record](decisions/0008-leaked-passwords.md).

Password accounts need the Workers Paid plan. Checking one password takes about 60 ms of CPU time, because a slow hash protects stolen passwords. Workers Free [allows 10 ms per request](https://developers.cloudflare.com/workers/platform/limits/), so password sign-in can fail there with error 1102. Local development does not enforce this limit. GitHub, Google and passkey sign-in do not hash a password.

Test deliverability and Worker CPU usage on your chosen plan before launch.

## Abuse controls

Better Auth rate limits use D1 storage and Cloudflare's connecting IP in production. For public email forms, register a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) restricted to the intended hostname. Add both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` to that environment's `WORKER_SECRETS`. The site key is public. Omit both keys to skip the widget. Removing a key also requires deleting the old secret from the Worker.

Email registration, email sign-in and password reset requests then require a fresh challenge. The Worker checks [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), the hostname and the form action. Verification errors block the request. Before launch, test the real widget, review edge rate limits for the API, monitor delivery volumes and update the privacy notice for the providers in use.

## Privacy and terms pages

Both pages in `src/information.tsx` are drafts in English and Finnish, and say so at the top. Before launch, replace the site owner checklists, remove the notice and check that every sentence is true for your application. These are facts about the template, not legal advice.

| What is stored                                                 | How long                                                                                                                           |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Profile, sign-in methods, passkeys and authenticator           | Until the member removes them or deletes the account                                                                               |
| Accounts with an unconfirmed address, when mail is enabled     | 30 days, then until the next daily run. Set by `unconfirmedDays` in `shared/app.ts`. See [the exceptions](operate.md#data-cleanup) |
| Sessions with the IP address and browser details               | Seven days after the last renewal, or until sign-out. Expired ones go in the next daily run                                        |
| One-time links and codes, which can include an email address   | At most an hour, then until the next daily run                                                                                     |
| Rate limits with the IP address                                | One to two days after the last request                                                                                             |
| Administrator actions with account IDs                         | Forever, unless you set `AUDIT_RETENTION_DAYS`                                                                                     |
| Language and theme, and the page to return to after signing in | In the member's browser                                                                                                            |

Deleted rows can still be restored from [Cloudflare's database backups](https://developers.cloudflare.com/d1/reference/time-travel/) for 7 days on Workers Free and 30 days on Workers Paid.

| Who receives data | What they get                                                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare        | Every request, and everything stored above except what stays in the browser, because it runs the Worker and the database. If you use Turnstile, its script also runs in the visitor's browser on the email forms |
| GitHub and Google | Members who choose them sign in on their pages                                                                                                                                                                   |
| Resend            | The address and text of each message, when mail is enabled                                                                                                                                                       |
| Pwned Passwords   | Five characters of a password's hash, when mail is enabled. The Worker sends them, so the service doesn't see the member's IP address                                                                            |

The template sets cookies only for signing in and has no analytics.

## Before opening registration

No account is an administrator by default. Before opening registration to the public, review your privacy and retention requirements, configure abuse controls, and test the live OAuth consent and callback flows.
