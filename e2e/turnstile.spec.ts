import { test, expect } from "@playwright/test";

test("email forms send fresh challenge tokens and recover after errors", async ({
  page,
}) => {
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
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `let count=0;
      window.turnstile={
        render(node,options) {
          const button=document.createElement("button");
          button.type="button";
          button.textContent="Verify "+options.action;
          button.onclick=()=>options.callback(options.action+"-"+(++count));
          node.appendChild(button);
          return node;
        },
        remove(node){node.replaceChildren();}
      };`,
    }),
  );
  const tokens: string[] = [];
  const languages: string[] = [];
  await page.route("**/api/auth/**", (route) => {
    tokens.push(route.request().headers()["x-captcha-response"]);
    languages.push(route.request().headers()["x-language"]);
    return route.fulfill({
      status: 403,
      json: { code: "CHALLENGE_FAILED", message: "Try again" },
    });
  });
  for (const [path, action, label] of [
    ["login", "signin", "Sign in"],
    ["register", "signup", "Create account"],
    ["forgot-password", "recovery", "Send reset link"],
  ]) {
    await page.goto("/" + path);
    const submit = page.getByRole("button", { name: label, exact: true });
    await expect(submit).toBeDisabled();
    await page.getByLabel("Email address").fill("test@example.test");
    if (action === "signup")
      await page.getByLabel("Display name").fill("Member");
    if (action !== "recovery")
      await page
        .getByLabel("Password", { exact: true })
        .fill("only-a-test-value");
    for (const attempt of [1, 2]) {
      await page.getByRole("button", { name: "Verify " + action }).click();
      await submit.click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(submit).toBeDisabled();
      expect(tokens.at(-1)).toBe(action + "-" + attempt);
      expect(languages.at(-1)).toBe("en");
    }
  }
  await page.evaluate(() => localStorage.setItem("language", "fi"));
  await page.goto("/forgot-password");
  await page.locator("input[type=email]").fill("test@example.test");
  await page.getByRole("button", { name: "Verify recovery" }).click();
  await page.getByRole("button", { name: "Lähetä palautuslinkki" }).click();
  await expect.poll(() => languages.at(-1)).toBe("fi");
  expect(tokens.at(-1)).toBe("recovery-1");
});
