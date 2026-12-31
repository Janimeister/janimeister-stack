import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { preview, type PreviewServer } from "vite";
import { register } from "./register";

// The service worker is only in the build, and Cloudflare's rules for files
// decide what it can keep. So this opens the last build with those rules, and
// takes only the API from the development server.
const api = "http://localhost:5173";
let server: PreviewServer;
let built: string;

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "The workflow for other browsers has no build.",
);

test.beforeAll(async () => {
  if (!existsSync(".cloudflare/output/v1/workers/default/assets/sw.js"))
    throw new Error("Run npm run build first. This tests the last build.");
  server = await preview({ preview: { port: 5180 }, logLevel: "error" });
  built = server.resolvedUrls!.local[0].replace(/\/$/, "");
});
test.afterAll(() => server?.close());

test("the installed app opens, logs and discards without a connection", async ({
  page,
  context,
}) => {
  // Cookies don't depend on the port, so this also signs in to the build.
  await register(page);
  // Answers from here would also arrive without a connection.
  let online = true;
  await page.route(built + "/api/**", async (route) => {
    if (!online) return route.abort("internetdisconnected");
    const request = route.request();
    const response = await route.fetch({
      url: api + request.url().slice(built.length),
      headers: { ...(await request.allHeaders()), origin: api },
    });
    await route.fulfill({ response });
  });
  await page.goto(built + "/settings/training");
  await page.getByText("Enable offline logging").click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", resolve),
      );
  });

  online = false;
  await context.setOffline(true);
  await page.goto(built + "/dashboard");
  const form = page.getByRole("heading", { name: "Log a workout" });
  await expect(form).toBeVisible();

  const reps = page.getByLabel("Squat, set 1, Reps");
  await page.getByRole("button", { name: "Squat" }).click();
  await reps.fill("7");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Discard workout" }).click();
  await expect(reps).toHaveCount(0);
  await page.reload();
  await expect(form).toBeVisible();
  await expect(reps).toHaveCount(0);

  await page.getByRole("button", { name: "Squat" }).click();
  await reps.fill("9");
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(
    page.getByRole("heading", { name: "Saved on this device" }),
  ).toBeVisible();

  online = true;
  await context.setOffline(false);
  await expect(page.getByRole("link", { name: /Squat: 9 reps/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Squat: 7 reps/ })).toHaveCount(
    0,
  );
});
