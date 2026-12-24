import { drizzle } from "drizzle-orm/d1";
import { lt } from "drizzle-orm";
import type { Bindings } from "./auth";
import { clearProviderData } from "./provider-data";
import { audit, rateLimit, session, verification } from "./db/schema";

const day = 86_400_000;

// Returns null unless the value is a positive whole number of days.
export function retentionDays(value: string | undefined) {
  return value && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : null;
}

export async function cleanup(
  env: Pick<Bindings, "DB" | "AUDIT_RETENTION_DAYS">,
  now: Date,
) {
  const db = drizzle(env.DB);
  const days = retentionDays(env.AUDIT_RETENTION_DAYS);
  if (env.AUDIT_RETENTION_DAYS && days === null)
    console.error({ event: "cleanup.invalid_retention" });
  // Better Auth accepts a session until its expiry time has passed.
  const results = await Promise.allSettled([
    db.delete(session).where(lt(session.expiresAt, now)),
    db.delete(verification).where(lt(verification.expiresAt, now)),
    // Better Auth deletes these only when an address repeats the same request.
    // Every limit is much shorter than a day.
    db.delete(rateLimit).where(lt(rateLimit.lastRequest, now.getTime() - day)),
    ...clearProviderData(db),
    ...(days === null
      ? []
      : [
          db
            .delete(audit)
            .where(lt(audit.createdAt, new Date(now.getTime() - days * day))),
        ]),
  ]);
  // Mark the run as failed without passing on the query or its parameters.
  if (results.some((result) => result.status === "rejected")) {
    console.error({ event: "cleanup.failed" });
    throw new Error("Cleanup failed");
  }
}
