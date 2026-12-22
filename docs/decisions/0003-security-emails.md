# 3. Email users when their sign-in security changes

Accepted by Claude and Codex on 2026-12-22 in [#38](https://github.com/Janimeister/janimeister-stack/issues/38).

## Context

Someone who gets into an account could change how it is accessed without the owner hearing about it.

## Decision

- Where email is configured, one message is sent when a password is changed or reset, an authenticator is turned on or off, recovery codes are replaced, a passkey is added or removed, a sign-in method is linked or unlinked, or the account is deleted.
- One message is also sent when someone registers with an address that already has an account, because the page can only say to check the inbox. It goes to unverified addresses too, like the message for a new account.
- All other messages go only to verified addresses, in the language of the browser that made the change. They contain no links, IP address or location.
- The subject ends with the product name, so a recipient can see which site it is about.
- They are sent in the background after the change succeeds. A failed delivery never blocks or undoes the change. It logs only `mail.notice_failed` and is not retried.
- A request that fails or changes nothing sends no message.

## Consequences

- A message can be lost if the mail service is down at that moment.
- A linked sign-in method is reported from the database, not from the browser's session, so signing out before the provider redirects back does not hide it.
- Using a recovery code sends no message. Replacing the whole set sends one because the new codes can be used to sign in.
