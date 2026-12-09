import { test, expect } from "../../src/framework/fixtures/index.js";
import { cleanupRunTag, runNamedQuery } from "../../src/framework/db/queries.js";
import { LocatorRegistry } from "../../src/framework/locators/registry.js";

// PostgreSQL is queried independently of API responses.

test("seed data is deterministic", async ({ db }) => {
  const rows = await db.query("SELECT sku, price, stock FROM products ORDER BY id");
  expect(rows.rows.slice(0, 5)).toEqual([
    { sku: "LAPTOP-PRO", price: 1299, stock: 25 },
    { sku: "MOUSE-WL", price: 29.99, stock: 100 },
    { sku: "DOCK-USBC", price: 89.5, stock: 40 },
    { sku: "KEYB-MECH", price: 119, stock: 3 },
    { sku: "MON-4K", price: 349, stock: 0 }
  ]);
  const users = await db.query("SELECT email FROM demo_users ORDER BY email");
  expect(users.rows.map((u) => u.email)).toEqual(["customer@demo.local", "qa@demo.local"]);
});

test("order created through API is persisted with correct quantity, unit price and total", async ({ api, db, testTag }) => {
  const customerName = `DB Verification ${testTag}`;
  try {
    const res = await api.send("POST", "/api/orders", { body: { customerName, productId: 1, quantity: 2 } });
    expect(res.status).toBe(201);
    const id = (res.body as { id: number }).id;
    const rows = await runNamedQuery(db, "orderById", { orderId: id });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ customer_name: customerName, quantity: 2, unit_price: 1299, total: 2598, sku: "LAPTOP-PRO", run_tag: testTag });
  } finally {
    await cleanupRunTag(db, testTag);
  }
});

test("rejected requests create no order rows", async ({ api, db, testTag }) => {
  const customerName = `Rejected ${testTag}`;
  for (const body of [
    { customerName, productId: 1, quantity: 0 },
    { customerName, productId: 999999, quantity: 1 },
    { customerName, productId: 5, quantity: 1 },
    { customerName, productId: 4, quantity: 9 }
  ]) {
    expect((await api.send("POST", "/api/orders", { body })).status).toBeGreaterThanOrEqual(400);
  }
  expect(await runNamedQuery(db, "ordersByCustomer", { customerName })).toHaveLength(0);
});

test("run-tag cleanup deletes only test-owned rows", async ({ api, db, testTag }) => {
  await api.send("POST", "/api/orders", { body: { customerName: `Cleanup ${testTag}`, productId: 2, quantity: 1 } });
  const other = await db.query("INSERT INTO orders(customer_name, product_id, quantity, unit_price, total, run_tag) VALUES ($1,2,1,29.99,29.99,$2) RETURNING id", [
    `Other ${testTag}`,
    `${testTag}-other`
  ]);
  try {
    expect(await cleanupRunTag(db, testTag)).toBe(1);
    expect(await runNamedQuery(db, "ordersByRunTag", { runTag: testTag })).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM orders WHERE id=$1", [other.rows[0].id])).rowCount).toBe(1);
    await expect(cleanupRunTag(db, "x")).rejects.toThrow(/invalid run tag/);
  } finally {
    await cleanupRunTag(db, `${testTag}-other`);
  }
});

test("named queries reject invalid parameters (no arbitrary SQL)", async ({ db }) => {
  await expect(runNamedQuery(db, "orderById", { orderId: "1; DROP TABLE orders" })).rejects.toThrow(/Invalid parameters/);
  await expect(runNamedQuery(db, "dropAll" as never, {})).rejects.toThrow();
});

test("locator registry persists entries, proposals, approvals and versions", async ({ db, testTag }) => {
  const reg = new LocatorRegistry(db);
  const key = `unit-${testTag}`.toLowerCase().slice(0, 60);
  const entry = await reg.ensure("db-test-app", "page", key, { strategy: "testId", value: "old" });
  try {
    expect(entry.version).toBe(1);
    await reg.recordFailure(entry.id);
    const [p] = await reg.createProposals(entry.id, "run-dbtest", "spec-x", { strategy: "testId", value: "old" }, [
      { candidate: { strategy: "testId", value: "new" }, confidence: 0.7, rationale: { summary: "s", signals: [], evidence: {} } }
    ]);
    const [dup] = await reg.createProposals(entry.id, "run-dbtest", "spec-x", { strategy: "testId", value: "old" }, [
      { candidate: { strategy: "testId", value: "new" }, confidence: 0.7, rationale: { summary: "s", signals: [], evidence: {} } }
    ]);
    expect(dup.id).toBe(p.id);
    const approved = await reg.decide(p.id, "approved", "DB Tester");
    expect(approved.version).toBe(2);
    expect(approved.alternatives[0].locator).toEqual({ strategy: "testId", value: "new" });
    await expect(reg.decide(p.id, "rejected", "DB Tester")).rejects.toThrow(/already approved/);
    const rolled = await reg.rollback(entry.id, 1, "DB Tester");
    expect(rolled.alternatives).toEqual([]);
    expect((await reg.versions(entry.id)).map((v) => v.version)).toEqual([3, 2, 1]);
    const audit = await db.query("SELECT action FROM audit_log WHERE entity_type='locator' AND entity_id=$1 ORDER BY id", [String(entry.id)]);
    expect(audit.rows.map((r) => r.action)).toEqual(["proposal_approved", "rollback"]);
  } finally {
    await db.query("DELETE FROM locators WHERE id=$1", [entry.id]);
  }
});

test("execution history is persisted with per-test results", async ({ db }) => {
  const runs = await db.query("SELECT id, status, summary FROM test_runs WHERE status IN ('completed','failed') ORDER BY created_at DESC LIMIT 1");
  test.skip(!runs.rowCount, "No finished runs yet (run the integration project first)");
  const results = await db.query("SELECT outcome, steps FROM test_run_results WHERE run_id=$1", [runs.rows[0].id]);
  expect(results.rowCount).toBe(runs.rows[0].summary.total);
  for (const r of results.rows) expect(Array.isArray(r.steps)).toBe(true);
});