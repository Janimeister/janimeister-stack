import { createAuthClient } from "better-auth/react";
import { queryOptions } from "@tanstack/react-query";
import type { Account, LoginOptions } from "../shared/contracts";

import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
export const auth = createAuthClient({
  plugins: [passkeyClient(), twoFactorClient()],
});

export const accountQuery = queryOptions({
  queryKey: ["account"],
  queryFn: async ({ signal }): Promise<Account | null> => {
    const response = await fetch("/api/me", { signal });
    if (response.status === 403) {
      location.replace("/challenge");
      return null;
    }
    if (response.status === 401) return null;
    if (!response.ok) throw new Error("Unable to load account.");
    return response.json();
  },
  retry: false,
  refetchInterval: 60_000,
});

export const providersQuery = queryOptions({
  queryKey: ["providers"],
  queryFn: async (): Promise<LoginOptions> => {
    const response = await fetch("/api/providers");
    if (!response.ok) throw new Error("Sign-in is unavailable.");
    return response.json();
  },
  retry: false,
});
