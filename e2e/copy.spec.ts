import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";

for (const touch of [true, false])
  test.describe(touch ? "touch screen" : "mouse", () => {
    test.use({ hasTouch: touch });

    test("setup can be finished without scanning", async ({ page }) => {
      // Reading the real clipboard needs a permission that only Chromium has.
      await page.addInitScript(() => {
        let copied: string | null = null;
        Object.defineProperty(navigator.clipboard, "writeText", {
          value: async (text: string) => {
            if (copied === "refuse") throw new Error();
            copied = text;
          },
        });
        Object.assign(window, {
          copied: () => copied,
          refuse: () => (copied = "refuse"),
        });
      });
      const run = (code: string) => page.evaluate<string | null>(code);
      const password = randomUUID();
      const created = await page.request.post("/api/auth/sign-up/email", {
        headers: { origin: "http://localhost:5173" },
        data: {
          name: "Member",
          email: randomUUID() + "@example.test",
          password,
        },
      });
      expect(created.status()).toBe(200);
      await page.goto("/settings/security");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page
        .getByRole("form", { name: "Two-factor authentication" })
        .getByLabel("Current password")
        .fill(password);
      await button("Set up authenticator").click();

      const key = await page.getByTestId("setup-key").innerText();
      const link = page.getByText("Open your authenticator app");
      const uri = new URL((await link.getAttribute("href"))!);
      expect(uri.protocol).toBe("otpauth:");
      expect(uri.searchParams.get("secret")).toBe(key);
      await expect(link).toBeVisible({ visible: touch });

      await button("Copy setup key").press("Enter");
      await expect(page.getByRole("status")).toHaveText(["Copied"]);
      await expect(button("Copy setup key")).toBeFocused();
      expect(await run("copied()")).toBe(key);

      const codes = await page
        .getByTestId("codes")
        .locator("li")
        .allInnerTexts();
      expect(codes).toHaveLength(10);
      await button("Copy recovery codes").click();
      await expect(page.getByRole("status")).toHaveText(["Copied", "Copied"]);
      expect(await run("copied()")).toBe(codes.join("\n"));
      expect(
        (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
      ).toEqual([]);

      await run("refuse()");
      await button("Copy recovery codes").click();
      await expect(page.getByRole("alert")).toHaveText(
        "Could not copy. Select the text and copy it yourself.",
      );
      await expect(page.getByRole("status")).toHaveCount(1);
      // Copying is not submitting, so the setup is still open.
      await expect(button("Confirm enrollment")).toBeVisible();
    });
  });
