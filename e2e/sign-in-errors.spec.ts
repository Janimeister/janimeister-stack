import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const limited = "Too many attempts. Wait a minute, then try again.";
const broken = "Request failed. Please try again later.";

/** Only a refusal by the Worker may blame what the user typed. */
async function check(
  page: Page,
  path: string,
  button: string,
  refusal: string,
) {
  let status = 0;
  await page.route("**/api/auth/" + path, (route) =>
    status
      ? route.fulfill({ status, json: { message: "Refused" } })
      : route.abort("internetdisconnected"),
  );
  const submit = page.getByRole("button", { name: button, exact: true });
  for (const [next, message] of [
    [401, refusal],
    [429, limited],
    [400, refusal],
    [500, broken],
    [403, refusal],
    [0, broken],
  ] as const) {
    status = next;
    await submit.click();
    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(submit).toBeEnabled();
  }
}

test("sign-in and registration", async ({ page }) => {
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: true, github: true, google: false },
    }),
  );
  const fill = async () => {
    await page.getByLabel("Email address").fill("member@example.test");
    await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  };
  await page.goto("/login");
  await fill();
  const wrong = "Check your email and password and try again.";
  await check(page, "sign-in/email", "Sign in", wrong);
  const start = "Could not start sign-in. Please try again.";
  await check(page, "sign-in/social", "Continue with GitHub", start);

  await page.goto("/register");
  await page.getByLabel("Display name").fill("Member");
  await fill();
  const taken = "Could not create this account. Try another email.";
  await check(page, "sign-up/email", "Create account", taken);
});

test("a new sign-in attempt clears previous feedback", async ({ page }) => {
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: true, github: true, google: false },
    }),
  );
  await page.goto("/login?verified=1");
  const notice = page.getByText("Email verified. You can now sign in.");
  const alert = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await page.getByLabel("Email address").fill("member@example.test");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());

  for (const [path, name, message] of [
    [
      "sign-in/email",
      "Sign in",
      "Check your email and password and try again.",
    ],
    [
      "sign-in/social",
      "Continue with GitHub",
      "Could not start sign-in. Please try again.",
    ],
    [
      "passkey/generate-authenticate-options",
      "Sign in with a passkey",
      "Passkey sign-in was cancelled or failed.",
    ],
  ] as const) {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/auth/" + path + "**", async (route) => {
      await pending;
      await route.fulfill({ status: 401, json: { message: "Refused" } });
    });
    const button = page.getByRole("button", { name, exact: true });
    await button.click();
    try {
      const busy = page.getByRole("button", { name: "Please wait…" });
      await expect(busy).toBeDisabled();
      await expect(notice).toHaveCount(0);
      await expect(alert).toHaveCount(0);
    } finally {
      release();
    }
    await expect(alert).toHaveText(message);
    await expect(button).toBeEnabled();
  }
});

test("second factor", async ({ page }) => {
  const wrong = "Invalid or expired code. Try again or restart sign-in.";
  await page.goto("/challenge");
  await page.getByLabel("Authenticator code").fill("123456");
  await check(page, "two-factor/verify-totp", "Verify", wrong);
  await page.getByRole("button", { name: "Use recovery code" }).click();
  await page.getByLabel("Recovery code").fill("a-code");
  await check(page, "two-factor/verify-backup-code", "Verify", wrong);

  // tests/production.test.mjs checks when the Worker answers this.
  await page.route("**/api/auth/two-factor/*", (route) =>
    route.fulfill({
      status: 429,
      json: { code: "ACCOUNT_TEMPORARILY_LOCKED", message: "Locked" },
    }),
  );
  const locked = "Too many wrong codes. Wait 15 minutes, then try again.";
  const verify = page.getByRole("button", { name: "Verify", exact: true });
  await verify.click();
  await expect(page.getByRole("alert")).toHaveText(locked);
  await page.getByRole("button", { name: "Use authenticator" }).click();
  await page.getByLabel("Authenticator code").fill("123456");
  await verify.click();
  await expect(page.getByRole("alert")).toHaveText(locked);
});

