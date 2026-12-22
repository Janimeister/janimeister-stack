import type { Bindings } from "./auth";

// Use fixed destinations so an arbitrary callback can never receive a token.
export async function sendMail(
  env: Bindings,
  email: string,
  token: string,
  kind: "verify" | "reset",
) {
  const verify = kind === "verify";
  const link = new URL(
    verify ? "/api/auth/verify-email" : "/reset-password",
    env.BETTER_AUTH_URL,
  );
  link.searchParams.set("token", token);
  if (verify) link.searchParams.set("callbackURL", "/login?verified=1");
  const subject = verify ? "Verify your email address" : "Reset your password";
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject,
      text:
        subject +
        "\n\n" +
        link.href +
        "\n\nIf you did not request this, ignore this message.",
    }),
  }).catch(() => null);
  if (!result?.ok) throw new Error("Email delivery failed");
}
