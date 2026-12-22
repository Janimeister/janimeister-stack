import { expect, test } from "@playwright/test";

test("page titles follow navigation and the selected language", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(page).toHaveTitle("Privacy · Janimeister Stack");
  await page.getByRole("link", { name: "Terms" }).click();
  await expect(page).toHaveTitle("Terms · Janimeister Stack");
  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(page).toHaveTitle("Käyttöehdot · Janimeister Stack");
  await page.getByRole("link", { name: "Tietosuoja" }).click();
  await expect(page).toHaveTitle("Tietosuoja · Janimeister Stack");
  await page.goBack();
  await expect(page).toHaveTitle("Käyttöehdot · Janimeister Stack");
});
