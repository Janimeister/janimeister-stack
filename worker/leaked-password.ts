const newPassword: Record<string, string | undefined> = {
  "/sign-up/email": "password",
  "/reset-password": "newPassword",
  "/change-password": "newPassword",
  "/api/me/password": "newPassword",
};

/**
 * Whether the request sets a password that is known from data leaks. The service
 * gets five characters of its hash. A password that cannot be checked is allowed,
 * so an outage does not stop registration and recovery.
 */
export async function setsLeakedPassword(path: string, body: unknown) {
  const field = newPassword[path];
  const password =
    field && (body as Record<string, unknown> | undefined)?.[field];
  if (typeof password !== "string") return false;
  const digest = await crypto.subtle.digest(
    "SHA-1",
    new TextEncoder().encode(password),
  );
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  try {
    const response = await fetch(
      "https://api.pwnedpasswords.com/range/" + hash.slice(0, 5),
      {
        // Adds lines with a count of zero, so the size says less about the prefix.
        headers: { "Add-Padding": "true" },
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!response.ok) throw new Error();
    const rest = hash.slice(5) + ":";
    return (await response.text())
      .split("\r\n")
      .some((line) => line.startsWith(rest) && line !== rest + "0");
  } catch {
    console.error({ event: "password.check_failed" });
    return false;
  }
}
