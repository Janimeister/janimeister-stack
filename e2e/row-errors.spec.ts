import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Account } from "../shared/contracts";

// With a long list, a message below it would be out of sight.
test("a failure in a list is explained next to the button that was pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Mia",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  const account: Account = await (await page.request.get("/api/me")).json();
  const [current] = account.sessions;
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        ...account,
        sessions: [
          current,
          ...Array.from({ length: 8 }, (_, i) => ({
            ...current,
            id: "s" + i,
            current: false,
          })),
        ],
        passkeys: Array.from({ length: 8 }, (_, i) => ({
          id: "p" + i,
          name: "Phone " + i,
          provider: null,
          created: current.created,
        })),
      } satisfies Account,
    }),
  );
  await page.route("**/api/me/sessions/*", (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await page.route("**/passkey/delete-passkey", (route) =>
    route.fulfill({ status: 403, json: { error: "Sign in again" } }),
  );
  await page.route("**/passkey/generate-register-options*", (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  page.on("dialog", (dialog) => dialog.accept());
  const alert = page.getByRole("alert");

  await page.goto("/settings/sessions");
  await page
    .getByRole("button", { name: /^Sign out session/ })
    .nth(3)
    .click();
  await expect(alert).toHaveText("Could not sign out the session.");
  await expect(alert).toBeInViewport();

  await page.goto("/settings/security");
  await page.getByRole("button", { name: /^Remove passkey.*Phone 3/ }).click();
  await expect(alert).toHaveText(
    "For security, sign in again before this change.",
  );
  await expect(alert).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Sign in again" }),
  ).toBeInViewport();
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(alert).toHaveText("Request failed. Please try again later.");
  await expect(alert).toBeInViewport();
});
