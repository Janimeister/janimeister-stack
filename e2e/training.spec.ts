import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Performed, Training } from "../shared/training";
import { register } from "./register";

const origin = "http://localhost:5173";

/** The local date, some days ago. */
function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
const lift = (name: string, kg: number, reps: number[]): Performed => ({
  kind: "strength",
  name,
  sets: reps.map((r) => ({ reps: r, grams: kg * 1000 })),
});
async function put(page: Page, days: number, exercises: Performed[]) {
  const response = await page.request.put(
    "/api/me/training/workouts/" + randomUUID(),
    {
      headers: { origin },
      data: { date: daysAgo(days), effort: null, note: "", exercises },
    },
  );
  expect(response.status()).toBe(204);
}
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

test("a long break is not a workout today", async ({ page }) => {
  await register(page);
  await put(page, 150, [lift("Squat", 60, [5])]);
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByText("Done for today")).toHaveCount(0);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await expect(
    page.getByRole("button", { name: "Save workout" }),
  ).toBeVisible();
});

test("log, change and delete a workout", async ({ page }) => {
  await register(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await accessible(page);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await expect(page).toHaveTitle(/^Log a workout/);
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Add at least one exercise first.",
  );

  await page.getByRole("button", { name: "Squat" }).click();
  await expect(page.getByRole("heading", { name: "Squat" })).toBeFocused();
  const weight = page.getByLabel("Squat, set 1, Weight (kg)");
  const reps = page.getByLabel("Squat, set 1, Reps");
  await weight.fill("heavy");
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Check the marked fields",
  );
  await expect(weight).toBeFocused();
  await expect(reps).toHaveAttribute("aria-invalid", "true");
  await accessible(page);
  // As on a Finnish keyboard.
  await weight.fill("62,5");
  await reps.fill("8");
  await page.getByRole("button", { name: "Add set: Squat" }).click();
  await page.getByLabel("Squat, set 2, Reps").fill("6");

  const search = page.getByLabel("Search or type a new name");
  await search.fill("Rowing machine");
  await page
    .getByRole("button", { name: "Add “Rowing machine” with time" })
    .click();
  await page.getByLabel("Rowing machine, set 1, Time (min)").fill("12:30");
  await page.getByRole("button", { name: "Just right" }).click();
  await page.getByRole("button", { name: "Save workout" }).click();

  await expect(page.getByText("Workout saved")).toBeVisible();
  await expect(page.getByText("Done for today")).toBeVisible();
  const row = page.getByRole("link", { name: /Squat: 62.5 kg × 8, 6/ });
  await expect(row).toContainText("Rowing machine: 12:30 min");
  await row.click();
  await expect(
    page.getByRole("heading", { name: "Edit workout" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Just right" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Remove set 2: Squat" }).click();
  await page
    .getByRole("button", { name: "Remove exercise: Rowing machine" })
    .click();
  await page.getByRole("button", { name: "Save workout" }).click();
  const changed = page.getByRole("link", { name: /Squat: 62.5 kg × 8$/ });
  await expect(changed).toBeVisible();

  await changed.click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete workout" }).click();
  await expect(page.getByText("Workout deleted")).toBeVisible();
  await expect(page.getByText("Log your first workout")).toBeVisible();
});

