import { expect, test, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";

/** The colors as `[text, background]`. */
const colors = (element: Locator) =>
  element.evaluate((node) => {
    const style = getComputedStyle(node);
    return [style.color, style.backgroundColor];
  });

test.beforeEach(async ({ page }) => {
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Member",
      email: `${randomUUID()}@example.test`,
      password: randomUUID(),
    },
  });
});

test("the chosen avatar stays visible under the pointer", async ({ page }) => {
  await page.goto("/settings/profile");
  const mountains = page.getByRole("button", { name: "mountains" });
  const forest = page.getByRole("button", { name: "forest" });
  await expect(mountains).toHaveAttribute("aria-pressed", "true");
  const chosen = await colors(mountains);
  // The pointer stays on the button after the click.
  await forest.click();
  await expect(forest).toHaveAttribute("aria-pressed", "true");
  expect(await colors(forest)).toEqual(chosen);
});

test("a long name leaves room for the avatar on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/profile");
  const name = "Maximiliana Featherstonehaugh";
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.locator(".banner svg")).toHaveCSS("width", "40px");
});

test("high contrast mode shows buttons and selections", async ({
  page,
  browserName,
}) => {
  test.skip(browserName === "webkit", "WebKit has no such mode.");
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/settings/profile");
  const banner = page.locator(".banner");
  for (const box of [
    page.getByRole("button", { name: "Save changes" }),
    banner,
  ])
    await expect(box).toHaveCSS("border-top-width", "1px");
  await expect(banner).toHaveCSS("background-image", "none");
  const highlight = await page.evaluate(() => {
    const sample = document.body.appendChild(document.createElement("i"));
    sample.style.cssText =
      "forced-color-adjust: none; color: HighlightText; background: Highlight";
    const { color, backgroundColor } = getComputedStyle(sample);
    sample.remove();
    return [color, backgroundColor];
  });
  for (const selected of [
    page.getByRole("button", { name: "mountains" }),
    page.getByRole("link", { name: "Profile" }),
  ]) {
    expect(await colors(selected)).toEqual(highlight);
    // Without this the browser covers the text with a box of its own.
    await expect(selected).toHaveCSS("forced-color-adjust", "none");
    await selected.hover();
    expect(await colors(selected)).toEqual(highlight);
  }
  expect(
    await colors(page.getByRole("link", { name: "Sessions" })),
  ).not.toEqual(highlight);
});
