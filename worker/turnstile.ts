import type { Bindings } from "./auth";

export async function verifyChallenge(
  env: Bindings,
  token: string | undefined,
  action: string,
) {
  if (!token || token.length > 2048 || !env.TURNSTILE_SECRET_KEY) return false;
  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET_KEY,
          response: token,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) return false;
    const result = (await response.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
    };
    return (
      result.success === true &&
      result.hostname === new URL(env.BETTER_AUTH_URL).hostname &&
      result.action === action
    );
  } catch {
    return false;
  }
}
