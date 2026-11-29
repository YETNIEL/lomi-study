/**
 * Playwright config for the repo e2e suites.
 *
 * NOTE: this config is for the standard @playwright/test runner, which
 * is NOT installed in this repo yet (installing it needs `pnpm install`,
 * which must not be run here — it can wipe the manually-seeded Prisma
 * engines). Until it is added, the suites in tests/e2e/*.spec.mjs run
 * as plain Node scripts via `node tests/e2e/run.mjs` (see helpers.mjs).
 * This file keeps the intended runner settings in one place so the
 * suites can move to `playwright test` without re-deriving them.
 */
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.mjs",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        launchOptions: {
          executablePath:
            process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/usr/bin/google-chrome",
          args: ["--no-sandbox"],
        },
      },
    },
  ],
  webServer: [
    {
      command: "pnpm --filter @lomi-study/web dev --port 5173 --host 127.0.0.1",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
