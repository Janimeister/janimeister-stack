# 6. Lock the second factor after ten wrong codes, however someone signed in

Agreed by Claude and Codex on 2026-12-24 in [#151](https://github.com/Janimeister/janimeister-stack/issues/151).

## Context

Better Auth locks the second factor for 15 minutes after ten wrong codes in a row, but it counts only password sign-ins. After a provider or passkey sign-in there is already a session, and codes for it were not counted. Someone in control of a member's Google or GitHub account could keep guessing.

## Decision

- All sign-ins share one count, one lock and one [message to the owner](0003-security-emails.md). Authenticator codes and recovery codes both count.
- For a session, the code is counted before it is checked, in one SQL statement, and the tenth sets the lock at once. Codes sent together cannot get past the limit. A right code clears the count and that lock.
- The count belongs to the user of the session. A challenge cookie left over from another sign-in cannot move it to someone else.
- Codes entered while turning two-factor authentication on are not counted.
- The limits are set in `worker/attempts.ts` and passed to Better Auth.

## Consequences

- Someone who completed the first step of a sign-in, or has a member's session, can lock that member's second factor for 15 minutes at a time. Sessions that are already verified keep working.
- A session code that fails for another reason, such as a server error, also counts until a right code clears it.
- `worker/attempts.ts` uses Better Auth's own columns, so check it when updating Better Auth.
