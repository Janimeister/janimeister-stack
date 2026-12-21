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
};

export type Account = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  avatar: Avatar;
  providers: string[];
  twoFactorEnabled: boolean;
  passkeys: { id: string; name: string | null }[];
  providerIds: Record<string, string>;
  joined: string;
  sessions: {
    current: boolean;
    created: string;
    expires: string;
    agent: string | null;
  }[];
};
