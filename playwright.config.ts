import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/balluptop_e2e";

/**
 * End-to-end suite. Runs against `next start` (run `npm run build` first) or
 * `next dev` with E2E_DEV=1. Uses its own database and the in-memory email
 * outbox, which /api/dev/outbox exposes only when ENABLE_DEV_OUTBOX=1.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    // E2E_COLOR_SCHEME=dark runs the suite in the dark theme (useful with E2E_SHOTS).
    colorScheme: process.env.E2E_COLOR_SCHEME === "dark" ? "dark" : "light",
    // Use a pre-installed Chromium when given (otherwise `npx playwright install chromium`).
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "phone", use: { ...devices["iPhone 13"], browserName: "chromium" } }],
  webServer: {
    command: process.env.E2E_DEV ? `npx next dev -p ${PORT}` : `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/rules`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: DB,
      APP_URL: `http://localhost:${PORT}`,
      AUTH_SECRET: process.env.AUTH_SECRET ?? "e2e-secret-not-for-production-use-0123456789",
      EMAIL_TRANSPORT: "memory",
      ENABLE_DEV_OUTBOX: "1",
      DISABLE_RATE_LIMITS: "1",
      DATA_PROVIDER: "fixture",
      FIXTURE_DIR: "fixtures/none",
      CRON_SECRET: "e2e-cron",
      AUTH_GOOGLE_ID: "",
      AUTH_GOOGLE_SECRET: "",
    },
  },
});
