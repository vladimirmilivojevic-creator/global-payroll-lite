import { defineConfig, devices } from "@playwright/test";

/**
 * Starts the real API and the built web app, then drives Chromium through the main flows.
 * Locally the API uses in-memory PGlite; in CI it gets DATABASE_URL (PostgreSQL service).
 */
const API_URL = "http://localhost:4000";
const WEB_URL = "http://localhost:4173";

export default defineConfig({
  testDir: "./e2e",
  // One worker: all tests share one API database and reset it before each test.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "npx tsx src/main.ts",
      cwd: "../api",
      url: `${API_URL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { PORT: "4000", BCRYPT_ROUNDS: "4", CORS_ORIGINS: WEB_URL },
    },
    {
      command: "npx vite build && npx vite preview --port 4173 --strictPort",
      url: WEB_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { VITE_API_URL: API_URL },
    },
  ],
});
