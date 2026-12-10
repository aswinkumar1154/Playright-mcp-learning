import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db.js";

const router = Router();

const cartItemSchema = z.object({
  productId: z.string(),
  quantity: z.number().integer().positive()
});

// Get cart items for current user
router.get("/", async (req, res) => {
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.json({ items: [], total: 0, shipping: 0, itemCount: 0 });
    return;
  }

  const items = await db.all(`
    SELECT ci.*, p.name as productName, p.price, p.sku
    FROM cart_items ci
    JOIN products p ON ci.product_id = p.id
    WHERE ci.user_id = ?
  `, [user.id]);

  let subtotal = 0;
  items.forEach((item: any) => {
    subtotal += item.price * item.quantity;
  });

  // Calculate shipping: $5 per item, minimum $5
  const shipping = Math.max(items.length, 1) * 5;

  // BUG UI-8: Total doesn't include shipping in the response
  res.json({
    items,
    total: subtotal, // BUG UI-8: Should be subtotal + shipping
    subtotal,
    shipping, // BUG UI-8: Shipping is calculated but not added to total
    itemCount: items.reduce((sum: number, item: any) => sum + item.quantity, 0)
  });
});

// Add item to cart
router.post("/add", async (req, res) => {
  const result = cartItemSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: "Validation failed", issues: result.error.issues });
    return;
  }

  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login to add items to cart" });
    return;
  }

  const { productId, quantity } = result.data;

  // Check if product exists and has stock
  const product = await db.get("SELECT id, stock FROM products WHERE id = ?", [productId]);
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  // Check stock
  const existingItem = await db.get(
    "SELECT quantity FROM cart_items WHERE user_id = ? AND product_id = ?",
    [user.id, productId]
  );

  const newQuantity = (existingItem?.quantity || 0) + quantity;

  if (newQuantity > product.stock) {
    res.status(400).json({
      error: "Insufficient stock",
      available: product stock - (existingItem?.quantity || 0)
    });
    return;
  }

  try {
    if (existingItem) {
      await db.run(
        "UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?",
        [newQuantity, user.id, productId]
      );
    } else {
      await db.run(
        "INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)",
        [user.id, productId, quantity]
      );
    }

    res.json({ message: "Item added to cart", quantity: newQuantity });
  } catch (error) {
    res.status(500).json({ error: "Failed to add item to cart" });
  }
});

// Update cart item quantity
router.put("/update", async (req, res) => {
  const result = z.object({
    productId: z.string(),
    quantity: z.number().integer()
  }).safeParse(req.body);

  if (!result.success) {
    res.status(400).json({ error: "Validation failed" });
    return;
  }

  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login" });
    return;
  }

  const { productId, quantity } = result.data;

  if (quantity === 0) {
    await db.run("DELETE FROM cart_items WHERE user_id = ? AND product_id = ?", [user.id, productId]);
    res.json({ message: "Item removed from cart" });
    return;
  }

  // Check stock
  const product = await db.get("SELECT stock FROM products WHERE id = ?", [productId]);
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  if (quantity > product.stock) {
    res.status(400).json({ error: "Insufficient stock" });
    return;
  }

  try {
    await db.run(
      "UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ?",
      [quantity, user.id, productId]
    );

    res.json({ message: "Cart updated", quantity });
  } catch (error) {
    res.status(500).json({ error: "Failed to update cart" });
  }
});

// Remove item from cart
router.delete("/:productId", async (req, res) => {
  const { productId } = req.params;
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login" });
    return;
  }

  await db.run("DELETE FROM cart_items WHERE user_id = ? AND product_id = ?", [user.id, productId]);
  res.json({ message: "Item removed from cart" });
});

// Clear cart
router.delete("/", async (req, res) => {
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login" });
    return;
  }

  await db.run("DELETE FROM cart_items WHERE user_id = ?", [user.id]);
  res.json({ message: "Cart cleared" });
});

export default router;