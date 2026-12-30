import { z } from "zod";

export const avatars = ["mountains", "forest", "moon", "sun"] as const;
export type Avatar = (typeof avatars)[number];
export const profile = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,30}$/)
    .nullable()
    .optional(),
  avatar: z.enum(avatars).optional(),
  name: z.string().trim().min(1).max(64),
});

export const emailChangeRequest = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  // Required by the server for accounts that have a password.
  password: z.string().max(128).optional(),
});
export const emailChangeConfirm = z.strictObject({
  token: z.string().regex(/^[0-9a-f]{64}$/),
});
/** The same limits as in worker/auth.ts. */
export const newPassword = z.strictObject({
  newPassword: z.string().min(12).max(128),
});
/** The mailbox that has to confirm next, or null when the change is done. */
export type EmailChangeResult = { next: "old" | "new" | null };

export type LoginOptions = {
  github: boolean;
  google: boolean;
  local: boolean;
  email: boolean;
  turnstile?: string;
};
export type SignInPage = LoginOptions & { registrationClosed: boolean };

export type Account = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  avatar: Avatar;
  providers: string[];
  // Whether a member without a password may add one.
  canAddPassword: boolean;
  admin: boolean;
  preview: boolean;
  twoFactorEnabled: boolean;
  // How many are unused. Null without two-factor authentication, or if unknown.
  recoveryCodes: number | null;
  passkeys: {
    id: string;
    name: string | null;
    provider: string | null;
    created: string | null;
  }[];
  providerIds: Record<string, string>;
  joined: string;
  sessions: {
    id: string;
    current: boolean;
    created: string;
    expires: string;
    agent: string | null;
  }[];
};

export type AdminData = {
  stats: { members: number; activeSessions: number; suspended: number };
  flags: { registration: boolean; preview: boolean; ai: boolean };
  // Whether the Worker has the API key that the AI coach needs.
  aiReady: boolean;
};
export type AdminActivity = {
  events: {
    id: number;
    actor: string;
    action: string;
    target: string;
    createdAt: string;
    // Null when the account no longer exists or the target is a setting.
    actorName: string | null;
    targetName: string | null;
  }[];
  // The oldest record here, or null when there are no older ones.
  before: number | null;
};
export type AdminMembers = {
  total: number;
  users: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    username: string | null;
    suspended: boolean;
    admin: boolean;
    // Whether an administrator may turn off this member's second factor.
    mfaReset: boolean;
  }[];
};
export const activityPage = z.strictObject({
  before: z.coerce.number().int().positive().optional(),
});
export const memberSearch = z.strictObject({
  search: z.string().trim().max(254),
  page: z.int().min(0).max(1e6),
});
export const adminChange = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("status"),
    id: z.string().min(1).max(128),
    suspended: z.boolean(),
  }),
  z.strictObject({
    type: z.literal("mfa-reset"),
    id: z.string().min(1).max(128),
  }),
  z.strictObject({
    type: z.literal("flag"),
    key: z.enum(["registration", "preview", "ai"]),
    enabled: z.boolean(),
  }),
]);
