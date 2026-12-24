import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

const failed =
  "The account was not connected. Check that it uses the same verified email address as this one and is not connected to another user.";

// tests/production.test.mjs checks that the Worker redirects to this address.
test("a failed connection is explained on the account page", async ({
  page,
}) => {
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Member",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: false, github: true, google: false },
    }),
  );
  const started: { callbackURL: string; errorCallbackURL: string }[] = [];
  await page.route("**/api/auth/link-social", (route) => {
    started.push(route.request().postDataJSON());
    return route.fulfill({ status: 403, json: {} });
  });
  const message = page.getByText(failed, { exact: true });

  await page.goto("/settings/account?error=email_doesn%27t_match");
  await expect(message).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  // A new attempt replaces the message.
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not update connected accounts. Try again.",
  );
  await expect(message).toHaveCount(0);
  expect(started).toMatchObject([
    {
      callbackURL: "/settings/account",
      errorCallbackURL: "/settings/account",
    },
  ]);

  // So does coming back to the page.
  await page.goto("/settings/account?error=email_doesn%27t_match");
  await expect(message).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByText("Connected accounts")).toBeVisible();
  await expect(message).toHaveCount(0);
});