test("an unfinished workout survives a reload and a failed save", async ({
  page,
}) => {
  await register(page);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await page.getByRole("button", { name: "Push-up" }).click();
  await page.getByLabel("Push-up, set 1, Reps").fill("20");
  await page.reload();
  const reps = page.getByLabel("Push-up, set 1, Reps");
  await expect(reps).toHaveValue("20");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/me/training/workouts/*", async (route) => {
    await pending;
    await route.abort();
  });
  await page.getByRole("button", { name: "Save workout" }).click();
  try {
    await expect(reps).toBeDisabled();
    await expect(page.getByLabel("Note (optional)")).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByRole("alert")).toContainText("Could not save");
  await expect(reps).toBeEditable();
  await expect(reps).toHaveValue("20");

  await page.getByRole("link", { name: "Workouts" }).click();
  await expect(
    page.getByRole("heading", { name: "Unfinished workout" }),
  ).toBeVisible();
  await page.unroute("**/api/me/training/workouts/*");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(
    page.getByRole("link", { name: /Push-up: 20 reps/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Unfinished workout" }),
  ).toBeHidden();

  // The next person on this device must not find one.
  await page.getByRole("button", { name: "Log another workout" }).click();
  await page.getByRole("button", { name: "Plank" }).click();
  const drafts = () =>
    page.evaluate(
      () => Object.keys(localStorage).filter((k) => /draft/.test(k)).length,
    );
  expect(await drafts()).toBe(1);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await drafts()).toBe(0);
});

test("the app suggests the usual workout and shows insights", async ({
  page,
}) => {
  await register(page);
  for (let week = 6; week >= 1; week--) {
    await put(page, week * 7, [
      lift("Deadlift", 100, [5, 5]),
      lift("Barbell row", 50, [8]),
    ]);
    await put(page, week * 7 - 3, [lift("Bench press", 60 - week, [8])]);
  }
  await page.goto("/dashboard");
  await expect(
    page.getByText("You usually do this on this day of the week."),
  ).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Start this workout" }).click();
  await expect(page.getByText(/^Last time: 100 kg × 5, 5/)).toBeVisible();
  await expect(page.getByLabel("Deadlift, set 1, Weight (kg)")).toHaveValue(
    "102.5",
  );
  await expect(page.getByLabel("Barbell row, set 1, Reps")).toHaveValue("8");
  await expect(page.getByText("Last workout · 100 kg × 5")).toHaveCount(2);
  // The learned choices come before the starter exercises.
  await expect(
    page.getByRole("button", { name: /^(Bench press|Squat)$/ }).first(),
  ).toHaveText("Bench press");

  await page.getByRole("link", { name: "Insights" }).click();
  await expect(page.getByText("New best: Bench press")).toBeVisible();
  await expect(page.getByText("Levelled off: Deadlift")).toBeVisible();
  await page
    .getByRole("button", {
      name: "Don't show this kind: Levelled off: Deadlift",
    })
    .click();
  await expect(page.getByText(/^Levelled off/)).toHaveCount(0);
  await expect(page.getByText("New best: Bench press")).toBeVisible();
  await page.getByRole("button", { name: "Show hidden kinds again" }).click();
  await expect(page.getByText("Levelled off: Deadlift")).toBeVisible();

  await page.getByLabel("Exercise").selectOption("Bench press");
  const progress = page.locator("section", {
    has: page.getByRole("heading", { name: "Progress", exact: true }),
  });
  await progress.getByRole("img").press("ArrowLeft");
  await expect(progress.locator(".chart-tip")).toContainText("73.5 kg");
  await progress.getByText("Show as a table").click();
  await expect(progress.getByRole("row")).toHaveCount(7);
  await accessible(page);
  await page.getByLabel("Theme").selectOption("dark");
  await accessible(page);

  await progress.getByText("Rename exercise").click();
  await progress.getByLabel("New name").fill("deadlift");
  await progress.getByRole("button", { name: "Rename" }).click();
  await expect(progress.getByRole("alert")).toContainText("already have");
  await progress.getByLabel("New name").fill("Dumbbell press");
  await progress.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByText("New best: Dumbbell press")).toBeVisible();
});

test("the pages fit a small phone in Finnish", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await register(page);
  await put(page, 3, [lift("Kulmasoutu käsipainolla vuorotellen", 22.5, [12])]);
  await page.getByRole("button", { name: "FI · Suomi" }).click();
  await expect(page.getByText("Ehdotus tälle päivälle")).toBeVisible();
  const fits = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  await fits();
  await page.getByRole("button", { name: "Aloita tämä treeni" }).click();
  await expect(page.getByLabel(/sarja 1, Paino \(kg\)/)).toHaveValue("22,5");
  await fits();
  await page.getByRole("link", { name: "Oivallukset" }).click();
  await expect(page.getByText("Treenejä viikossa")).toBeVisible();
  await fits();
});

test("the AI coach shows only when it is on, and asks only on request", async ({
  page,
}) => {
  await register(page);
  await put(page, 2, [lift("Squat", 60, [5])]);
  await page.goto("/insights");
  await expect(page.getByText("Workouts per week")).toBeVisible();
  await expect(page.getByText("AI coach")).toHaveCount(0);

  // The development server has no key, so stand in for the Worker.
  let coach: Training["coach"] = { left: 3, review: null };
  let answer = 502;
  let asked = 0;
  await page.route("**/api/me/training?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), coach } });
  });
  await page.route("**/api/me/training/coach", async (route) => {
    asked++;
    if (answer === 204)
      coach = {
        left: 2,
        review: {
          created: new Date().toISOString(),
          summary: "You squatted <b>60 kg</b>.",
          tips: [{ title: "Squat again", detail: "Repeat it on Monday." }],
        },
      };
    await route.fulfill({ status: answer });
  });
  await page.reload();
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "AI coach" }),
  });
  await expect(card).toContainText("Asking sends your last 20 workouts");
  expect(asked).toBe(0);
  await card.getByRole("button", { name: "Ask for a review" }).click();
  await expect(card.getByRole("alert")).toBeVisible();
  answer = 204;
  await card.getByRole("button", { name: "Ask for a review" }).click();
  // Shown as text and never as HTML.
  await expect(card.getByText("You squatted <b>60 kg</b>.")).toBeVisible();
  await expect(card.getByText("Squat again")).toBeVisible();
  await expect(card.getByText("Reviews left today: 2")).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
  expect(asked).toBe(2);
  await accessible(page);
});

