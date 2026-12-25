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
