import { and, eq, gt, lte, ne, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Bindings } from "./auth";
import { twoFactor, user, verification } from "./db/schema";
import { sendNotice } from "./notices";

/**
 * Emails the owner if wrong codes have just locked their second factor. Never
 * throws, because the wrong code has its own answer. That includes `find`,
 * which looks up the user who was signing in.
 */
export async function reportLock(
  env: Bindings,
  find: () => Promise<string | undefined>,
) {
  try {
    const userId = await find();
    const owner = userId && (await claim(env.DB, userId));
    // Someone else may have entered the codes, in a language of their own.
    if (owner) await sendNotice(env, owner, "locked", "both");
  } catch {
    console.error({ event: "mail.notice_failed" });
  }
}

/**
 * The owner, if there is a lock that has not been reported.
 * Answers once per lock, even when several wrong codes arrive together, because
 * only one of them can insert or renew the row that marks the lock as reported.
 */
async function claim(binding: D1Database, userId: string) {
  const db = drizzle(binding);
  const now = new Date();
  const id = "lock-notice:" + userId;
  const claimed = await db
    .insert(verification)
    .select(
      db
        .select({
          id: sql<string>`${id}`.as("id"),
          identifier: sql<string>`${id}`.as("identifier"),
          // Setting up a new authenticator makes a new row, so its lock is new too.
          value: twoFactor.id,
          expiresAt: sql<Date>`${twoFactor.lockedUntil}`.as("expires_at"),
          createdAt: sql<Date>`${now.getTime()}`.as("created_at"),
          updatedAt: sql<Date>`${now.getTime()}`.as("updated_at"),
        })
        .from(twoFactor)
        .where(
          and(eq(twoFactor.userId, userId), gt(twoFactor.lockedUntil, now)),
        ),
    )
    .onConflictDoUpdate({
      target: verification.id,
      set: {
        value: sql`excluded.value`,
        expiresAt: sql`excluded.expires_at`,
        updatedAt: now,
      },
      setWhere: or(
        lte(verification.expiresAt, now),
        ne(verification.value, sql`excluded.value`),
      ),
    })
    .returning({ id: verification.id });
  if (!claimed.length) return;
  return db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, userId))
    .get();
}
