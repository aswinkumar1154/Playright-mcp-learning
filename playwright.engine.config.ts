import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

// Configuration for the shared execution engine. Launched only by the API job manager with a fixed command line.
const runDir = process.env.STUDIO_RUN_DIR;
if (!runDir) throw new Error("STUDIO_RUN_DIR is required (the engine is started by the Studio API)");

export default defineConfig({
  testDir: "./src/execution/runner",
  testMatch: /specRunner\.pw\.ts$/,
  outputDir: path.join(runDir, "test-results"),
  fullyParallel: true,
  workers: Number(process.env.STUDIO_WORKERS ?? 2),
  retries: 0,
  reporter: [
    ["list"],
    ["json", { outputFile: path.join(runDir, "playwright-results.json") }],
    ["html", { outputFolder: path.join(runDir, "html"), open: "never" }]
  ],
  use: {
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: process.env.STUDIO_VIDEO === "1" ? "retain-on-failure" : "off",
    actionTimeout: 10000,
    navigationTimeout: 15000
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
