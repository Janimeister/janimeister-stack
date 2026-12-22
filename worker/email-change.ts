import { and, eq, gt, like, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { verifyPassword } from "better-auth/crypto";
import { Hono, type Context } from "hono";
import {
  emailChangeConfirm,
  emailChangeRequest,
  type EmailChangeResult,
} from "../shared/contracts";
import { recent } from "./access";
import { account, session, twoFactor, user, verification } from "./db/schema";
import type { AppEnv } from "./index";
import { mailLanguage, sendMail } from "./mail";
import { sendNotice } from "./notices";

const hour = 3_600_000;
const settled = 7 * 24 * hour;

type Pending = { step: "old" | "new"; from: string; to: string; hash: string };

/**
 * The old mailbox can be skipped only after a fresh second factor that has been
 * on for a week. The old address was told when it was turned on, so an intruder
 * cannot enroll an authenticator and use it here right away.
 */
export function skipsOldAddress(
  factor: { verifiedAt?: Date | null; enabledAt?: Date | null },
  now: number,
) {
  return Boolean(
    factor.verifiedAt &&
    recent(factor.verifiedAt.getTime(), now) &&
    factor.enabledAt &&
    now - factor.enabledAt.getTime() >= settled,
  );
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function digest(token: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return hex(new Uint8Array(bytes));
}

const field = (name: keyof Pending) =>
  sql`json_extract(${verification.value}, ${"$." + name})`;

const pendingId = (userId: string) => "email-change:" + userId;

/** A new password also stops a change that someone else may have started. */
export async function cancelEmailChange(db: D1Database, userId: string) {
  await drizzle(db)
    .delete(verification)
    .where(eq(verification.id, pendingId(userId)));
}

/** Counts per user, because Better Auth's limits do not cover our own routes. */
async function allowed(env: AppEnv["Bindings"], userId: string) {
  const now = new Date();
  const fresh = { value: "1", expiresAt: new Date(now.getTime() + hour) };
  const over = sql`${verification.expiresAt} <= ${now.getTime()}`;
  const row = await drizzle(env.DB)
    .insert(verification)
    .values({
      id: "email-attempts:" + userId,
      identifier: "email-attempts:" + userId,
      ...fresh,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: verification.id,
      set: {
        value: sql`CASE WHEN ${over} THEN '1' ELSE CAST(${verification.value} AS INTEGER) + 1 END`,
        expiresAt: sql`CASE WHEN ${over} THEN ${fresh.expiresAt.getTime()} ELSE ${verification.expiresAt} END`,
        updatedAt: now,
      },
    })
    .returning({ count: verification.value })
    .get();
  return Number(row.count) <= 5;
}

/** Stores the step and sends its link. A user has one pending change at a time. */
async function begin(
  c: Context<AppEnv>,
  userId: string,
  change: Pick<Pending, "step" | "from" | "to">,
) {
  const db = drizzle(c.env.DB);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = new Date();
  const row = {
    value: JSON.stringify({
      ...change,
      hash: await digest(token),
    } satisfies Pending),
    expiresAt: new Date(now.getTime() + hour),
    createdAt: now,
    updatedAt: now,
  };
  const id = pendingId(userId);
  await db
    .insert(verification)
    .values({ id, identifier: id, ...row })
    .onConflictDoUpdate({ target: verification.id, set: row });
  const language = mailLanguage(c.req.raw);
  const send = async () => {
    try {
      if (change.step === "new") {
        // Say nothing about addresses that already have an account.
        const taken = await db
          .select({ id: user.id })
          .from(user)
          .where(eq(user.email, change.to))
          .get();
        if (taken) return;
      }
      const to = change.step === "old" ? change.from : change.to;
      const kind = change.step === "old" ? "leave" : "join";
      await sendMail(c.env, to, token, kind, language);
    } catch {
      console.error({ event: "mail.change_failed" });
    }
  };
  // In the background, so the response time does not reveal used addresses.
  c.executionCtx.waitUntil(send());
}

export const emailChange = new Hono<AppEnv>();

emailChange.use("*", async (c, next) => {
  if (!c.get("options").email) return c.json({ error: "Not found" }, 404);
  await next();
});

emailChange.post("/", async (c) => {
  const { user: me, sessionId, signedInAt } = c.get("identity");
  if (!recent(signedInAt)) return c.json({ error: "Sign in again" }, 403);
  const input = emailChangeRequest.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!input.success || input.data.email === me.email)
    return c.json({ error: "Enter a new email address" }, 400);
  if (!(await allowed(c.env, me.id)))
    return c.json({ error: "Too many attempts" }, 429);
  const db = drizzle(c.env.DB);
  const credential = await db
    .select({ hash: account.password })
    .from(account)
    .where(and(eq(account.userId, me.id), eq(account.providerId, "credential")))
    .get();
  if (
    credential?.hash &&
    !(await verifyPassword({
      hash: credential.hash,
      password: input.data.password ?? "",
    }))
  )
    return c.json({ error: "Check your password" }, 403);
  const factor = await db
    .select({
      verifiedAt: session.verifiedAt,
      enabledAt: twoFactor.enabledAt,
    })
    .from(session)
    .innerJoin(twoFactor, eq(twoFactor.userId, session.userId))
    .where(eq(session.id, sessionId))
    .get();
  const step = factor && skipsOldAddress(factor, Date.now()) ? "new" : "old";
  await begin(c, me.id, { step, from: me.email, to: input.data.email });
  if (step === "new")
    c.executionCtx.waitUntil(
      sendNotice(c.env, me, "email-requested", mailLanguage(c.req.raw)),
    );
  return c.json({ next: step } satisfies EmailChangeResult, 202);
});

emailChange.post("/confirm", async (c) => {
  const { user: me, sessionId } = c.get("identity");
  const invalid = () => c.json({ error: "Invalid or expired link" }, 400);
  const input = emailChangeConfirm.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!input.success) return invalid();
  const db = drizzle(c.env.DB);
  // Checked and removed in one statement, so a link works only once.
  const row = await db
    .delete(verification)
    .where(
      and(
        eq(verification.id, pendingId(me.id)),
        gt(verification.expiresAt, new Date()),
        eq(field("hash"), await digest(input.data.token)),
        eq(field("from"), me.email),
      ),
    )
    .returning({ value: verification.value })
    .get();
  if (!row) return invalid();
  const change = JSON.parse(row.value) as Pending;
  if (change.step === "old") {
    await begin(c, me.id, { step: "new", from: change.from, to: change.to });
    return c.json({ next: "new" } satisfies EmailChangeResult, 202);
  }
  try {
    await db.batch([
      db
        .update(user)
        .set({ email: change.to, emailVerified: true, updatedAt: new Date() })
        .where(eq(user.id, me.id)),
      // Reset links sent to the old address must not outlive the change.
      db
        .delete(verification)
        .where(
          and(
            eq(verification.value, me.id),
            like(verification.identifier, "reset-password:%"),
          ),
        ),
      db
        .delete(session)
        .where(and(eq(session.userId, me.id), ne(session.id, sessionId))),
    ]);
  } catch (error) {
    // Someone registered the address after the link was sent.
    if (
      error instanceof Error &&
      String(error.cause ?? error).includes(
        "UNIQUE constraint failed: user.email",
      )
    )
      return invalid();
    throw error;
  }
  c.executionCtx.waitUntil(
    sendNotice(c.env, me, "email-changed", mailLanguage(c.req.raw)),
  );
  return c.json({ next: null } satisfies EmailChangeResult);
});
