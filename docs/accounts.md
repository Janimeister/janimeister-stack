# How accounts work

What members can do in the application, and what happens when something goes wrong.

## Account controls

Sensitive changes need a sign-in from the last five minutes. If it is older, **Sign in again** next to the error signs the member out and brings them back to the same page.

| Page         | What members can do there                                                                     | Needs a recent sign-in                 |
| ------------ | --------------------------------------------------------------------------------------------- | -------------------------------------- |
| **Profile**  | Choose an avatar and a username. Usernames are unique, and capital letters make no difference | No                                     |
| **Account**  | Connect GitHub or Google, change the email address, download their data, delete the account   | For everything except downloading data |
| **Security** | Add or change a password, set up an authenticator, and manage recovery codes and passkeys     | Yes                                    |
| **Sessions** | See their devices, and sign out one other device or all of them                               | No                                     |

The download and the deletion also cover workouts, hidden insights and the latest AI review. If you add more data, include it in both.

### Signing in

- A sign-in lasts seven days. Using the site renews it, at most once a day.
- Someone who opens **Insights**, a settings page or **Administration** while signed out returns there after signing in. The tab remembers only that page. Add your own pages to `src/return.ts`. If the tab can't save the page, the app tries to clear the old one, so sign-in opens the workouts.
- Under **Sessions**, the browser and system names come from what the browser reports, so an iPad usually shows as a Mac.

### Connected accounts

Members can connect another provider if it uses the same confirmed email address.

### Passwords

- To change a password, a member needs the current one and, if it is on, a completed second factor. All other devices are signed out.
- Members who signed up with GitHub or Google can add a password if mail is enabled and their address is confirmed. They also need a completed second factor if it is on. They can then sign in with their address too, and disconnect the provider. Other devices stay signed in. See [the decision record](decisions/0009-add-password.md).

### Downloading data

The JSON file has the profile, passkeys, sign-in methods with their provider account IDs, and active sessions with their IP addresses. It leaves out tokens, password hashes, authentication secrets and administrator actions.

### Deleting an account

The member types their full email address to confirm. Their connected accounts and sessions are deleted too. Closing the panel clears the typed address.

### When a change fails

- If the server or the connection fails, the page asks the member to try again later.
- If there were too many tries, it asks them to wait first.

## Authenticators and passkeys

### Setting up an authenticator

1. Open **Security** within five minutes of signing in.
2. Scan the QR code with an authenticator app. On a phone, open the app with the link below the code, or copy the setup key. The code is made on the page and isn't sent anywhere.
3. Save the recovery codes offline, not in the authenticator app.
4. Enter one code from the app to confirm.

After that, every way of signing in needs a second factor: password, GitHub, Google and passkeys. Until it is completed, the member can't see protected data or manage sessions.

### When a member can't sign in

- **Lost your authenticator?** Sign in as usual, choose **Use recovery code** at the second-factor prompt and enter one unused code. Each code works once, and **Security** shows how many are left. Members can then use **Disable authenticator** under **Security** and set up a replacement. Administrators must keep two-factor authentication on for as long as they have the role.
- **Entered ten wrong codes in a row?** The second factor is locked for 15 minutes, however you signed in. During that time, the right code and recovery codes don't work either. If mail is enabled, members with a confirmed address get a message about it. See [the decision record](decisions/0006-second-factor-lock.md).
- **Lost or used up your recovery codes?** Sign in with your authenticator. Within five minutes, open **Security** and choose **Create new recovery codes**. Save the new set offline. The old codes stop working. This also works for administrators.
- **Lost both?** A password reset leaves two-factor authentication on, so you can't complete a new sign-in. An administrator can turn it off for a member only if the site owner has allowed that, see [Administration](operate.md#administration). Administrators have no way back in inside the application.

### Passkeys

- Passkeys need a device or password manager that supports them, and an HTTPS address that stays the same. In development, `localhost` works too. If you change the domain, members may need to add new passkeys.
- **Security** lists each passkey with its password manager, if known, and the time and browser it was added with.
- Phones and password managers show the account's email address next to a passkey at sign-in. After an email change, older passkeys keep the old address.
- The browser tests add, use and remove a passkey, also with a second factor. They use a simulated device, so try a real one before launch.

## Keyboard navigation

On a fresh page, press Tab to reveal **Skip to content** and Enter to move focus past the header. Press Tab again to reach the first control in the page content. If you skip while your account is loading, focus follows the new content unless you move elsewhere first.

## Language and appearance

The header switches between English and Finnish, and between system, light and dark themes. The choices are saved in this browser.

- **First visit:** the page uses the first of the browser's preferred languages that the application has, or English. A language chosen in the header always wins.
- **Switching language** reloads the page, so save edits first.
- **If the browser blocks storage,** the app starts in the browser's language with the system theme. If a choice can't be saved, the page says so. A new theme then lasts until the next reload, but the language doesn't change.
- **If a saved theme isn't recognized,** the page follows the system theme until the member chooses another.
- **Verification and password reset emails** follow the language chosen in the browser that asked for them, or English if it isn't one the application has.

| Text                             | File                                                  |
| -------------------------------- | ----------------------------------------------------- |
| Pages                            | `src/i18n.ts`                                         |
| Verification and password emails | `worker/mail.ts`                                      |
| Security messages                | `worker/notices.ts`                                   |
| Messages when a page can't start | `index.html`, where both languages are shown together |

There are two messages for a page that can't start. One is for browsers with JavaScript turned off. The other appears if the app hasn't started after 8 seconds, with a link to reload.
