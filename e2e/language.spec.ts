import { expect, test } from "@playwright/test";

test.use({ locale: "fi-FI" });

test.beforeEach(async ({ page }) => {
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: false, email: true, github: false, google: false },
    }),
  );
});

test("a Finnish browser starts in Finnish until English is chosen", async ({
  page,
}) => {
  const languages: string[] = [];
  await page.route("**/api/auth/**", (route) => {
    languages.push(route.request().headers()["x-language"]);
    return route.fulfill({ json: { status: true } });
  });
  await page.goto("/forgot-password");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Vaihda salasana");
  await expect(page.locator("html")).toHaveAttribute("lang", "fi");
  // The Worker sends the message in the same language.
  await page.getByLabel("Sähköpostiosoite").fill("test@example.test");
  await page.getByRole("button", { name: "Lähetä palautuslinkki" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  expect(languages).toEqual(["fi"]);

  await page.getByRole("button", { name: "EN · English" }).click();
  await expect(heading).toHaveText("Reset password");
  await page.reload();
  await expect(heading).toHaveText("Reset password");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("a failed language save keeps the form intact", async ({ page }) => {
  await page.goto("/forgot-password");
  const email = page.getByLabel("Sähköpostiosoite");
  await email.fill("test@example.test");
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && key === "language") {
        Storage.prototype.setItem = save;
        throw new DOMException("Full", "QuotaExceededError");
      }
      save.call(this, key, value);
    };
  });

  const english = page.getByRole("button", { name: "EN · English" });
  await english.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Kielen tallennus epäonnistui.",
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "fi");
  await expect(email).toHaveValue("test@example.test");

  await english.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Reset password",
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