test("second-factor actions wait for each other", async ({ page }) => {
  await page.goto("/challenge");
  await page.getByLabel("Authenticator code").fill("123456");
  const verify = page.getByRole("button", { name: "Verify" });
  const cancel = page.getByRole("button", { name: "Cancel" });
  const toggle = page.getByRole("button", { name: "Use recovery code" });
  const alert = page.getByRole("alert");

  for (const [action, path, message] of [
    [verify, "two-factor/verify-totp", broken],
    [cancel, "sign-out", "Sign out failed. Try again."],
    [verify, "two-factor/verify-totp", broken],
  ] as const) {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/api/auth/" + path,
      async (route) => {
        await pending;
        await route.fulfill({ status: 500, json: { message: "Failed" } });
      },
      { times: 1 },
    );
    await action.click();
    try {
      await expect(alert).toHaveCount(0);
      for (const button of [verify, cancel, toggle]) {
        await expect(button).toBeDisabled();
      }
    } finally {
      release();
    }
    await expect(alert).toHaveText(message);
    for (const button of [verify, cancel, toggle]) {
      await expect(button).toBeEnabled();
    }
  }
});

test("cancelling the second factor", async ({ page }) => {
  let failing = true;
  let status = 500;
  // The session waits for its second factor until it is signed out.
  await page.route("**/api/me", (route) =>
    route.fulfill({ status: failing ? 403 : 401, json: {} }),
  );
  await page.route("**/api/auth/sign-out", (route) =>
    failing && !status
      ? route.abort("internetdisconnected")
      : route.fulfill({
          status: failing ? status : 200,
          json: { success: !failing },
        }),
  );
  await page.goto("/challenge");
  const cancel = page.getByRole("button", { name: "Cancel" });
  const alert = page.getByRole("alert");
  await page.getByLabel("Authenticator code").fill("123456");
  for (status of [500, 0]) {
    await cancel.click();
    await expect(alert).toHaveText("Sign out failed. Try again.");
    await expect(cancel).toBeEnabled();
    // A new page would have emptied the field.
    await expect(page.getByLabel("Authenticator code")).toHaveValue("123456");
  }
  failing = false;
  await cancel.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Welcome back",
  );
});

test("password recovery", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill("member@example.test");
  await check(page, "request-password-reset", "Send reset link", broken);
  await page.goto("/reset-password?token=test");
  await page.getByLabel("New password").fill(randomUUID());
  const expired = "Invalid or expired link. Request a new link";
  await check(page, "reset-password", "Save password", expired);
});

test("an expired reset link leads to a new one", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const alert = page.getByRole("alert");
  const again = alert.getByRole("link", { name: "Request a new link" });
  // The Worker refuses this token.
  await page.goto("/reset-password?token=expired");
  await expect(alert).toHaveCount(0);
  await page.getByLabel("New password").fill(randomUUID());
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(again).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  await again.click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(alert).toHaveCount(0);

  // Without a token there is nothing to try.
  await page.goto("/reset-password");
  await expect(again).toBeVisible();
  await expect(page.getByRole("button", { name: "Save password" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(alert).toHaveText(
    "Linkki on virheellinen tai vanhentunut. Pyydä uusi linkki",
  );
});

test("authenticator setup", async ({ page }) => {
  const password = randomUUID();
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: { name: "Member", email: randomUUID() + "@example.test", password },
  });
  await page.goto("/settings/security");
  await page
    .getByRole("form", { name: "Two-factor authentication" })
    .getByLabel("Current password")
    .fill(password);
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  await page.getByLabel("Authenticator code").fill("123456");
  const wrong = "Check the code and try again.";
  await check(page, "two-factor/verify-totp", "Confirm enrollment", wrong);
  await expect(page.getByTestId("setup-key")).toBeVisible();
});

test("retry after failed and empty provider lookups", async ({ page }) => {
  let answer = 503;
  await page.route("**/api/providers", (route) =>
    route.fulfill({
      status: answer,
      json: { local: false, email: false, github: false, google: false },
    }),
  );
  await page.goto("/login");
  const advice = page.getByText(
    "Ask the site owner to configure a sign-in provider.",
  );
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(page.getByRole("alert")).toHaveText(broken);
  await expect(advice).toHaveCount(0);

  answer = 200;
  await retry.click();
  await expect(advice).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.route("**/api/providers", (route) =>
    route.fulfill({
      json: { local: true, email: true, github: false, google: false },
    }),
  );
  await retry.click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(advice).toHaveCount(0);
});
