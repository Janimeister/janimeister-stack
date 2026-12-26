import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

const headers = { origin: "http://localhost:5173" };
const member = () => ({
  email: randomUUID() + "@example.test",
  password: randomUUID(),
});
const signUp = (request: APIRequestContext, data: ReturnType<typeof member>) =>
  request.post("/api/auth/sign-up/email", {
    headers,
    data: { name: "Member", ...data },
  });
/** The reset form ignores Enter until the sign-in options have loaded. */
const readyToSend = (page: Page) =>
  expect(page.getByRole("button", { name: "Send reset link" })).toBeEnabled();

test("signing out a session keeps the place on the page", async ({
  page,
  playwright,
}) => {
  const data = member();
  await signUp(page.request, data);
  const other = await playwright.request.newContext({
    baseURL: headers.origin,
  });
  for (let i = 0; i < 5; i++)
    await other.post("/api/auth/sign-in/email", { headers, data });
  await other.dispose();
  await page.setViewportSize({ width: 360, height: 400 });
  await page.goto("/settings/sessions");
  const buttons = page.getByRole("button", { name: /^Sign out session/ });
  const heading = page.getByRole("heading", { name: "Active sessions" });
  await expect(buttons).toHaveCount(5);
  await buttons.nth(3).focus();
  await expect(heading).not.toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(buttons).toHaveCount(4);
  await expect(heading).toBeFocused();
  await expect(heading).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(buttons.first()).toBeFocused();

  // Focus that has already left the button stays where it is.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/me/sessions/*", async (route) => {
    await held;
    await route.continue();
  });
  await page.keyboard.press("Enter");
  await expect(buttons.first()).toBeDisabled();
  await buttons.first().blur();
  release();
  await expect(buttons).toHaveCount(3);
  await expect(page.getByText("Session signed out.")).toBeVisible();
  await expect(page.locator(":focus")).toHaveCount(0);
});

test("replaced forms and fields keep the place on the page", async ({
  page,
}) => {
  const data = member();
  await signUp(page.request, data);
  await page.goto("/settings/security");
  const form = page.getByRole("form", { name: "Change password" });
  await form.getByLabel("Current password").fill(data.password);
  await form.getByLabel(/^New password/).fill(randomUUID());
  await page.keyboard.press("Enter");
  await expect(page.getByText("Password changed")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Password", exact: true }),
  ).toBeFocused();

  await page.goto("/forgot-password");
  await page.route("**/api/auth/request-password-reset", (route) =>
    route.fulfill({ json: { status: true } }),
  );
  await page.getByLabel("Email address").fill(data.email);
  await readyToSend(page);
  await page.keyboard.press("Enter");
  await expect(page.getByText("we sent a link to")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Reset password" }),
  ).toBeFocused();
});

test("a delayed reset response leaves focus on the chosen link", async ({
  page,
}) => {
  const endpoint = "**/api/auth/request-password-reset";
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(endpoint, async (route) => {
    await held;
    await route.fulfill({ json: { status: true } });
  });

  await page.goto("/forgot-password");
  const footer = page.getByRole("contentinfo");
  const privacy = footer.getByRole("link", { name: "Privacy" });
  await page.getByLabel("Email address").fill(member().email);
  await readyToSend(page);
  try {
    const pending = page.waitForRequest(endpoint);
    await page.keyboard.press("Enter");
    await pending;
    await privacy.focus();
    await expect(privacy).toBeFocused();
  } finally {
    release();
  }

  await expect(page.getByText("we sent a link to")).toBeVisible();
  await expect(privacy).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(footer.getByRole("link", { name: "Terms" })).toBeFocused();
});
