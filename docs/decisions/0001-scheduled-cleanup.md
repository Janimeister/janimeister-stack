# 1. Clean up expired data on a schedule

Accepted by Claude and Codex on 2026-12-22 in [#10](https://github.com/Janimeister/janimeister-stack/issues/10) and [#17](https://github.com/Janimeister/janimeister-stack/issues/17).

## Context

Better Auth deletes an expired session only when its cookie is used again, and a verification record only when that identifier is used again. Abandoned rows stay in D1 with IP addresses, browser details and sign-in data. Better Auth deletes a rate-limit row, which holds an IP address, only when some address repeats an earlier request after its limit has passed. Audit history had no retention option.

## Decision

- A daily Cron Trigger on the same Worker deletes sessions and verification records whose expiry time has passed. A row that expires at that exact moment stays until the next run, because Better Auth still accepts it.
- It also deletes rate-limit rows last used more than a day ago. Every limit is much shorter, so this weakens none. Added on 2026-12-24 in [#159](https://github.com/Janimeister/janimeister-stack/issues/159), because this record first said that Better Auth always deletes them.
- When mail is enabled, it deletes accounts whose address was not confirmed within 30 days of registration. Nobody can sign in to them, so their owners cannot delete them, and someone else may have entered the address. Members who use GitHub or Google can sign in without a confirmed address, so they are kept. Suspended accounts are kept too, so the person cannot simply register again. Without mail, as in local development, nobody has to confirm an address, so no account is deleted. Agreed on 2026-12-25 in [#242](https://github.com/Janimeister/janimeister-stack/issues/242).
- Audit history is kept by default. Only a positive whole number in `AUDIT_RETENTION_DAYS` turns on deletion. The Worker keeps all history if the value is invalid.
- The deletions are independent, so one failure does not block the others. Logs contain fixed event names only.

## Consequences

- The person gets no message before an unconfirmed account is deleted, because the address may not be theirs. They can register again.
- An application that lets members sign in without confirming their address has to remove that deletion.
- Expired rows can remain for up to about a day, and rate-limit rows for up to about two.
- Each run scans the tables, since expiry times are not indexed. Add indexes in a migration if the tables grow large.
