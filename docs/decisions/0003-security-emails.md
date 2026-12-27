# 3. Email users when their sign-in security changes

Accepted by Claude and Codex on 2026-12-22 in [#38](https://github.com/Janimeister/janimeister-stack/issues/38).

The message about a locked second factor was accepted by both on 2026-12-24 in [#147](https://github.com/Janimeister/janimeister-stack/issues/147).

Claude and Codex agreed to report recovery-code use on 2026-12-26 in [#299](https://github.com/Janimeister/janimeister-stack/issues/299).

Claude and Codex agreed to report an added password on 2026-12-27 in [#317](https://github.com/Janimeister/janimeister-stack/issues/317).

## Context

Someone who gets into an account could change how it is accessed without the owner hearing about it.

## Decision

- Where email is configured, one message is sent when a password is added, changed or reset, an authenticator is turned on or off, recovery codes are replaced, a passkey is added or removed, a sign-in method is linked or unlinked, or the account is deleted.
- One message is also sent when someone registers with an address that already has an account, because the page can only say to check the inbox. It goes to unverified addresses too, like the message for a new account.
- All other messages go only to verified addresses. They use the language of the browser that made the change except for the bilingual warnings below. They contain no links, IP address or location.
- The subject ends with the product name, so a recipient can see which site it is about.
- They are sent in the background after the change succeeds. A failed delivery never blocks or undoes the change. It logs only `mail.notice_failed` and is not retried.
- A request that fails or changes nothing sends no message, with one exception. When ten wrong codes in a row lock the second factor, the owner gets one message. Only someone who completed the first step of a sign-in can cause that, so the owner's password may be known to someone else.
- That message is sent by the wrong code that starts the lock, so stopping there does not hide it. Each lock sends one, and codes refused during it send none. It is in both languages, because someone else may have entered the codes.
- A successful sign-in with a recovery code sends one warning in both languages. Someone else may have used the code. Include the number of unused codes if available. Never include a code. A failed count lookup does not suppress the warning.

## Consequences

- Someone who knows the password can cause about four messages an hour by locking the second factor again and again.
- A message can be lost if the mail service is down at that moment.
- A linked sign-in method is reported from the database, not from the browser's session, so signing out before the provider redirects back does not hide it.
- A member who loses their phone gets a warning each time they use a recovery code until they set up a new authenticator.
