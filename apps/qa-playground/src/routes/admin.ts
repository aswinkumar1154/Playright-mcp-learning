import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db.js";
import bcrypt from "bcryptjs";

const router = Router();

// Admin middleware
const requireAdmin = async (req: any, res: any, next: any) => {
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const fullUser = await db.get("SELECT id, role FROM users WHERE id = ?", [user.id]);
  if (!fullUser || fullUser.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }

  req.user = fullUser;
  next();
};

// BUG API-7: password_hash exposed in user listings
router.get("/users", requireAdmin, async (req, res) => {
  const db = await getDb();
  // BUG API-7: Including password_hash in response
  const users = await db.all(`
    SELECT id, name, email, role, api_token, password_hash, created_at
    FROM users
    ORDER BY created_at DESC
  `);
  res.json({ users });
});

// Get single user
router.get("/users/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const db = await getDb();
  const user = await db.get(
    `SELECT id, name, email, role, api_token, created_at FROM users WHERE id = ?`,
    [id]
  );

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json({ user });
});

// Update user role
router.put("/users/:id/role", requireAdmin, async (req, res) => {
  const result = z.object({ role: z.enum(["user", "admin"]) }).safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: "Validation failed" });
    return;
  }

  const db = await getDb();
  const { id } = req.params;

  await db.run("UPDATE users SET role = ? WHERE id = ?", [result.data.role, id]);
  res.json({ message: "User role updated" });
});

// Delete user
router.delete("/users/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const db = await getDb();

  // Don't allow deleting yourself
  if (String(req.user.id) === id) {
    res.status(400).json({ error: "Cannot delete yourself" });
    return;
  }

  await db.run("DELETE FROM users WHERE id = ?", [id]);
  res.json({ message: "User deleted" });
});

// Get orders (all)
router.get("/orders", requireAdmin, async (req, res) => {
  const db = await getDb();
  const orders = await db.all(`
    SELECT o.*,
    (SELECT name FROM users WHERE id = o.user_id) as userName,
    (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as itemCount
    FROM orders o
    ORDER BY o.created_at DESC
  `);
  res.json({ orders });
});

// Get order items
router.get("/orders/:orderId/items", requireAdmin, async (req, res) => {
  const { orderId } = req.params;
  const db = await getDb();

  const items = await db.all(`
    SELECT oi.*, p.name as productName, p.sku
    FROM order_items oi
    JOIN products p ON oi.product_id = p.id
    WHERE oi.order_id = ?
  `, [orderId]);

  res.json({ items });
});

// Update order status
router.put("/orders/:orderId/status", requireAdmin, async (req, res) => {
  const result = z.object({
    status: z.enum(["pending", "processing", "shipped", "delivered", "cancelled", "returned"])
  }).safeParse(req.body);

  if (!result.success) {
    res.status(400).json({ error: "Validation failed" });
    return;
  }

  const db = await getDb();
  const { orderId } = req.params;

  await db.run("UPDATE orders SET status = ? WHERE id = ?", [result.data.status, orderId]);
  res.json({ message: "Order status updated" });
});

// Get products (all)
router.get("/products", requireAdmin, async (req, res) => {
  const db = await getDb();
  const products = await db.all(`
    SELECT p.*, c.name as categoryName
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    ORDER BY p.name
  `);
  res.json({ products });
});

// Get low stock products
router.get("/products/low-stock", requireAdmin, async (req, res) => {
  const db = await getDb();
  const products = await db.all(
    "SELECT * FROM products WHERE stock <= 10 ORDER BY stock ASC"
  );
  res.json({ products });
});

// Get stats
router.get("/stats", requireAdmin, async (req, res) => {
  const db = await getDb();

  const stats = await db.get(`
    SELECT
      (SELECT COUNT(*) FROM users) as totalUsers,
      (SELECT COUNT(*) FROM products) as totalProducts,
      (SELECT COUNT(*) FROM orders) as totalOrders,
      (SELECT COUNT(*) FROM order_items) as totalOrderItems,
      (SELECT SUM(total) FROM orders WHERE status = 'delivered') as revenue
  `);

  res.json({ stats });
});

export default router;