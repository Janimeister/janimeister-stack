import { createAuthClient } from "better-auth/react";
import { queryOptions } from "@tanstack/react-query";
import type { Account, LoginOptions } from "../shared/contracts";
import { locale, t } from "./i18n";
import { rememberPage } from "./return";

import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
export const auth = createAuthClient({
  plugins: [passkeyClient(), twoFactorClient()],
  // The Worker uses this to choose the language of emails.
  fetchOptions: { headers: { "x-language": locale } },
});

/** A refused request, with the reason that the Worker gave. */
export class RequestError extends Error {
  readonly status: number;
  /** The Worker wants a new sign-in before it does this. */
  readonly signIn: boolean;
  /** Ten wrong codes stop the second factor, even for the right code. */
  readonly locked: boolean;
  /** The new password is known from data leaks. */
  readonly leaked: boolean;
  constructor(answer: { status: number; error?: unknown; code?: string }) {
    super();
    this.status = answer.status;
    this.signIn = answer.status === 401 || answer.error === "Sign in again";
    this.locked = answer.code === "ACCOUNT_TEMPORARILY_LOCKED";
    this.leaked = answer.code === "PASSWORD_LEAKED";
  }
}

export async function refused(response: Response) {
  const body = await response
    .json<{ error?: unknown } | null>()
    .catch(() => null);
  return new RequestError({ status: response.status, error: body?.error });
}

/** Uses `refusal` only if the Worker looked at the input and refused it. */
export function failureText(error: unknown, refusal: string) {
  if (!(error instanceof RequestError) || error.status >= 500)
    return t("Request failed. Please try again later.");
  if (error.locked)
    return t("Too many wrong codes. Wait 15 minutes, then try again.");
  if (error.leaked)
    return t(
      "This password is known from data leaks. Choose one you don't use anywhere else.",
    );
  return error.status === 429
    ? t("Too many attempts. Wait a minute, then try again.")
    : refusal;
}

export const accountQuery = queryOptions({
  queryKey: ["account"],
  queryFn: async ({ signal }): Promise<Account | null> => {
    const response = await fetch("/api/me", { signal });
    if (response.status === 401 || response.status === 403)
      rememberPage(location.pathname);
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
