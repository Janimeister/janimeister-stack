import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Local development has no mail service, so the API answers are simulated here.
// tests/production.test.mjs covers the real ones.
async function account(page: Page, providers: string[]) {
  const answer = { status: 202, json: {} as object };
  const sent: unknown[] = [];
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: false, email: true, github: true, google: false },
    }),
  );
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        id: "m",
        name: "Member",
        email: "old@example.test",
        username: null,
        avatar: "moon",
        providers,
        providerIds: {},
        admin: false,
        preview: false,
        twoFactorEnabled: false,
        recoveryCodes: null,
        canAddPassword: false,
        passkeys: [],
        joined: "2026-01-01T00:00:00.000Z",
        sessions: [],
      },
    }),
  );
  await page.route("**/api/me/email{,/confirm}", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill(answer);
  });
  return { answer, sent };
}

test("change an email address and explain the next step", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const { answer, sent } = await account(page, ["credential"]);
  await page.goto("/settings/account");
  const submit = page.getByRole("button", { name: "Change email address" });
  await page.getByLabel("New email address").fill("new@example.test");
  await page.getByLabel("Current password").fill("a password");
  answer.status = 429;
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("Too many attempts");
  answer.status = 403;
  await submit.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not start the change. Check your details and try again.",
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  Object.assign(answer, { status: 202, json: { next: "old" } });
  await submit.click();
  await expect(page.getByRole("status")).toContainText("current address");
  expect(sent).toHaveLength(3);
  expect(sent[2]).toEqual({
    email: "new@example.test",
    password: "a password",
  });
});

test("accounts without a password are not asked for one", async ({ page }) => {
  const { answer, sent } = await account(page, ["github"]);
  answer.json = { next: "new" };
  await page.goto("/settings/account");
  await expect(page.getByLabel("Current password")).toHaveCount(0);
  await page.getByLabel("New email address").fill("new@example.test");
  await page.getByRole("button", { name: "Change email address" }).click();
  await expect(page.getByRole("status")).toContainText("new address");
  expect(sent).toEqual([{ email: "new@example.test" }]);
});

test("opening an email link changes nothing until it is confirmed", async ({
  page,
}) => {
  const { answer, sent } = await account(page, ["credential"]);
  await page.goto("/confirm-email?token=abc");
  const confirm = page.getByRole("button", { name: "Confirm the change" });
  await expect(confirm).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  expect(sent).toEqual([]);
  for (const [status, text] of [
    [401, "Sign in to your account first"],
    [400, "Invalid or expired link"],
    [500, "Request failed"],
  ] as const) {
    answer.status = status;
    await confirm.click();
    await expect(page.getByRole("alert")).toContainText(text);
  }
  Object.assign(answer, { status: 202, json: { next: "new" } });
  await confirm.click();
  await expect(page.getByRole("status")).toContainText("new address");
  await page.reload();
  Object.assign(answer, { status: 200, json: { next: null } });
  await confirm.click();
  await expect(page.getByRole("status")).toHaveText(
    "Your email address was changed.",
  );
  expect(sent.at(-1)).toEqual({ token: "abc" });
});
