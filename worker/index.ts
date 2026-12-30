import { verifyChallenge } from "./turnstile";
import { addPassword, passwordAllowed } from "./add-password";
import { admin } from "./admin";
import { cleanup } from "./cleanup";
import { mailLanguage } from "./mail";
import { cancelEmailChange, emailChange } from "./email-change";
import { noticeFor, sendNotice } from "./notices";
import { exportTraining, training } from "./training";
import { active, administrator, flags, recent } from "./access";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { getAuthenticatorName } from "@better-auth/passkey";
import { and, desc, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  avatars,
  profile,
  type Account,
  type LoginOptions,
  type SignInPage,
} from "../shared/contracts";
import { createAuth, loginOptions, type Bindings } from "./auth";
import { account, session, user, passkey } from "./db/schema";

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    options: LoginOptions;
    identity: {
      user: Pick<
        typeof user.$inferSelect,
        "name" | "id" | "email" | "emailVerified" | "createdAt"
      >;
      sessionId: string;
      signedInAt: number;
      admin: boolean;
    };
  };
};
const app = new Hono<AppEnv>();

// Keep this policy the same as in public/_headers.
app.use("*", secureHeaders({ strictTransportSecurity: "max-age=15552000" }));
app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});

app.get("/api/health", (c) => c.json({ status: "ok" }));
app.use("/api/*", async (c, next) => {
  try {
    c.set(
      "options",
      loginOptions(c.env, new URL(c.req.url).origin, import.meta.env.DEV),
    );
  } catch {
    return c.json(
      { error: "Authentication is not configured for this origin." },
      503,
    );
  }
  if (
    !["GET", "HEAD"].includes(c.req.method) &&
    c.req.header("origin") !== c.env.BETTER_AUTH_URL
  )
    return c.json({ error: "Invalid origin" }, 403);
  await next();
});

app.get("/api/providers", async (c) =>
  c.json({
    ...c.get("options"),
    registrationClosed: !(await flags(c.env.DB)).registration,
  } satisfies SignInPage),
);

// Only expose the Better Auth operations used by this application.
const authPaths = new Set([
  "POST /api/auth/sign-in/social",
  "POST /api/auth/two-factor/verify-totp",
  "POST /api/auth/two-factor/verify-backup-code",
  "POST /api/auth/two-factor/enable",
  "POST /api/auth/two-factor/disable",
  "POST /api/auth/two-factor/generate-backup-codes",
  "GET /api/auth/passkey/generate-register-options",
  "POST /api/auth/passkey/verify-registration",
  "GET /api/auth/passkey/generate-authenticate-options",
  "POST /api/auth/passkey/verify-authentication",
  "POST /api/auth/passkey/delete-passkey",
  "GET /api/auth/callback/github",
  "GET /api/auth/callback/google",
  "GET /api/auth/get-session",
  "POST /api/auth/sign-out",
  "POST /api/auth/link-social",
  "POST /api/auth/unlink-account",
  "POST /api/auth/change-password",
  "POST /api/auth/revoke-other-sessions",
]);
app.all("/api/auth/*", async (c) => {
  const options = c.get("options");
  const path = c.req.method + " " + c.req.path;
  const emailFlow =
    options.email &&
    [
      "POST /api/auth/request-password-reset",
      "POST /api/auth/reset-password",
      "GET /api/auth/verify-email",
    ].includes(path);
  const credentials =
    (options.local || options.email) &&
    ["POST /api/auth/sign-up/email", "POST /api/auth/sign-in/email"].includes(
      path,
    );
  if (!emailFlow && !credentials && !authPaths.has(path)) return c.notFound();
  if (
    options.turnstile &&
    (credentials || path === "POST /api/auth/request-password-reset")
  ) {
    const action = credentials
      ? path.endsWith("sign-up/email")
        ? "signup"
        : "signin"
      : "recovery";
    if (
      !(await verifyChallenge(
        c.env,
        c.req.header("x-captcha-response"),
        action,
      ))
    )
      return c.json(
        { error: "Challenge failed", code: "CHALLENGE_FAILED" },
        403,
      );
  }
  // Stop before Better Auth looks up the address or sends a notice.
  // The user creation hook still guards OAuth and concurrent flag changes.
  if (
    path === "POST /api/auth/sign-up/email" &&
    !(await flags(c.env.DB)).registration
  )
    return c.json(
      { error: "Registration is closed", code: "REGISTRATION_CLOSED" },
      403,
    );
  let verifiedAt: Date | null | undefined;
  const sensitive = [
    "/api/auth/get-session",
    "/api/auth/revoke-other-sessions",
    "/api/auth/link-social",
    "/api/auth/unlink-account",
    "/api/auth/change-password",
    "/api/auth/passkey/generate-register-options",
    "/api/auth/passkey/verify-registration",
    "/api/auth/passkey/delete-passkey",
    "/api/auth/two-factor/enable",
    "/api/auth/two-factor/disable",
    "/api/auth/two-factor/generate-backup-codes",
  ].includes(c.req.path);
  const identity =
    sensitive || path === "POST /api/auth/two-factor/verify-totp"
      ? await createAuth(c.env, options).api.getSession({
          headers: c.req.raw.headers,
          // Better Auth renews the session and its cookie when it handles the request.
          query: { disableRefresh: true },
        })
      : null;
  if (sensitive) {
    if (identity?.user.twoFactorEnabled)
      verifiedAt = await verified(c.env.DB, identity.session.id);
    if (
      identity?.user.twoFactorEnabled &&
      (c.req.path.endsWith("/enable") || !verifiedAt)
    )
      return c.json({ error: "Verify your account first" }, 403);
    if (
      identity &&
      c.req.path.endsWith("/disable") &&
      administrator(c.env.ADMIN_USER_IDS, identity.user.id)
    )
      return c.json({ error: "Administrators must use MFA" }, 403);
    const manageSession = [
      "/api/auth/get-session",
      "/api/auth/revoke-other-sessions",
    ].includes(c.req.path);
    if (
      !manageSession &&
      (!identity || !recent(identity.session.createdAt.getTime()))
    )
      return c.json({ error: "Sign in again" }, 403);
  }
  const response = await createAuth(c.env, options, (task) =>
    c.executionCtx.waitUntil(task),
  ).handler(c.req.raw);
  if (path === "POST /api/auth/change-password" && response.ok && verifiedAt) {
    // Better Auth replaces the session, so carry over the completed second factor.
    const { token } = await response.clone().json<{ token: string }>();
    await drizzle(c.env.DB)
      .update(session)
      .set({ verifiedAt })
      .where(eq(session.token, token));
  }
  const notice =
    identity &&
    response.ok &&
    noticeFor(path, Boolean(identity.user.twoFactorEnabled));
  if (notice === "password")
    await cancelEmailChange(c.env.DB, identity!.user.id);
  if (notice)
    c.executionCtx.waitUntil(
      sendNotice(c.env, identity.user, notice, mailLanguage(c.req.raw)),
    );
  return response;
});

