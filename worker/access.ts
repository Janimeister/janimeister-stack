import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { flag, user } from "./db/schema";

export function administrator(ids: string | undefined, id: string) {
  return !!id && !!ids?.split(",").some((entry) => entry.trim() === id);
}

export async function flags(binding: D1Database) {
  const values = await drizzle(binding).select().from(flag);
  const map = new Map(values.map((v) => [v.key, v.enabled]));
  return {
    registration: map.get("registration") ?? true,
    preview: map.get("preview") ?? false,
    ai: map.get("ai") ?? false,
  };
}

export async function active(binding: D1Database, id: string) {
  const member = await drizzle(binding)
    .select({ suspended: user.suspended })
    .from(user)
    .where(eq(user.id, id))
    .get();
  return member?.suspended === false;
}

/** Sensitive changes need a sign-in or second factor from the last five minutes. */
export function recent(time: number, now = Date.now()) {
  return now - time < 300_000;
}
