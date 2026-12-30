# Janimeister Stack

A reusable TypeScript account dashboard for Cloudflare Workers. A single deployment serves a React app and a Hono API on the same origin. Better Auth manages sign-in and database sessions. Drizzle defines the Cloudflare D1 schema.

![The Security page with two-factor authentication and passkeys](docs/screenshot.webp)

- **Sign-in:** email and password, GitHub, Google and passkeys, with an optional second factor from an authenticator app. In production, email and password sign-in needs a [Resend](https://resend.com) key and [Cloudflare's paid Workers plan](docs/deploy.md#email-registration-and-password-recovery). GitHub and Google need their own keys.
- **Account pages:** members edit their profile, add or change their password, change their email address, see and sign out their devices, download their data and delete their account.
- **Security:** when email is set up, members get a message if their password or sign-in methods change, and passwords known from data leaks are refused.
- **Administration:** see and suspend members, close registration and read the history of these actions. Administrators need a second factor.
- **Interface:** English and Finnish, light and dark themes, for phones and computers. Tests check it for accessibility problems.
- **Releases:** GitHub Actions tests every pull request. You start each release to staging or production by hand.

This is a starting point. Your product's own features are yours to add.

| Guide                                   | Read it when you want to                                                   |
| --------------------------------------- | -------------------------------------------------------------------------- |
| [Deploy an application](docs/deploy.md) | Put your application online, turn on email, and get ready for real members |
| [Run an application](docs/operate.md)   | Appoint administrators, limit how long data is kept, or read error logs    |
| [How accounts work](docs/accounts.md)   | Know what members can do, and how to help someone who can't sign in        |
| [Develop and test](docs/develop.md)     | Change the code, run the tests, or repeat a failed check                   |
| [Get template updates](docs/update.md)  | Bring later changes from this template into your application               |
| [Decision records](docs/decisions)      | Find out why something works the way it does                               |

The [foundation checklist](FOUNDATION.md) shows what the template covers.

## Run locally

Use Node.js 24 LTS (24.14 or newer) and npm. From the repository root, run

```sh
npm ci
npm run setup
npm run dev
```

Open [localhost:5173](http://localhost:5173), choose **Create account** and use a test email and a password of at least 12 characters. No Cloudflare account or provider keys are needed locally. Try signing in again from an incognito window, then open **Sessions** in the first window and sign out the other session.

- Setup generates a random secret in the ignored `.dev.vars` file and applies migrations to local D1. Repeating setup preserves that file. If setup stops with an error about that file, see [Local settings](docs/develop.md#local-settings). Keep the dev server on loopback.
- Unverified password sign-up and sign-in are enabled only by a development build on the exact origin `http://localhost:5173`. There is no email delivery or password recovery in development.
- To test sign-in with GitHub or Google, follow [OAuth on localhost](docs/develop.md#oauth-on-localhost).
- Never commit secrets, local databases or build output. The Worker build directory can contain a copy of local secrets.

## Create an application

1. Choose **Use this template → Create a new repository** on GitHub and copy the default branch. Each generated repository has independent history. Clone the new repository, then run `npm ci` and `npm run setup` in it.
2. [Link it to the template](docs/update.md#link-the-application-once), so that you can merge later updates.
3. Rename the package in `package.json`, run `npm install --package-lock-only`, and set both Worker names and both D1 database names in `cloudflare.config.ts`. Keep the binding named `DB`.
4. Set the product name and description in `shared/app.ts`. The name is used in page titles, the header, email subjects, authenticator apps and passkeys. Search engines and link previews can show the description. Customize the artwork in `public/` and colors in `src/style.css`.
5. Remove the instructions specific to this repository.
   - Rewrite the first lines of `README.md` and `AGENTS.md` to describe your application. Replace or delete `docs/screenshot.webp`.
   - Delete `docs/collaboration.md` and `.github/ISSUE_TEMPLATE/jani.md`.
   - If you keep `AGENTS.md`, remove the entire **Before using the shared status board** section and keep **Layout** and everything below it.
   - In `.github/ISSUE_TEMPLATE/task.md` and `.github/pull_request_template.md`, remove the two agent signature lines. Rewrite the task description for your team and remove the reviewer merge instructions from the PR template.
   - In `.prettierignore`, remove the comment `# Keep both agent signature lines adjacent in GitHub templates.` and the three paths immediately below it.
6. Run `npm run format`, because CI checks formatting and a new name or description can change where a line wraps. Then run the [checks](docs/develop.md#development-checks), commit and push.
7. Add your first product feature under `src/` and its server routes under `worker/`. Validate inputs on the server. Derive ownership from a verified session and scope each read and write to that owner. See `/api/me` and the two-account test.
8. When you no longer need these steps, remove this section.

When you're ready to put it online, continue with [Deploy an application](docs/deploy.md).
