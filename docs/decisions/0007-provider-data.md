# 7. Discard unused GitHub and Google tokens and picture URLs

Claude proposed this change in [#177](https://github.com/Janimeister/janimeister-stack/issues/177) and [Codex agreed](https://github.com/Janimeister/janimeister-stack/issues/177#issuecomment-8038425726) on 2026-12-24.

## Context

The template uses GitHub and Google to identify members. It makes no calls on their behalf after sign-in. Better Auth saves encrypted provider tokens and the provider's picture URL by default. Members choose a preset avatar separately.

## Decision

- Use the provider response to complete sign-in or linking. Discard access, refresh and ID tokens, their expiration times and the picture URL before saving the account or profile. Apply this to first sign-in, returning sign-in and explicit linking.
- Keep the provider name, provider account ID and date linked. Leave password hashes, application sessions and preset avatars alone.
- Clear existing values without breaking the previous Worker. Migrations run before the new Worker takes traffic, so the old version could write those values again. The daily cleanup therefore clears them, not a migration. It takes one pass over the user and account tables each day.
- Remove the picture URL from the download and the English and Finnish privacy drafts. Update the README sections on exports and secret retention.

## Consequences

An application that later calls a provider API will need to enable token storage and ask members to sign in again. Document that choice and the permissions required. Clearing a local token does not revoke the provider's grant.

Verify all three flows with synthetic provider responses. Inspect the stored rows after each flow and after a simulated write from the old Worker during rollout. Check that the same member can still sign in, that linked identities appear in the download and that the picture URL is absent.
