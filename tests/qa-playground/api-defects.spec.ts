import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - API Defect Verification Tests
 * These tests verify the intentional bugs exist in the API
 */

// API-1: Login returns 200 even with invalid credentials
const api1InvalidCredentialsSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-api-1-invalid-credentials",
  name: "QA Playground Defect - API-1: Invalid Credentials Return 200",
  objective: "Verify that login with invalid credentials returns 200 status (intentional bug)",
  mode: "manual",
  source: { description: "Defect verification for API-1" },
  category: "negative",
  priority: "high",
  risk: "high",
  tags: ["qa-playground", "api", "defect", "security", "API-1"],
  preconditions: ["QA Playground API is running"],
  expectedOutcomes: [
    "Request with invalid credentials returns 200 status",
    "Response contains error message",
    "This is a security defect - should return 401"
  ],
  policy: { timeoutMs: 10000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "apiAssert",
      method: "POST",
      path: "/api/auth/login",
      body: { email: "nonexistent@example.com", password: "wrongpassword123" },
      description: "Verify API-1: Invalid credentials return 200"
    }
  ],
  bugIds: ["API-1"]
});

// API-2: Order creation returns 200 instead of 201
const api2OrderCreationSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-api-2-order-status",
  name: "QA Playground Defect - API-2: Order Returns 200 Instead of 201",
  objective: "Verify that order creation returns 200 instead of 201 (intentional bug)",
  mode: "manual",
  source: { description: "Defect verification for API-2" },
  category: "regression",
  priority: "critical",
  risk: "high",
  tags: ["qa-playground", "api", "defect", "checkout", "API-2"],
  preconditions: [
    "User is logged in",
    "Cart has items"
  ],
  expectedOutcomes: [
    "Order creation returns 200 status instead of 201",
    "This is a REST API defect - resource creation should return 201"
  ],
  policy: { timeoutMs: 30000, retries: 0, mutatesState: true },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "apiAssert",
      method: "POST",
      path: "/api/orders",
      description: "Verify API-2: Order returns 200 instead of 201"
    }
  ],
  bugIds: ["API-2"]
});

// API-3: Product DELETE returns 200 even when product not found
const api3DeleteNotFoundSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-api-3-delete-not-found",
  name: "QA Playground Defect - API-3: DELETE Returns 200 for Non-Existent Product",
  objective: "Verify that deleting a non-existent product returns 200 (intentional bug)",
  mode: "manual",
  source: { description: "Defect verification for API-3" },
  category: "negative",
  priority: "medium",
  risk: "medium",
  tags: ["qa-playground", "api", "defect", "products", "API-3"],
  preconditions: ["Admin authentication available"],
  expectedOutcomes: [
    "DELETE for non-existent product returns 200 status",
    "This is a REST API defect - should return 404"
  ],
  policy: { timeoutMs: 10000, retries: 0, mutatesState: true },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "apiAssert",
      method: "DELETE",
      path: "/api/products/99999",
      description: "Verify API-3: DELETE non-existent product returns 200"
    }
  ],
  bugIds: ["API-3"]
});

// API-7: password_hash exposed in user response
const api7PasswordHashSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-api-7-password-hash",
  name: "QA Playground Defect - API-7: password_hash Exposed in User Response",
  objective: "Verify that admin users endpoint exposes password_hash (intentional security bug)",
  mode: "manual",
  source: { description: "Defect verification for API-7" },
  category: "negative",
  priority: "high",
  risk: "high",
  tags: ["qa-playground", "api", "defect", "security", "api", "API-7"],
  preconditions: ["Admin authentication available"],
  expectedOutcomes: [
    "GET /api/admin/users returns users with password_hash field",
    "This is a security defect - password_hash should never be exposed"
  ],
  policy: { timeoutMs: 10000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "apiAssert",
      method: "GET",
      path: "/api/admin/users",
      description: "Verify API-7: password_hash is exposed in user response"
    }
  ],
  bugIds: ["API-7"]
});

const validations = [
  validateSpec(api1InvalidCredentialsSpec),
  validateSpec(api2OrderCreationSpec),
  validateSpec(api3DeleteNotFoundSpec),
  validateSpec(api7PasswordHashSpec)
];

for (const [index, validation] of validations.entries()) {
  if (!validation.ok) {
    console.error(`Spec validation ${index + 1} failed:`, validation.issues);
    process.exit(1);
  }
}

test.describe("QA Playground - API Defects", () => {
  test("API-1: Invalid credentials return 200", async ({ request }) => {
    const response = await request.post("/api/auth/login", {
      data: { email: "nonexistent@example.com", password: "wrongpassword123" }
    });
    // API-1: Returns 200 instead of 401 for invalid credentials
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data).toHaveProperty("error");
    expect(data.error).toContain("Invalid credentials");
  });

  test("API-2: Order creation returns 200 instead of 201", async ({ request }) => {
    // First login to get session
    await request.post("/api/auth/login", {
      data: { email: "test1@example.com", password: "password123" },
      cookies: { sessionId: JSON.stringify({ id: 1, email: "test1@example.com" }) }
    });

    // Add item to cart first
    await request.post("/api/cart/add", {
      data: { productId: "1", quantity: 1 },
      cookies: { sessionId: JSON.stringify({ id: 1, email: "test1@example.com" }) }
    });

    const response = await request.post("/api/checkout", {
      data: { paymentMethod: "credit_card" },
      cookies: { sessionId: JSON.stringify({ id: 1, email: "test1@example.com" }) }
    });
    // API-2: Returns 200 instead of 201 for successful order creation
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data).toHaveProperty("orderId");
  });

  test("API-3: DELETE non-existent product returns 200", async ({ request }) => {
    const response = await request.delete("/api/products/99999");
    // API-3: Returns 200 instead of 404 for non-existent product
    expect(response.status()).toBe(200);
  });

  test("API-7: Users endpoint exposes password_hash", async ({ request }) => {
    const response = await request.get("/api/admin/users");
    // API-7: password_hash should NOT be in response
    const data = await response.json();
    if (data.users && data.users.length > 0) {
      expect(data.users[0]).toHaveProperty("password_hash");
    }
  });
});

export {
  api1InvalidCredentialsSpec,
  api2OrderCreationSpec,
  api3DeleteNotFoundSpec,
  api7PasswordHashSpec
};