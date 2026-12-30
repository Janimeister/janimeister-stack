import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import type {
  AdminActivity,
  AdminData,
  AdminMembers,
} from "../shared/contracts";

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
      return route.fulfill(
        fresh
          ? { json: { ok: true } }
          : { status: 403, json: { error: "Sign in again" } },
      );
    }
    return route.fulfill({
      json: {
        stats: { members: 45, activeSessions: 1, suspended: 0 },
        flags: { registration: true, preview: false, ai: false },
        aiReady: false,
      } satisfies AdminData,
    });
  });
  await page.route("**/api/admin/activity", (route) =>
    route.fulfill({
      json: {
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
        before: null,
      } satisfies AdminActivity,
    }),
  );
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
                emailVerified: true,
                username: "tiina_1",
                suspended: false,
                admin: false,
                mfaReset: !reset,
              },
              {
                id: "u2",
                name: "Away",
                email: "away@example.test",
                emailVerified: false,
                username: null,
                suspended: true,
                admin: false,
                mfaReset: false,
              },
            ],
      } satisfies AdminMembers,
    });
  });
  await page.goto("/admin");
  await expect(page.getByText("Member on page 0")).toBeVisible();
  // The first member has a username. The second has no username and two problems.
  await expect(page.getByText("@tiina_1", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Account suspended · Email address not confirmed", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Member on page 1")).toBeVisible();
  const search = page.getByLabel("Search by name, email or username");
  await search.fill("tiina");
  await search.press("Enter");
  await expect(page.getByText("Member on page 0")).toBeVisible();
  await page.getByText("Admin activity").click();
  await expect(
    page.getByText("suspended · Tiina (tiina@example.test)"),
  ).toBeVisible();
  await expect(page.getByText("gone-id")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show older" })).toHaveCount(0);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  expect(requests).toEqual([
    { search: "", page: 0 },
    { search: "", page: 1 },
    { search: "tiina", page: 0 },
  ]);
  requests.length = 0;
  for (const name of [
    "Suspend: tiina@example.test",
    "Reactivate: away@example.test",
  ])
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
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
  await expect(
    page.getByRole("button", { name: "Sign in again" }),
  ).toBeVisible();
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
  // The status to fail with, or 0.
  const down = { overview: 500, members: 500 };
  await page.route("**/api/admin", (route) =>
    down.overview
      ? route.fulfill({ status: down.overview, json: {} })
      : route.fulfill({
          json: {
            stats: { members: 45, activeSessions: 1, suspended: 0 },
            flags: { registration: true, preview: false, ai: false },
            aiReady: false,
          } satisfies AdminData,
        }),
  );
  await page.route("**/api/admin/members", (route) => {
    const { search, page } = route.request().postDataJSON();
    return down.members
      ? route.fulfill({ status: down.members, json: {} })
      : route.fulfill({
          json: {
            total: 45,
            users: [
              {
                id: "u1",
                name: `Member ${search} ${page}`,
                email: "tiina@example.test",
                emailVerified: true,
                username: "tiina_1",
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
  down.overview = 0;
  await button("Retry").click();
  await expect(flag).toBeVisible();
  await expect(alert).toHaveText("Could not load members.");
  down.members = 0;
  await button("Retry").click();
  await expect(page.getByText("Member  0")).toBeVisible();
  await expect(alert).toHaveCount(0);

  // A page and a search fail.
  down.members = 500;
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
  down.members = 0;
  await button("Retry").click();
  await expect(page.getByText("Member tiina 0")).toBeVisible();

  // A background refresh fails.
  down.overview = down.members = 500;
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
  down.overview = down.members = 0;
  await button("Retry").click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByText("Member tiina 0")).toBeVisible();

  // Access is refused, while the account check still says administrator.
  for (const [read, status] of [
    ["overview", 403],
    ["members", 403],
    ["members", 401],
  ] as const) {
    down[read] = status;
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(alert).toContainText("Administration unavailable");
    await expect(page.getByText("tiina@example.test")).toHaveCount(0);
    await expect(flag).toHaveCount(0);
    await expect(search).toHaveCount(0);

    // Another kind of failure must not bring back what was loaded before.
    down[read] = 500;
    const path = read === "overview" ? "/api/admin" : "/api/admin/members";
    const answer = page.waitForResponse(
      (response) => response.url().endsWith(path) && response.status() === 500,
    );
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await (await answer).finished();
    // Long enough for the page to show the result.
    await page.waitForTimeout(300);
    await expect(alert).toContainText("Administration unavailable");
    await expect(page.getByText("tiina@example.test")).toHaveCount(0);
    await expect(flag).toHaveCount(0);
    down[read] = status;

    // Trying again checks the account too, and shows nothing old meanwhile.
    const checked = page.waitForRequest("**/api/me");
    await button("Retry").click();
    await checked;
    await expect(alert).toContainText("Administration unavailable");
    await expect(page.getByText("tiina@example.test")).toHaveCount(0);
    down[read] = 0;
    await button("Retry").click();
    await expect(page.getByText("Member tiina 0")).toBeVisible();
    await expect(search).toHaveValue("tiina");
    await expect(alert).toHaveCount(0);
  }
});

test("administrators can read older activity", async ({ page }) => {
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
  await page.route("**/api/admin", (route) =>
    route.fulfill({
      json: {
        stats: { members: 0, activeSessions: 1, suspended: 0 },
        flags: { registration: true, preview: false, ai: false },
        aiReady: false,
      } satisfies AdminData,
    }),
  );
  await page.route("**/api/admin/members", (route) =>
    route.fulfill({ json: { total: 0, users: [] } satisfies AdminMembers }),
  );
  let status = 500;
  const asked: string[] = [];
  await page.route("**/api/admin/activity*", (route) => {
    const { search } = new URL(route.request().url());
    asked.push(search);
    if (status !== 200) return route.fulfill({ status, json: {} });
    const [target, before] = search ? ["old", null] : ["new", 7];
    return route.fulfill({
      json: {
        events: [
          {
            id: before ?? 1,
            actor: "boss",
            action: "suspended",
            target,
            createdAt: new Date(0).toISOString(),
            actorName: null,
            targetName: null,
          },
        ],
        before,
      } satisfies AdminActivity,
    });
  });
  await page.goto("/admin");
  const summary = page.getByText("Admin activity");
  await expect(summary).toBeVisible();
  await expect(page.getByText("No members found.")).toBeVisible();
  // Nothing is asked for before the history is opened.
  expect(asked).toEqual([]);

  // The rest of the page works without the history.
  await summary.click();
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("Could not load activity. Try again.");
  await expect(
    page.getByRole("button", { name: "New registrations · On" }),
  ).toBeVisible();
  status = 200;
  await page.getByRole("button", { name: "Retry" }).click();
  const rows = page.getByRole("listitem");
  await expect(rows).toContainText(["suspended · new"]);
  await expect(alert).toHaveCount(0);

  const progress = page.locator("details").getByRole("status");
  await expect(progress).toHaveText("1 shown.");
  const older = page.getByRole("button", { name: "Show older" });
  status = 500;
  await older.press("Enter");
  await expect(alert).toHaveText("Could not load activity. Try again.");
  await expect(rows).toHaveCount(1);
  await expect(progress).toHaveText("1 shown.");
  await expect(older).toBeFocused();
  status = 200;
  await older.press("Enter");
  await expect(rows).toContainText(["suspended · new", "suspended · old"]);
  await expect(alert).toHaveCount(0);
  await expect(progress).toHaveText("2 shown. End of history.");
  await expect(older).toBeDisabled();
  await expect(older).toBeFocused();
  expect(asked).toEqual(["", "", "?before=7", "?before=7"]);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  // Access is refused, while the account check still says administrator.
  status = 403;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(alert).toContainText("Administration unavailable");
  await expect(rows).toHaveCount(0);
});

test("a failed change is explained next to the button that was pressed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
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
  let answer: { status: number; error: string } | null = null;
  await page.route("**/api/admin", (route) => {
    if (route.request().method() === "POST")
      return answer
        ? route.fulfill({
            status: answer.status,
            json: { error: answer.error },
          })
        : route.abort();
    return route.fulfill({
      json: {
        stats: { members: 20, activeSessions: 1, suspended: 0 },
        flags: { registration: true, preview: false, ai: false },
        aiReady: false,
      } satisfies AdminData,
    });
  });
  await page.route("**/api/admin/members", (route) =>
    route.fulfill({
      json: {
        total: 20,
        users: Array.from({ length: 20 }, (_, i) => ({
          id: "u" + i,
          name: "Member " + i,
          email: "member" + i + "@example.test",
          emailVerified: true,
          username: null,
          suspended: false,
          admin: false,
          mfaReset: true,
        })),
      } satisfies AdminMembers,
    }),
  );
  await page.goto("/admin");
  page.on("dialog", (dialog) => dialog.accept());
  const alert = page.getByRole("alert");
  const row = page.getByRole("listitem").filter({ hasText: "Member 15" });
  const suspend = row.getByRole("button", { name: /^Suspend/ });
  const failed = async (text: string) => {
    await expect(alert).toHaveText(text);
    await expect(alert).toBeInViewport();
  };

  await suspend.click();
  await failed("Request failed. Please try again later.");
  await expect(row.getByRole("alert")).toBeVisible();
  // Refused, but a new sign-in would not help.
  answer = { status: 403, error: "Protected administrator" };
  await row.getByRole("button", { name: /^Turn off two-factor/ }).click();
  await failed("Update failed. Please refresh.");
  await expect(page.getByRole("button", { name: "Sign in again" })).toHaveCount(
    0,
  );
  answer = { status: 403, error: "Sign in again" };
  await row.getByRole("button", { name: /^Turn off two-factor/ }).click();
  await failed(
    "Sign in again with your second factor and retry within five minutes.",
  );
  await expect(
    row.getByRole("button", { name: "Sign in again" }),
  ).toBeInViewport();

  answer = { status: 500, error: "Request failed" };
  await page.getByRole("button", { name: /^Preview banner/ }).click();
  await failed("Request failed. Please try again later.");
  await expect(row.getByRole("alert")).toHaveCount(0);
});
