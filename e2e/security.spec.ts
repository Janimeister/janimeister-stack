import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { TOTP } from "otpauth";

test("enroll an authenticator and passkey, then verify both login paths", async ({
  page,
}) => {
  const origin = "http://localhost:5173";
  const password = randomUUID();
  const email = randomUUID() + "@example.test";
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
  const created = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { name: "Member", email, password },
  });
  expect(created.status()).toBe(200);
  await page.goto("/settings/security");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Add passkey").click();
  await expect(button("Remove passkey")).toBeVisible();
  await page.getByLabel("Current password").fill(password);
  await button("Set up authenticator").click();
  const secret = await page.getByTestId("setup-key").innerText();
  const otp = new TOTP({ secret });
  const recovery = await page
    .getByTestId("codes")
    .locator("li")
    .first()
    .innerText();
  await page.getByLabel("Authenticator code").fill(otp.generate());
  await button("Confirm enrollment").click();
  await expect(button("Disable authenticator")).toBeVisible();
  await button("Sign out").click();
  await button("Sign in with a passkey").click();
  await expect(page).toHaveURL(/\/challenge$/);
  expect((await page.request.get("/api/me")).status()).toBe(403);
  expect((await page.request.get("/api/auth/get-session")).status()).toBe(403);
  expect(
    (
      await page.request.post("/api/auth/revoke-other-sessions", {
        headers: { origin },
        data: {},
      })
    ).status(),
  ).toBe(403);
  await button("Use recovery code").click();
  await page.getByLabel("Recovery code").fill(recovery);
  await button("Verify").click();
  await expect(page.getByRole("heading", { name: "Member" })).toBeVisible();
  await button("Sign out").click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  await expect(page).toHaveURL(/\/challenge$/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
  await button("Use recovery code").click();
  await page.getByLabel("Recovery code").fill(recovery);
  await button("Verify").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button("Use authenticator").click();
  await page.getByLabel("Authenticator code").fill(otp.generate());
  await button("Verify").click();
  await expect(page.getByRole("heading", { name: "Member" })).toBeVisible();
  await page.getByRole("link", { name: "Security" }).click();
  await button("Remove passkey").click();
  await expect(button("Remove passkey")).toHaveCount(0);
});
