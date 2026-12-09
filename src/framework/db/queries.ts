import { z } from "zod";
import type pg from "pg";
import type { DB_QUERIES } from "../../specification/schema.js";

type QueryName = (typeof DB_QUERIES)[number];

interface NamedQuery {
  description: string;
  params: z.ZodType<Record<string, unknown>>;
  sql: string;
  order: string[];
}

/**
 * Allowlisted, parameterised verification queries. Specs reference these by name;
 * arbitrary SQL is never accepted from specs, the UI, or an AI provider.
 */
export const NAMED_QUERIES: Record<QueryName, NamedQuery> = {
  orderById: {
    description: "Fetch one order with its product",
    params: z.object({ orderId: z.coerce.number().int().positive() }),
    sql: `SELECT o.id, o.customer_name, o.product_id, p.sku, o.quantity, o.unit_price, o.total, o.run_tag
          FROM orders o JOIN products p ON p.id = o.product_id WHERE o.id = $1`,
    order: ["orderId"]
  },
  ordersByCustomer: {
    description: "All orders for a customer name",
    params: z.object({ customerName: z.string().min(1).max(100) }),
    sql: `SELECT o.id, o.customer_name, o.product_id, o.quantity, o.unit_price, o.total, o.run_tag
          FROM orders o WHERE o.customer_name = $1 ORDER BY o.id`,
    order: ["customerName"]
  },
  ordersByRunTag: {
    description: "Orders created by a specific test run",
    params: z.object({ runTag: z.string().min(1).max(100) }),
    sql: `SELECT o.id, o.customer_name, o.product_id, o.quantity, o.total FROM orders o WHERE o.run_tag = $1 ORDER BY o.id`,
    order: ["runTag"]
  },
  productBySku: {
    description: "Product by SKU",
    params: z.object({ sku: z.string().min(1).max(60) }),
    sql: `SELECT id, name, price, sku, stock FROM products WHERE sku = $1`,
    order: ["sku"]
  },
  productById: {
    description: "Product by id",
    params: z.object({ productId: z.coerce.number().int().positive() }),
    sql: `SELECT id, name, price, sku, stock FROM products WHERE id = $1`,
    order: ["productId"]
  }
};

export async function runNamedQuery(
  db: pg.Pool | pg.PoolClient,
  name: QueryName,
  rawParams: Record<string, unknown>
): Promise<Record<string, unknown>[]> {
  const q = NAMED_QUERIES[name];
  if (!q) throw new Error(`Unknown query: ${name}`);
  const parsed = q.params.safeParse(rawParams);
  if (!parsed.success) {
    throw new Error(`Invalid parameters for ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  }
  const values = q.order.map((k) => parsed.data[k]);
  const result = await db.query(q.sql, values);
  return result.rows;
}

/** Deletes demo orders owned by a run tag. Only rows tagged by the test run are touched. */
export async function cleanupRunTag(db: pg.Pool, runTag: string): Promise<number> {
  if (!/^[\w-]{6,100}$/.test(runTag)) throw new Error("Refusing cleanup: invalid run tag");
  const result = await db.query("DELETE FROM orders WHERE run_tag = $1", [runTag]);
  return result.rowCount ?? 0;
}
