import { expect, test } from "@playwright/test";

test.use({ locale: "fi-FI" });

test("a Finnish browser starts in Finnish until English is chosen", async ({
  page,
}) => {
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: false, email: true, github: false, google: false },
    }),
  );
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
