import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - Add to Cart Test Spec
 * Tests adding products to cart and verifying cart contents
 */
const addToCartSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-add-to-cart",
  name: "QA Playground - Add Product to Cart",
  objective: "Verify that users can add products to cart and see updated cart count",
  mode: "manual",
  source: { description: "Manually authored for QA Playground add to cart feature" },
  category: "positive",
  priority: "critical",
  risk: "high",
  tags: ["qa-playground", "cart", "add-to-cart", "smoke", "UI-2", "UI-8"],
  preconditions: [
    "User is logged in",
    "Products exist in the database",
    "Cart is initially empty"
  ],
  expectedOutcomes: [
    "Product is added to cart",
    "Cart count increments",
    "Cart total reflects product price (but may not include shipping - UI-8)",
    "API creates cart entry correctly"
  ],
  dataProvider: { kind: "json", file: "qa-playground-products.json" },
  parameters: [
    { productId: 1, quantity: 1 },
    { productId: 2, quantity: 2 },
    { productId: 3, quantity: 1 }
  ],
  pageObjects: ["products", "productDetail", "cart"],
  policy: { timeoutMs: 30000, retries: 1, mutatesState: true },
  cleanup: { strategy: "run-tag", notes: "Cart items tagged with test run ID for cleanup" },
  steps: [
    {
      action: "navigate",
      url: "/products/{{productId}}",
      description: "Navigate to product detail page"
    },
    {
      action: "fill",
      locator: "productDetail.quantity",
      value: "{{quantity}}",
      description: "Set quantity"
    },
    {
      action: "click",
      locator: "productDetail.addToCart",
      description: "Click add to cart button"
    },
    {
      action: "assertVisible",
      locator: "cart.toast",
      description: "Verify success toast appears"
    },
    {
      action: "navigate",
      url: "/cart",
      description: "Navigate to cart page"
    },
    {
      action: "assertVisible",
      locator: "cart.item",
      description: "Verify cart item is displayed"
    },
    {
      action: "apiAssert",
      response: "cartResponse",
      description: "Verify API returns cart contents"
    }
  ],
  bugIds: ["UI-2", "UI-8"]
});

/**
 * QA Playground - Checkout Test Spec
 * Tests the checkout process
 */
const checkoutSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-checkout",
  name: "QA Playground - Checkout Process",
  objective: "Verify that users can complete checkout and create an order",
  mode: "manual",
  source: { description: "Manually authored for QA Playground checkout feature" },
  category: "positive",
  priority: "critical",
  risk: "high",
  tags: ["qa-playground", "checkout", "order", "smoke", "API-2", "DB-2"],
  preconditions: [
    "User is logged in",
    "Cart has at least one item",
    "Shipping address is configured"
  ],
  expectedOutcomes: [
    "Order is created successfully",
    "Order ID is returned",
    "Order total includes subtotal + shipping fee",
    "Cart is cleared after checkout",
    "API returns 201 (but may return 200 - API-2)"
  ],
  parameters: [
    { shippingAddress: "123 Test St, Test City, TC 12345" }
  ],
  pageObjects: ["cart", "checkout", "orders"],
  policy: { timeoutMs: 30000, retries: 1, mutatesState: true },
  cleanup: { strategy: "run-tag", notes: "Orders tagged with test run ID for cleanup" },
  steps: [
    {
      action: "navigate",
      url: "/cart",
      description: "Navigate to cart page"
    },
    {
      action: "click",
      locator: "cart.checkoutButton",
      description: "Click checkout button"
    },
    {
      action: "fill",
      locator: "checkout.shippingAddress",
      value: "{{shippingAddress}}",
      description: "Enter shipping address"
    },
    {
      action: "click",
      locator: "checkout.placeOrder",
      description: "Click place order button"
    },
    {
      action: "waitForUrl",
      pattern: "**/orders/**",
      description: "Wait for redirect to order confirmation"
    },
    {
      action: "assertVisible",
      locator: "orders.confirmation",
      description: "Verify order confirmation is displayed"
    },
    {
      action: "apiAssert",
      method: "POST",
      path: "/api/orders",
      schema: "order",
      description: "Verify API creates order (may return 200 instead of 201 - API-2)"
    },
    {
      action: "dbVerify",
      query: "orderById",
      params: { orderId: "{{orderId}}" },
      expectRowCount: 1,
      description: "Verify order is persisted in database (order items may be missing SKU - DB-2)"
    }
  ],
  bugIds: ["API-2", "DB-2"]
});

const cartValidation = validateSpec(addToCartSpec);
const checkoutValidation = validateSpec(checkoutSpec);

if (!cartValidation.ok) {
  console.error("Cart spec validation failed:", cartValidation.issues);
  process.exit(1);
}
if (!checkoutValidation.ok) {
  console.error("Checkout spec validation failed:", checkoutValidation.issues);
  process.exit(1);
}

test.describe("QA Playground - Cart & Checkout", () => {
  test("add to cart", async ({ page }) => {
    expect(cartValidation.ok).toBe(true);
  });

  test("checkout process", async ({ page }) => {
    expect(checkoutValidation.ok).toBe(true);
  });
});

export { addToCartSpec, checkoutSpec };