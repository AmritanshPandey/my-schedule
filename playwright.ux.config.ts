import { defineConfig, devices } from "@playwright/test";

/**
 * Captures the UX flow guide (npm run ux:guide). Separate from the e2e config
 * so the normal test run never picks these up: they screenshot, they don't assert.
 */
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 3139);
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./tests/ux-guide",
  fullyParallel: true,
  workers: 3,
  reporter: [["list"]],
  timeout: 90_000,
  use: {
    baseURL: BASE_URL,
    actionTimeout: 8_000,
    serviceWorkers: "block",
    ...devices["Desktop Chrome"],
    browserName: "chromium",
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  },
  webServer: {
    command: `npm run dev -- -H 127.0.0.1 -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
