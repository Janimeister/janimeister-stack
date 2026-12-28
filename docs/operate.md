# Run an application

For site owners: administrators, automatic cleanup and error logs.

## Administration

There is no first-user promotion. To designate an administrator, first create a normal account, enroll MFA and save the recovery codes. Verify the account ID using the private account export and the database. Set `ADMIN_USER_IDS` to a comma-separated list of those exact IDs in your Worker secrets, then sign in again. For local testing, set it only in `.dev.vars` and restart Vite. Remove the binding from the Worker to revoke all roles, or replace its value to revoke selected IDs.

The Worker checks role membership, active status, MFA enrollment and second-factor completion for the session on every admin request. Administrators cannot suspend another administrator or disable their own MFA while assigned. **Administration** shows counts, accounts you can search by name, email or username, and the history of administrator actions, 50 at a time. Each account says if it is suspended or its email address isn't confirmed, the usual reasons why a member can't sign in. Suspension signs out all devices. After that, a correct password, passkey or provider sign-in shows that the account is suspended, while a wrong password gets the usual answer. Reactivation allows a new sign-in. Disabling registration prevents new accounts through both email and OAuth. The sign-in and registration pages then say that registration is closed, and so does a sign-in with GitHub or Google that has no account yet. Email sign-up reports it for every address, without sending mail. Existing members can still sign in. The preview switch changes a banner for signed-in users.

By default, nobody can help a member who has lost both their authenticator and their recovery codes. If you have a way to check who is asking outside the site, add `ADMIN_MFA_RESET` with the value `"true"` to `WORKER_SECRETS`. **Administration** then has a **Turn off two-factor** button for active members, but not for administrators. It needs a second factor from the last five minutes, signs the member out everywhere, cancels a pending email change and sends them a security message. Any other value stops the deployment. To turn the feature off again, also delete the setting from the Worker in Cloudflare. See [the decision record](decisions/0005-reset-two-factor.md).

Admin changes and audit records are committed together. Audit rows contain account IDs, action, target and time and survive account deletion. See [Data cleanup](#data-cleanup) to limit how long they are kept.

## Data cleanup

A scheduled handler runs every day at 03:23 UTC in both production and staging. It deletes expired sessions, expired verification records and rate-limit records that were last used more than a day ago. They can hold IP addresses, browser details and sign-in data. It also clears GitHub and Google tokens and picture addresses that an older version saved. Change the time under `triggers` in `cloudflare.config.ts`.

When mail is enabled, it also deletes accounts whose email address was not confirmed within 30 days of registration. Their owners cannot sign in, so they cannot delete them either. Accounts with a GitHub or Google sign-in and suspended accounts are kept. Without mail, as in local development, it deletes no accounts, because nobody has to confirm their address there. If you let members sign in without confirming their address, remove this from `worker/cleanup.ts` first, because it would delete their accounts.

Audit history is kept forever by default. To delete older records, add `AUDIT_RETENTION_DAYS` to `WORKER_SECRETS` as a string with a whole number of days from 1 to 99999, for example `"365"`. An invalid value stops the deployment. If one reaches the Worker another way, all history is kept and `cleanup.invalid_retention` is logged. To keep everything again, also delete the setting from the Worker in Cloudflare. Deleted records can only be recovered from a database backup.

A failed run logs `cleanup.failed` without details and is retried the next day. See [the decision record](decisions/0001-scheduled-cleanup.md).

## Worker error logs

Production and staging enable Workers Logs with automatic invocation logs off. For an unexpected Hono 500, use the response’s `X-Request-Id` to find the matching `worker.request_failed` event by `requestId`. Unexpected auth route failures use the same handler. For background and handled errors, the Better Auth logger emits `auth.error` with its own independent ID. Its logger drops messages, arguments and lower levels. Handled responses may have no event.

These two events contain only the event name and a generated UUID. [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) can attach platform metadata and collect other console output or uncaught exceptions. Restrict log access and review retention and third-party logging before release. Never add request data or raw errors to console output.

Run `npm test -- tests/worker-errors.test.ts` for synthetic failures. The [release checks](develop.md#release-checks) verify logging in both source and built configurations for each target.
