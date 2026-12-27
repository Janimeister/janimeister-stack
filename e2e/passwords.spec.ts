import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

/** The text can be shown and hidden without sending the form or losing it. */
async function check(page: Page, label: string, show: string, hide: string) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill("a password to check");
  await expect(field).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: show, exact: true }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveValue("a password to check");
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  await page.getByRole("button", { name: hide, exact: true }).click();
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toHaveValue("a password to check");
  return field;
}

test("typed passwords can be shown on every page that asks for a new one", async ({
  page,
}) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/login");
  await check(page, "Password", "Show password", "Hide password");
  const label = "New password (at least 12 characters)";
  for (const [path, name] of [
    ["/register", "Password"],
    ["/reset-password?token=test", label],
  ]) {
    await page.goto(path);
    const field = await check(page, name, "Show password", "Hide password");
    await expect(field).toHaveAttribute("autocomplete", "new-password");
  }

  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await check(
    page,
    "Uusi salasana (vähintään 12 merkkiä)",
    "Näytä salasana",
    "Piilota salasana",
  );
  expect(sent).toEqual([]);
});

test("the password change names its account for password managers", async ({
  page,
}) => {
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: { name: "Member", email, password },
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/security");
  const field = await check(
    page,
    "New password (at least 12 characters)",
    "Show password",
    "Hide password",
  );
  await expect(field).toHaveAttribute("autocomplete", "new-password");
  const form = page.getByRole("form", { name: "Change password" });
  const username = form.locator("[autocomplete=username]");
  await expect(username).toHaveValue(email);
  await expect(username).toBeHidden();

  const current = form.getByLabel("Current password", { exact: true });
  await current.fill(password);
  const show = form.getByRole("button", { name: "Show password" });
  await show.click();
  await expect(field).toHaveAttribute("type", "text");
  await form.getByRole("button", { name: "Change password" }).click();
  await expect(current).toHaveValue("");
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("type", "password");
  await expect(show).toBeVisible();
});

test("a member without a password can add one", async ({ page }) => {
  // tests/production.test.mjs covers the real answers.
  const email = randomUUID() + "@example.test";
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: { name: "Member", email, password: randomUUID() },
  });
  const account = await (await page.request.get("/api/me")).json();
  let added = false;
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        ...account,
        providers: added ? ["github", "credential"] : ["github"],
        canAddPassword: !added,
      },
    }),
  );
  let answer: { status: number; json?: object } = { status: 500 };
  const sent: unknown[] = [];
  await page.route("**/api/me/password", (route) => {
    const request = route.request();
    sent.push([
      request.method(),
      request.headers()["x-language"],
      request.postDataJSON(),
    ]);
    added = answer.status === 204;
    return route.fulfill(answer);
  });
  await page.setViewportSize({ width: 360, height: 800 });
  const newPassword = randomUUID();
  for (const [locale, name, label, failed, leaked, done, title] of [
    [
      "en",
      "Add a password",
      "New password (at least 12 characters)",
      "Could not add a password. Try again.",
      "This password is known from data leaks. Choose one you don't use anywhere else.",
      "Password added",
      "Password",
    ],
    [
      "fi",
      "Lisää salasana",
      "Uusi salasana (vähintään 12 merkkiä)",
      "Salasanan lisääminen ei onnistunut. Yritä uudelleen.",
      "Salasana on mukana tietovuodoissa. Valitse salasana, jota et käytä muualla.",
      "Salasana lisätty",
      "Salasana",
    ],
  ]) {
    added = false;
    sent.length = 0;
    await page.goto("/settings/security");
    if (locale === "fi")
      await page.getByRole("button", { name: "FI · Suomi" }).click();
    const form = page.getByRole("form", { name });
    await expect(form.locator("[autocomplete=username]")).toHaveValue(email);
    const field = form.getByLabel(label);
    await expect(field).toHaveAttribute("autocomplete", "new-password");
    await field.fill(newPassword);
    const alert = form.getByRole("alert");
    for (const [status, json, text] of [
      [500, {}, failed],
      [400, { code: "PASSWORD_LEAKED" }, leaked],
    ] as const) {
      answer = { status, json };
      await field.press("Enter");
      await expect(alert).toHaveText(text);
      // What they typed stays, so they can try again.
      await expect(field).toHaveValue(newPassword);
      await expect(field).toBeFocused();
    }
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
    answer = { status: 204 };
    await field.press("Enter");
    await expect(page.getByText(done, { exact: true })).toBeVisible();
    await expect(form).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeFocused();
    expect(sent).toEqual(Array(3).fill(["POST", locale, { newPassword }]));
  }
});

test("a leaked password is explained on every page that asks for a new one", async ({
  page,
}) => {
  const password = randomUUID();
  const data = { name: "Member", email: randomUUID() + "@example.test" };
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: { ...data, password },
  });
  await page.route(
    /\/api\/auth\/(sign-up\/email|reset-password|change-password)$/,
    (route) =>
      route.fulfill({ status: 400, json: { code: "PASSWORD_LEAKED" } }),
  );
  const label = "New password (at least 12 characters)";
  const refused = async (button: string) => {
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "This password is known from data leaks. Choose one you don't use anywhere else.",
    );
  };
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/security");
  await page.getByLabel("Current password").last().fill(password);
  await page.getByLabel(label).fill(password);
  await refused("Change password");
  await page.goto("/reset-password?token=test");
  await page.getByLabel(label).fill(password);
  await refused("Save password");
  await page.context().clearCookies();
  await page.goto("/register");
  await page.getByLabel("Display name").fill(data.name);
  await page.getByLabel("Email address").fill(data.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await refused("Create account");
});
