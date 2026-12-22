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

export type LoginOptions = {
  github: boolean;
  google: boolean;
  local: boolean;
  email: boolean;
  turnstile?: string;
};

export type Account = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  avatar: Avatar;
  providers: string[];
  admin: boolean;
  preview: boolean;
  twoFactorEnabled: boolean;
  passkeys: { id: string; name: string | null }[];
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
  flags: { registration: boolean; preview: boolean };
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
};
export type AdminMembers = {
  total: number;
  users: {
    id: string;
    name: string;
    email: string;
    suspended: boolean;
    admin: boolean;
  }[];
};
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
    type: z.literal("flag"),
    key: z.enum(["registration", "preview"]),
    enabled: z.boolean(),
  }),
]);
