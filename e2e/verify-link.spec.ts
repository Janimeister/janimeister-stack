import { expect, test } from "@playwright/test";

const verified = "Email verified. You can now sign in.";
const invalid =
  "This verification link is invalid or has expired. Sign in with your password to get a new one.";
const failed = "Sign-in failed. Try again with the original provider.";

// tests/production.test.mjs checks that the Worker redirects to these addresses.
for (const [query, message] of [
  ["verified=1", verified],
  ["verified=1&error=TOKEN_EXPIRED", invalid],
  ["error=oauth", failed],
])
  test(`sign-in explains ?${query}`, async ({ page }) => {
    await page.goto("/login?" + query);
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    for (const other of [verified, invalid, failed])
      if (other !== message)
        await expect(page.getByText(other, { exact: true })).toHaveCount(0);
  });
