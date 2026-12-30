import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

const origin = "http://localhost:5173";
const password = randomUUID();

test("account, profile persistence, session revocation and logout", async ({
  page,
  browser,
  playwright,
}) => {
  const email = randomUUID() + "@example.test";
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "Create account" }).click();
  await page.getByLabel("Display name").fill("  ");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Please enter a display name.",
  );
  await page.getByLabel("Display name").fill(" First User ");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "First User" })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Display name")).toHaveValue("First User");
  const me = await page.request.get("/api/me");
  expect(me.headers()["cache-control"]).toContain("no-store");
  expect(await me.json()).toMatchObject({
    sessions: [{ current: true }],
    email,
  });
  expect(await me.text()).not.toContain('"token"');
  await page.getByLabel("Display name").fill(" Second Name ");
  const username = "User_" + randomUUID().slice(0, 8);
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();
  await expect(page.getByLabel("Display name")).toHaveValue("Second Name");
  await expect(page.getByLabel("Username")).toHaveValue(username.toLowerCase());
  await page.getByLabel("Username").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Second Name" }),
  ).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveValue("");
  const other = await browser.newContext({ baseURL: origin });
  try {
    const second = await other.newPage();
    await second.goto("/login");
    await second.getByLabel("Email address").fill(email);
    await second.getByLabel("Password", { exact: true }).fill(password);
    await second.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      second.getByRole("heading", { name: "Second Name" }),
    ).toBeVisible();
    const third = await playwright.request.newContext({ baseURL: origin });
    const signedIn = await third.post("/api/auth/sign-in/email", {
      headers: { origin },
      data: { email, password },
    });
    expect(signedIn.status()).toBe(200);
    await page.goto("/settings/sessions");
    // Newest first, so this is the API client above.
    const single = page.getByRole("button", { name: /^Sign out session/ });
    await expect(single).toHaveCount(2);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    await single.first().click();
    await expect(page.getByText("Session signed out.")).toBeVisible();
    await expect(single).toHaveCount(1);
    expect((await third.get("/api/me")).status()).toBe(401);
    expect((await other.request.get("/api/me")).status()).toBe(200);
    await third.dispose();
    await page.getByRole("button", { name: "Sign out other sessions" }).click();
    await expect(page.getByText("Other sessions signed out.")).toBeVisible();
    // Check immediately so the old toast cannot time out during a retry.
    expect(await page.locator(".toast").count()).toBe(1);
    expect((await other.request.get("/api/me")).status()).toBe(401);
    expect((await page.request.get("/api/me")).status()).toBe(200);
  } finally {
    await other.close();
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
});

test("account navigation keeps phone-sized touch targets", async ({ page }) => {
  const width = 320;
  await page.setViewportSize({ width, height: 800 });
  const signup = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: {
      email: randomUUID() + "@example.test",
      password,
      name: "Mobile User",
    },
  });
  expect(signup.ok()).toBe(true);
  await page.goto("/settings/profile");

  const nav = page.getByRole("navigation", { name: "Account" });
  const links = nav.getByRole("link");
  const signOut = nav.getByRole("button", { name: "Sign out", exact: true });
  await expect(links.first()).toBeVisible();
  await expect(signOut).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const control of await links.or(signOut).all()) {
    const bounds = await control.boundingBox();
    if (!bounds) throw new Error("Missing account navigation target");
    expect(bounds.height).toBeGreaterThanOrEqual(48);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  }
});

test("enforces authentication, origin checks, input shape and account isolation", async ({
  request,
  playwright,
}) => {
  expect((await request.get("/api/me")).status()).toBe(401);
  expect((await request.get("/api/unknown")).status()).toBe(404);
  const headers = { origin };
  const b = await playwright.request.newContext({ baseURL: origin });
  try {
    for (const [client, name] of [
      [request, "A"],
      [b, "B"],
    ] as const) {
      const response = await client.post("/api/auth/sign-up/email", {
        headers,
        data: { name, email: randomUUID() + "@example.test", password },
      });
      expect(response.status()).toBe(200);
    }
    const before = await (await b.get("/api/me")).json();
    expect(before.sessions).toHaveLength(1);
    expect(
      (
        await request.patch("/api/me", {
          headers: { origin: "https://other.invalid" },
          data: { name: "C" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await request.patch("/api/me", {
          headers,
          data: { name: "C", id: before.id },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await request.patch("/api/me", { headers, data: { name: "C" } })
      ).status(),
    ).toBe(200);
    expect(await (await b.get("/api/me")).json()).toEqual(before);
  } finally {
    await b.dispose();
  }
});

test("sign-in fits mobile and desktop and passes axe in both themes", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  for (const [width, height] of [
    [1360, 840],
    [360, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "test-results/" + width + ".png",
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const results = await new AxeBuilder({ page }).analyze();
    expect(
      results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
    await page.getByLabel("Theme").selectOption("dark");
  }
});

test("profile controls, safe export and deliberate deletion", async ({
  page,
}) => {
  const email = randomUUID() + "@example.test";
  const signup = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { email, password, name: "Sample" },
  });
  expect(signup.ok()).toBe(true);
  await page.goto("/settings/profile");
  await page.getByLabel("Username").fill("USER_" + randomUUID().slice(0, 8));
  await page.getByRole("button", { name: "moon", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  const exported = await page.request.get("/api/me/export");
  expect(exported.headers()["content-disposition"]).toContain("attachment");
  expect(await exported.json()).toMatchObject({
    email,
    avatar: "moon",
    username: expect.stringMatching(/^user_/),
    providers: ["credential"],
  });
  expect(await exported.text()).not.toMatch(/password|token|secret/i);
  expect(
    (
      await page.request.delete("/api/me", {
        headers: { origin },
        data: { confirm: "other@example.test" },
      })
    ).status(),
  ).toBe(400);
  const panel = page.getByText("Delete account", { exact: true });
  await panel.click();
  const button = page.getByRole("button", {
    name: "Permanently delete my account",
  });
  await expect(button).toBeDisabled();
  const confirmation = page.getByLabel("Type your email");
  await confirmation.fill(email);
  await expect(button).toBeEnabled();
  await panel.click();
  await expect(confirmation).toHaveValue("");
  await panel.click();
  await expect(confirmation).toBeVisible();
  await expect(button).toBeDisabled();
  await confirmation.fill(email);
  const deletion = page.waitForRequest(
    (request) => request.method() === "DELETE",
  );
  await button.click();
  // Chooses the language of the message about it.
  expect((await deletion).headers()["x-language"]).toBe("en");
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/me/export")).status()).toBe(401);
  expect(
    (
      await page.request.post("/api/auth/sign-in/email", {
        headers: { origin },
        data: { email, password },
      })
    ).status(),
  ).toBe(401);
});

test("Finnish, system appearance and policy pages", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Suomi" }).click();
  await expect(
    page.getByRole("heading", { name: "Tervetuloa takaisin" }),
  ).toBeVisible();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Teema").selectOption("light");
  await page.getByRole("link", { name: "Tietosuoja" }).click();
  await expect(page.getByRole("heading", { name: "Tietosuoja" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "fi");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("link", { name: "Käyttöehdot" }).click();
  await expect(
    page.getByRole("heading", { name: "Käyttöehdot" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
});
