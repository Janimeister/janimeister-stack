# 9. Let members without a password add one

Claude proposed this in [#317](https://github.com/Janimeister/janimeister-stack/issues/317) and [Codex agreed](https://github.com/Janimeister/janimeister-stack/issues/317#issuecomment-8112200882) on 2026-12-27.

## Context

Members who signed up with GitHub or Google could never add a password. They depended on that company to sign in. If it was the only provider on the site, they could not disconnect it either.

## Decision

- Members without a password can add one under **Security**, with `POST /api/me/password`.
- It needs a sign-in from the last five minutes and, if enrolled, a completed second factor, like linking a provider.
- It needs a verified address when email is configured. Otherwise the password would not work, and after disconnecting the provider the daily cleanup would delete the account. Without email, it works only in local development, like other password sign-in.
- The password follows the same rules as others, including [the check for leaked ones](0008-leaked-passwords.md).
- It never replaces a password, because a change needs the current one. One database statement adds it, so only one of two requests at the same time succeeds. It adds nothing if the session has ended.
- The member gets [a message](0003-security-emails.md). Other sessions stay signed in, because nothing that worked before was replaced.
- A pending [email change](0004-email-changes.md) is cancelled, as after a password change, because someone else may have started it.
- The endpoint is our own instead of Better Auth's `setPassword`, which looks for a password first and adds one in a later step. Better Auth does not offer that over HTTP either.
- Password reset still sends nothing to members without a password. Otherwise anyone who can read their email could add one without signing in.

## Consequences

- After adding a password, members need it to replace recovery codes or turn off two-factor authentication, like other members with a password.
- The limits on password length are in two places, `worker/auth.ts` and `shared/contracts.ts`.
