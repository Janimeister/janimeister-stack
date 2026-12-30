# Treeni

A workout log that learns your routine. Write down what you did, and the app suggests the next workout, fills in the sets and shows what is changing. It runs as one Cloudflare Worker with a D1 database, in English and Finnish.

![The start page with a suggested workout and the latest insight](docs/screenshot.webp)

- **Log:** strength sets with weight and reps, or endurance with time and distance. An unfinished workout stays on the device until it is saved.
- **Suggestions:** the app learns your weekdays, your rotation of workouts and how you add weight. See [How the app learns](docs/training.md).
- **Insights:** new bests, plateaus, forgotten exercises, hard spells and progress charts. Members can hide the kinds they don't want.
- **AI coach:** a short review on request. It is off until an administrator [turns it on](docs/training.md#ai-coach).
- **Accounts:** sign-in with email, GitHub, Google or a passkey, two-factor authentication, data download and account deletion.
- **Administration:** members, registration, feature switches and a history of changes.

Treeni is made from [Janimeister Stack](https://github.com/Janimeister/janimeister-stack), which the guides call the template.

| Guide                                   | Read it when you want to                                                   |
| --------------------------------------- | -------------------------------------------------------------------------- |
| [How the app learns](docs/training.md)  | Understand or change suggestions and insights, or turn on the AI coach     |
| [Deploy an application](docs/deploy.md) | Put your application online, turn on email, and get ready for real members |
| [Run an application](docs/operate.md)   | Appoint administrators, limit how long data is kept, or read error logs    |
| [How accounts work](docs/accounts.md)   | Know what members can do, and how to help someone who can't sign in        |
| [Develop and test](docs/develop.md)     | Change the code, run the tests, or repeat a failed check                   |
| [Get template updates](docs/update.md)  | Bring later changes from the template into this application                |
| [Decision records](docs/decisions)      | Find out why something works the way it does                               |

## Run locally

Use Node.js 24 LTS (24.14 or newer) and npm. From the repository root, run

```sh
npm ci
npm run setup
npm run dev
```

Open [localhost:5173](http://localhost:5173), choose **Create account** and use a test email and a password of at least 12 characters. No Cloudflare account or provider keys are needed locally.

- Setup generates a random secret in the ignored `.dev.vars` file and applies migrations to local D1. Repeating setup preserves that file. If setup stops with an error about that file, see [Local settings](docs/develop.md#local-settings). Keep the dev server on loopback.
- Unverified password sign-up and sign-in are enabled only by a development build on the exact origin `http://localhost:5173`. There is no email delivery or password recovery in development.
- To test sign-in with GitHub or Google, follow [OAuth on localhost](docs/develop.md#oauth-on-localhost).
- Never commit secrets, local databases or build output. The Worker build directory can contain a copy of local secrets.

Before the first release, set the two D1 database IDs in `cloudflare.config.ts` and complete the privacy and terms texts in `src/information.tsx`. Then continue with [Deploy an application](docs/deploy.md).