async function verified(db: D1Database, id: string) {
  const row = await drizzle(db)
    .select({ verified: session.verifiedAt })
    .from(session)
    .where(eq(session.id, id))
    .get();
  return row?.verified;
}
import { createMiddleware } from "hono/factory";
const requireIdentity = createMiddleware<AppEnv>(async (c, next) => {
  const auth = createAuth(c.env, c.get("options"));
  const { response: identity, headers } = await auth.api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  if (!identity || !(await active(c.env.DB, identity.user.id)))
    return c.json({ error: "Sign in required" }, 401);
  // Without this, a renewed session would still end when its first cookie does.
  // An ended session sends nothing, because a late answer that deletes the
  // cookie could undo a new sign-in.
  for (const cookie of headers.getSetCookie())
    c.header("Set-Cookie", cookie, { append: true });
  if (
    identity.user.twoFactorEnabled &&
    !(await verified(c.env.DB, identity.session.id))
  )
    return c.json({ error: "Second factor required" }, 403);
  c.set("identity", {
    admin: Boolean(
      identity.user.twoFactorEnabled &&
      administrator(c.env.ADMIN_USER_IDS, identity.user.id),
    ),
    user: identity.user,
    sessionId: identity.session.id,
    signedInAt: identity.session.createdAt.getTime(),
  });
  await next();
});

