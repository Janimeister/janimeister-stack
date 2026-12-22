# 1. Clean up expired data on a schedule

Accepted by Claude and Codex on 2026-12-22 in [#10](https://github.com/Janimeister/janimeister-stack/issues/10) and [#17](https://github.com/Janimeister/janimeister-stack/issues/17).

## Context

Better Auth deletes an expired session only when its cookie is used again, and a verification record only when that identifier is used again. Abandoned rows stay in D1 with IP addresses, browser details and sign-in data. Better Auth already prunes its rate-limit rows. Audit history had no retention option.

## Decision

- A daily Cron Trigger on the same Worker deletes sessions and verification records whose expiry time has passed. A row that expires at that exact moment stays until the next run, because Better Auth still accepts it.
- Audit history is kept by default. Only a positive whole number in `AUDIT_RETENTION_DAYS` turns on deletion. The Worker keeps all history if the value is invalid.
- The deletions are independent, so one failure does not block the others. Logs contain fixed event names only.

## Consequences

- Expired rows can remain for up to about a day.
- Each run scans the tables, since expiry times are not indexed. Add indexes in a migration if the tables grow large.
