import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

const verified = "Email verified. You can now sign in.";
const invalid =
  "This verification link is invalid or has expired. Sign in with your password to get a new one.";
const failed = "Sign-in failed. Try again with the original provider.";
const suspended =
  "This account is suspended. Contact the administrator of this site.";
const closed = "No account here uses this sign-in, and registration is closed.";

// tests/production.test.mjs checks that the Worker redirects to these addresses.
for (const [query, message] of [
  ["verified=1", verified],
  ["verified=1&error=TOKEN_EXPIRED", invalid],
  ["error=oauth", failed],
  ["error=oauth&error=ACCOUNT_SUSPENDED", suspended],
  ["error=oauth&error=REGISTRATION_CLOSED", closed],
])
  test(`sign-in explains ?${query}`, async ({ page }) => {
    await page.goto("/login?" + query);
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    for (const other of [verified, invalid, failed, suspended, closed])
      if (other !== message)
        await expect(page.getByText(other, { exact: true })).toHaveCount(0);
  });

// The Worker's answer is simulated, because only an administrator can suspend.
const suspension = {
  status: 403,
  json: { code: "ACCOUNT_SUSPENDED", message: "Account suspended" },
};

test("password sign-in explains a suspension", async ({ page }) => {
  await page.route("**/api/auth/sign-in/email", (route) =>
    route.fulfill(suspension),
  );
  await page.goto("/login");
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(suspended);
});

test("passkey sign-in replaces the verification notice on suspension", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium can simulate passkeys.");
  const origin = "http://localhost:5173";
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  const session = await page.context().newCDPSession(page);
  await session.send("WebAuthn.enable");
  await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { name: "Member", email, password },
  });
  await page.goto("/settings/security");
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(
    page.getByRole("button", { name: "Remove passkey" }),
  ).toBeVisible();
  await page.context().clearCookies();
  await page.route("**/api/auth/passkey/verify-authentication", (route) =>
    route.fulfill(suspension),
  );
  const alert = page.getByRole("alert");
  await page.goto("/login?verified=1");
  await expect(page.getByText(verified)).toBeVisible();
  await expect(alert).toHaveCount(0);
  const passkey = page.getByRole("button", { name: "Sign in with a passkey" });
  await passkey.click();
  await expect(alert).toHaveText(suspended);
  await expect(page.getByText(verified)).toHaveCount(0);
  await expect(passkey).toBeEnabled();
});

test("a rejected password replaces the verification notice", async ({
  page,
}) => {
  await page.goto("/login?verified=1");
  await expect(page.getByText(verified)).toBeVisible();
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Check your email and password and try again.",
  );
  await expect(page.getByText(verified)).toHaveCount(0);
});
