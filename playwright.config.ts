import { defineConfig, devices } from "@playwright/test";
import { BASE, PORT, RUN_ENV, WORKER_PORT } from "./e2e/settings";

/** Browser tests against the production build and the real slicer. Run `npm run e2e`, which prepares both first. */
export default defineConfig({
  testDir: "e2e",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 3,
  forbidOnly: !!process.env.CI,
  reporter: [["list"], ["./e2e/clean-log.ts"]],
  use: { baseURL: BASE, locale: "en-AU", timezoneId: "Australia/Sydney", actionTimeout: 20_000, navigationTimeout: 30_000, contextOptions: { reducedMotion: "reduce" }, launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    // Only what a small screen can break. Rules the server keeps are the same on every screen, so one visit is enough for those.
    { name: "phone", grep: /@phone/, use: { ...devices["Pixel 5"] } },
  ],
  webServer: [
    { name: "site", command: "node .next/standalone/serve.mjs", url: `${BASE}/api/health`, env: { ...RUN_ENV, PORT: String(PORT), HOSTNAME: "localhost", WEB_COPIES: "2" }, stdout: "ignore", stderr: "pipe" },
    { name: "worker", command: "node dist/index.js", url: `http://localhost:${WORKER_PORT}`, env: { ...RUN_ENV, WORKER_HEALTH_PORT: String(WORKER_PORT), WORKER_CONCURRENCY: "3" }, stdout: "ignore", stderr: "pipe", gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 } },
  ],
});
