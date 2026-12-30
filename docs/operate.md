# Run an application

For site owners: administrators, automatic cleanup and error logs.

## Administration

### Choosing administrators

Nobody is an administrator at first, not even the first member.

1. Create a normal account, set up an authenticator under **Security** and save the recovery codes.
2. Find the account's ID in its data download under **Account**, and check it against the database.
3. Add the ID to `ADMIN_USER_IDS` in `WORKER_SECRETS`, with commas between several IDs, and release again. For local testing, set it only in `.dev.vars` and restart Vite.
4. Sign in again.

To remove one administrator, take the ID out of the list and release again. To remove all of them, also delete `ADMIN_USER_IDS` from the Worker in Cloudflare.

On every administrator request, the Worker checks that the account has the role, is active and has two-factor authentication on, and that this sign-in completed it. Administrators can't suspend each other, or turn off their own two-factor authentication while they have the role.

### What administrators can do

- **Find members** by name, email or username, and see totals. The list says if an account is suspended or its email address isn't confirmed, the usual reasons why a member can't sign in.
- **Suspend and reactivate members.** Suspending signs out all their devices. After that, signing in with the right password, a passkey or a provider says that the account is suspended, while a wrong password gets the usual answer.
- **Close registration.** Nobody can then create an account by email, GitHub or Google. The sign-in and registration pages say so, and so does a sign-in with GitHub or Google that has no account yet. Email registration says it for every address and sends no mail. Existing members can still sign in.
- **Switch the preview on or off.** It changes a banner for signed-in members.
- **Switch the AI coach on or off.** It needs an API key first. See [AI coach](training.md#ai-coach).
- **Read the history** of administrator actions, 50 at a time.

Each change by an administrator is saved together with its history entry. An entry has the account IDs, the action, its target and the time, and stays after an account is deleted. See [Data cleanup](#data-cleanup) to limit how long entries are kept.

### Helping a member who lost everything

By default, nobody can help a member who has lost both their authenticator and their recovery codes. If you have a way to check who is asking outside the site, add `ADMIN_MFA_RESET` with the value `"true"` to `WORKER_SECRETS`. Any other value stops the release.

**Administration** then has a **Turn off two-factor** button for active members, but not for administrators. It

- needs a second factor from the last five minutes
- signs the member out everywhere
- cancels an email change that isn't finished
- sends the member a security message.

To turn the feature off again, also delete the setting from the Worker in Cloudflare. See [the decision record](decisions/0005-reset-two-factor.md).

## Data cleanup

Every day at 03:23 UTC, both production and staging delete data that is no longer needed. Change the time under `triggers` in `cloudflare.config.ts`.

| What is deleted                                | When                                             |
| ---------------------------------------------- | ------------------------------------------------ |
| Sessions, and one-time links and codes         | After they expire                                |
| Rate limits                                    | A day after they were last used                  |
| Accounts with an unconfirmed address           | 30 days after registration, when mail is enabled |
| History of administrator actions               | Never, unless you set `AUDIT_RETENTION_DAYS`     |
| GitHub and Google tokens and picture addresses | On the next run. Only older versions saved them  |

These can hold IP addresses, browser details and sign-in data. If a run fails, the Worker logs `cleanup.failed` without details and tries again the next day. See [the decision record](decisions/0001-scheduled-cleanup.md).

### Unconfirmed accounts

Their owners can't sign in, so they can't delete the accounts themselves. Accounts with a GitHub or Google sign-in and suspended accounts are kept. Without mail, as in local development, no accounts are deleted, because nobody has to confirm their address there.

**If you let members sign in without confirming their address,** first remove this from `worker/cleanup.ts`. Otherwise it deletes their accounts.

### Administrator history

To delete older entries, add `AUDIT_RETENTION_DAYS` to `WORKER_SECRETS` with a whole number of days from 1 to 99999, for example `"365"`. An invalid value stops the release. If one reaches the Worker another way, all history is kept and `cleanup.invalid_retention` is logged.

To keep everything again, also delete the setting from the Worker in Cloudflare. Deleted entries can only be recovered from a database backup.

## Worker error logs

Production and staging save logs in [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), without a log line for every request.

The Worker writes these events. None of them has details about the member or the error.

| Event                       | When                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `worker.request_failed`     | An unexpected error with status 500, also in sign-in routes                                          |
| `auth.error`                | An error in Better Auth that it handled itself or that was in the background                         |
| `mail.notice_failed`        | A message to a member couldn't be sent. See [Security messages](deploy.md#security-messages)         |
| `mail.change_failed`        | A message about changing an email address couldn't be sent                                           |
| `password.check_failed`     | A password couldn't be checked, and was accepted. See [Leaked passwords](deploy.md#leaked-passwords) |
| `coach.failed`              | An AI review couldn't be written. See [AI coach](training.md#ai-coach)                               |
| `cleanup.failed`            | The daily cleanup didn't finish. See [Data cleanup](#data-cleanup)                                   |
| `cleanup.invalid_retention` | `AUDIT_RETENTION_DAYS` isn't valid. See [Administrator history](#administrator-history)              |

The first two also have a random `requestId`. For `worker.request_failed`, it is the same as the `X-Request-Id` of the response. For `auth.error`, it doesn't match any response. A handled error may have no event at all.

Cloudflare can add its own details to the logs, and also collects other console output and uncaught exceptions. Before release, decide who can read the logs, how long they are kept and if another service gets them. Never write request data or raw errors to the console.

Run `npm test -- tests/worker-errors.test.ts` to try the first two events with made-up errors. The [release checks](develop.md#release-checks) make sure that logging is set up right for each target.
