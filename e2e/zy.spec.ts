import { test } from "@playwright/test";
const NAME = "default";
test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  },
});
for (let run = 0; run < 330; run++)
  test("again " + run, async ({ page }) => {
    const off = false;
    await page.addInitScript((off) => {
      const w = window as unknown as { log: string[] };
      w.log = [];
      const at = () => Math.round(performance.now());
      for (const type of [
        "pointerdown",
        "mousedown",
        "mouseup",
        "click",
        "blur",
        "focus",
        "input",
        "submit",
      ])
        addEventListener(
          type,
          (e) => {
            const el = e.target as Element;
            w.log.push(
              `${type} ${at()} ${el === (window as unknown) ? "WINDOW" : (el.tagName ?? "DOC") + " " + (el.textContent ?? "").slice(0, 12)}`,
            );
          },
          true,
        );
      if (off)
        new MutationObserver(() => {
          for (const i of document.querySelectorAll("input"))
            if (i.autocomplete !== "off") i.autocomplete = "off";
        }).observe(document, { childList: true, subtree: true });
    }, off);
    await page.route("**/api/providers", (r) =>
      r.fulfill({
        json: {
          local: false,
          email: true,
          github: false,
          google: false,
          turnstile: "k",
        },
      }),
    );
    await page.route("https://challenges.cloudflare.com/**", (r) =>
      r.fulfill({
        contentType: "application/javascript",
        body: `
      let count = 0; const at = () => Math.round(performance.now());
      window.turnstile = { render(node, o) { window.log.push("RENDER " + at()); const b = document.createElement("button"); b.type = "button"; b.textContent = "Robot check"; b.onclick = () => { window.log.push("CALLBACK " + at()); o.callback("a" + ++count); }; node.appendChild(b); return node; }, remove(n) { window.log.push("REMOVE " + at()); n.replaceChildren(); } };`,
      }),
    );
    await page.route("**/api/auth/request-password-reset", (r) =>
      r.fulfill({ json: { status: true } }),
    );
    await page.goto("/forgot-password");
    const email = page.locator("input[type=email]");
    const send = page.getByRole("button", { name: "Send reset link" });
    const check = page.getByRole("button", { name: "Robot check" });
    await email.fill("membr@example.test");
    await check.click();
    await send.click();
    for (let i = 0; i < 4; i++) {
      await page.getByRole("button", { name: "Try again" }).click();
      await email.fill("member@example.test");
      await page.evaluate(
        (i) =>
          (window as unknown as { log: string[] }).log.push("== check " + i),
        i,
      );
      await check.click();
      await page.waitForTimeout(100);
      if (!(await send.isEnabled())) {
        await page.waitForTimeout(1000);
        const late = await send.isEnabled();
        const log = await page.evaluate(
          () => (window as unknown as { log: string[] }).log,
        );
        await check.click();
        await page.waitForTimeout(200);
        console.log(
          `ZZLOST ${NAME} run ${run} round ${i} late=${late} second=${await send.isEnabled()} ${JSON.stringify(log.slice(-22))}`,
        );
        return;
      }
      await send.click();
    }
    console.log("ZZOK " + NAME);
  });
