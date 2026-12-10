import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db.js";

const router = Router();

const productSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().optional(),
  price: z.number().positive(),
  sku: z.string().unique(),
  stock: z.number().integer().nonnegative(),
  categoryId: z.string().optional()
});

// Get all products
router.get("/", async (req, res) => {
  const db = await getDb();
  const products = await db.all(`
    SELECT p.*, c.name as categoryName
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
  `);
  res.json({ products });
});

// Get single product by ID
router.get("/:id", async (req, res) => {
  const { id } = req.params;
  const db = await getDb();
  const product = await db.get(`
    SELECT p.*, c.name as categoryName
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE p.id = ?
  `, [id]);

  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  res.json({ product });
});

// Get product by SKU
router.get("/sku/:sku", async (req, res) => {
  const { sku } = req.params;
  const db = await getDb();
  const product = await db.get(
    `SELECT p.*, c.name as categoryName
     FROM products p
     LEFT JOIN categories c ON p.category_id = c.id
     WHERE p.sku = ?`,
    [sku]
  );

  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  res.json({ product });
});

// Create product (admin only)
router.post("/", async (req, res) => {
  const result = productSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: "Validation failed", issues: result.error.issues });
    return;
  }

  const db = await getDb();
  const { name, description, price, sku, stock, categoryId } = result.data;

  try {
    const product = await db.run(
      "INSERT INTO products (name, description, price, sku, stock, category_id) VALUES (?, ?, ?, ?, ?, ?)",
      [name, description || "", price, sku, stock, categoryId || null]
    );

    res.status(201).json({
      message: "Product created",
      product: {
        id: product.lastID,
        name,
        description,
        price,
        sku,
        stock,
        categoryId
      }
    });
  } catch (error: any) {
    if (error.message?.includes("UNIQUE constraint")) {
      res.status(409).json({ error: "SKU already exists" });
      return;
    }
    res.status(500).json({ error: "Failed to create product" });
  }
});

// Update product (admin only)
router.put("/:id", async (req, res) => {
  const { id } = req.params;
  const result = productSchema.partial().safeParse(req.body);

  if (!result.success) {
    res.status(400).json({ error: "Validation failed", issues: result.error.issues });
    return;
  }

  const db = await getDb();
  const updates = Object.entries(result.data).map(([key, value]) => [
    key.replace(/([A-Z])/g, "_$1").toLowerCase(),
    value
  ]);

  const setClause = updates.map(([key]) => `${key} = ?`).join(", ");
  const values = [...updates.map(([, val]) => val), id];

  try {
    const product = await db.run(
      `UPDATE products SET ${setClause} WHERE id = ?`,
      values
    );

    if (product.changes === 0) {
      res.status(404).json({ error: "Product not found" });
      return;
    }

    res.json({ message: "Product updated" });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to update product" });
  }
});

// Delete product (admin only) - BUG API-3: Returns 200 even if product not found
router.delete("/:id", async (req, res) => {
  const { id } = req.params;
  const db = await getDb();

  const product = await db.get("SELECT id FROM products WHERE id = ?", [id]);
  if (!product) {
    // BUG API-3: Returns 200 instead of 404 when product not found
    res.status(200).json({ message: "Product deleted", id });
    return;
  }

  try {
    await db.run("DELETE FROM products WHERE id = ?", [id]);
    res.status(200).json({ message: "Product deleted", id });
  } catch (error) {
    res.status(500).json({ error: "Failed to delete product" });
  }
});

// Get categories
router.get("/categories", async (req, res) => {
  const db = await getDb();
  const categories = await db.all("SELECT * FROM categories ORDER BY name");
  res.json({ categories });
});

export default router;