import { expect, test } from "@playwright/test";
for (let run = 0; run < 1600; run++)
  test("lost click " + run, async ({ page }) => {
    await page.route("**/api/providers", (route) =>
      route.fulfill({ json: { local: false, email: true, github: false, google: false, turnstile: "k" } }),
    );
    await page.route("https://challenges.cloudflare.com/**", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.log.push("script " + Math.round(performance.now()));
        window.turnstile={ render(node,o){ const b=document.createElement("button"); b.type="button"; b.textContent="Verify"; b.onclick=()=>o.callback("x"); node.appendChild(b); window.log.push("render " + Math.round(performance.now()) + " y=" + Math.round(b.getBoundingClientRect().y)); return node; }, remove(n){ window.log.push("remove"); n.replaceChildren(); } };`,
      }),
    );
    await page.addInitScript(() => {
      const w = window as unknown as { log: string[] };
      w.log = [];
      localStorage.setItem("language", "fi");
      for (const type of ["mousemove", "pointerdown", "mousedown", "mouseup", "click"])
        addEventListener(type, (e) => {
          const m = e as MouseEvent, el = e.target as Element;
          const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Verify");
          w.log.push(`${type} ${Math.round(performance.now())} at ${Math.round(m.clientX)},${Math.round(m.clientY)} on ${el.tagName} ${el.textContent?.slice(0, 20)} verify.y=${b && Math.round(b.getBoundingClientRect().y)}`);
        }, true);
      document.fonts?.addEventListener("loadingdone", () => w.log.push("fonts " + Math.round(performance.now())));
      addEventListener("load", () => w.log.push("load " + Math.round(performance.now())));
    });
    await page.goto("/forgot-password");
    await page.locator("input[type=email]").fill("test@example.test");
    await page.getByRole("button", { name: "Verify" }).click();
    const ok = await page.getByRole("button", { name: "Lähetä palautuslinkki" }).isEnabled({ timeout: 1000 });
    if (!ok) await page.waitForTimeout(1500);
    const later = await page.getByRole("button", { name: "Lähetä palautuslinkki" }).isEnabled();
    const log = await page.evaluate(() => (window as unknown as { log: string[] }).log);
    if (!later) console.log("ZZLOST " + run + " " + JSON.stringify(log));
    else if (run % 400 === 0) console.log("ZZOK " + run + " " + JSON.stringify(log));
    expect(later).toBe(true);
  });
