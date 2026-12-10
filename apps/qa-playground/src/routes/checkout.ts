import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db.js";

const router = Router();

const checkoutSchema = z.object({
  addressId: z.string().optional(),
  shippingAddress: z.object({
    name: z.string(),
    street: z.string(),
    city: z.string(),
    state: z.string(),
    zip: z.string(),
    country: z.string()
  }).optional(),
  paymentMethod: z.enum(["credit_card", "paypal", "bank_transfer"]),
  paymentData: z.any().optional()
});

// BUG API-2: Returns 201 instead of 200 for successful checkout
router.post("/", async (req, res) => {
  const result = checkoutSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: "Validation failed", issues: result.error.issues });
    return;
  }

  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login to checkout" });
    return;
  }

  // Get user's cart
  const cartItems = await db.all(`
    SELECT ci.*, p.price as productPrice, p.stock, p.name as productName
    FROM cart_items ci
    JOIN products p ON ci.product_id = p.id
    WHERE ci.user_id = ?
  `, [user.id]);

  if (cartItems.length === 0) {
    res.status(400).json({ error: "Your cart is empty" });
    return;
  }

  // Validate stock - BUG API-7: No stock validation before order creation
  // For some items, stock is not validated
  for (const item of cartItems) {
    const availableStock = item.stock -
      (await db.get("SELECT SUM(quantity) as reserved FROM order_items WHERE product_id = ? AND status = 'reserved'", [item.productId]) || 0);

    if (item.quantity > availableStock) {
      // BUG API-7: Allows checkout even when insufficient stock
      // In a real system, this would prevent checkout
    }
  }

  // Calculate totals
  let subtotal = 0;
  cartItems.forEach((item: any) => {
    subtotal += item.productPrice * item.quantity;
  });

  // BUG API-7: No stock reduction after order
  // BUG API-1: Order created without proper validation

  const shipping = Math.max(cartItems.length, 1) * 5;
  const tax = subtotal * 0.08; // 8% tax
  const total = subtotal + shipping + tax;

  // Handle shipping address
  let addressId: string | null = null;
  if (result.data.addressId) {
    addressId = result.data.addressId;
  } else if (result.data.shippingAddress) {
    const addr = result.data.shippingAddress;
    const addrResult = await db.run(
      "INSERT INTO addresses (user_id, name, street, city, state, zip, country, type) VALUES (?, ?, ?, ?, ?, ?, ?, 'shipping')",
      [user.id, addr.name, addr.street, addr.city, addr.state, addr.zip, addr.country]
    );
    addressId = addrResult.lastID?.toString();
  }

  // Create order
  const orderResult = await db.run(
    `INSERT INTO orders (user_id, total, status, shipping_address_id, payment_method, subtotal, tax, shipping)
     VALUES (?, ?, 'pending', ?, ?, ?, ?, ?)`,
    [user.id, total, addressId, result.data.paymentMethod, subtotal, tax, shipping]
  );

  const orderId = orderResult.lastID?.toString() || Date.now().toString();

  // Add order items
  for (const item of cartItems) {
    await db.run(
      "INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)",
      [orderId, item.productId, item.quantity, item.productPrice]
    );
  }

  // Clear cart
  await db.run("DELETE FROM cart_items WHERE user_id = ?", [user.id]);

  // BUG API-2: Returns 200 instead of 201 for successful order creation
  res.status(200).json({
    message: "Order created successfully",
    orderId,
    total,
    status: "pending"
  });
});

// Get order status
router.get("/:orderId", async (req, res) => {
  const { orderId } = req.params;
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login" });
    return;
  }

  const order = await db.get(
    `SELECT o.*,
     (SELECT name FROM addresses WHERE id = o.shipping_address_id) as shippingAddress,
     (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as itemCount
     FROM orders o
     WHERE o.id = ? AND o.user_id = ?`,
    [orderId, user.id]
  );

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const items = await db.all(
    `SELECT oi.*, p.name as productName, p.sku
     FROM order_items oi
     JOIN products p ON oi.product_id = p.id
     WHERE oi.order_id = ?`,
    [orderId]
  );

  res.json({ order, items });
});

// Cancel order
router.post("/:orderId/cancel", async (req, res) => {
  const { orderId } = req.params;
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login" });
    return;
  }

  const order = await db.get("SELECT id, status FROM orders WHERE id = ? AND user_id = ?", [orderId, user.id]);
  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  if (order.status !== "pending") {
    res.status(400).json({ error: "Cannot cancel non-pending order" });
    return;
  }

  await db.run("UPDATE orders SET status = 'cancelled' WHERE id = ?", [orderId]);
  res.json({ message: "Order cancelled" });
});

// Get user orders
router.get("/user/orders", async (req, res) => {
  const db = await getDb();
  const user = req.cookies?.sessionId ? JSON.parse(req.cookies.sessionId) : null;

  if (!user) {
    res.status(401).json({ error: "Please login" });
    return;
  }

  const orders = await db.all(
    `SELECT o.*,
     (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as itemCount
     FROM orders o
     WHERE o.user_id = ?
     ORDER BY o.created_at DESC`,
    [user.id]
  );

  res.json({ orders });
});

export default router;