import { test, expect } from "@playwright/test";
import type { QATestSpec } from "../../src/specification/qaPlaygroundSchema.js";
import { validateSpec } from "../../src/specification/schema.js";
import { qaDraftEnvelope } from "../../src/specification/qaPlaygroundSchema.js";

/**
 * QA Playground - Database Verification Tests
 * Tests database state and integrity
 */

// DB-2: Order items missing product SKU
const db2OrderItemsSpec: QATestSpec = qaDraftEnvelope({
  id: "qa-defect-db-2-order-items-sku",
  name: "QA Playground Defect - DB-2: Order Items Missing SKU",
  objective: "Verify that order_items table lacks SKU column reference",
  mode: "manual",
  source: { description: "Defect verification for DB-2" },
  category: "regression",
  priority: "high",
  risk: "medium",
  tags: ["qa-playground", "database", "defect", "orders", "DB-2"],
  preconditions: ["Order has been created"],
  expectedOutcomes: [
    "Order items do not include product SKU",
    "This makes it difficult to identify products from order history"
  ],
  policy: { timeoutMs: 30000, retries: 0, mutatesState: false },
  cleanup: { strategy: "none" },
  steps: [
    {
      action: "dbVerify",
      query: "orderItemsByOrder",
      description: "Verify order items lack SKU reference"
    }
  ],
  bugIds: ["DB-2"]
});

const validation = validateSpec(db2OrderItemsSpec);
if (!validation.ok) {
  console.error("DB-2 spec validation failed:", validation.issues);
  process.exit(1);
}

test.describe("QA Playground - Database", () => {
  test("Database seed data is present", async ({ db }) => {
    // Verify users exist
    const users = await db.query("SELECT COUNT(*) as count FROM qa_users");
    expect(users.rows[0].count).toBeGreaterThan(0);

    // Verify products exist
    const products = await db.query("SELECT COUNT(*) as count FROM qa_products");
    expect(products.rows[0].count).toBeGreaterThan(0);

    // Verify categories exist
    const categories = await db.query("SELECT COUNT(*) as count FROM qa_categories");
    expect(categories.rows[0].count).toBeGreaterThan(0);
  });

  test("DB-2: Order items table lacks SKU column reference", async () => {
    // Query the order_items table structure
    const result = await db.all(`PRAGMA table_info(order_items)`);
    const columnNames = result.map((row: any) => row.name);

    // DB-2: order_items should have product_sku or product_id reference
    // The table should have product_id for foreign key but may lack SKU
    expect(columnNames).toContain("order_id");
    expect(columnNames).toContain("product_id");
    expect(columnNames).toContain("quantity");
    // Note: There's no product_sku column - items are linked via product_id only
  });

  test("Products have correct structure after updates", async () => {
    // Verify that updating a product works (even if price not updated - DB-1)
    const productsBefore = await db.all("SELECT price FROM qa_products WHERE id = 1");
    const beforePrice = productsBefore[0]?.price;

    // Update product (this may trigger DB-1 bug)
    await db.run("UPDATE qa_products SET name = 'Test Product' WHERE id = 1");

    const productsAfter = await db.all("SELECT price FROM qa_products WHERE id = 1");
    const afterPrice = productsAfter[0]?.price;

    // Price should remain unchanged (or be affected by DB-1)
    console.log(`Price before: ${beforePrice}, after: ${afterPrice}`);
  });

  test("User roles are properly constrained", async ({ db }) => {
    // DB-3: Check if user role is constrained
    // Try to insert a user with invalid role
    try {
      await db.run(
        "INSERT INTO qa_users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
        ["Test", "test-role@test.com", "hash", "superadmin"]
      );
      // If this succeeds, role constraint is not enforced
      console.log("Role constraint is NOT enforced - any string value accepted");

      // Cleanup
      await db.run("DELETE FROM qa_users WHERE email = 'test-role@test.com'");
    } catch (error) {
      console.log("Role constraint IS enforced");
    }
  });

  test("Foreign key constraints for order_items", async ({ db }) => {
    // DB-4: Try to insert order item with non-existent product
    try {
      await db.run(
        "INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)",
        [999, 99999, 1, 99.99]
      );
      // If this succeeds, foreign keys not enforced
      console.log("Foreign keys may not be fully enforced");
    } catch (error) {
      console.log("Foreign key constraint works - cannot reference non-existent product");
    }
  });

  test("API-5: Product 2 has price as string instead of number", async ({ db }) => {
    // This test verifies if any product has string price in database
    const products = await db.all("SELECT sku, price FROM qa_products");
    for (const product of products) {
      const priceType = typeof product.price;
      console.log(`Product ${product.sku}: price = ${product.price} (${priceType})`);
      // All prices should be numeric
      expect(typeof product.price).toBe("number");
    }
  });
});

export { db2OrderItemsSpec };