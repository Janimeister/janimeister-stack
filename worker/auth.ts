import { active, flags } from "./access";
import { clearAttempts, countAttempt, lockout } from "./attempts";
import {
  linkMinutes,
  mailEnabled,
  mailLanguage,
  sendMail,
  type Language,
} from "./mail";
import { cancelEmailChange } from "./email-change";
import { setsLeakedPassword } from "./leaked-password";
import { reportLock } from "./lock-notice";
import { sendNotice } from "./notices";
import { noPicture, noTokens } from "./provider-data";
import { and, eq, isNull } from "drizzle-orm";
import { twoFactor } from "better-auth/plugins/two-factor";
import {
  APIError,
  addOAuthServerContext,
  createAuthMiddleware,
  getOAuthState,
  getSessionFromCtx,
} from "better-auth/api";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { appName } from "../shared/app";
import type { LoginOptions } from "../shared/contracts";
import * as schema from "./db/schema";

export type Bindings = {
  DB: D1Database;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  ADMIN_USER_IDS?: string;
  ADMIN_MFA_RESET?: string;
  AUDIT_RETENTION_DAYS?: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

export function loginOptions(
  env: Omit<Bindings, "DB">,
  origin: string,
  dev: boolean,
): LoginOptions {
  const local = dev && origin === "http://localhost:5173";
  if (
    Boolean(env.TURNSTILE_SITE_KEY) !== Boolean(env.TURNSTILE_SECRET_KEY) ||
    !env.BETTER_AUTH_SECRET ||
    env.BETTER_AUTH_SECRET.length < 32 ||
    origin !== env.BETTER_AUTH_URL ||
    (!local && !origin.startsWith("https://"))
  ) {
    throw new Error("Check the configured application origin and secret.");
  }
  return {
    local,
    ...(env.TURNSTILE_SITE_KEY && { turnstile: env.TURNSTILE_SITE_KEY }),
    email: mailEnabled(env),
    github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  };
}

const secondFactor = [
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
];
// Better Auth also prefers the session over a challenge that is still around.
const signedIn = (ctx: Parameters<typeof getSessionFromCtx>[0]) =>
  getSessionFromCtx(ctx, { disableCookieCache: true, disableRefresh: true });

// Resolve the recipient from the session we just verified, even for a
// password challenge where there was no session on the incoming request.
async function reportRecovery(
  env: Bindings,
  options: LoginOptions,
  userId: string,
): Promise<void> {
  if (!mailEnabled(env)) return;
  try {
    const owner = await drizzle(env.DB)
      .select({
        email: schema.user.email,
        emailVerified: schema.user.emailVerified,
      })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .get();
    if (!owner?.emailVerified) return;
    // The warning matters even if we cannot read the remaining count.
    const left = await createAuth(env, options)
      .api.viewBackupCodes({ body: { userId } })
      .then(({ backupCodes }) => backupCodes.length)
      .catch(() => undefined);
    await sendNotice(env, owner, "recovery-used", "both", left);
  } catch {
    console.error({ event: "mail.notice_failed" });
  }
}

export function createAuth(
  env: Bindings,
  options: LoginOptions,
  waitUntil?: (task: Promise<unknown>) => void,
) {
  const background = async (task: Promise<unknown>) => {
    if (waitUntil) waitUntil(task);
    else await task;
  };
  return betterAuth({
    logger: {
      level: "error",
      log(level) {
        // Messages and extra arguments can contain callback URLs or credentials.
        if (level !== "error") return;
        const requestId = crypto.randomUUID();
        console.error({ event: "auth.error", requestId });
      },
    },
    user: { deleteUser: { enabled: true } },
    session: { freshAge: 300 },
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            // Not 403, because Better Auth answers that as if it had worked.
            if (!(await flags(env.DB)).registration)
              throw new APIError("BAD_REQUEST", {
                code: "REGISTRATION_CLOSED",
                message: "Registration is closed",
              });
            return { data: noPicture };
          },
        },
      },
      account: {
        // Runs at every later sign-in with the provider.
        update: { before: async () => ({ data: noTokens }) },
        create: {
          before: async () => ({ data: noTokens }),
          after: async ({ userId }) => {
            // Only set when a signed-in user links another sign-in method.
            const state = await getOAuthState();
            if (!state?.link) return;
            const owner = await drizzle(env.DB)
              .select({
                email: schema.user.email,
                emailVerified: schema.user.emailVerified,
              })
              .from(schema.user)
              .where(eq(schema.user.id, userId))
              .get();
            const language: Language =
              state.serverContext?.language === "fi" ? "fi" : "en";
            if (owner)
              await background(sendNotice(env, owner, "linked", language));
          },
        },
      },
      session: {
        create: {
          before: async (data) => {
            // Runs only after a correct sign-in, so this tells outsiders nothing.
            if (!(await active(env.DB, data.userId)))
              throw new APIError("FORBIDDEN", {
                code: "ACCOUNT_SUSPENDED",
                message: "Account suspended",
              });
          },
        },
      },
    },
    appName,
    plugins: [
      twoFactor({ allowPasswordless: true, accountLockout: lockout }),
      passkey({
        rpName: appName,
        rpID: new URL(env.BETTER_AUTH_URL).hostname,
        origin: env.BETTER_AUTH_URL,
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // The provider's redirect back does not include the language.
        if (ctx.path === "/link-social")
          await addOAuthServerContext({ language: mailLanguage(ctx.request) });
        if (secondFactor.includes(ctx.path)) {
          const user = (await signedIn(ctx))?.user;
          // Codes entered while turning it on are not guesses.
          if (user?.twoFactorEnabled && !(await countAttempt(env.DB, user.id)))
            throw new APIError("TOO_MANY_REQUESTS", {
              code: "ACCOUNT_TEMPORARILY_LOCKED",
              message: "Too many wrong codes. Try again later.",
            });
        }
        // Password managers show this name when signing in, so it has to be the
        // account. The name from the page is for the list of passkeys.
        if (ctx.path === "/passkey/generate-register-options") {
          const name = (await signedIn(ctx))?.user.email;
          return { context: { query: { ...ctx.query, name } } };
        }
        // This runs before a reset link is used up, so it works again after this.
        if (options.email && (await setsLeakedPassword(ctx.path, ctx.body)))
          throw new APIError("BAD_REQUEST", {
            code: "PASSWORD_LEAKED",
            message: "This password is known from data leaks.",
          });
        // Always sign out other devices, whatever the client asks for.
        if (ctx.path === "/change-password")
          return {
            context: { body: { ...ctx.body, revokeOtherSessions: true } },
          };
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Better Auth may rotate the session on enrollment or create one after a challenge.
        if (!secondFactor.includes(ctx.path)) return;
        const result = ctx.context.returned;
        // A wrong code can be the one that locks the second factor.
        if (options.email && result instanceof APIError) {
          if (result.statusCode === 401)
            await background(
              reportLock(env, async () => {
                const session = await signedIn(ctx);
                if (session) return session.user.id;
                // Without one, the challenge from the first step names the user.
                const challenge = await ctx.getSignedCookie(
                  ctx.context.createAuthCookie("two_factor").name,
                  ctx.context.secret,
                );
                if (!challenge) return;
                const { internalAdapter } = ctx.context;
                return (await internalAdapter.findVerificationValue(challenge))
                  ?.value;
              }),
            );
          return;
        }
        if (
          !result ||
          typeof result !== "object" ||
          !("token" in result) ||
          typeof result.token !== "string"
        )
          return;
        const token = ctx.context.newSession?.session.token ?? result.token;
        const [verified] = await drizzle(env.DB)
          .update(schema.session)
          .set({ verifiedAt: new Date() })
          .where(eq(schema.session.token, token))
          .returning({ userId: schema.session.userId });
        if (!verified) return;
        await clearAttempts(env.DB, verified.userId);
        if (ctx.path === "/two-factor/verify-backup-code")
          await background(reportRecovery(env, options, verified.userId));
        // Turning it off removes the row, so this is when it was turned on.
        if (ctx.path === "/two-factor/verify-totp")
          await drizzle(env.DB)
            .update(schema.twoFactor)
            .set({ enabledAt: new Date() })
            .where(
              and(
                isNull(schema.twoFactor.enabledAt),
                eq(schema.twoFactor.userId, verified.userId),
              ),
            );
      }),
    },
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB), { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: options.local || options.email,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      // The daily cleanup deletes accounts that stay unconfirmed. Change that too
      // if members can sign in without confirming their address.
      requireEmailVerification: options.email,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: linkMinutes.reset * 60,
      // The page tells everyone to check their inbox, so this address needs a
      // message too. Unverified ones get it as well, as they would on sign-up.
      // It has no link, because someone else may have registered the address.
      onExistingUserSignUp: ({ user: { email } }, request) =>
        sendNotice(
          env,
          { email, emailVerified: true },
          "registered",
          mailLanguage(request),
        ),
      async onPasswordReset({ user }, request) {
        const language = mailLanguage(request);
        await cancelEmailChange(env.DB, user.id);
        // The link was sent to this address, so using it proves access to it.
        if (!user.emailVerified)
          await drizzle(env.DB)
            .update(schema.user)
            .set({ emailVerified: true, updatedAt: new Date() })
            .where(
              and(
                eq(schema.user.id, user.id),
                eq(schema.user.email, user.email),
              ),
            );
        await background(
          sendNotice(
            env,
            { email: user.email, emailVerified: true },
            "password",
            language,
          ),
        );
      },
      async sendResetPassword({ user, token }, request) {
        // Read before awaiting, while the request is still active.
        const language = mailLanguage(request);
        if (!options.email) return;
        // Unverified addresses get a link too. Otherwise nobody could recover an
        // account that someone else registered with their address. Nobody has
        // been able to sign in to it, so the new password shuts them out.
        const credential = await drizzle(env.DB)
          .select({ id: schema.account.id })
          .from(schema.account)
          .where(
            and(
              eq(schema.account.userId, user.id),
              eq(schema.account.providerId, "credential"),
            ),
          )
          .get();
        if (credential)
          await sendMail(env, user.email, token, "reset", language);
      },
    },
    emailVerification: options.email
      ? {
          sendOnSignUp: true,
          sendOnSignIn: true,
          expiresIn: linkMinutes.verify * 60,
          sendVerificationEmail: ({ user, token }, request) =>
            sendMail(env, user.email, token, "verify", mailLanguage(request)),
        }
      : undefined,
    socialProviders: {
      ...(options.github && {
        github: {
          clientId: env.GITHUB_CLIENT_ID!,
          clientSecret: env.GITHUB_CLIENT_SECRET!,
        },
      }),
      ...(options.google && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
        },
      }),
    },
    account: {
      encryptOAuthTokens: true,
      accountLinking: { disableImplicitLinking: true },
    },
    advanced: {
      backgroundTasks: waitUntil ? { handler: waitUntil } : undefined,
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    rateLimit: {
      enabled: !options.local || options.email,
      storage: "database",
    },
    onAPIError: { throw: true, errorURL: env.BETTER_AUTH_URL + "/login" },
  });
}
