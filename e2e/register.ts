import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

/** Creates an account and waits for its first page. */
export async function register(page: Page) {
  await page.goto("/register");
  await page.getByLabel("Display name").fill("Test Member");
  await page.getByLabel("Email address").fill(randomUUID() + "@example.test");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { name: "Hi, Test Member" }),
  ).toBeVisible();
}
