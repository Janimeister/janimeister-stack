import { z } from "zod";

export const profile = z.strictObject({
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
  joined: string;
  sessions: {
    current: boolean;
    created: string;
    expires: string;
    agent: string | null;
  }[];
};
