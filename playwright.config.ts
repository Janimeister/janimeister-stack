import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:5173";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  webServer: {
    command: "npm run dev",
    url: baseURL + "/api/health",
    timeout: 120_000,
  },
});
