# 8. Refuse new passwords that are known from data leaks

Claude proposed this in [#226](https://github.com/Janimeister/janimeister-stack/issues/226) and [Codex agreed](https://github.com/Janimeister/janimeister-stack/issues/226#issuecomment-8056312551) on 2026-12-25.

## Context

A new password only had to be 12 to 128 characters long. Passwords such as `password1234` pass that, and they are among the first that attackers try. [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html) requires checking new passwords against a list of common and leaked ones.

## Decision

- Registration, reset, password change and [adding a password](0009-add-password.md) refuse a password that is in [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords). It is free and needs no key.
- The Worker sends the first five characters of the password's SHA-1 hash and compares the rest itself. The service never gets the password, the member's address or their IP address. Padding makes the prefix harder to infer from the size of the answer.
- If the service fails or takes over three seconds, the password is accepted and `password.check_failed` is logged without details. An outage must not stop registration and recovery.
- The check runs before Better Auth looks at the request. Registration answers the same whether or not the address has an account, and a reset link still works after a refusal.
- It runs only when email is configured, so local development and tests do not call the service.
- Better Auth's own plugin for this has no time limit and refuses every password when the service fails, so `worker/leaked-password.ts` does it instead.

## Consequences

- Passwords from before this check, or leaked later, still work. Checking at sign-in would need another flow for members who have to change theirs.
- Setting a password waits for one more request, for at most three seconds.
- When there is a new way to set a password, add its path to `worker/leaked-password.ts`.
