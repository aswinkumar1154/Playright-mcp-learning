import { open, Database } from "sqlite";
import sqlite3 from "sqlite3";
import { z } from "zod";
import type { QA_DB_QUERIES } from "../../specification/qaPlaygroundSchema.js";

type QAQueryName = (typeof QA_DB_QUERIES)[number];

interface QANamedQuery {
  description: string;
  params: z.ZodType<Record<string, unknown>>;
  sql: string;
  order: string[];
}

// Type for sqlite3 RunResult from the sqlite package
interface SqliteRunResult {
  lastID?: number;
  changes?: number;
}

/**
 * QA Playground SQLite database adapter.
 * Provides named query support for the QA Playground SQLite database.
 */
export class QAPlaygroundSqliteAdapter {
  private db: Database | null = null;
  private dbPath: string;

  constructor(dbPath: string = "./data/qa-playground.db") {
    this.dbPath = dbPath;
  }

  async connect(): Promise<void> {
    this.db = await open({
      filename: this.dbPath,
      driver: sqlite3.Database
    });
    // Enable foreign keys
    await this.db.exec("PRAGMA foreign_keys = ON");
  }

  async disconnect(): Promise<void> {
    if (this.db) {
      await this.db.close();
      this.db = null;
    }
  }

  getDb(): Database | null {
    return this.db;
  }

  async run(sql: string, params: unknown[] = []): Promise<SqliteRunResult> {
    if (!this.db) throw new Error("Database not connected");
    return this.db.run(sql, params);
  }

  async get(sql: string, params: unknown[] = []): Promise<Record<string, unknown> | undefined> {
    if (!this.db) throw new Error("Database not connected");
    return this.db.get(sql, params);
  }

  async all(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
    if (!this.db) throw new Error("Database not connected");
    return this.db.all(sql, params);
  }

  // QA Playground named queries
  private static readonly NAMED_QUERIES: Record<QAQueryName, QANamedQuery> = {
    userById: {
      description: "Fetch user by ID",
      params: z.object({ userId: z.coerce.number().int().positive() }),
      sql: `SELECT id, name, email, password_hash, role, api_token, created_at FROM users WHERE id = ?`,
      order: ["userId"]
    },
    userByEmail: {
      description: "Fetch user by email",
      params: z.object({ email: z.string().email() }),
      sql: `SELECT id, name, email, password_hash, role, api_token, created_at FROM users WHERE email = ?`,
      order: ["email"]
    },
    productById: {
      description: "Fetch product by ID",
      params: z.object({ productId: z.coerce.number().int().positive() }),
      sql: `SELECT id, sku, name, category, price, stock, description, image_emoji, created_at FROM products WHERE id = ?`,
      order: ["productId"]
    },
    productBySku: {
      description: "Fetch product by SKU",
      params: z.object({ sku: z.string().min(1).max(60) }),
      sql: `SELECT id, sku, name, category, price, stock, description, image_emoji, created_at FROM products WHERE sku = ?`,
      order: ["sku"]
    },
    productsByCategory: {
      description: "Fetch products by category",
      params: z.object({ category: z.string().min(1).max(100) }),
      sql: `SELECT id, sku, name, category, price, stock, description, image_emoji, created_at FROM products WHERE category = ? ORDER BY name`,
      order: ["category"]
    },
    orderById: {
      description: "Fetch order by ID with items",
      params: z.object({ orderId: z.coerce.number().int().positive() }),
      sql: `SELECT o.id, o.user_id, o.subtotal, o.shipping_fee, o.total, o.status, o.created_at,
                   oi.id as item_id, oi.product_id, oi.quantity, oi.unit_price
            FROM orders o
            LEFT JOIN order_items oi ON oi.order_id = o.id
            WHERE o.id = ?`,
      order: ["orderId"]
    },
    ordersByUser: {
      description: "Fetch all orders for a user",
      params: z.object({ userId: z.coerce.number().int().positive() }),
      sql: `SELECT o.id, o.user_id, o.subtotal, o.shipping_fee, o.total, o.status, o.created_at
            FROM orders o WHERE o.user_id = ? ORDER BY o.created_at DESC`,
      order: ["userId"]
    },
    orderItemsByOrder: {
      description: "Fetch order items for an order",
      params: z.object({ orderId: z.coerce.number().int().positive() }),
      sql: `SELECT oi.id, oi.order_id, oi.product_id, oi.quantity, oi.unit_price
            FROM order_items oi WHERE oi.order_id = ?`,
      order: ["orderId"]
    }
  };

  /**
   * Execute a named query with parameter validation.
   */
  async runNamedQuery(name: QAQueryName, rawParams: Record<string, unknown>): Promise<Record<string, unknown>[]> {
    const q = QAPlaygroundSqliteAdapter.NAMED_QUERIES[name];
    if (!q) throw new Error(`Unknown QA Playground query: ${name}`);

    const parsed = q.params.safeParse(rawParams);
    if (!parsed.success) {
      throw new Error(`Invalid parameters for ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    }

    const values = q.order.map((k) => parsed.data[k]);
    return this.all(q.sql, values);
  }

  /**
   * Check if the database has the expected schema.
   */
  async verifySchema(): Promise<boolean> {
    if (!this.db) return false;

    const tables = await this.all(`
      SELECT name FROM sqlite_master
      WHERE type='table' AND name IN ('users', 'products', 'orders', 'order_items')
    `);

    return tables.length === 4;
  }

  /**
   * Get table row counts for verification.
   */
  async getRowCounts(): Promise<Record<string, number>> {
    if (!this.db) return {};

    const tables = ["users", "products", "orders", "order_items"];
    const counts: Record<string, number> = {};

    for (const table of tables) {
      const result = await this.get(`SELECT COUNT(*) as count FROM ${table}`);
      counts[table] = Number(result?.count ?? 0);
    }

    return counts;
  }
}

// Singleton instance for shared use
let sqliteAdapter: QAPlaygroundSqliteAdapter | null = null;

export function getSqliteAdapter(dbPath?: string): QAPlaygroundSqliteAdapter {
  if (!sqliteAdapter) {
    sqliteAdapter = new QAPlaygroundSqliteAdapter(dbPath);
  }
  return sqliteAdapter;
}

export async function closeSqliteAdapter(): Promise<void> {
  if (sqliteAdapter) {
    await sqliteAdapter.disconnect();
    sqliteAdapter = null;
  }
}