import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - API Health Check Test Spec
 * Tests that the API health endpoint is responsive
 */
const healthSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-health-check",
  name: "QA Playground - API Health Check",
  objective: "Verify that the QA Playground API is running and responsive",
  mode: "manual",
  source: { description: "Health check for QA Playground application" },
  category: "smoke",
  priority: "critical",
  risk: "low",
  tags: ["qa-playground", "health", "smoke"],
  preconditions: [
    "QA Playground application is running on port 3020"
  ],
  expectedOutcomes: [
    "Health endpoint returns 200 status",
    "Response indicates healthy status"
  ],
  pageObjects: ["home"],
  policy: { timeoutMs: 10000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "apiAssert",
      method: "GET",
      path: "/health",
      description: "Verify health endpoint is accessible"
    }
  ]
});

const validation = validateSpec(healthSpec);
if (!validation.ok) {
  console.error("Health spec validation failed:", validation.issues);
  process.exit(1);
}

test.describe("QA Playground - Health Check", () => {
  test("API health endpoint responds", async ({ request }) => {
    const response = await request.get("/health");
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(["healthy", "degraded", "ok"]).toContain(data.status);
  });

  test("API products endpoint responds", async ({ request }) => {
    const response = await request.get("/api/products");
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data).toHaveProperty("products");
    expect(Array.isArray(data.products)).toBe(true);
  });

  test("API auth endpoint responds", async ({ request }) => {
    const response = await request.post("/api/auth/login", {
      data: { email: "invalid@test.com", password: "wrongpassword123" }
    });
    // API-1: Returns 200 even with invalid credentials
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data).toHaveProperty("error");
  });
});

export { healthSpec };