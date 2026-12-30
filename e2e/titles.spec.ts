import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { appDescription, appName } from "../shared/app";

test("page titles follow navigation and the selected language", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(page).toHaveTitle(`Privacy · ${appName}`);
  await page.getByRole("link", { name: "Terms" }).click();
  await expect(page).toHaveTitle(`Terms · ${appName}`);
  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(page).toHaveTitle(`Käyttöehdot · ${appName}`);
  await page.getByRole("link", { name: "Tietosuoja" }).click();
  await expect(page).toHaveTitle(`Tietosuoja · ${appName}`);
  await page.goBack();
  await expect(page).toHaveTitle(`Käyttöehdot · ${appName}`);
});

test("the first HTML describes the app and explains a page without JavaScript", async ({
  browser,
  page,
}) => {
  await page.goto("/login");
  await expect(page.locator("meta[name=description]")).toHaveAttribute(
    "content",
    appDescription,
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Welcome back",
  );

  const context = await browser.newContext({
    baseURL: "http://localhost:5173",
    javaScriptEnabled: false,
  });
  const plain = await context.newPage();
  await plain.goto("/login");
  await expect(plain).toHaveTitle(appName);
  await expect(
    plain.getByRole("heading", { name: "This site needs JavaScript" }),
  ).toBeVisible();
  await expect(plain.locator("noscript h2[lang=fi]")).toHaveText(
    "Tämä sivusto tarvitsee JavaScriptin",
  );
  // Reloading would not help here, so the other message never shows.
  await expect(plain.locator("#root main")).toHaveCSS("display", "none");
  await context.close();
});

test("Tab reaches the first registration field", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Create account" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#page-name")).toBeFocused();
  await expect(page.locator("#page-name")).toHaveText("Create account");
  const field = page.getByLabel("Display name");
  await expect(field).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(field).toBeFocused();
});

test("a link moves focus to the new page", async ({ page }) => {
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Member",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  await page.setViewportSize({ width: 360, height: 640 });
  const follow = async (link: string, name = link) => {
    await page.getByRole("link", { name: link, exact: true }).focus();
    await page.keyboard.press("Enter");
    const focused = page.locator(":focus");
    await expect(focused).toHaveText(name);
    await expect(focused).toHaveAttribute("id", "page-name");
  };
  // The first page keeps the browser's own starting point.
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(":focus")).toHaveCount(0);
  await follow("Terms");
  // Here the account and the page's code load first, after a redirect.
  await follow(appName, "Workouts");
  await expect(page.getByRole("heading", { name: "Member" })).toBeVisible();
  await expect(page.locator(":focus")).toHaveText("Workouts");
  await page.goto("/settings/security");
  await follow("Account");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Workouts" })).toBeFocused();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  // Going back returns to the same place on the page.
  await follow("Security");
  await page.evaluate(() => scrollTo(0, 400));
  await follow("Privacy");
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(page.locator(":focus")).toHaveText("Security");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);

  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(page.getByRole("link", { name: "Käyttöehdot" })).toBeVisible();
  await follow("Käyttöehdot");
});
