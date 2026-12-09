import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes, scryptSync } from "node:crypto";
import pg from "pg";
import { loadConfig, PROJECT_ROOT } from "../../config/index.js";

// NUMERIC columns arrive as strings by default; parse them so totals compare numerically.
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({ connectionString: loadConfig().DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
    pool.on("error", (err) => console.error("[db] idle client error:", err.message));
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = undefined;
    await p.end();
  }
}

export async function waitForDatabase(attempts = 20, delayMs = 1000): Promise<void> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await getPool().query("SELECT 1");
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error(`Database not reachable after ${attempts} attempts: ${(lastError as Error)?.message ?? "unknown error"}`);
}

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")): { salt: string; hash: string } {
  return { salt, hash: scryptSync(password, salt, 32).toString("hex") };
}

export const DEMO_USERS = [
  { email: "customer@demo.local", displayName: "Demo Customer" },
  { email: "qa@demo.local", displayName: "QA Reviewer" }
];

/** Applies the idempotent schema and deterministic demo seed. */
export async function migrate(): Promise<void> {
  const sql = await readFile(path.join(PROJECT_ROOT, "infra", "db", "init.sql"), "utf8");
  const client = await getPool().connect();
  try {
    // Serialise concurrent migrations (e.g. API + test worker starting together).
    await client.query("SELECT pg_advisory_lock(424242)");
    await client.query(sql);
    const password = loadConfig().DEMO_USER_PASSWORD;
    for (const u of DEMO_USERS) {
      const { salt, hash } = hashPassword(password);
      await client.query(
        `INSERT INTO demo_users(email, display_name, password_salt, password_hash) VALUES ($1,$2,$3,$4)
         ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name, password_salt = EXCLUDED.password_salt, password_hash = EXCLUDED.password_hash`,
        [u.email, u.displayName, salt, hash]
      );
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(424242)").catch(() => undefined);
    client.release();
  }
}
