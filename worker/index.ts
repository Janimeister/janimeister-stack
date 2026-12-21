import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { and, desc, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { profile, type Account, type LoginOptions } from "../shared/contracts";
import { createAuth, loginOptions, type Bindings } from "./auth";
import { session, user } from "./db/schema";

const app = new Hono<{
  Bindings: Bindings;
  Variables: {
    options: LoginOptions;
    identity: {
      user: Pick<
        typeof user.$inferSelect,
        "name" | "id" | "email" | "createdAt"
      >;
      sessionId: string;
    };
  };
}>();

app.use("*", secureHeaders());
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

app.get("/api/providers", (c) => c.json(c.get("options")));

// Only expose the Better Auth operations used by this application.
const authPaths = new Set([
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/github",
  "GET /api/auth/callback/google",
  "GET /api/auth/get-session",
  "POST /api/auth/sign-out",
  "POST /api/auth/revoke-other-sessions",
]);
app.all("/api/auth/*", (c) => {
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
  return createAuth(c.env, options, (task) =>
    c.executionCtx.waitUntil(task),
  ).handler(c.req.raw);
});

app.use("/api/me", async (c, next) => {
  const auth = createAuth(c.env, c.get("options"));
  const identity = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!identity) return c.json({ error: "Sign in required" }, 401);
  c.set("identity", { user: identity.user, sessionId: identity.session.id });
  await next();
});

app.get("/api/me", async (c) => {
  const { user: me, sessionId } = c.get("identity");
  const sessions = await drizzle(c.env.DB)
    .select({
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      agent: session.userAgent,
    })
    .from(session)
    .where(and(eq(session.userId, me.id), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.createdAt));
  return c.json({
    id: me.id,
    name: me.name,
    email: me.email,
    joined: me.createdAt.toISOString(),
    sessions: sessions.map((s) => ({
      current: s.id === sessionId,
      created: s.createdAt.toISOString(),
      expires: s.expiresAt.toISOString(),
      agent: s.agent,
    })),
  } satisfies Account);
});

app.patch("/api/me", async (c) => {
  const input = profile.safeParse(await c.req.json().catch(() => null));
  if (!input.success)
    return c.json({ error: "Enter a name between 1 and 64 characters." }, 400);
  const { user: me } = c.get("identity");
  await drizzle(c.env.DB)
    .update(user)
    .set({ name: input.data.name, updatedAt: new Date() })
    .where(eq(user.id, me.id));
  return c.json(input.data);
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((_error, c) => c.json({ error: "Request failed" }, 500));
export default app;
