import { expect, test, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

const origin = "http://localhost:5173";
const password = randomUUID();

async function register(page: Page) {
  // Without hyphens, because browsers can break a line there.
  const email = randomUUID().replaceAll("-", "") + "@example.test";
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
test("a failed change offers a new sign-in only if the old one is the problem", async ({
  page,
}) => {
  const email = await register(page);
  const account = await (await page.request.get("/api/me")).json();
  let enrolled = true;
  let answer: { status: number; json: object } | "offline" = old;
  const respond = (route: Route) =>
    answer === "offline"
      ? route.abort("internetdisconnected")
      : route.fulfill(answer);
  await page.route("**/api/me", (route) =>
    route.request().method() === "DELETE"
      ? respond(route)
      : route.fulfill({
          json: {
            ...account,
            providers: ["credential", "google"],
            providerIds: { google: "google-id" },
            twoFactorEnabled: enrolled,
            passkeys: [
              { id: "key", name: "Key", provider: null, created: null },
            ],
          },
        }),
  );
  await page.route("**/api/me/email", respond);
  for (const path of [
    "two-factor/*",
    "passkey/*",
    "link-social",
    "unlink-account",
    "change-password",
  ])
    await page.route("**/api/auth/" + path, respond);
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: true, github: true, google: true },
    }),
  );
  const alert = page.getByRole("alert");
  const again = page.getByRole("button", { name: "Sign in again" });
  // Leaves the message about the old sign-in on the page.
  let shown = 0;
  const check = async (
    message: string,
    change: () => Promise<void>,
    limited = "Too many attempts. Wait a minute, then try again.",
  ) => {
    const says = async (given: typeof answer, text: string) => {
      answer = given;
      await change();
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await expect(alert).toHaveCount(shown + 1);
      await expect(again).toHaveCount(shown);
    };
    // Nothing looked at the input here, so the message must not blame it.
    const failed = "Request failed. Please try again later.";
    await says({ status: 503, json: {} }, failed);
    await says({ status: 429, json: {} }, limited);
    await says("offline", failed);
    await says({ status: 403, json: { error: "Another reason" } }, message);
    answer = old;
    await change();
    await expect(again).toHaveCount(++shown);
    await expect(alert).toHaveText(
      Array(shown).fill("For security, sign in again before this change."),
    );
  };
  const click = (name: string) => () =>
    page.getByRole("button", { name, exact: true }).click();
  const submit = (name: string, button: string) => async () => {
    const form = page.getByRole("form", { name });
    await expect(form).toBeVisible();
    for (const field of await form.locator("input[type=password]").all())
      await field.fill(password);
    await form.getByRole("button", { name: button }).click();
  };
  const accessible = async () =>
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
  const details =
    "Could not save the change. Check your details and try again.";
  const passkeys =
    "Could not update passkeys. Check device support and try again.";

  await page.goto("/settings/security");
  await check(
    details,
    submit("Two-factor authentication", "Disable authenticator"),
  );
  await check(details, submit("Recovery codes", "Create new recovery codes"));
  page.on("dialog", (dialog) => dialog.accept());
  await check(passkeys, click("Remove passkey: Passkey, Key"));
  await check(
    "Could not change your password. Check your current password and try again.",
    submit("Change password", "Change password"),
  );
  await accessible();
  enrolled = false;
  await page.reload();
  shown = 0;
  await check(
    details,
    submit("Two-factor authentication", "Set up authenticator"),
  );
  await check(passkeys, click("Add passkey"));

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/account");
  shown = 0;
  const accounts = "Could not update connected accounts. Try again.";
  await check(accounts, click("Disconnect Google"));
  await page.reload();
  shown = 0;
  await check(accounts, click("Connect GitHub"));
  await page.getByLabel("New email address").fill("new@example.test");
  await check(
    "Could not start the change. Check your details and try again.",
    submit("Change email address", "Change email address"),
    "Too many attempts. Try again in an hour.",
  );
  await page.getByText("Delete account").click();
  await page.getByLabel("Type your email to confirm").fill(email);
  const remove = click("Permanently delete my account");
  await check("Could not delete this account. Try again.", remove);
  await accessible();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);

  // A session that has ended needs a new sign-in as well.
  answer = { status: 500, json: {} };
  await remove();
  await expect(again).toHaveCount(2);
  answer = { status: 401, json: { error: "Unauthorized" } };
  await remove();
  await expect(again).toHaveCount(3);
});
