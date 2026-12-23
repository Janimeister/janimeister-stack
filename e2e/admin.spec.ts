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

test("a failed request keeps the administration page usable", async ({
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
  const account = await (await page.request.get("/api/me")).json();
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...account, admin: true } }),
  );
  const down = { overview: true, members: true };
  await page.route("**/api/admin", (route) =>
    down.overview
      ? route.fulfill({ status: 500, json: {} })
      : route.fulfill({
          json: {
            stats: { members: 45, activeSessions: 1, suspended: 0 },
            flags: { registration: true, preview: false },
            events: [],
          } satisfies AdminData,
        }),
  );
  await page.route("**/api/admin/members", (route) => {
    const { search, page } = route.request().postDataJSON();
    return down.members
      ? route.fulfill({ status: 500, json: {} })
      : route.fulfill({
          json: {
            total: 45,
            users: [
              {
                id: "u1",
                name: `Member ${search} ${page}`,
                email: "tiina@example.test",
                suspended: false,
                admin: false,
                mfaReset: false,
              },
            ],
          } satisfies AdminMembers,
        });
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const alert = page.getByRole("alert");
  const flag = button("New registrations · On");

  // Nothing has loaded yet.
  await page.goto("/admin");
  await expect(alert).toContainText("Administration unavailable");
  down.overview = false;
  await button("Retry").click();
  await expect(flag).toBeVisible();
  await expect(alert).toHaveText("Could not load members.");
  down.members = false;
  await button("Retry").click();
  await expect(page.getByText("Member  0")).toBeVisible();
  await expect(alert).toHaveCount(0);

  // A page and a search fail.
  down.members = true;
  await button("Next").click();
  await expect(alert).toHaveText("Could not load members.");
  await expect(flag).toBeVisible();
  await expect(button("Previous")).toBeEnabled();
  const search = page.getByLabel("Search by name, email or username");
  await search.fill("tiina");
  await search.press("Enter");
  await expect(alert).toHaveText("Could not load members.");
  await expect(search).toHaveValue("tiina");
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  down.members = false;
  await button("Retry").click();
  await expect(page.getByText("Member tiina 0")).toBeVisible();

  // A background refresh fails.
  down.overview = down.members = true;
  const failed = ["/api/admin", "/api/admin/members"].map((path) =>
    page.waitForResponse(
      (response) => response.url().endsWith(path) && response.status() === 500,
    ),
  );
  await page.evaluate(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
  await Promise.all(failed);
  await expect(alert).toContainText("Could not refresh.");
  await expect(page.getByText("Member tiina 0")).toBeVisible();
  await expect(flag).toBeVisible();
  down.overview = down.members = false;
  await button("Retry").click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByText("Member tiina 0")).toBeVisible();
});
