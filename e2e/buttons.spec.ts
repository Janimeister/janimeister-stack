import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

/** Holds matching requests until `release` is called, and counts them. */
async function hold(page: Page, path: string, method: string) {
  let sent = 0;
  let release = () => {};
  let held = Promise.resolve();
  await page.route(path, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    sent++;
    await held;
    await route.continue();
  });
  return {
    next() {
      sent = 0;
      held = new Promise((resolve) => (release = resolve));
    },
    release: () => release(),
    sent: () => sent,
  };
}

test("a button keeps focus and works once while it is busy", async ({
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
  await page.goto("/settings/profile");
  const name = page.getByLabel("Display name");
  const save = page.getByRole("button", { name: "Save changes" });
  const avatar = page.getByRole("button", { name: "forest" });
  const requests = await hold(page, "**/api/me", "PATCH");
  for (const focused of [name, save]) {
    requests.next();
    await name.fill(randomUUID());
    await focused.focus();
    await page.keyboard.press("Enter");
    await expect(save).toBeDisabled();
    await expect.poll(requests.sent).toBe(1);
    await page.keyboard.press("Enter");
    await save.dispatchEvent("click");
    await avatar.dispatchEvent("click");
    await expect(avatar).toHaveAttribute("aria-pressed", "false");
    await expect(name).not.toBeEditable();
    requests.release();
    await expect(page.getByText("Profile saved")).toBeVisible();
    await expect(name).toBeEditable();
    // Nothing has changed since, so the button is still unavailable.
    await expect(save).toBeDisabled();
    await expect(focused).toBeFocused();
    expect(requests.sent()).toBe(1);
  }

  // This is the only session, so there is nothing to sign out.
  await page.goto("/settings/sessions");
  const revoke = await hold(page, "**/api/auth/revoke-other-sessions", "POST");
  const others = page.getByRole("button", { name: "Sign out other sessions" });
  await expect(others).toBeDisabled();
  await others.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  expect(revoke.sent()).toBe(0);
});

test("a refused sign-in keeps focus on the button", async ({ page }) => {
  await page.goto("/login");
  const requests = await hold(page, "**/api/auth/sign-in/email", "POST");
  requests.next();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  const submit = page.locator("form button.primary");
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect(submit).toHaveText("Please wait…");
  await page.keyboard.press("Enter");
  requests.release();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(submit).toBeFocused();
  await expect(submit).toBeEnabled();
  expect(requests.sent()).toBe(1);
});

test("a refused password change keeps focus on the button", async ({
  page,
}) => {
  const signup = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Member",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  expect(signup.ok()).toBe(true);
  await page.goto("/settings/security");
  const form = page.getByRole("form", { name: "Change password" });
  await form.getByLabel("Current password").fill(randomUUID());
  await form
    .getByLabel("New password (at least 12 characters)", { exact: true })
    .fill(randomUUID());
  const submit = form.getByRole("button", { name: "Change password" });
  const requests = await hold(page, "**/api/auth/change-password", "POST");
  requests.next();
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect.poll(requests.sent).toBe(1);
  await expect(submit).toBeDisabled();
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  requests.release();
  await expect(form.getByRole("alert")).toContainText(
    "Check your current password",
  );
  await expect(submit).toBeEnabled();
  await expect(submit).toBeFocused();
  expect(requests.sent()).toBe(1);
});
