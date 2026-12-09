import { Router } from "express";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getPool, hashPassword } from "../../../../src/framework/db/pool.js";

const ORDER_COLUMNS = `id, customer_name AS "customerName", product_id AS "productId", quantity,
  unit_price AS "unitPrice", total, created_at AS "createdAt"`;

export const orderInput = z.strictObject({
  customerName: z.string().trim().min(1).max(100),
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(10)
});

const loginInput = z.strictObject({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) });

const SESSION_TTL_MS = 60 * 60 * 1000;
const sessions = new Map<string, { email: string; displayName: string; expires: number }>();

function sessionFrom(header: string | undefined) {
  const token = header?.match(/^Bearer\s+([a-f0-9]{48})$/i)?.[1];
  if (!token) return undefined;
  const s = sessions.get(token);
  if (!s || s.expires < Date.now()) {
    sessions.delete(token);
    return undefined;
  }
  return s;
}

/** Cents-exact total so floating point never leaks into persisted amounts. */
export function calculateTotal(unitPrice: number, quantity: number): number {
  return Math.round(Math.round(unitPrice * 100) * quantity) / 100;
}

export function shopRouter(): Router {
  const r = Router();

  r.get("/health", async (_req, res) => {
    try {
      await getPool().query("SELECT 1");
      res.json({ status: "ok", database: "connected" });
    } catch {
      res.status(503).json({ status: "degraded", database: "unavailable" });
    }
  });

  r.get("/api/products", async (req, res) => {
    const q = z.object({ search: z.string().max(100).optional() }).safeParse(req.query);
    if (!q.success) return res.status(400).json({ error: "Invalid query" });
    try {
      const search = q.data.search?.trim();
      const result = search
        ? await getPool().query(
            "SELECT id, name, price, sku, stock, category, description FROM products WHERE name ILIKE $1 OR sku ILIKE $1 OR category ILIKE $1 ORDER BY id",
            [`%${search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`]
          )
        : await getPool().query("SELECT id, name, price, sku, stock, category, description FROM products ORDER BY id");
      return res.json(result.rows);
    } catch {
      return res.status(500).json({ error: "Could not load products" });
    }
  });

  r.get("/api/products/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid product id" });
    try {
      const result = await getPool().query("SELECT id, name, price, sku, stock, category, description FROM products WHERE id = $1", [id]);
      if (!result.rowCount) return res.status(404).json({ error: "Product not found" });
      return res.json(result.rows[0]);
    } catch {
      return res.status(500).json({ error: "Could not load product" });
    }
  });

  r.post("/api/auth/login", async (req, res) => {
    const parsed = loginInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Email and password are required" });
    try {
      const result = await getPool().query("SELECT email, display_name, password_salt, password_hash FROM demo_users WHERE email = $1", [
        parsed.data.email.toLowerCase()
      ]);
      const user = result.rows[0];
      const valid =
        user &&
        timingSafeEqual(Buffer.from(hashPassword(parsed.data.password, user.password_salt).hash, "hex"), Buffer.from(user.password_hash, "hex"));
      if (!valid) return res.status(401).json({ error: "Invalid email or password" });
      const token = randomBytes(24).toString("hex");
      sessions.set(token, { email: user.email, displayName: user.display_name, expires: Date.now() + SESSION_TTL_MS });
      return res.json({ token, displayName: user.display_name, email: user.email, notice: "Local demo session only" });
    } catch {
      return res.status(500).json({ error: "Login failed" });
    }
  });

  r.get("/api/auth/me", (req, res) => {
    const s = sessionFrom(req.header("authorization"));
    if (!s) return res.status(401).json({ error: "Not signed in" });
    return res.json({ email: s.email, displayName: s.displayName });
  });

  r.post("/api/orders", async (req, res) => {
    const parsed = orderInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid order",
        details: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }))
      });
    }
    const auth = req.header("authorization");
    if (auth && !sessionFrom(auth)) return res.status(401).json({ error: "Session expired. Please sign in again." });
    const runTag = req.header("x-test-run-id");
    if (runTag !== undefined && !/^[\w-]{6,100}$/.test(runTag)) return res.status(400).json({ error: "Invalid X-Test-Run-Id header" });

    const { customerName, productId, quantity } = parsed.data;
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const product = await client.query("SELECT id, price, stock FROM products WHERE id = $1", [productId]);
      if (!product.rowCount) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Product not found" });
      }
      const { price, stock } = product.rows[0] as { price: number; stock: number };
      if (stock <= 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "Product is currently unavailable" });
      }
      if (quantity > stock) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: `Only ${stock} unit(s) available` });
      }
      const total = calculateTotal(Number(price), quantity);
      const created = await client.query(
        `INSERT INTO orders(customer_name, product_id, quantity, unit_price, total, run_tag) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${ORDER_COLUMNS}`,
        [customerName, productId, quantity, price, total, runTag ?? null]
      );
      await client.query("COMMIT");
      return res.status(201).json(created.rows[0]);
    } catch {
      await client.query("ROLLBACK").catch(() => undefined);
      return res.status(500).json({ error: "Could not create order" });
    } finally {
      client.release();
    }
  });

  r.get("/api/orders/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid order id" });
    try {
      const result = await getPool().query(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1`, [id]);
      if (!result.rowCount) return res.status(404).json({ error: "Order not found" });
      return res.json(result.rows[0]);
    } catch {
      return res.status(500).json({ error: "Could not retrieve order" });
    }
  });

  return r;
}
