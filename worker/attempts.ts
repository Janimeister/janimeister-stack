import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { twoFactor } from "./db/schema";

/** Better Auth applies these to password sign-ins, and countAttempt to the others. */
export const lockout = { maxFailedAttempts: 10, durationSeconds: 900 };

/**
 * Counts a second-factor code for a user who already has a session, as after a
 * provider or passkey sign-in. Better Auth counts only password sign-ins.
 *
 * This runs before the code is checked, and the last allowed one sets the lock
 * at once. Otherwise codes sent together could all be checked before any of
 * them counted. clearAttempts removes both if the code is right. Answers false
 * during a lock.
 */
export async function countAttempt(binding: D1Database, userId: string) {
  const db = drizzle(binding);
  const now = new Date();
  // Better Auth clears an old lock on the next password sign-in. Do the same.
  const next = sql`CASE WHEN ${twoFactor.lockedUntil} IS NULL THEN COALESCE(${twoFactor.failedVerificationCount}, 0) + 1 ELSE 1 END`;
  const until = now.getTime() + lockout.durationSeconds * 1000;
  const counted = await db
    .update(twoFactor)
    .set({
      failedVerificationCount: next,
      lockedUntil: sql`CASE WHEN ${next} >= ${lockout.maxFailedAttempts} THEN ${until} END`,
    })
    .where(
      and(
        eq(twoFactor.userId, userId),
        or(isNull(twoFactor.lockedUntil), lte(twoFactor.lockedUntil, now)),
      ),
    )
    .returning({ id: twoFactor.id });
  if (counted.length) return true;
  // Without a second factor there is nothing to lock. Better Auth answers that.
  const locked = await db
    .select({ id: twoFactor.id })
    .from(twoFactor)
    .where(and(eq(twoFactor.userId, userId), gt(twoFactor.lockedUntil, now)))
    .get();
  return !locked;
}

export async function clearAttempts(binding: D1Database, userId: string) {
  await drizzle(binding)
    .update(twoFactor)
    .set({ failedVerificationCount: 0, lockedUntil: null })
    .where(eq(twoFactor.userId, userId));
}
