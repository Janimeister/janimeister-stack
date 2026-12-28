# How accounts work

What members can do in the application, and what happens when something goes wrong.

## Account controls

Choose a preset avatar or set a unique, case-insensitive username under **Profile**. Under **Account**, you can link another configured provider using the same verified email address, download a JSON copy of your data, or delete your account. The export has the profile, passkeys, sign-in methods with their provider account IDs, and active sessions with their IP addresses. It excludes tokens, password hashes, authentication secrets and administrator actions. Linking, unlinking and deletion require a session less than five minutes old. Deletion also requires typing the full email address and removes linked identities and sessions. Closing the deletion panel clears the confirmation address. Extend these operations when adding product data.

Sign-ins last seven days and are renewed by use, at most once a day. If you open a settings page or **Administration** while signed out, sign-in returns you there. The tab remembers only that page, and new pages need adding to `src/return.ts`. If the tab cannot save a new destination, the app tries to clear the old one so sign-in opens the profile. Sensitive changes need a sign-in from the last five minutes. If it is older, **Sign in again** next to the error signs you out and returns you to the same page. If the server or the connection fails when you try to change a setting, the page asks you to try again later. If a change or a sign-in hits a rate limit, the page asks you to wait before trying again. Under **Sessions**, sign out one other device or all of them at once. The browser and system names come from what the browser reports, so an iPad usually shows as a Mac.

Accounts with a password can change it under **Security** within five minutes of sign-in. It requires the current password and, if enrolled, a completed second factor. All other devices are signed out.

Members who signed up with GitHub or Google can add a password there under the same conditions, if mail is enabled and their address is verified. They can then sign in with their address too, and disconnect the provider. Other devices stay signed in. See [the decision record](decisions/0009-add-password.md).

## Authenticators and passkeys

Open **Security** within five minutes of sign-in. Scan the locally generated QR code with a TOTP app, save your recovery codes offline and confirm one code. On a phone, open the app with the link below the QR code or copy the setup key. Password sign-ins use Better Auth's challenge. OAuth and passkey sessions must also complete a second factor before protected data or session management is available if enrolled. Store your recovery codes separately from your authenticator.

- **Lost your authenticator?** Sign in as usual, choose **Use recovery code** at the second-factor prompt and enter one unused code. Each code works once, and **Security** shows how many are left. Members can then use **Disable authenticator** under **Security** and set up a replacement. Administrators must keep two-factor authentication enabled while assigned.
- **Entered ten wrong codes in a row?** The second factor is locked for 15 minutes, however you signed in. During that time, the right code and recovery codes don't work either. If mail is enabled, users with a verified address get a message about it. See [the decision record](decisions/0006-second-factor-lock.md).
- **Lost or used up your recovery codes?** Sign in with your authenticator. Within five minutes of sign-in, open **Security** and choose **Create new recovery codes**. Save the new set offline. This also works for administrators and invalidates all previous codes.
- **Lost both?** A password reset leaves two-factor authentication enabled. Without an authenticator or an unused recovery code, you cannot complete a new sign-in. An administrator can turn it off for a member only if the site owner has allowed that, see [Administration](operate.md#administration). Administrators have no way back in inside the application.

Passkeys require a compatible authenticator and a stable HTTPS host (or localhost in development). The configured origin determines the relying party ID. Changing domains can require enrolling new passkeys. The browser test uses a virtual WebAuthn authenticator with user verification. It exercises enrollment, sign-in, a second-factor challenge and removal. New passkeys carry the account's email address, which phones and password managers show at sign-in. They keep the old address after an email change. **Security** lists each passkey with its password manager, if known, and the time and browser it was added with.

## Keyboard navigation

On a fresh page, press Tab to reveal **Skip to content** and Enter to move focus past the header. Press Tab again to reach the first control in the page content. If you skip while your account is loading, focus follows the new content unless you move elsewhere first.

## Language and appearance

On the first visit, the page uses the first of the browser's preferred languages that the application has, or English. The header switches between English and Finnish and offers system, light and dark themes. Preferences stay in this browser, and a chosen language always wins. If a saved theme is unrecognized, the page follows the system theme until you choose another. If the browser blocks storage, the app starts in the browser's language with the system theme. If saving fails, the page tells you. The new theme still applies until you reload, but switching languages requires saving the preference. Switching language reloads the page, so save edits first. Edit the UI dictionary in `src/i18n.ts`. The two messages for a page that can't start are in `index.html`, in both languages. One is for browsers with JavaScript turned off. The other appears if the app hasn't started after 8 seconds, with a link to reload. Verification and password reset emails follow the language chosen in the browser that requested them. Edit their text in `worker/mail.ts`. Unknown languages fall back to English.
