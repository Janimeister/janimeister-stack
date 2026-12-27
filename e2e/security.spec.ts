import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { TOTP } from "otpauth";
import { checkAccount } from "./check-account";

test("enroll an authenticator and passkey, then verify both login paths", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium can simulate passkeys.");
  const origin = "http://localhost:5173";
  const password = randomUUID();
  const email = randomUUID() + "@example.test";
  const session = await page.context().newCDPSession(page);
  await session.send("WebAuthn.enable");
  await session.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const created = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { name: "Member", email, password },
  });
  expect(created.status()).toBe(200);
  await page.goto("/settings/security");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const message = (text: string) =>
    expect(page.getByRole("status").filter({ hasText: text })).toHaveText(text);
  await button("Add passkey").click();
  await message("Passkey added");
  // The virtual authenticator is unknown, so the browser and time identify it.
  const remove = page.getByRole("button", {
    name: /^Remove passkey: Passkey, Added .+ · Chrome \d+/,
  });
  await expect(remove).toBeVisible();

  // Before enrollment, passkey sign-in returns directly without a challenge.
  await button("Sign out").click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/settings/security");
  await expect(page).toHaveURL(/\/login$/);
  await button("Sign in with a passkey").click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await expect(remove).toBeVisible();

  await page
    .getByRole("form", { name: "Two-factor authentication" })
    .getByLabel("Current password")
    .fill(password);
  await button("Set up authenticator").click();
  const secret = await page.getByTestId("setup-key").innerText();
  // Nothing is on yet.
  await expect(page.locator(".toast")).toHaveCount(0);
  const otp = new TOTP({ secret });
  // Signing in again would lose the setup, so a wrong code does not offer it.
  await page.getByLabel("Authenticator code").fill("000");
  await button("Confirm enrollment").click();
  await expect(page.getByRole("alert")).toHaveText(
    "Check the code and try again.",
  );
  await expect(button("Sign in again")).toHaveCount(0);
  await page.getByLabel("Authenticator code").fill(otp.generate());
  await button("Confirm enrollment").click();
  await expect(button("Disable authenticator")).toBeVisible();
  await message("Two-factor authentication turned on");
  const codes = page.getByRole("form", { name: "Recovery codes" });
  await expect(codes.getByText("Unused codes: 10")).toBeVisible();
  await codes.getByLabel("Current password").fill("not-the-password");
  await button("Create new recovery codes").click();
  await expect(codes.getByRole("alert")).toBeVisible();
  const notice = page.getByRole("status", { name: "Recovery codes" });
  await expect(notice).toBeEmpty();
  await codes.getByLabel("Current password").fill(password);
  await button("Create new recovery codes").click();
  await expect(notice).toHaveText("Your old recovery codes no longer work.");
  await expect(page.getByTestId("codes").getByRole("listitem")).toHaveCount(10);
  await expect(button("Copy recovery codes")).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  // The codes are shown once, so a failed check must not remove them.
  await page.route("**/api/me", (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await checkAccount(page, 500);
  await page.unroute("**/api/me");
  await checkAccount(page, 200);
  const recovery = await page
    .getByTestId("codes")
    .locator("li")
    .first()
    .innerText();
  await button("Sign out").click();
  await button("Sign in with a passkey").click();
  await expect(page).toHaveURL(/\/challenge$/);
  expect((await page.request.get("/api/me")).status()).toBe(403);
  expect((await page.request.get("/api/auth/get-session")).status()).toBe(403);
  expect(
    (
      await page.request.post("/api/auth/revoke-other-sessions", {
        headers: { origin },
        data: {},
      })
    ).status(),
  ).toBe(403);
  // A page opened before the second step opens after it.
  await page.goto("/settings/sessions");
  await expect(page).toHaveURL(/\/challenge$/);
  await button("Use recovery code").click();
  await page.getByLabel("Recovery code").fill(recovery);
  await button("Verify").click();
  await expect(page.getByRole("heading", { name: "Member" })).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/sessions$/);
  await button("Sign out").click();
  await expect(page).toHaveURL(/\/login$/);
  // The page asked for while signed out opens after both steps.
  await page.goto("/settings/security");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  await expect(page).toHaveURL(/\/challenge$/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
  await button("Use recovery code").click();
  await page.getByLabel("Recovery code").fill(recovery);
  await button("Verify").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button("Use authenticator").click();
  await page.getByLabel("Authenticator code").fill(otp.generate());
  await button("Verify").click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await expect(codes.getByText("Unused codes: 9")).toBeVisible();
  await codes.getByLabel("Current password").fill(password);
  await button("Create new recovery codes").click();
  await expect(page.getByTestId("codes")).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("link", { name: "Security" }).click();
  await expect(codes.getByText("Unused codes: 10")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(remove).toHaveCount(0);
  await message("Passkey removed");
  await expect(page.getByRole("heading", { name: "Passkeys" })).toBeFocused();
  await page
    .getByRole("form", { name: "Two-factor authentication" })
    .getByLabel("Current password")
    .fill(password);
  await button("Disable authenticator").click();
  await message("Two-factor authentication turned off");
  // Only the latest message is shown, because they would cover each other.
  await expect(page.locator(".toast")).toHaveCount(1);
  await expect(button("Set up authenticator")).toBeVisible();
});

test("change a password and sign out other devices", async ({
  page,
  browser,
}) => {
  const origin = "http://localhost:5173";
  const password = randomUUID();
  const email = randomUUID() + "@example.test";
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: { name: "Member", email, password },
  });
  const other = await browser.newContext({ baseURL: origin });
  await other.request.post("/api/auth/sign-in/email", {
    headers: { origin },
    data: { email, password },
  });
  expect((await other.request.get("/api/me")).status()).toBe(200);
  await page.goto("/settings/security");
  const form = page.getByRole("form", { name: "Change password" });
  const submit = form.getByRole("button", { name: "Change password" });
  await form.getByLabel("Current password").fill("not-the-password");
  await form.getByLabel("New password").fill(password + "-new");
  await submit.click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Current password").fill(password);
  await submit.click();
  await expect(
    page.getByText("Password changed", { exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel("Current password")).toHaveValue("");
  expect((await page.request.get("/api/me")).status()).toBe(200);
  expect((await other.request.get("/api/me")).status()).toBe(401);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  await other.close();
});

test("passkeys can be told apart in both languages", async ({ page }) => {
  // tests/production.test.mjs covers the real answer.
  const created = "2026-12-24T10:00:00.000Z";
  const passkeys = [
    { id: "1", provider: "Bitwarden", created, name: "Firefox 140 (Windows)" },
    { id: "2", provider: null, created, name: "Safari 19 (iPhone)" },
    { id: "3", provider: null, created: null, name: "Passkey 1/2/2026" },
    { id: "4", provider: null, created: null, name: null },
  ];
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        id: "m",
        name: "Member",
        email: "member@example.test",
        username: null,
        avatar: "moon",
        providers: ["github"],
        providerIds: {},
        admin: false,
        preview: false,
        twoFactorEnabled: false,
        recoveryCodes: null,
        canAddPassword: false,
        passkeys,
        joined: created,
        sessions: [],
      },
    }),
  );
  const removed: unknown[] = [];
  await page.route("**/api/auth/passkey/delete-passkey", (route) => {
    removed.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: true } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/security");
  const questions: string[] = [];
  let agree = false;
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    return agree ? dialog.accept() : dialog.dismiss();
  });
  for (const [locale, remove, unnamed, added, question] of [
    ["en", "Remove passkey", "Passkey", "Added", "Remove this passkey?"],
    [
      "fi",
      "Poista pääsyavain",
      "Pääsyavain",
      "Lisätty",
      "Poistetaanko tämä pääsyavain?",
    ],
  ] as const) {
    if (locale === "fi")
      await page.getByRole("button", { name: "FI · Suomi" }).click();
    // Changing the language reloads the page, so wait for it first.
    const buttons = page.getByRole("button", { name: remove });
    await expect(buttons).toHaveCount(4);
    const time = await page.evaluate(
      ([created, locale]) => new Date(created).toLocaleString(locale),
      [created, locale] as const,
    );
    for (const [index, label] of [
      `Bitwarden, ${added} ${time} · Firefox 140 (Windows)`,
      `${unnamed}, ${added} ${time} · Safari 19 (iPhone)`,
      `${unnamed}, Passkey 1/2/2026`,
      unnamed,
    ].entries())
      await expect(buttons.nth(index)).toHaveAccessibleName(
        `${remove}: ${label}`,
      );
    await expect(
      page.getByText(`${added} ${time} · Safari 19 (iPhone)`),
    ).toBeVisible();
    // The question names the passkey, and cancelling keeps it.
    questions.length = 0;
    await buttons.nth(1).click();
    expect(questions).toHaveLength(1);
    expect(questions[0].split("\n\n").slice(0, 2)).toEqual([
      question,
      `${unnamed}, ${added} ${time} · Safari 19 (iPhone)`,
    ]);
    await expect(buttons.nth(1)).toBeEnabled();
    expect(removed).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);
  }
  agree = true;
  await page.getByRole("button", { name: "Safari 19 (iPhone)" }).click();
  await expect.poll(() => removed).toEqual([{ id: "2" }]);
});

test("the number of unused recovery codes is shown in both languages", async ({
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
  let recoveryCodes = 0;
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: { ...account, twoFactorEnabled: true, recoveryCodes },
    }),
  );
  for (const [language, title, some, none] of [
    [
      "en",
      "Recovery codes",
      "Unused codes: 3",
      "You have no unused codes left.",
    ],
    [
      "fi",
      "Palautuskoodit",
      "Käyttämättömiä koodeja: 3",
      "Sinulla ei ole enää käyttämättömiä koodeja.",
    ],
  ]) {
    await page.addInitScript(
      (language) => localStorage.setItem("language", language),
      language,
    );
    recoveryCodes = 3;
    await page.goto("/settings/security");
    const codes = page.getByRole("form", { name: title });
    await expect(codes.getByText(some, { exact: true })).toBeVisible();
    recoveryCodes = 0;
    await checkAccount(page, 200);
    await expect(codes.getByText(none, { exact: true })).toBeVisible();
    await expect(codes.getByText(some, { exact: true })).toHaveCount(0);
  }
});
