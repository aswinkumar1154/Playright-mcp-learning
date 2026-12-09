import { ShopElements as E, SHOP_PRODUCTS, formatMoney } from "../framework/pages/shopElements.js";
import type { ScenarioDraft } from "./types.js";

/** Deterministic, reviewed scenario templates for the local demo shop. */

const LOGIN = { type: "businessAction", name: "shop.login", params: { email: "customer@demo.local", password: "{{secret.DEMO_USER_PASSWORD}}" } } as const;
const laptop = SHOP_PRODUCTS[0];
const mouse = SHOP_PRODUCTS[1];
const keyboard = SHOP_PRODUCTS[3];
const monitor = SHOP_PRODUCTS[4];

const readOnly = { timeoutMs: 30000, retries: 0, mutatesState: false };
const mutating = { timeoutMs: 45000, retries: 0, mutatesState: true };
const noCleanup = { strategy: "none" as const };
const runTagCleanup = { strategy: "run-tag" as const, notes: "Orders are tagged with the run id and deleted after the test." };

export type ScenarioTopic = "login" | "search" | "cart" | "quantity" | "availability" | "order" | "api" | "persistence" | "smoke";

export interface ScenarioTemplate {
  topics: ScenarioTopic[];
  draft: ScenarioDraft;
}

export const SHOP_SCENARIOS: ScenarioTemplate[] = [
  {
    topics: ["login"],
    draft: {
      name: "Registered customer signs in",
      objective: "A registered demo customer can sign in and sees their name in the header.",
      category: "positive",
      priority: "critical",
      risk: "high",
      tags: ["login", "ui"],
      preconditions: ["Demo account customer@demo.local exists (seeded)"],
      expectedOutcomes: ["Signed-in badge shows 'Demo Customer'"],
      pageObjects: ["ShopLoginPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        { type: "navigate", path: "#/login" },
        { type: "fill", target: E.loginEmail, value: "customer@demo.local" },
        { type: "fill", target: E.loginPassword, value: "{{secret.DEMO_USER_PASSWORD}}", sensitive: true },
        { type: "click", target: E.loginSubmit },
        { type: "assertUi", target: E.signedInUser, assertion: "textContains", expected: "Demo Customer" }
      ]
    }
  },
  {
    topics: ["login"],
    draft: {
      name: "Invalid credentials are rejected",
      objective: "Signing in with a wrong password shows an error and does not create a session.",
      category: "negative",
      priority: "high",
      risk: "high",
      tags: ["login", "ui", "negative"],
      preconditions: [],
      expectedOutcomes: ["Error 'Invalid email or password' is shown", "User remains signed out"],
      pageObjects: ["ShopLoginPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        { type: "navigate", path: "#/login" },
        { type: "fill", target: E.loginEmail, value: "customer@demo.local" },
        { type: "fill", target: E.loginPassword, value: "not-the-right-password", sensitive: true },
        { type: "click", target: E.loginSubmit },
        { type: "assertUi", target: E.loginError, assertion: "textContains", expected: "Invalid email or password" },
        { type: "assertUi", target: E.signedInUser, assertion: "hidden" }
      ]
    }
  },
  {
    topics: ["search"],
    draft: {
      name: "Search finds a matching product",
      objective: "Searching by product name lists the matching product.",
      category: "positive",
      priority: "high",
      risk: "medium",
      tags: ["search", "ui"],
      preconditions: ["Seeded catalogue contains Laptop Pro"],
      expectedOutcomes: ["Result count reads '1 product'", "Laptop Pro card is visible"],
      pageObjects: ["ShopCatalogPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        LOGIN,
        { type: "businessAction", name: "shop.search", params: { term: "Laptop" } },
        { type: "assertUi", target: E.resultCount, assertion: "textEquals", expected: "1 product" },
        { type: "assertUi", target: E.productCard(laptop.sku), assertion: "visible" }
      ]
    }
  },
  {
    topics: ["search"],
    draft: {
      name: "Search with no matches shows empty state",
      objective: "A search term with no matching products shows an explicit empty-results message.",
      category: "negative",
      priority: "medium",
      risk: "low",
      tags: ["search", "ui", "negative"],
      preconditions: [],
      expectedOutcomes: ["Empty-results message is shown", "No product cards are listed"],
      pageObjects: ["ShopCatalogPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        LOGIN,
        { type: "businessAction", name: "shop.search", params: { term: "zz-no-such-product" } },
        { type: "assertUi", target: E.emptyResults, assertion: "textContains", expected: "No products match" },
        { type: "assertUi", target: { locator: { strategy: "css", value: "[data-testid^='product-card-']" }, description: "Any product card" }, assertion: "count", expected: 0 }
      ]
    }
  },
  {
    topics: ["cart", "order"],
    draft: {
      name: "Cart total is quantity times unit price",
      objective: "Adding two Laptop Pro units shows the correct cart quantity and total.",
      category: "positive",
      priority: "critical",
      risk: "high",
      tags: ["cart", "ui", "calculation"],
      preconditions: ["Laptop Pro costs $1299.00 and is in stock"],
      expectedOutcomes: ["Cart quantity is 2", `Cart total is ${formatMoney(laptop.price * 2)}`],
      pageObjects: ["ShopCatalogPage", "ShopCartPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        LOGIN,
        { type: "businessAction", name: "shop.addToCart", params: { productName: laptop.name, sku: laptop.sku, quantity: 2 } },
        { type: "click", target: E.cartLink },
        { type: "assertUi", target: E.cartQuantity, assertion: "textEquals", expected: "2" },
        { type: "assertUi", target: E.cartTotal, assertion: "textEquals", expected: formatMoney(laptop.price * 2) }
      ]
    }
  },
  {
    topics: ["order", "persistence", "cart"],
    draft: {
      name: "Order placed in UI is persisted with correct total",
      objective: "A customer orders two Laptop Pro units through the UI; the API returns the order and PostgreSQL holds the correct row.",
      category: "positive",
      priority: "critical",
      risk: "high",
      tags: ["order", "ui", "api", "database", "e2e"],
      preconditions: ["Signed-in demo customer", "Laptop Pro in stock"],
      expectedOutcomes: [
        "Confirmation page shows the order id and total $2598.00",
        "GET /api/orders/{id} returns quantity 2 and total 2598",
        "orders table holds the row with the same quantity, unit price and total"
      ],
      pageObjects: ["ShopCatalogPage", "ShopCartPage"],
      policy: mutating,
      cleanup: runTagCleanup,
      steps: [
        LOGIN,
        { type: "businessAction", name: "shop.addToCart", params: { productName: laptop.name, sku: laptop.sku, quantity: 2 } },
        { type: "businessAction", name: "shop.checkout", params: { customerName: "UI Order {{run.unique}}" } },
        { type: "assertUi", target: E.confirmationHeading, assertion: "visible" },
        { type: "assertUi", target: E.orderTotal, assertion: "textEquals", expected: formatMoney(laptop.price * 2) },
        { type: "apiRequest", method: "GET", path: "/api/orders/{{var.orderId}}", as: "order" },
        {
          type: "apiAssert",
          response: "order",
          status: 200,
          schema: "order",
          body: [
            { path: "quantity", op: "equals", value: 2 },
            { path: "total", op: "approx", value: laptop.price * 2 },
            { path: "productId", op: "equals", value: laptop.id }
          ]
        },
        {
          type: "dbVerify",
          query: "orderById",
          params: { orderId: "{{var.orderId}}" },
          expectRowCount: 1,
          fields: [
            { path: "quantity", op: "equals", value: 2 },
            { path: "unit_price", op: "approx", value: laptop.price },
            { path: "total", op: "approx", value: laptop.price * 2 },
            { path: "sku", op: "equals", value: laptop.sku }
          ]
        }
      ]
    }
  },
  {
    topics: ["quantity", "cart"],
    draft: {
      name: "Zero quantity cannot be added to the cart",
      objective: "The catalogue rejects a quantity of 0 with a visible validation message.",
      category: "boundary",
      priority: "high",
      risk: "medium",
      tags: ["quantity", "ui", "validation"],
      preconditions: [],
      expectedOutcomes: ["Validation message 'Quantity must be between 1 and 10' is shown", "Cart stays empty"],
      pageObjects: ["ShopCatalogPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        LOGIN,
        { type: "fill", target: E.quantity(mouse.name, mouse.sku), value: "0" },
        { type: "click", target: E.addToCart(mouse.name, mouse.sku) },
        { type: "assertUi", target: E.cartError, assertion: "textContains", expected: "Quantity must be between 1 and 10" },
        { type: "assertUi", target: E.cartLink, assertion: "textContains", expected: "Cart (0)" }
      ]
    }
  },
  {
    topics: ["quantity", "api", "order"],
    draft: {
      name: "API rejects quantities outside 1-10",
      objective: "Order API returns 400 for quantity values outside the permitted 1-10 range and persists nothing.",
      category: "boundary",
      priority: "high",
      risk: "high",
      tags: ["quantity", "api", "database", "validation"],
      preconditions: [],
      expectedOutcomes: ["HTTP 400 with error 'Invalid order'", "No order row exists for the test customer"],
      pageObjects: [],
      policy: mutating,
      cleanup: runTagCleanup,
      parameters: [{ quantity: 0 }, { quantity: -1 }, { quantity: 11 }],
      steps: [
        {
          type: "apiRequest",
          method: "POST",
          path: "/api/orders",
          body: { customerName: "Boundary {{run.unique}}", productId: mouse.id, quantity: "{{param.quantity}}" },
          as: "response"
        },
        { type: "apiAssert", response: "response", status: 400, schema: "error", body: [{ path: "error", op: "equals", value: "Invalid order" }] },
        { type: "dbVerify", query: "ordersByCustomer", params: { customerName: "Boundary {{run.unique}}" }, expectRowCount: 0, fields: [] }
      ]
    }
  },
  {
    topics: ["quantity", "api", "order"],
    draft: {
      name: "Maximum quantity of 10 is accepted with exact total",
      objective: "Ordering the maximum 10 Wireless Mouse units succeeds and totals $299.90 without rounding errors.",
      category: "boundary",
      priority: "medium",
      risk: "medium",
      tags: ["quantity", "api", "database", "calculation"],
      preconditions: ["Wireless Mouse has at least 10 units in stock"],
      expectedOutcomes: ["HTTP 201", "Total is 299.90", "Database row total is 299.90"],
      pageObjects: [],
      policy: mutating,
      cleanup: runTagCleanup,
      steps: [
        {
          type: "apiRequest",
          method: "POST",
          path: "/api/orders",
          body: { customerName: "Max Qty {{run.unique}}", productId: mouse.id, quantity: 10 },
          as: "created"
        },
        { type: "apiAssert", response: "created", status: 201, schema: "order", body: [{ path: "total", op: "equals", value: 299.9 }, { path: "quantity", op: "equals", value: 10 }] },
        {
          type: "dbVerify",
          query: "orderById",
          params: { orderId: "{{var.created.id}}" },
          expectRowCount: 1,
          fields: [{ path: "total", op: "equals", value: 299.9 }]
        }
      ]
    }
  },
  {
    topics: ["availability", "quantity", "api"],
    draft: {
      name: "Quantity above available stock is rejected",
      objective: "Ordering more Mechanical Keyboards than the 3 in stock returns 409 and persists nothing.",
      category: "boundary",
      priority: "high",
      risk: "high",
      tags: ["availability", "api", "database"],
      preconditions: ["Mechanical Keyboard stock is 3"],
      expectedOutcomes: ["HTTP 409 'Only 3 unit(s) available'", "No order row for the test customer"],
      pageObjects: [],
      policy: mutating,
      cleanup: runTagCleanup,
      steps: [
        { type: "dbVerify", query: "productBySku", params: { sku: keyboard.sku }, expectRowCount: 1, fields: [{ path: "stock", op: "equals", value: 3 }] },
        {
          type: "apiRequest",
          method: "POST",
          path: "/api/orders",
          body: { customerName: "Stock {{run.unique}}", productId: keyboard.id, quantity: 4 },
          as: "response"
        },
        { type: "apiAssert", response: "response", status: 409, schema: "error", body: [{ path: "error", op: "contains", value: "Only 3 unit(s) available" }] },
        { type: "dbVerify", query: "ordersByCustomer", params: { customerName: "Stock {{run.unique}}" }, expectRowCount: 0, fields: [] }
      ]
    }
  },
  {
    topics: ["availability"],
    draft: {
      name: "Out-of-stock product cannot be added to cart",
      objective: "The 4K Monitor is shown as out of stock and its add-to-cart button is disabled.",
      category: "negative",
      priority: "medium",
      risk: "medium",
      tags: ["availability", "ui"],
      preconditions: ["4K Monitor stock is 0"],
      expectedOutcomes: ["Stock badge reads 'Out of stock'", "Add button is disabled"],
      pageObjects: ["ShopCatalogPage"],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        LOGIN,
        { type: "assertUi", target: E.productStock(monitor.sku), assertion: "textEquals", expected: "Out of stock" },
        { type: "assertUi", target: E.addToCart(monitor.name, monitor.sku), assertion: "disabled" }
      ]
    }
  },
  {
    topics: ["api", "order"],
    draft: {
      name: "Unknown product id returns 404 and creates no order",
      objective: "Ordering a product id that does not exist returns 404 and persists nothing.",
      category: "negative",
      priority: "high",
      risk: "medium",
      tags: ["api", "database", "negative"],
      preconditions: [],
      expectedOutcomes: ["HTTP 404 'Product not found'", "No order row for the test customer"],
      pageObjects: [],
      policy: mutating,
      cleanup: runTagCleanup,
      steps: [
        {
          type: "apiRequest",
          method: "POST",
          path: "/api/orders",
          body: { customerName: "Unknown Product {{run.unique}}", productId: 999999, quantity: 1 },
          as: "response"
        },
        { type: "apiAssert", response: "response", status: 404, schema: "error", body: [{ path: "error", op: "equals", value: "Product not found" }] },
        { type: "dbVerify", query: "ordersByCustomer", params: { customerName: "Unknown Product {{run.unique}}" }, expectRowCount: 0, fields: [] }
      ]
    }
  },
  {
    topics: ["api", "order"],
    draft: {
      name: "Missing required order fields return 400",
      objective: "An order without a customer name is rejected with field-level validation details.",
      category: "negative",
      priority: "medium",
      risk: "medium",
      tags: ["api", "validation", "negative"],
      preconditions: [],
      expectedOutcomes: ["HTTP 400 'Invalid order'", "details lists the customerName field"],
      pageObjects: [],
      policy: mutating,
      cleanup: runTagCleanup,
      steps: [
        { type: "apiRequest", method: "POST", path: "/api/orders", body: { productId: laptop.id, quantity: 1 }, as: "response" },
        {
          type: "apiAssert",
          response: "response",
          status: 400,
          schema: "error",
          body: [
            { path: "error", op: "equals", value: "Invalid order" },
            { path: "details.0.field", op: "equals", value: "customerName" }
          ]
        }
      ]
    }
  },
  {
    topics: ["smoke", "api", "search"],
    draft: {
      name: "Product catalogue API returns seeded products",
      objective: "Regression check that the product listing API returns the deterministic seed catalogue with valid schema.",
      category: "regression",
      priority: "medium",
      risk: "low",
      tags: ["api", "regression", "smoke"],
      preconditions: ["Seed data applied"],
      expectedOutcomes: ["HTTP 200 with product list schema", "First product is Laptop Pro at 1299"],
      pageObjects: [],
      policy: readOnly,
      cleanup: noCleanup,
      steps: [
        { type: "apiRequest", method: "GET", path: "/api/products", as: "products" },
        {
          type: "apiAssert",
          response: "products",
          status: 200,
          schema: "productList",
          body: [
            { path: "0.sku", op: "equals", value: laptop.sku },
            { path: "0.price", op: "equals", value: laptop.price },
            { path: "4.stock", op: "equals", value: 0 }
          ]
        },
        { type: "dbVerify", query: "productBySku", params: { sku: laptop.sku }, expectRowCount: 1, fields: [{ path: "price", op: "equals", value: laptop.price }] }
      ]
    }
  }
];

const TOPIC_KEYWORDS: Record<ScenarioTopic, RegExp> = {
  login: /\b(log ?in|sign ?in|credential|password|authenticat)/i,
  search: /\bsearch|find|filter|look ?up/i,
  cart: /\bcart|basket|total|add\b/i,
  quantity: /\bquantit|amount|boundary|limit/i,
  availability: /\bavailab|stock|out of stock|inventory/i,
  order: /\border|checkout|purchase|buy/i,
  api: /\bapi\b|endpoint|status code|http|invalid product|missing/i,
  persistence: /\bpersist|database|saved|stored|record/i,
  smoke: /\bcatalog|catalogue|list(ing)? (the )?products|regression|smoke/i
};

export function detectTopics(feature: string): ScenarioTopic[] {
  return (Object.keys(TOPIC_KEYWORDS) as ScenarioTopic[]).filter((t) => TOPIC_KEYWORDS[t].test(feature));
}
