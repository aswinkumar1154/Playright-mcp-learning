import { closePool, migrate, waitForDatabase } from "../src/framework/db/pool.js";

// Applies the idempotent schema and deterministic seed (products + demo users). Safe to re-run.
try {
  await waitForDatabase(10, 1000);
  await migrate();
  console.log("Seed complete.");
} finally {
  await closePool();
}
