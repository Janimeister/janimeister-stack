import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";

test("a missing file shows a translated page that recovers on reload", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("language", "fi"));
  let requests = 0;
  // The challenge page loads this file on demand.
  await page.route("**/src/security.tsx*", (route) => {
    requests++;
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("/challenge");
  const heading = page.getByRole("heading", { name: "Sivua ei voitu näyttää" });
  await expect(heading).toBeVisible();
  await expect(page.getByRole("banner")).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  // It does not reload by itself.
  expect(requests).toBe(1);

  await page.unroute("**/src/security.tsx*");
  await page.getByRole("button", { name: "Lataa sivu uudelleen" }).click();
  await expect(
    page.getByRole("heading", { name: "Vahvista kirjautuminen" }),
  ).toBeVisible();
});

test("a render error keeps the header and shows no details", async ({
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
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...account, sessions: null } }),
  );
  await page.goto("/settings/sessions");
  await expect(
    page.getByRole("heading", { name: "This page could not be shown" }),
  ).toBeVisible();
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/null|TypeError/);
});
