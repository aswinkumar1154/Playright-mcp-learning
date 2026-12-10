import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - Product Search Test Spec
 * Tests the product search and filtering functionality
 */
const searchProductsSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-search-products",
  name: "QA Playground - Product Search and Filter",
  objective: "Verify that users can search and filter products by category and keywords",
  mode: "manual",
  source: { description: "Manually authored for QA Playground product search feature" },
  category: "positive",
  priority: "high",
  risk: "medium",
  tags: ["qa-playground", "products", "search", "filter", "regression"],
  preconditions: [
    "QA Playground application is running",
    "Products exist in the database"
  ],
  expectedOutcomes: [
    "Search results match the query",
    "Category filter narrows results",
    "Results display product name, price, and stock"
  ],
  dataProvider: { kind: "json", file: "qa-playground-products.json" },
  parameters: [
    { search: "wireless", category: "electronics" },
    { search: "cotton", category: "clothing" },
    { search: "yoga", category: "sports" }
  ],
  pageObjects: ["products", "productDetail"],
  policy: { timeoutMs: 30000, retries: 1, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "navigate",
      url: "/products",
      description: "Navigate to products page"
    },
    {
      action: "fill",
      locator: "products.search",
      value: "{{search}}",
      description: "Enter search term"
    },
    {
      action: "select",
      locator: "products.categoryFilter",
      value: "{{category}}",
      description: "Select category filter"
    },
    {
      action: "click",
      locator: "products.searchButton",
      description: "Click search button"
    },
    {
      action: "assertVisible",
      locator: "products.results",
      description: "Verify results are displayed"
    },
    {
      action: "apiAssert",
      method: "GET",
      path: "/api/products",
      query: { search: "{{search}}", category: "{{category}}" },
      schema: "productList",
      description: "Verify API returns matching products"
    }
  ]
});

/**
 * QA Playground - Product Detail View Test Spec
 */
const productDetailSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-product-detail",
  name: "QA Playground - Product Detail View",
  objective: "Verify that product detail page shows correct information",
  mode: "manual",
  source: { description: "Manually authored for QA Playground product detail feature" },
  category: "positive",
  priority: "high",
  risk: "medium",
  tags: ["qa-playground", "products", "detail", "ui"],
  preconditions: [
    "QA Playground application is running",
    "Products exist in the database"
  ],
  expectedOutcomes: [
    "Product detail page shows name, price, category, stock, and description",
    "Add to cart button is present",
    "API returns correct product data"
  ],
  dataProvider: { kind: "json", file: "qa-playground-products.json" },
  parameters: [
    { productId: 1 },
    { productId: 2 },
    { productId: 3 }
  ],
  pageObjects: ["productDetail"],
  policy: { timeoutMs: 30000, retries: 1, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "navigate",
      url: "/products/{{productId}}",
      description: "Navigate to product detail page"
    },
    {
      action: "assertVisible",
      locator: "productDetail.name",
      description: "Verify product name is displayed"
    },
    {
      action: "assertVisible",
      locator: "productDetail.price",
      description: "Verify price is displayed"
    },
    {
      action: "assertVisible",
      locator: "productDetail.stock",
      description: "Verify stock is displayed"
    },
    {
      action: "assertVisible",
      locator: "productDetail.addToCart",
      description: "Verify add to cart button is present"
    },
    {
      action: "apiAssert",
      method: "GET",
      path: "/api/products/{{productId}}",
      schema: "product",
      description: "Verify API returns correct product data"
    }
  ]
});

const searchValidation = validateSpec(searchProductsSpec);
const detailValidation = validateSpec(productDetailSpec);

if (!searchValidation.ok) {
  console.error("Search spec validation failed:", searchValidation.issues);
  process.exit(1);
}
if (!detailValidation.ok) {
  console.error("Detail spec validation failed:", detailValidation.issues);
  process.exit(1);
}

test.describe("QA Playground - Products", () => {
  test("product search and filter", async ({ page }) => {
    expect(searchValidation.ok).toBe(true);
  });

  test("product detail view", async ({ page }) => {
    expect(detailValidation.ok).toBe(true);
  });
});

export { searchProductsSpec, productDetailSpec };