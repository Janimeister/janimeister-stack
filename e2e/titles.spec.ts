import { expect, test } from "@playwright/test";
import { appName } from "../shared/app";

test("page titles follow navigation and the selected language", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(page).toHaveTitle(`Privacy · ${appName}`);
  await page.getByRole("link", { name: "Terms" }).click();
  await expect(page).toHaveTitle(`Terms · ${appName}`);
  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(page).toHaveTitle(`Käyttöehdot · ${appName}`);
  await page.getByRole("link", { name: "Tietosuoja" }).click();
  await expect(page).toHaveTitle(`Tietosuoja · ${appName}`);
  await page.goBack();
  await expect(page).toHaveTitle(`Käyttöehdot · ${appName}`);
});
