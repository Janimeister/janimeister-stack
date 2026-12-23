import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

const origin = "http://localhost:5173";
const password = randomUUID();

async function register(page: Page) {
  const email = randomUUID() + "@example.test";
  const created = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { name: "Member", email, password },
  });
  expect(created.status()).toBe(200);
  return email;
}

// The answer of worker/index.ts when the sign-in is older than five minutes.
const old = { status: 403, json: { error: "Sign in again" } };

test("signing in again returns to the same page", async ({ page }) => {
  const email = await register(page);
  await page.goto("/settings/security");
  const form = page.getByRole("form", { name: "Change password" });
  const change = async () => {
    await form.getByLabel("Current password").fill(password);
    await form.getByLabel("New password").fill(password + "-new");
    await form.getByRole("button", { name: "Change password" }).click();
  };
  await page.route("**/api/auth/change-password", (route) =>
    route.fulfill(old),
  );
  await change();
  const again = form.getByRole("button", { name: "Sign in again" });
  await expect(again).toBeVisible();

  await page.route("**/api/auth/sign-out", (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await again.click();
  await expect(form.getByText("Sign out failed. Try again.")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await page.unroute("**/api/auth/sign-out");
  await page.unroute("**/api/auth/change-password");

  await again.click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await change();
  await expect(
    page.getByText("Password changed", { exact: true }),
  ).toBeVisible();
});

// e2e/admin.spec.ts covers the message on the administration page.
test("every message about an old sign-in offers a new one", async ({
  page,
}) => {
  const email = await register(page);
  const account = await (await page.request.get("/api/me")).json();
  let enrolled = true;
  await page.route("**/api/me", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill(old)
      : route.fulfill({
          json: {
            ...account,
            twoFactorEnabled: enrolled,
            passkeys: [{ id: "key", name: "Key" }],
          },
        }),
  );
  await page.route("**/api/me/email", (route) => route.fulfill(old));
  for (const path of ["two-factor/*", "passkey/*", "link-social"])
    await page.route("**/api/auth/" + path, (route) => route.fulfill(old));
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: true, github: true, google: false },
    }),
  );
  const again = page.getByRole("button", { name: "Sign in again" });
  const check = async (count: number) => {
    await expect(again).toHaveCount(count);
    await expect(page.getByRole("alert")).toHaveCount(count);
  };
  const submit = async (form: string, button: string) => {
    const target = page.getByRole("form", { name: form });
    await target.getByLabel("Current password").fill(password);
    await target.getByRole("button", { name: button }).click();
  };

  await page.goto("/settings/security");
  await submit("Two-factor authentication", "Disable authenticator");
  await check(1);
  await submit("Recovery codes", "Create new recovery codes");
  await check(2);
  await page.getByRole("button", { name: "Remove passkey" }).click();
  await check(3);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  enrolled = false;
  await page.reload();
  await submit("Two-factor authentication", "Set up authenticator");
  await check(1);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await check(1);
  await page.getByLabel("New email address").fill("new@example.test");
  await submit("Change email address", "Change email address");
  await check(2);
  await page.getByText("Delete account").click();
  await page.getByLabel("Type your email to confirm").fill(email);
  await page
    .getByRole("button", { name: "Permanently delete my account" })
    .click();
  await check(3);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
});
