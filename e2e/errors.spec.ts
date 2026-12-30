import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { checkAccount } from "./check-account";

test("Tab can skip the header", async ({ page }) => {
  await page.goto("/register");
  const name = page.getByRole("textbox", { name: "Display name" });
  await expect(name).toBeVisible();
  const skip = page.getByRole("button", { name: "Skip to content" });
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  const url = page.url();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await expect(page).toHaveURL(url);
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
});

for (const path of ["/register", "/settings/profile"]) {
  for (const move of [false, true]) {
    const target = move ? "the footer" : "the content";
    test(`${path} keeps focus in ${target} after loading`, async ({ page }) => {
      if (path === "/settings/profile") {
        await page.request.post("/api/auth/sign-up/email", {
          headers: { origin: "http://localhost:5173" },
          data: {
            name: "Member",
            email: randomUUID() + "@example.test",
            password: randomUUID(),
          },
        });
      }
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/api/me", async (route) => {
        await pending;
        await route.continue();
      });
      await page.goto(path);
      const loading = page.locator('main[role="status"]');
      await expect(loading).toBeVisible();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(loading).toBeFocused();
      const privacy = page.getByRole("link", { name: "Privacy" });
      if (move) await privacy.focus();
      release();

      await expect(page.getByLabel("Display name")).toBeVisible();
      if (move) {
        await expect(privacy).toBeFocused();
      } else {
        await expect(page.locator("main")).toBeFocused();
        await page.keyboard.press("Tab");
        const first =
          path === "/settings/profile"
            ? page.getByRole("link", { name: "Workouts" })
            : page.getByLabel("Display name");
        await expect(first).toBeFocused();
      }
    });
  }
}

test("a page whose main script is missing explains itself after a while", async ({
  page,
}) => {
  await page.route("**/src/main.tsx*", (route) => route.abort());
  await page.goto("/login?return=%2Fsettings%2Fsecurity");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(page.locator("h1")).toHaveText(
    "This page is taking too long to load",
  );
  await expect(page.locator("h1")).toBeHidden();
  // Skips the wait of several seconds.
  await page.evaluate(() =>
    document.getAnimations().forEach((animation) => animation.finish()),
  );
  await expect(heading).toBeVisible();
  await expect(page.locator("h2[lang=fi]")).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  await page.unroute("**/src/main.tsx*");
  await page.getByRole("link", { name: "lataa sivu uudelleen" }).click();
  await expect(heading).toHaveText("Welcome back");
  await expect(page).toHaveURL("/login?return=%2Fsettings%2Fsecurity");
});

test("a missing file shows a translated page that recovers on reload", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("language", "fi"));
  let requests = 0;
  // The challenge page loads this file on demand.
  await page.route("**/src/security.tsx*", (route) => {
    requests++;
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("/challenge");
  const heading = page.getByRole("heading", { name: "Sivua ei voitu näyttää" });
  await expect(heading).toBeVisible();
  await expect(page.getByRole("banner")).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  // It does not reload by itself.
  expect(requests).toBe(1);

  await page.unroute("**/src/security.tsx*");
  await page.getByRole("button", { name: "Lataa sivu uudelleen" }).click();
  await expect(
    page.getByRole("heading", { name: "Vahvista kirjautuminen" }),
  ).toBeVisible();
});

test("a render error keeps the header and shows no details", async ({
  page,
}) => {
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Member",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  const account = await (await page.request.get("/api/me")).json();
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...account, sessions: null } }),
  );
  await page.goto("/settings/sessions");
  await expect(
    page.getByRole("heading", { name: "This page could not be shown" }),
  ).toBeVisible();
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/null|TypeError/);
});

test("a failed background check keeps the page and what was typed", async ({
  page,
}) => {
  const origin = "http://localhost:5173";
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: {
      name: "Member",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  const fail = () =>
    page.route("**/api/me", (route) =>
      route.fulfill({ status: 500, json: {} }),
    );

  // There is nothing to keep when the first load fails.
  await fail();
  await page.goto("/settings/profile");
  await expect(
    page.getByRole("heading", { name: "Account unavailable" }),
  ).toBeVisible();
  await page.unroute("**/api/me");
  await page.getByRole("button", { name: "Retry" }).click();

  const name = page.getByLabel("Display name");
  await name.fill("Half typed");
  await fail();
  await checkAccount(page, 500);
  await page.unroute("**/api/me");
  await checkAccount(page, 200);
  await expect(name).toHaveValue("Half typed");

  // A session that has ended still leads to the sign-in page.
  await page.request.post("/api/auth/sign-out", {
    headers: { origin },
    data: {},
  });
  await checkAccount(page, 401);
  await expect(page).toHaveURL(/\/login$/);
});

test("blocked storage still allows a temporary theme", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  const theme = page.getByRole("combobox", { name: "Theme" });
  await expect(theme).toHaveValue("system");
  await theme.selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const language = page.getByRole("button", { name: "FI · Suomi" });
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("Theme changed but could not be saved.");
  const register = page.getByRole("link", { name: "Create account" });
  await expect(register).toBeVisible();
  const main = page.getByRole("main");
  const top = await main.evaluate((el) => el.getBoundingClientRect().top);
  await language.click();
  await expect(alert).toHaveText("Could not save language.");
  await expect(alert).toBeInViewport({ ratio: 1 });
  expect(await main.evaluate((el) => el.getBoundingClientRect().top)).toBe(top);
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  await dismiss.focus();
  await page.clock.fastForward(7000);
  await expect(dismiss).toBeFocused();
  await dismiss.blur();
  await page.clock.fastForward(7000);
  await expect(alert).toBeHidden();

  await language.click();
  await dismiss.press("Enter");
  await expect(alert).toBeHidden();
  await register.click({ trial: true });
  await language.click();
  await expect(alert).toHaveText("Could not save language.");
  await expect(theme).toHaveValue("dark");

  await dismiss.hover();
  await page.clock.fastForward(7000);
  await expect(alert).toBeVisible();
  await language.hover();
  await page.clock.fastForward(7000);
  await expect(alert).toBeHidden();
});

test("a successful theme retry clears the warning", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate(() => {
    localStorage.setItem("language", "fi");
  });
  await page.reload();
  const theme = page.getByRole("combobox", { name: "Teema" });
  await expect(theme).toBeVisible();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key !== "theme") return save.call(this, key, value);
      Storage.prototype.setItem = save;
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await theme.selectOption("dark");
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText(
    "Teema vaihtui, mutta sitä ei voitu tallentaa.",
  );
  await theme.selectOption("light");
  await expect(alert).toBeHidden();
  await page.reload();
  await expect(theme).toHaveValue("light");
});

test("an unknown theme follows the system until replaced", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("theme", "auto"));
  await page.reload();
  const theme = page.getByRole("combobox", { name: "Theme" });
  const html = page.locator("html");
  await expect(theme).toHaveValue("system");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await theme.selectOption("dark");
  await page.reload();
  await expect(theme).toHaveValue("dark");
  await expect(html).toHaveAttribute("data-theme", "dark");
});
