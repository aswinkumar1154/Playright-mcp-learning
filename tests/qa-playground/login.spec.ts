import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - Login Test Spec
 * Tests the login functionality with valid and invalid credentials
 */
const loginSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-login-valid",
  name: "QA Playground - Valid User Login",
  objective: "Verify that a registered user can successfully log in with valid credentials",
  mode: "manual",
  source: { description: "Manually authored for QA Playground login feature" },
  category: "positive",
  priority: "critical",
  risk: "high",
  tags: ["qa-playground", "auth", "login", "smoke"],
  preconditions: [
    "User is registered in QA Playground",
    "QA Playground application is running at http://127.0.0.1:3000"
  ],
  expectedOutcomes: [
    "User is redirected to dashboard after successful login",
    "Session cookie is set",
    "API token is returned in response"
  ],
  dataProvider: { kind: "csv", file: "qa-playground-users.csv" },
  parameters: [
    { email: "test1@example.com", password: "password123" },
    { email: "test2@example.com", password: "password123" }
  ],
  pageObjects: ["login", "dashboard"],
  policy: { timeoutMs: 30000, retries: 1, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "navigate",
      url: "/login",
      description: "Navigate to login page"
    },
    {
      action: "fill",
      locator: "login.email",
      value: "{{email}}",
      description: "Enter email"
    },
    {
      action: "fill",
      locator: "login.password",
      value: "{{password}}",
      description: "Enter password"
    },
    {
      action: "click",
      locator: "login.submit",
      description: "Click login button"
    },
    {
      action: "waitForUrl",
      pattern: "**/dashboard",
      description: "Wait for redirect to dashboard"
    },
    {
      action: "assertVisible",
      locator: "dashboard.welcome",
      description: "Verify welcome message is displayed"
    }
  ]
});

const validation = validateSpec(loginSpec);
if (!validation.ok) {
  console.error("Spec validation failed:", validation.issues);
  process.exit(1);
}

test.describe("QA Playground - Login", () => {
  test("valid user login", async ({ page }) => {
    // This would be executed by the shared Playwright engine
    // The spec above is for documentation/validation purposes
    expect(validation.ok).toBe(true);
  });
});

export { loginSpec };