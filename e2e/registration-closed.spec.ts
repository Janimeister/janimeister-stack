import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// The Worker's answer is simulated, because only an administrator can close
// registration. tests/production.test.mjs covers the real answer.
for (const email of [true, false])
  test(`closed registration, ${email ? "with" : "without"} passwords`, async ({
    page,
  }) => {
    let registrationClosed = true;
    await page.route("**/api/providers", (route) =>
      route.fulfill({
        json: {
          local: false,
          email,
          github: true,
          google: false,
          registrationClosed,
        },
      }),
    );
    const line = page.getByText("Registration is closed.", { exact: true });
    const heading = page.getByRole("heading", { level: 1 });
    const github = page.getByRole("button", { name: "Continue with GitHub" });
    const create = page.getByRole("link", { name: "Create account" });
    const choice = "Choose a provider to sign in";

    await page.goto("/register");
    await expect(heading).toHaveText("Registration is closed");
    await expect(page.locator("form")).toHaveCount(0);
    await expect(github).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);

    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(line).toBeVisible();
    await expect(github).toBeVisible();
    await expect(page.locator("form")).toHaveCount(email ? 1 : 0);
    await expect(create).toHaveCount(0);
    if (!email)
      await expect(page.getByText(choice + ".", { exact: true })).toBeVisible();

    registrationClosed = false;
    await page.reload();
    await expect(github).toBeVisible();
    await expect(line).toHaveCount(0);
    await expect(create).toHaveCount(email ? 1 : 0);
    if (!email)
      await expect(
        page.getByText(choice + " or create an account."),
      ).toBeVisible();
  });

for (const status of [403, 400])
  test(`registration closes during sign-up (${status})`, async ({ page }) => {
    await page.route("**/api/providers", (route) =>
      route.fulfill({
        json: {
          local: false,
          email: true,
          github: false,
          google: false,
          registrationClosed: false,
        },
      }),
    );
    await page.goto("/register");
    await page.getByLabel("Display name").fill("Visitor");
    await page.getByLabel("Email address").fill("visitor@example.test");
    await page.getByLabel("Password", { exact: true }).fill("Example-1234");

    const submit = page.getByRole("button", { name: "Create account" });
    // The Worker checks before sign-up (403) and again at creation (400).
    const reason = "Registration is closed";
    const detail = status === 403 ? { error: reason } : { message: reason };
    await page.route("**/api/auth/sign-up/email", (route) =>
      route.fulfill({
        status,
        json: { code: "REGISTRATION_CLOSED", ...detail },
      }),
    );
    await submit.click();
    await expect(page.getByRole("alert")).toHaveText("Registration is closed.");
    await expect(page).toHaveURL(/\/register$/);
    await expect(submit).toBeEnabled();
  });
