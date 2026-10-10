import { defineConfig, devices } from "@playwright/test";
import { TIME_ZONE } from "./e2e/support/dates";

/**
 * End-to-end tests: the built web app (frontend/dist) and a real server, driven through phone-
 * sized browsers. Each test starts its own server, so there's no shared webServer or baseURL
 * here; see e2e/support/fixtures.ts. Run them with `pnpm e2e`.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/support/global-setup.ts",
  // Every test has its own server and database, so all of them can run in parallel.
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    locale: "en-US",
    timezoneId: TIME_ZONE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Pixel 7"] } },
    // The closest to iOS Safari, where the app is installed on iPhones.
    { name: "webkit", use: { ...devices["iPhone 14"] } },
  ],
});