app.use("/api/me/*", requireIdentity);
app.use("/api/admin/*", requireIdentity);
app.route("/api/admin", admin);
app.route("/api/me/email", emailChange);
app.route("/api/me/password", addPassword);
app.route("/api/me/training", training);
app.on("GET", ["/api/me", "/api/me/export"], async (c) => {
  const { user: me, sessionId } = c.get("identity");
  const db = drizzle(c.env.DB);
  const details = await db
    .select({
      username: user.username,
      avatar: user.avatar,
      twoFactorEnabled: user.twoFactorEnabled,
    })
    .from(user)
    .where(eq(user.id, me.id))
    .get();
  if (!details) return c.json({ error: "Sign in required" }, 401);
  const providers = await db
    .select({
      id: account.id,
      provider: account.providerId,
      accountId: account.accountId,
      createdAt: account.createdAt,
    })
    .from(account)
    .where(eq(account.userId, me.id));
  const sessions = await drizzle(c.env.DB)
    .select({
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      agent: session.userAgent,
      ip: session.ipAddress,
    })
    .from(session)
    .where(and(eq(session.userId, me.id), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.createdAt));
  const passkeys = await db
    .select({
      id: passkey.id,
      name: passkey.name,
      aaguid: passkey.aaguid,
      createdAt: passkey.createdAt,
    })
    .from(passkey)
    .where(eq(passkey.userId, me.id));
  // Only the number leaves the Worker. If the codes cannot be read, for example
  // because the secret has changed, the member still gets everything else.
  const codes = details.twoFactorEnabled
    ? await createAuth(c.env, c.get("options"))
        .api.viewBackupCodes({ body: { userId: me.id } })
        .catch(() => null)
    : null;
  const answer = {
    admin: c.get("identity").admin,
    preview: (await flags(c.env.DB)).preview,
    twoFactorEnabled: details.twoFactorEnabled,
    recoveryCodes: codes?.backupCodes.length ?? null,
    passkeys: passkeys.map((key) => ({
      id: key.id,
      name: key.name,
      // Apple devices, among others, do not say which one made the passkey.
      provider: getAuthenticatorName(key.aaguid) ?? null,
      created: key.createdAt?.toISOString() ?? null,
    })),
    username: details.username,
    avatar: avatars.find((a) => a === details.avatar) ?? "mountains",
    providers: providers.map((p) => p.provider),
    providerIds: Object.fromEntries(providers.map((p) => [p.provider, p.id])),
    id: me.id,
    name: me.name,
    email: me.email,
    joined: me.createdAt.toISOString(),
    sessions: sessions.map((s) => ({
      id: s.id,
      current: s.id === sessionId,
      created: s.createdAt.toISOString(),
      expires: s.expiresAt.toISOString(),
      agent: s.agent,
    })),
  } satisfies Omit<Account, "canAddPassword">;
  if (c.req.path === "/api/me")
    return c.json({
      ...answer,
      canAddPassword:
        !providers.some((p) => p.provider === "credential") &&
        passwordAllowed(c.get("options"), me),
    } satisfies Account);
  // The export also has what is stored about the member but not shown on a page.
  c.header("Content-Disposition", 'attachment; filename="account.json"');
  return c.json({
    ...answer,
    signInMethods: providers.map((p) => ({
      provider: p.provider,
      accountId: p.accountId,
      created: p.createdAt.toISOString(),
    })),
    sessions: answer.sessions.map((s, i) => ({ ...s, ip: sessions[i].ip })),
    training: await exportTraining(c.env.DB, me.id),
  });
});

app.delete("/api/me/sessions/:id", async (c) => {
  const { user: me, sessionId } = c.get("identity");
  const id = c.req.param("id");
  // Signing out also has to clear the cookie, so the current session uses sign-out.
  if (id === sessionId)
    return c.json({ error: "Use sign out for this session" }, 400);
  const removed = await drizzle(c.env.DB)
    .delete(session)
    .where(and(eq(session.id, id), eq(session.userId, me.id)))
    .returning({ id: session.id });
  // The answer is the same whether or not the session belongs to someone else.
  if (!removed.length) return c.json({ error: "Not found" }, 404);
  return c.body(null, 204);
});

app.patch("/api/me", async (c) => {
  const input = profile.safeParse(await c.req.json().catch(() => null));
  if (!input.success)
    return c.json({ error: "Enter a name between 1 and 64 characters." }, 400);
  const { user: me } = c.get("identity");
  try {
    await drizzle(c.env.DB)
      .update(user)
      .set({ ...input.data, updatedAt: new Date() })
      .where(eq(user.id, me.id));
  } catch (error) {
    if (
      error instanceof Error &&
      String(error.cause).includes("UNIQUE constraint failed: user.username")
    )
      return c.json({ error: "Username already in use" }, 409);
    throw error;
  }
  return c.json(input.data);
});

app.delete("/api/me", async (c) => {
  const identity = c.get("identity");
  if (!recent(identity.signedInAt))
    return c.json({ error: "Sign in again" }, 403);
  const input = await c.req.json<{ confirm?: string }>().catch(() => null);
  if (input?.confirm !== identity.user.email)
    return c.json({ error: "Confirm your email" }, 400);
  const response = await createAuth(c.env, c.get("options")).api.deleteUser({
    body: {},
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (response.ok)
    c.executionCtx.waitUntil(
      sendNotice(c.env, identity.user, "deleted", mailLanguage(c.req.raw)),
    );
  return response;
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((_error, c) => {
  const requestId = crypto.randomUUID();
  console.error({ event: "worker.request_failed", requestId });
  c.header("X-Request-Id", requestId);
  return c.json({ error: "Request failed" }, 500);
});

export default Object.assign(app, {
  scheduled: (_event: ScheduledController, env: Bindings) =>
    cleanup(env, new Date()),
});
