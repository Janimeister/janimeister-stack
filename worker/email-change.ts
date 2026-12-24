import { and, eq, exists, gt, like, ne, sql } from "drizzle-orm";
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
import { linkMinutes, mailLanguage, sendMail } from "./mail";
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

export const pendingId = (userId: string) => "email-change:" + userId;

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

async function newLink(kind: "leave" | "join") {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + linkMinutes[kind] * 60_000);
  return { token, hash: await digest(token), now, expiresAt };
}

/** Sends the link in the background, so the response time does not reveal used addresses. */
function deliverLink(
  c: Context<AppEnv>,
  to: string,
  step: Pending["step"],
  token: string,
) {
  const language = mailLanguage(c.req.raw);
  const send = async () => {
    try {
      if (step === "new") {
        // Say nothing about addresses that already have an account.
        const taken = await drizzle(c.env.DB)
          .select({ id: user.id })
          .from(user)
          .where(eq(user.email, to))
          .get();
        if (taken) return;
      }
      const kind = step === "old" ? "leave" : "join";
      await sendMail(c.env, to, token, kind, language);
    } catch {
      console.error({ event: "mail.change_failed" });
    }
  };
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
  const { token, hash, now, expiresAt } = await newLink(
    step === "old" ? "leave" : "join",
  );
  const to = input.data.email;
  const pending: Pending = { step, from: me.email, to, hash };
  const id = pendingId(me.id);
  const row = {
    value: JSON.stringify(pending),
    expiresAt,
    createdAt: now,
    updatedAt: now,
  };
  // A user has one pending change, so a new request replaces the earlier one.
  // Signing a user out also cancels their change, so check the session again.
  const saved = await db
    .insert(verification)
    .select(
      db
        .select({
          id: sql<string>`${id}`.as("id"),
          identifier: sql<string>`${id}`.as("identifier"),
          value: sql<string>`${row.value}`.as("value"),
          expiresAt: sql<Date>`${expiresAt.getTime()}`.as("expires_at"),
          createdAt: sql<Date>`${now.getTime()}`.as("created_at"),
          updatedAt: sql<Date>`${now.getTime()}`.as("updated_at"),
        })
        .from(session)
        .where(eq(session.id, sessionId)),
    )
    .onConflictDoUpdate({ target: verification.id, set: row })
    .returning({ id: verification.id });
  if (!saved.length) return c.json({ error: "Sign in again" }, 403);
  deliverLink(c, step === "old" ? me.email : to, step, token);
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
  const hash = await digest(input.data.token);
  // Every write below checks this again, so a cancelled or replaced change
  // cannot continue, even when that happens while this request is running.
  const matches = (step: Pending["step"]) =>
    and(
      eq(verification.id, pendingId(me.id)),
      gt(verification.expiresAt, new Date()),
      eq(field("hash"), hash),
      eq(field("step"), step),
      eq(
        field("from"),
        db.select({ email: user.email }).from(user).where(eq(user.id, me.id)),
      ),
    );

  const link = await newLink("join");
  const advanced = await db
    .update(verification)
    .set({
      value: sql`json_set(${verification.value}, '$.step', 'new', '$.hash', ${link.hash})`,
      expiresAt: link.expiresAt,
      updatedAt: link.now,
    })
    .where(matches("old"))
    .returning({ to: sql<string>`json_extract(${verification.value}, '$.to')` })
    .get();
  if (advanced) {
    deliverLink(c, advanced.to, "new", link.token);
    return c.json({ next: "new" } satisfies EmailChangeResult, 202);
  }

  const pending = db
    .select({ to: sql<string>`json_extract(${verification.value}, '$.to')` })
    .from(verification)
    .where(matches("new"));
  try {
    // A batch is one transaction. The address changes after the other writes,
    // because the check above compares it.
    const [, , changed] = await db.batch([
      // Reset links sent to the old address must not outlive the change.
      db
        .delete(verification)
        .where(
          and(
            eq(verification.value, me.id),
            like(verification.identifier, "reset-password:%"),
            exists(pending),
          ),
        ),
      db
        .delete(session)
        .where(
          and(
            eq(session.userId, me.id),
            ne(session.id, sessionId),
            exists(pending),
          ),
        ),
      db
        .update(user)
        .set({
          email: sql`(${pending})`,
          emailVerified: true,
          updatedAt: new Date(),
        })
        .where(and(eq(user.id, me.id), exists(pending)))
        .returning({ id: user.id }),
      db
        .delete(verification)
        .where(
          and(
            eq(verification.id, pendingId(me.id)),
            eq(field("hash"), hash),
            eq(field("step"), "new"),
          ),
        ),
    ]);
    if (!changed.length) return invalid();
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
