import { defineConfig, devices } from "@playwright/test";

// Local verification suite. Requires PostgreSQL (npm run db:local or Docker); API and web are started automatically.
const reuse = process.env.PW_REUSE_SERVERS !== "0";

export default defineConfig({
  testDir: "./tests",
  testIgnore: ["unit/**"],
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 120000,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: process.env.WEB_BASE_URL ?? "http://127.0.0.1:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "api", testMatch: /api\/.*\.spec\.ts/ },
    { name: "database", testMatch: /database\/.*\.spec\.ts/ },
    { name: "ui", testMatch: /ui\/.*\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "integration", testMatch: /integration\/.*\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "generated", testMatch: /generated\/.*\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    {
      name: "qa-playground",
      testMatch: /qa-playground\/.*\.spec\.ts/,
      use: {
        baseURL: "http://127.0.0.1:3020",
        ...devices["Desktop Chrome"]
      }
    }
  ],
  webServer: [
    {
      command: "npm run start:api",
      url: "http://127.0.0.1:3000/health",
      reuseExistingServer: reuse,
      timeout: 60000,
      env: { RECORDER_TEST_HOOKS: "1" }
    },
    { command: "npm run dev:web", url: "http://127.0.0.1:5173", reuseExistingServer: reuse, timeout: 60000 },
    {
      command: "cd apps/qa-playground && npm run dev",
      url: "http://127.0.0.1:3020/health",
      reuseExistingServer: reuse,
      timeout: 60000
    }
  ]
});