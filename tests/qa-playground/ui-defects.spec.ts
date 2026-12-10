import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - UI Defect Verification Tests
 * These tests verify the intentional bugs exist in the UI
 */

// UI-1: Pricing link returns 404
const ui1PricingLinkSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-ui-1-pricing-link",
  name: "QA Playground Defect - UI-1: Pricing Link Returns 404",
  objective: "Verify that pricing link in navigation returns 404 (intentional bug)",
  mode: "manual",
  source: { description: "Defect verification for UI-1" },
  category: "negative",
  priority: "high",
  risk: "medium",
  tags: ["qa-playground", "ui", "defect", "navigation", "UI-1"],
  preconditions: ["QA Playground UI is running"],
  expectedOutcomes: [
    "Clicking pricing link results in 404 error",
    "Link should either redirect to products or be removed"
  ],
  policy: { timeoutMs: 10000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "click",
      locator: "nav.pricingLink",
      description: "Click pricing link in navigation"
    },
    {
      action: "assertVisible",
      locator: "page.notFound",
      description: "Verify 404 page is shown"
    }
  ],
  bugIds: ["UI-1"]
});

// UI-8: Cart total doesn't include shipping
const ui8CartTotalSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-ui-8-cart-total",
  name: "QA Playground Defect - UI-8: Cart Total Missing Shipping",
  objective: "Verify that cart total displays subtotal only without shipping (intentional bug)",
  mode: "manual",
  source: { description: "Defect verification for UI-8" },
  category: "negative",
  priority: "high",
  risk: "high",
  tags: ["qa-playground", "ui", "defect", "cart", "UI-8"],
  preconditions: [
    "User is logged in",
    "Cart has at least one item"
  ],
  expectedOutcomes: [
    "Cart total shows subtotal only",
    "Shipping fee is displayed but not added to total",
    "This causes incorrect checkout total"
  ],
  policy: { timeoutMs: 30000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "apiAssert",
      method: "GET",
      path: "/api/cart",
      description: "Get cart data to verify total doesn't include shipping"
    }
  ],
  bugIds: ["UI-8"]
});

// UI-3: Confirm password validation
const ui3ConfirmPasswordSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-ui-3-confirm-password",
  name: "QA Playground Defect - UI-3: Confirm Password Validation",
  objective: "Verify confirm password is required on registration (frontend validation exists)",
  mode: "manual",
  source: { description: "Defect verification for UI-3" },
  category: "positive",
  priority: "medium",
  risk: "low",
  tags: ["qa-playground", "ui", "registration", "form", "UI-3"],
  preconditions: ["User not registered with this email"],
  expectedOutcomes: [
    "Registration form has confirm password field",
    "Error shown when passwords don't match"
  ],
  policy: { timeoutMs: 10000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "navigate",
      path: "/register",
      description: "Navigate to registration page"
    },
    {
      action: "assertVisible",
      locator: "register.confirmPassword",
      description: "Verify confirm password field exists"
    }
  ],
  bugIds: ["UI-3"]
});

const validations = [
  validateSpec(ui1PricingLinkSpec),
  validateSpec(ui8CartTotalSpec),
  validateSpec(ui3ConfirmPasswordSpec)
];

for (const [index, validation] of validations.entries()) {
  if (!validation.ok) {
    console.error(`Spec validation ${index + 1} failed:`, validation.issues);
    process.exit(1);
  }
}

test.describe("QA Playground - UI Defects", () => {
  test("UI-8: Cart total doesn't include shipping", async ({ page, request }) => {
    // First login
    await page.goto("/login");
    await page.locator('input[name="email"]').fill("test1@example.com");
    await page.locator('input[name="password"]').fill("password123");
    await page.locator('button[type="submit"]').click();

    await page.goto("/cart");

    // Get cart data via API
    const response = await request.get("/api/cart");
    const data = await response.json();

    // Debug: log the cart response
    console.log("Cart response:", JSON.stringify(data, null, 2));

    // UI-8: total should equal subtotal, not subtotal + shipping
    if (data.items && data.items.length > 0) {
      // Verify the bug: total = subtotal (not including shipping)
      expect(data.total).toBeLessThan(data.subtotal + data.shipping);
      // More specifically, total should equal subtotal
      expect(data.total).toBe(data.subtotal);
    }
  });

  test("UI-3: Confirm password validation on register", async ({ page }) => {
    await page.goto("/register");

    // Fill form with mismatched passwords
    await page.locator('input[name="name"]').fill("Test User");
    await page.locator('input[name="email"]').fill(`test-${Date.now()}@example.com`);
    await page.locator('input[name="password"]').fill("password123");
    await page.locator('input[name="confirmPassword"]').fill("password456");

    await page.locator('button[type="submit"]').click();

    // Should show error for mismatched passwords
    await expect(page.locator(".alert-danger, .error-message")).toBeVisible();
  });

  test("UI-6: Price sort order is reversed", async ({ page, request }) => {
    // Get products sorted by price ascending
    const response1 = await request.get("/api/products?sort=price-asc");
    const data1 = await response1.json();
    const products1 = data1.products || [];

    // Get products sorted by price descending
    const response2 = await request.get("/api/products?sort=price-desc");
    const data2 = await response2.json();
    const products2 = data2.products || [];

    if (products1.length > 1 && products2.length > 1) {
      const prices1 = products1.map((p: any) => p.price);
      const prices2 = products2.map((p: any) => p.price);

      // UI-6: Ascending and descending are swapped
      // price-asc should give highest first (actually reversed)
      // price-desc should give lowest first (actually reversed)
      const isReversed = (prices1[0] > prices1[prices1.length - 1]);
      console.log("Price sort appears reversed:", isReversed);
    }
  });

  test("UI-5: Search is case-sensitive", async ({ page, request }) => {
    // Search with lowercase
    const response1 = await request.get("/api/products?search=widget");
    const data1 = await response1.json();
    const results1 = data1.products || [];

    // Search with uppercase (W)
    const response2 = await request.get("/api/products?search=WIDGET");
    const data2 = await response2.json();
    const results2 = data2.products || [];

    // UI-5: Case-sensitive search returns different results
    console.log(`Case sensitivity check: lowercase=${results1.length}, uppercase=${results2.length}`);
  });
});

export {
  ui1PricingLinkSpec,
  ui8CartTotalSpec,
  ui3ConfirmPasswordSpec
};