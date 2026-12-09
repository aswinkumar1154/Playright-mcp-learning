import { defineConfig } from "@playwright/test";

// Fast, deterministic unit tests for framework modules. No browser, servers, network or database.
export default defineConfig({
  testDir: "./tests/unit",
  fullyParallel: true,
  reporter: [["list"]],
  outputDir: "test-results/unit"
});
