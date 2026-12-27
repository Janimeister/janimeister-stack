import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { hashPassword } from "better-auth/crypto";
import { Hono } from "hono";
import { newPassword, type LoginOptions } from "../shared/contracts";
import { recent } from "./access";
import { account } from "./db/schema";
import { cancelEmailChange } from "./email-change";
import type { AppEnv } from "./index";
import { setsLeakedPassword } from "./leaked-password";
import { mailLanguage } from "./mail";
import { sendNotice } from "./notices";

/**
 * Members have to confirm their address before they can sign in with a password.
 * Without that, one who then disconnects GitHub or Google would be locked out,
 * and the daily cleanup would delete the account.
 */
export function passwordAllowed(
  options: LoginOptions,
  user: { emailVerified: boolean },
) {
  return options.email ? user.emailVerified : options.local;
}

/** For members who signed up with GitHub or Google. See decision 0009. */
export const addPassword = new Hono<AppEnv>();

addPassword.post("/", async (c) => {
  const { user: me, sessionId, signedInAt } = c.get("identity");
  const options = c.get("options");
  if (!options.email && !options.local)
    return c.json({ error: "Not found" }, 404);
  if (!recent(signedInAt)) return c.json({ error: "Sign in again" }, 403);
  if (!passwordAllowed(options, me))
    return c.json({ error: "Confirm your email address" }, 403);
  const db = drizzle(c.env.DB);
  const credential = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, me.id), eq(account.providerId, "credential")))
    .get();
  // Changing it needs the current one.
  if (credential) return c.json({ error: "There is already a password" }, 409);
  const input = newPassword.safeParse(await c.req.json().catch(() => null));
  if (!input.success)
    return c.json({ error: "Use a password of 12 to 128 characters" }, 400);
  if (options.email && (await setsLeakedPassword(c.req.path, input.data)))
    return c.json(
      {
        error: "This password is known from data leaks.",
        code: "PASSWORD_LEAKED",
      },
      400,
    );
  const hash = await hashPassword(input.data.newPassword);
  const now = Date.now();
  // One statement, because the checks above take time. Meanwhile, the member may
  // have signed this session out or sent the form twice.
  const added = await db.run(sql`
    INSERT INTO account
      (id, user_id, account_id, provider_id, password, created_at, updated_at)
    SELECT ${crypto.randomUUID()}, user_id, user_id, 'credential', ${hash}, ${now}, ${now}
    FROM session WHERE id = ${sessionId}
    ON CONFLICT DO NOTHING`);
  if (!added.meta.changes)
    return c.json({ error: "The password was not added" }, 409);
  await cancelEmailChange(c.env.DB, me.id);
  c.executionCtx.waitUntil(
    sendNotice(c.env, me, "password-added", mailLanguage(c.req.raw)),
  );
  return c.body(null, 204);
});
