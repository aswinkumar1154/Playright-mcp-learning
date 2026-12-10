import { open, Database } from "sqlite";
import sqlite3 from "sqlite3";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, "..", "..", "data", "qa-playground.db");

let db: Database | null = null;

export async function getDb(): Promise<Database> {
  if (db) return db;

  // Ensure directory exists
  const dir = dirname(DB_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  db = await open({
    filename: DB_PATH,
    driver: sqlite3.Database
  });

  // Enable foreign keys
  await db.exec("PRAGMA foreign_keys = ON");

  return db;
}

export async function initDb(initType: 'schema' | 'seed' | 'reset'): Promise<void> {
  const database = await getDb();

  // Load SQL file
  const sqlPath = join(__dirname, "..", "data", `${initType}.sql`);

  if (!existsSync(sqlPath)) {
    console.warn(`[db] SQL file not found: ${sqlPath}`);
    return;
  }

  const sql = readFileSync(sqlPath, "utf-8");

  // Execute each statement (split by semicolon, handle multi-line)
  const statements = sql.split(";").filter(s => s.trim().length > 0 && !s.trim().startsWith('--'));

  for (const stmt of statements) {
    if (stmt.trim()) {
      await database.exec(stmt.trim() + ";");
    }
  }
}

export function getDbPath(): string {
  return DB_PATH;
}

export async function closeDb(): Promise<void> {
  if (db) {
    await db.close();
    db = null;
  }
}