test("checked sets survive reload and only performed sets enter history", async ({
  page,
}) => {
  await register(page);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await page.getByRole("button", { name: "Squat" }).click();
  await page.getByLabel("Squat, set 1, Reps").fill("8");
  const done = page.getByRole("checkbox", { name: "Completed set 1 of Squat" });
  await done.check();
  await page.getByRole("button", { name: "Add set: Squat" }).click();
  await expect(page.getByLabel("Completed set 2 of Squat")).not.toBeChecked();
  await page.getByLabel("Search or type a new name").fill("Running");
  await page.getByRole("button", { name: "Running", exact: true }).click();
  await page.getByLabel("Running, set 1, Time (min)").fill("12");
  await page.getByLabel("Completed set 1 of Running").check();
  await page.reload();
  await expect(done).toBeChecked();
  await expect(page.getByText("2 of 3 sets complete")).toBeVisible();
  await done.uncheck();
  const save = page.getByRole("button", { name: "Save workout" });
  page.once("dialog", (d) => d.dismiss());
  await save.click();
  await expect(done).not.toBeChecked();
  page.once("dialog", (d) => d.accept());
  await save.click();
  await page.getByRole("link", { name: /Running: 12 min/ }).click();
  await expect(
    page.getByRole("heading", { name: "Edit workout" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Squat" })).toHaveCount(0);
});

test("rest follows a checked set across reloads", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await page.getByRole("button", { name: "Squat" }).click();
  const box = page.getByLabel("Completed set 1 of Squat");
  // The choice only appears once it matters.
  const rest = page.getByLabel("Rest after each set");
  await expect(rest).toHaveCount(0);
  await box.check();
  await expect(rest).toHaveValue("90");
  const timer = page.getByRole("timer");
  await expect(timer).toBeVisible();
  await page.reload();
  await expect(timer).toBeVisible();
  await page.getByText("+30 s").click();
  await page.getByText("Skip rest").click();
  await expect(timer).toHaveCount(0);
  await rest.selectOption("0");
  await box.uncheck();
  await box.check();
  await expect(timer).toHaveCount(0);
});

test("a paused duration can be corrected and saved", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await page.getByRole("button", { name: "Squat" }).click();
  await page.getByLabel("Squat, set 1, Reps").fill("5");
  await expect(page.getByLabel("Duration (min)")).toHaveValue("");
  // The first finished set starts the stopwatch.
  await page.getByLabel("Completed set 1 of Squat").check();
  await page.getByText("Pause timing").click();
  await page.getByLabel("Duration (min)").fill("42:30");
  await page.getByRole("button", { name: "Save workout" }).click();
  await page.getByRole("link", { name: /00:42:30/ }).click();
  await expect(page.getByLabel("Duration (min)")).toHaveValue("42:30");
});

test("offline saves sync on return to Workouts", async ({ page, context }) => {
  await register(page);
  await page.goto("/settings/training");
  await page.getByText("Enable offline logging").click();
  await page.getByRole("link", { name: "Workouts" }).click();
  await page.getByRole("button", { name: "Log a workout" }).click();
  await page.getByRole("button", { name: "Squat" }).click();
  await page.getByLabel("Squat, set 1, Reps").fill("11");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(page).toHaveURL(/dashboard$/);
  await expect(
    page.getByRole("link", { name: /Squat: 11 reps/ }),
  ).toBeVisible();
});

test("a new personal best is celebrated once", async ({ page }) => {
  await register(page);
  await put(page, 3, [lift("Pull-up", 0, [6])]);
  await page.goto("/dashboard");
  await page.getByText("Start this workout").click();
  await page.getByLabel("Pull-up, set 1, Reps").fill("8");
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.getByText("Personal best!")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Done for today")).toBeVisible();
  await expect(page.getByText("Personal best!")).toHaveCount(0);
});

test("start a saved template with fresh sets", async ({ page }) => {
  await register(page);
  await page.getByText("Log a workout", { exact: true }).click();
  await page.getByRole("button", { name: "Squat" }).click();
  await page.getByLabel("Squat, set 1, Reps").fill("5");
  await page.getByLabel("Completed set 1 of Squat").check();
  await page.getByText("Save as template").click();
  await page.getByLabel("Template name").fill("Monday");
  await page.getByText("Create template").click();
  await expect(page.getByText("Template saved")).toBeVisible();
  await page.getByRole("button", { name: "Save workout" }).click();
  await page.getByText("Start template").click();
  await expect(page.getByLabel("Squat, set 1, Reps")).toHaveValue("5");
  await expect(page.getByLabel("Completed set 1 of Squat")).not.toBeChecked();
});

test("calendar counts and muscle group choices", async ({ page }) => {
  await register(page);
  await put(page, 0, [lift("Custom lift", 40, [6, 6])]);
  await page.goto("/insights");
  await expect(page.getByRole("img", { name: /Workouts: 1$/ })).toHaveCount(1);
  await page.getByText("Adjust groups on this device").click();
  await page
    .getByRole("combobox", { name: "Custom lift", exact: true })
    .selectOption("Arms");
  await page.reload();
  await expect(page.getByText("Arms", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("2 sets · 100%")).toBeVisible();
});

test("CSV preview and repeat import", async ({ page }) => {
  await register(page);
  await page.goto("/settings/training");
  await expect(
    page.getByRole("heading", { name: "Import workouts" }),
  ).toBeVisible();
  await accessible(page);
  const choose = (rows: string) =>
    page.getByLabel("Workout CSV").setInputFiles({
      name: "log.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Date,Workout Name,Exercise Name,Weight,Reps" + rows),
    });
  await choose("\n2025-01-01,A,Squat,75,5\n2025-01-01,A,Squat,75,x");
  await page.getByText("Preview CSV").click();
  await expect(page.getByRole("alert")).toContainText("row 3");
  await choose("\n2025-01-01,A,Squat,75,5\n2025-01-01,A,Squat,75,0");
  await page.getByText("Preview CSV").click();
  await expect(page.getByText(/nothing was done: 1/)).toBeVisible();
  await page.getByLabel("Workout CSV").setInputFiles({
    name: "log.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Date,Workout Name,Exercise Name,Weight,Reps\n2025-01-01,A,Squat,75,5",
    ),
  });
  const preview = page.getByText("Preview CSV");
  for (const result of [
    "Imported: 1 · Skipped: 0",
    "Imported: 0 · Skipped: 1",
  ]) {
    await preview.click();
    await page.getByText("Import workouts (1)").click();
    await expect(page.getByText(result)).toBeVisible();
  }
});

