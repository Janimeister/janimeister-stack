import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Mail is off in these tests, so the Worker's answers are simulated.
// tests/production.test.mjs covers the messages that it sends.
for (const text of [
  {
    language: "en",
    email: "Email address",
    send: "Send reset link",
    sent: "If your account has a password, we sent a link to",
    help: "Nothing there? Check the address and your spam folder.",
    again: "Try again",
  },
  {
    language: "fi",
    email: "Sähköpostiosoite",
    send: "Lähetä palautuslinkki",
    sent: "Jos tililläsi on salasana, lähetimme linkin osoitteeseen",
    help: "Eikö viestiä näy? Tarkista osoite ja roskapostikansio.",
    again: "Yritä uudelleen",
  },
])
  test(`a mistyped address can be corrected (${text.language})`, async ({
    page,
  }) => {
    await page.addInitScript(
      (language) => localStorage.setItem("language", language),
      text.language,
    );
    await page.route("**/api/providers", (route) =>
      route.fulfill({
        json: {
          local: false,
          email: true,
          github: false,
          google: false,
          turnstile: "public-key",
        },
      }),
    );
    // Like the real check, each answer works once.
    await page.route("https://challenges.cloudflare.com/**", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `let count = 0;
        window.turnstile = {
          render(node, options) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Robot check";
            button.onclick = () => options.callback("answer-" + ++count);
            node.appendChild(button);
            return node;
          },
          remove(node) { node.replaceChildren(); },
        };`,
      }),
    );
    const requests: unknown[] = [];
    await page.route("**/api/auth/request-password-reset", (route) => {
      const request = route.request();
      requests.push([
        request.postDataJSON().email,
        request.headers()["x-captcha-response"],
      ]);
      return route.fulfill({ json: { status: true } });
    });
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/forgot-password");
    const email = page.getByLabel(text.email);
    const send = page.getByRole("button", { name: text.send });
    const check = page.getByRole("button", { name: "Robot check" });
    const status = page.getByRole("status");

    await expect(status).toBeEmpty();
    const original = await status.evaluateHandle((node) => node);
    async function expectSameStatus() {
      expect(
        await status.evaluate((node, first) => node === first, original),
      ).toBe(true);
    }

    await email.fill("membr@example.test");
    await check.click();
    await send.click();
    await expect(status).toHaveText(text.sent + " membr@example.test");
    await expectSameStatus();
    await expect(status).not.toContainText(text.help);
    await expect(page.getByText(text.help)).toBeVisible();
    await expect(page.locator("form")).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
    ).toEqual([]);

    await page.getByRole("button", { name: text.again }).click();
    await expect(status).toBeEmpty();
    await expectSameStatus();
    await expect(email).toBeFocused();
    await expect(email).toHaveValue("membr@example.test");
    // The first answer is used up.
    await expect(send).toBeDisabled();
    await email.fill("member@example.test");
    await check.click();
    await send.click();
    await expect(status).toHaveText(text.sent + " member@example.test");
    await expectSameStatus();
    expect(requests).toEqual([
      ["membr@example.test", "answer-1"],
      ["member@example.test", "answer-2"],
    ]);
  });
