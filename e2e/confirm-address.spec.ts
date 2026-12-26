import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

// Mail is off in these tests, so the Worker's answers are simulated.
// tests/production.test.mjs covers the messages that it sends.
test("a new member learns how to confirm the address", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: false, email: true, github: true, google: false },
    }),
  );
  let requests = 0;
  await page.route("**/api/auth/sign-up/email", (route) => {
    requests++;
    return route.fulfill({
      json: { token: null, user: { id: "new", email: "new@example.test" } },
    });
  });
  await page.route("**/api/auth/sign-in/email", (route) =>
    route.fulfill({
      status: 403,
      json: { code: "EMAIL_NOT_VERIFIED", message: "Email not verified" },
    }),
  );
  await page.goto("/register");
  await page.getByLabel("Display name").fill("New");
  await page.getByLabel("Email address").fill("new@example.test");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill(randomUUID());
  await password.press("Enter");

  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Check your inbox");
  await expect(heading).toBeFocused();
  const status = page.getByRole("status");
  await expect(status).toContainText("We sent a message to new@example.test");
  await expect(status).toContainText(
    "Signing in with your password sends a new link.",
  );
  // A second registration would only say that the account exists.
  await expect(page.locator("form")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /GitHub/ })).toHaveCount(0);
  expect(requests).toBe(1);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(heading).toHaveText("Welcome back");
  await page.getByLabel("Email address").fill("new@example.test");
  await password.fill(randomUUID());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // The form stays here, because signing in again sends another link.
  await expect(status).toHaveText(
    "Check your inbox for a verification link before signing in.",
  );
  await expect(page.locator("form")).toHaveCount(1);
  expect(errors).toEqual([]);
});
