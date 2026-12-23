import { expect, type Page } from "@playwright/test";

/** Makes the open page check the account again, as it does when it gets focus. */
export async function checkAccount(page: Page, status: number) {
  // The page skips a check while another one is running, so this can repeat it.
  await expect(async () => {
    const answer = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/me") && response.status() === status,
      { timeout: 2_000 },
    );
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await answer;
  }).toPass({ timeout: 10_000 });
}