test("a workout logged afterwards has no duration", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "Log a workout" }).click();
  await page.getByRole("button", { name: "Squat" }).click();
  await page.getByLabel("Squat, set 1, Reps").fill("5");
  await page.getByRole("button", { name: "Save workout" }).click();
  const row = page.getByRole("link", { name: /Squat: 5 reps/ });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("00:");
});

/** Puts a workout in the offline queue, like a save without a connection. */
const queue = (page: Page, date: string, name: string) =>
  page.evaluate(
    ([date, name]) => {
      const user = localStorage.getItem("treeni-offline")!;
      const id = crypto.randomUUID();
      const sets = [{ reps: 5, grams: 0 }];
      const exercises = [{ kind: "strength", name, sets }];
      const input = { date, effort: null, note: "", exercises };
      localStorage.setItem(
        `treeni-pending:${user}:${id}`,
        JSON.stringify({ input, sent: false }),
      );
      return id;
    },
    [date, name],
  );
async function allowOffline(page: Page) {
  await register(page);
  await page.goto("/settings/training");
  await page.getByText("Enable offline logging").click();
}

test("a repeated sync keeps a later change, also from another device", async ({
  page,
}) => {
  await allowOffline(page);
  const id = await queue(page, "2026-01-05", "Lunge");
  // The Worker saves it, but the answer is lost.
  await page.route("**/api/me/training/workouts/*", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.goto("/dashboard");
  await expect(page.getByRole("alert")).toContainText("Could not sync");
  await page.unroute("**/api/me/training/workouts/*");
  const changed = await page.request.put("/api/me/training/workouts/" + id, {
    headers: { origin: "http://localhost:5173" },
    data: {
      date: "2026-01-05",
      effort: null,
      note: "",
      exercises: [
        { kind: "strength", name: "Lunge", sets: [{ reps: 12, grams: 0 }] },
      ],
    },
  });
  expect(changed.status()).toBe(204);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("link", { name: /Lunge/ })).toContainText(
    "12 reps",
  );
  // The message goes away together with what it was about.
  await expect(page.getByText("Could not sync")).toHaveCount(0);
  await expect(page.getByText("Workouts on this device")).toHaveCount(0);
});

