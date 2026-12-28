import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:5173";
export default defineConfig({
  forbidOnly: Boolean(process.env.CI),
  testDir: "./e2e",
  // Files run side by side, so tests must not change settings that others share.
  workers: 2,
  reporter: "list",
  use: {
    baseURL,
    // No fading, so checks never see a color halfway.
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      // Firefox lists earlier entries under a field, and the next click may
      // only close that list.
      firefoxUserPrefs: { "browser.formfill.enable": false },
    },
  },
  webServer: {
    command: "npm run dev",
    url: baseURL + "/api/health",
    timeout: 120_000,
  },
});
