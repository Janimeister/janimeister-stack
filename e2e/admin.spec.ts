import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import type { AdminData, AdminMembers } from "../shared/contracts";

// Administrators are set in the environment, so the API is simulated here.
// tests/production.test.mjs covers the real API and its access rules.
test("administrators can search members and read activity", async ({
  page,
}) => {
  await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://localhost:5173" },
    data: {
      name: "Boss",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    },
  });
  const requests: unknown[] = [];
  const changes: unknown[] = [];
  let reset = false;
  let fresh = false;
  // Fetched once, because the page may still reload it when the test ends.
  const account = await (await page.request.get("/api/me")).json();
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...account, admin: true } }),
  );
  await page.route("**/api/admin", (route) => {
    if (route.request().method() === "POST") {
      changes.push(route.request().postDataJSON());
      reset = fresh;
      return route.fulfill({ status: fresh ? 200 : 403, json: {} });
    }
    return route.fulfill({
      json: {
        stats: { members: 45, activeSessions: 1, suspended: 0 },
        flags: { registration: true, preview: false },
        events: [
          {
            id: 1,
            actor: "gone-id",
            action: "suspended",
            target: "u1",
            createdAt: new Date(0).toISOString(),
            actorName: null,
            targetName: "Tiina (tiina@example.test)",
          },
        ],
      } satisfies AdminData,
    });
  });
  await page.route("**/api/admin/members", (route) => {
    const input = route.request().postDataJSON();
    requests.push(input);
    const none = input.search === "nobody";
    return route.fulfill({
      json: {
        total: none ? 0 : 45,
        users: none
          ? []
          : [
              {
                id: "u1",
                name: "Member on page " + input.page,
                email: "tiina@example.test",
                suspended: false,
                admin: false,
                mfaReset: !reset,
              },
            ],
      } satisfies AdminMembers,
    });
  });
  await page.goto("/admin");
  await expect(page.getByText("Member on page 0")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Member on page 1")).toBeVisible();
  const search = page.getByLabel("Search by name, email or username");
  await search.fill("tiina");
  await search.press("Enter");
  await expect(page.getByText("Member on page 0")).toBeVisible();
  await page.getByText("Recent admin activity").click();
  await expect(
    page.getByText("suspended · Tiina (tiina@example.test)"),
  ).toBeVisible();
  await expect(page.getByText("gone-id")).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  expect(requests).toEqual([
    { search: "", page: 0 },
    { search: "", page: 1 },
    { search: "tiina", page: 0 },
  ]);
  requests.length = 0;
  const off = page.getByRole("button", {
    name: "Turn off two-factor: tiina@example.test",
  });
  page.once("dialog", (dialog) => dialog.dismiss());
  await off.click();
  expect(changes).toEqual([]);
  page.on("dialog", (dialog) => {
    expect(dialog.message()).toContain("First check who is asking");
    return dialog.accept();
  });
  await off.click();
  await expect(page.getByRole("alert")).toContainText("within five minutes");
  fresh = true;
  await off.click();
  await expect(off).toHaveCount(0);
  expect(changes).toEqual(Array(2).fill({ type: "mfa-reset", id: "u1" }));
  expect(requests).toEqual([{ search: "tiina", page: 0 }]);
  await search.fill("nobody");
  await search.press("Enter");
  await expect(page.getByText("No members found.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  expect(requests.at(-1)).toEqual({ search: "nobody", page: 0 });
});