test("a change on this device ends a waiting older version", async ({
  page,
}) => {
  await allowOffline(page);
  const id = await queue(page, "2026-01-05", "Lunge");
  await page.route("**/api/me/training/workouts/*", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.goto("/dashboard");
  await expect(page.getByRole("alert")).toContainText("Could not sync");
  await page.unroute("**/api/me/training/workouts/*");
  await page.goto("/workouts/" + id);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete workout" }).click();
  await expect(page.getByText("Log your first workout")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Log your first workout")).toBeVisible();
  await expect(page.getByRole("link", { name: /Lunge/ })).toHaveCount(0);
});

test("a refused workout doesn't hold up others and can be removed", async ({
  page,
}) => {
  await allowOffline(page);
  await queue(page, "2099-01-01", "Deadlift");
  for (const name of ["Lunge", "Dip", "Curl"])
    await queue(page, "2026-01-05", name);
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /reps/ })).toHaveCount(3);
  await expect(page.getByRole("alert")).toContainText("could not be accepted");
  await expect(page.getByText("Deadlift: 5 reps")).toBeVisible();
  await accessible(page);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove from this device" }).click();
  await expect(page.getByText("Workouts on this device")).toHaveCount(0);
  await page.goto("/settings/training");
  await page.getByText("Disable offline logging").click();
  await expect(page.getByText("Enable offline logging")).toBeVisible();
});

test("a list that loads during a sync still shows the synced workout", async ({
  page,
}) => {
  await allowOffline(page);
  await queue(page, "2026-01-05", "Lunge");
  // A list is read before the sync, and arrives after it.
  let read!: () => void;
  const listed = new Promise<void>((resolve) => (read = resolve));
  let puts = 0;
  await page.route(/\/api\/me\/training\/workouts/, async (route) => {
    if (route.request().method() === "PUT") {
      await listed;
      // React starts loads twice during development. Wait for both.
      await new Promise((resolve) => setTimeout(resolve, 300));
      puts++;
      return route.continue();
    }
    if (puts) return route.continue();
    const response = await route.fetch();
    read();
    await expect.poll(() => puts).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    // The page may have given up on this one, as it should.
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /Lunge: 5 reps/ })).toBeVisible();
});
