import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { checkAccount } from "./check-account";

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

async function signIn(page: Page, email: string) {
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const member = (page: Page) => page.getByRole("heading", { name: "Member" });

test("sign-in returns to the settings page once", async ({ page }) => {
  const email = await register(page);
  await page.context().clearCookies();
  await page.goto("/settings/sessions");
  await signIn(page, email);
  await expect(page).toHaveURL(/\/settings\/sessions$/);
  await expect(member(page)).toBeVisible();

  // The session ends while the page is open.
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await page.context().clearCookies();
  await checkAccount(page, 401);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(member(page)).toBeVisible();

  // After signing out on purpose, the profile opens as usual.
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(member(page)).toBeVisible();
});

test("a provider returns to the settings page", async ({ page }) => {
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: false, github: true, google: false },
    }),
  );
  const started: { callbackURL: string }[] = [];
  await page.route("**/api/auth/sign-in/social", (route) => {
    started.push(route.request().postDataJSON());
    return route.fulfill({ status: 403, json: {} });
  });
  const github = page.getByRole("button", { name: "Continue with GitHub" });
  await page.goto("/login");
  await github.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.goto("/settings/security");
  await expect(page).toHaveURL(/\/login$/);
  await github.click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(started).toMatchObject([
    { callbackURL: "/dashboard" },
    { callbackURL: "/settings/security" },
  ]);
});

test("only known pages open after sign-in", async ({ page }) => {
  const email = await register(page);
  await page.context().clearCookies();
  for (const saved of ["//example.test", "https://example.test/", "/terms"]) {
    await page.goto("/login");
    await page.evaluate(
      (value) => sessionStorage.setItem("return-to", value),
      saved,
    );
    await signIn(page, email);
    await expect(page).toHaveURL(origin + "/dashboard");
    await expect(member(page)).toBeVisible();
    await page.context().clearCookies();
  }
});

test("sign-in works when the browser blocks storage", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  const email = await register(page);
  await page.context().clearCookies();
  await page.goto("/settings/security");
  await signIn(page, email);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(member(page)).toBeVisible();
});
