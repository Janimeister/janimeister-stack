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

test("the only sign-in method says why it cannot be disconnected", async ({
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
  const account = await (await page.request.get("/api/me")).json();
  let providers = ["github"];
  let canAddPassword = false;
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        ...account,
        providers,
        canAddPassword,
        providerIds: { github: "github-id" },
      },
    }),
  );
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: false, email: false, github: true, google: true },
    }),
  );
  let requests = 0;
  await page.route("**/api/auth/unlink-account", (route) => {
    requests++;
    return route.fulfill({ json: { status: true } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/account");
  const reason = "At least one of these sign-in methods must stay connected.";
  const disconnect = page.getByRole("button", { name: "Disconnect GitHub" });
  const connect = page.getByRole("button", { name: "Connect Google" });
  await expect(disconnect).toBeDisabled();
  await expect(disconnect).toHaveAccessibleDescription(reason);
  await expect(page.getByText(reason)).toBeVisible();
  await expect(connect).toBeEnabled();
  await expect(connect).toHaveAccessibleDescription("");
  await disconnect.click({ force: true });
  expect(requests).toBe(0);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(
    page.getByRole("button", { name: "Irrota GitHub" }),
  ).toHaveAccessibleDescription(
    "Vähintään yhden näistä kirjautumistavoista on pysyttävä yhdistettynä.",
  );
  await page.getByRole("button", { name: "EN · English" }).click();
  // Changing the language reloads the page, so wait before reloading it again.
  await expect(disconnect).toBeVisible();

  canAddPassword = true;
  await page.reload();
  await expect(disconnect).toHaveAccessibleDescription(
    reason + " You can also add a password under Security.",
  );
  canAddPassword = false;

  // With another method there is nothing to explain.
  providers = ["github", "credential"];
  await page.reload();
  await expect(disconnect).toBeEnabled();
  await expect(disconnect).toHaveAccessibleDescription("");
  await expect(page.getByText(reason)).toHaveCount(0);
});
