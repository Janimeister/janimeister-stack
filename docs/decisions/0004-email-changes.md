# 4. Let users change their email address

Agreed by Claude and Codex on 2026-12-22 in [#46](https://github.com/Janimeister/janimeister-stack/issues/46).

## Context

Recovery links and security messages go to the account's email address. Whoever controls that address can take over the account, so changing it needs more care than other settings. Requiring the old mailbox is safest, but shuts out people who have lost it.

## Decision

- Both mailboxes confirm the change, the old one first.
- The old mailbox is skipped only when the session completed a second factor in the last five minutes and the authenticator has been on for at least seven days. The old address then gets a message when the change is requested. Without the waiting time, someone with a stolen session could turn on their own authenticator and skip the old mailbox at once.
- Starting a change needs a session under five minutes old and the current password, if the account has one. A user gets five attempts an hour.
- Links lead to a page with a button, so mail scanners that open links cannot confirm anything. Confirming needs a session of the same user.
- A link works once, for one hour. A new request, a changed password or a reset password cancels the earlier one. That also holds while a confirmation is running, because each step checks and changes the stored request in one statement or transaction.
- A completed change removes unused password reset links, signs out other sessions and sends a message to the old address.
- The answer is the same for addresses that already have an account, and no link is sent to them.

The change uses our own endpoints. Better Auth's `change-email` applies the change when its link is opened, and its links cannot be cancelled.

## Consequences

- Someone who has lost the old mailbox must have had an authenticator on for a week. Otherwise they cannot change the address themselves.
- `two_factor.enabled_at` is empty for authenticators turned on by an older Worker during a release. Their week starts the next time a code is entered. The migration gives existing authenticators the time it ran.
- Pending changes and attempts are kept in `verification` and removed by the daily cleanup after they expire. Better Auth clears its own rate limit table too early for an hourly limit.
- Email changes are only available where a mail service is configured.
