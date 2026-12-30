# Deploy an application

How to put an application made from this template online, and what to set up before you let people register.

You need a Cloudflare account, your application's own GitHub repository, and at least one way to sign in: email, GitHub or Google. Email sign-in also needs a Resend account and [Cloudflare's paid Workers plan](#plan-and-cpu-time).

Merging a pull request does not publish anything. You start each release by hand.

## Steps

Do steps 1 to 4 for both staging and production. Use separate addresses, databases, secrets and OAuth apps for each.

### 1. Create the databases

1. Choose an HTTPS address for staging and another for production.
2. Create two D1 databases in Cloudflare.
3. In `cloudflare.config.ts`, enter their UUIDs in `targets.staging.id` and `targets.production.id`. The template has placeholders there on purpose.
4. In the same file, give each Worker and each database its own name.

### 2. Register GitHub or Google sign-in

Skip this if you only use email. Create a [GitHub OAuth app](https://github.com/settings/developers) or a [Google web client](https://console.cloud.google.com/auth/clients) with this callback URL, using your own address instead of `https://app.example`. If you register a GitHub App instead of an OAuth app, let it read email addresses.

| Provider | Callback URL                                   |
| -------- | ---------------------------------------------- |
| GitHub   | `https://app.example/api/auth/callback/github` |
| Google   | `https://app.example/api/auth/callback/google` |

Accounts with the same email address from different providers are not linked automatically.

### 3. Set up GitHub Actions

1. In the repository settings, create environments named `staging` and `production`.
2. Restrict both to the default branch. Turn on approval for production if your GitHub plan has it.
3. In each environment, add the variable `CLOUDFLARE_ACCOUNT_ID` and the secret `CLOUDFLARE_API_TOKEN`. The token needs permission to edit Worker scripts and D1 in that account only. See [Cloudflare's GitHub Actions guide](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/).

### 4. Add the application's settings

In each environment, add a secret named `WORKER_SECRETS` with JSON like this. Replace every placeholder, and leave out both lines of a provider you don't use.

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

Create a new random secret for each environment:

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

**Keep `BETTER_AUTH_SECRET` the same in later releases.** It also encrypts authenticator secrets and recovery codes, so with a different one, members with two-factor authentication can't finish signing in.

The other settings are in [All settings](#all-settings).

### 5. Release to staging, then production

1. Finish the [privacy and terms pages](#privacy-and-terms-pages).
2. Open **Actions → Deploy → Run workflow** on the default branch and choose **staging**. The workflow runs the tests, checks the settings, updates the database and uploads the Worker.
3. On the staging site, open `/api/health`, then sign in and out with every provider you use. With test accounts, try account recovery, adding a passkey and the administrator pages.
4. Go through [Before opening registration](#before-opening-registration).
5. Run the workflow again from the same commit and choose **production**.

## All settings

These all go in `WORKER_SECRETS`, as text in quotes. You need the first two and at least one complete way to sign in.

| Setting                                      | What it does                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_URL`                            | The site's exact HTTPS address, without a slash at the end. Sign-in doesn't work from any other hostname                     |
| `BETTER_AUTH_SECRET`                         | A random secret of at least 32 characters, not counting spaces around it                                                     |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`   | Sign-in with GitHub                                                                                                          |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`   | Sign-in with Google                                                                                                          |
| `RESEND_API_KEY`, `EMAIL_FROM`               | Sign-in with email and password, and all messages to members. See [Email](#email-registration-and-password-recovery)         |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | A check against bots on the email forms. See [Abuse controls](#abuse-controls)                                               |
| `ADMIN_USER_IDS`                             | The account IDs of administrators, separated by commas. See [Administration](operate.md#administration)                      |
| `ADMIN_MFA_RESET`                            | `"true"` lets administrators turn off a member's two-factor authentication. See [Administration](operate.md#administration)  |
| `AUDIT_RETENTION_DAYS`                       | How many days to keep the history of administrator actions, for example `"365"`. See [Data cleanup](operate.md#data-cleanup) |
| `ANTHROPIC_API_KEY`                          | Lets an administrator turn on the AI coach. See [AI coach](training.md#ai-coach)                                             |

Settings on the same row work only as a pair. Before it changes the database, the workflow stops if a pair is incomplete, a value is empty or not valid, or an address or a client ID is still the sample above.

A release stops if `WORKER_SECRETS` contains an unknown name. The error lists the names without their values. If your application needs a new secret, add its name to `worker-secret-names.ts` before setting its value. The same list controls which secrets the development server reads from `.dev.vars`.

**To remove a setting**, take it out of `WORKER_SECRETS` and also delete it from the Worker in Cloudflare. A release without it may leave the old value in place.

## HTTPS

Pages and API responses tell browsers to use only HTTPS on the application's hostname for 180 days (`Strict-Transport-Security`). Browsers remember this even after the header is removed, so keep HTTPS working on that hostname.

Other subdomains are not affected. To cover them too, add `includeSubDomains` in both `public/_headers` and `worker/index.ts`, but only when every subdomain supports HTTPS.

## Email registration and password recovery

To let people sign in with email and a password, add `RESEND_API_KEY` and `EMAIL_FROM` to `WORKER_SECRETS`. Use a Resend key that can only send, and a sender on a domain you have verified in Resend. Leave both out for local development and automated tests.

### Registering

- Members must confirm their address before they can sign in. If they try to sign in with the right password before that, they get a new link.
- Registering with an address that already has an account gives the same answer as a new one. The address gets a message that it already has an account.

### Links in messages

- Recovery links work for 15 minutes, and links that confirm or change an address for an hour. Each message says how long. Change the times with `linkMinutes` in `worker/mail.ts`.
- Recovery links go to every account that has a password. A reset signs out all devices and also confirms the address, because the link was sent there. This lets people recover an account that was never confirmed, including one that someone else registered with their address.
- Sending a confirmation or recovery message is given up after eight seconds and is not tried again.
- Keep recovery links out of analytics, logs and email tracking.

### Changing the address

Members can change their address under **Account**. Both the old and the new mailbox confirm it, unless the member has just used a second factor that has been on for at least seven days. See [the decision record](decisions/0004-email-changes.md).

### Security messages

Members with a confirmed address get a message when

- their password, authenticator, recovery codes, passkeys, linked sign-in methods or email address change, or their account is deleted
- ten wrong codes lock their second factor, because only someone who completed the first step of a sign-in can do that
- someone signs in with a recovery code. The message says how many unused codes are left, if known, but never the codes.

The last two are in both languages. Messages are sent after the change and never block it. If one can't be sent, the Worker logs `mail.notice_failed` without details and doesn't try again. Edit the text in `worker/notices.ts`. See [the decision record](decisions/0003-security-emails.md).

### Leaked passwords

When mail is enabled, passwords known from data leaks are refused at registration, at reset and when one is added or changed. Existing passwords keep working.

The Worker sends the first five characters of the password's SHA-1 hash to [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords), never the password or anything about the member. If the service does not answer within three seconds, the password is accepted and `password.check_failed` is logged.

To remove the check, delete its lines in the `before` hook in `worker/auth.ts` and in `worker/add-password.ts`. See [the decision record](decisions/0008-leaked-passwords.md).

### Plan and CPU time

Signing in with a password needs the Workers Paid plan. Checking one password takes about 60 ms of CPU time, because a slow hash protects stolen passwords. Workers Free [allows 10 ms per request](https://developers.cloudflare.com/workers/platform/limits/), so password sign-in can fail there with error 1102. Local development does not enforce this limit.

GitHub, Google and passkey sign-in do not hash a password.

## GitHub and Google data

GitHub and Google are used only to sign in, so their tokens and picture addresses are not saved. To call their APIs for a member:

1. Remove `noTokens` from `worker/auth.ts` and the tokens from the cleanup in `worker/provider-data.ts`. Tokens are then saved, encrypted with `BETTER_AUTH_SECRET`.
2. Request the scopes you need.
3. Mention the tokens in the privacy notice.
4. Ask members to sign in again.

See [the decision record](decisions/0007-provider-data.md).

## Abuse controls

In production, the number of sign-in and account requests from one IP address is limited. The counts are kept in D1.

To also keep bots away from the email forms, create a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) that works only on your hostname. Add its `TURNSTILE_SITE_KEY`, which is public, and `TURNSTILE_SECRET_KEY` to `WORKER_SECRETS`.

Registration, email sign-in and password reset then need a fresh check. The Worker confirms it with [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), including the hostname and the form. If that fails, the request is refused.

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

- Create the first administrator. No account is one by default. See [Administration](operate.md#administration).
- Check the [privacy and terms pages](#privacy-and-terms-pages), and decide how long to keep data.
- Sign in with a real GitHub and Google account, if you use them. The tests can't do that.
- If you use email, check that messages reach real mailboxes, and try both ways to change an address. Check the Worker's CPU time on your plan.
- If you use Turnstile, try the real widget.
- Decide if the API needs [Cloudflare's own rate limits](https://developers.cloudflare.com/waf/rate-limiting-rules/) too, and keep an eye on how many messages are sent.
