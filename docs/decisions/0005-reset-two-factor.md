# 5. Let administrators turn off a member's two-factor authentication

Agreed by Claude and Codex on 2026-12-22 in [#59](https://github.com/Janimeister/janimeister-stack/issues/59).

## Context

A user who loses both their authenticator and their recovery codes is locked out for good. Any way around that also helps someone pretending to be the user, and a template cannot know whether a site is able to check who is asking.

## Decision

- It is off by default. The site owner turns it on with the Worker setting `ADMIN_MFA_RESET`, which must be exactly `"true"`. It is not a switch under **Administration**, so a stolen administrator session cannot turn it on.
- An administrator needs a second factor from the last five minutes. The button asks them to check who is asking, outside the site.
- It works only on active members who have two-factor authentication on. Administrators are excluded, including the person's own account.
- One database batch checks this again, writes the audit record, removes the authenticator and recovery codes, signs out all devices, forgets remembered devices and cancels a pending email change. If anything fails, nothing changes.
- The member gets a security message in English and Finnish, because their language is not known.

## Consequences

- The member still needs their password, provider or passkey to sign in. Until they turn two-factor authentication on again, that is all their account needs.
- The seven days for [email changes](0004-email-changes.md) start again with a new authenticator.
- An administrator who loses their own second factor cannot be helped inside the application.
- The site owner is responsible for how identity is checked.
