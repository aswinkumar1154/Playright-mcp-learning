import { test, expect } from "../../src/framework/fixtures/index.js";
import { API_RESPONSE_SCHEMAS } from "../../src/framework/api/client.js";

// Direct API tests against the local Express API using the shared ApiClient fixture.

test("API lists seeded products with a valid schema", async ({ api }) => {
  const res = await api.send("GET", "/api/products");
  expect(res.status).toBe(200);
  expect(API_RESPONSE_SCHEMAS.productList.safeParse(res.body).success).toBe(true);
  const products = res.body as { sku: string; price: number; stock: number }[];
  expect(products.length).toBeGreaterThanOrEqual(5);
  expect(products.find((p) => p.sku === "LAPTOP-PRO")?.price).toBe(1299);
  expect(products.find((p) => p.sku === "MON-4K")?.stock).toBe(0);
});

test("API search filters products and returns an empty list for no matches", async ({ api }) => {
  const hit = await api.send("GET", "/api/products?search=mouse");
  expect((hit.body as { sku: string }[]).map((p) => p.sku)).toEqual(["MOUSE-WL"]);
  const miss = await api.send("GET", "/api/products?search=zz-none");
  expect(miss.body).toEqual([]);
});

test("API returns 400 for invalid and 404 for unknown product ids", async ({ api }) => {
  expect((await api.send("GET", "/api/products/abc")).status).toBe(400);
  expect((await api.send("GET", "/api/products/999999")).status).toBe(404);
});

test("API rejects invalid order quantities", async ({ api }) => {
  for (const quantity of [0, -1, 11, 1.5]) {
    const res = await api.send("POST", "/api/orders", { body: { customerName: "Test", productId: 1, quantity } });
    expect(res.status, `quantity ${quantity}`).toBe(400);
    expect(API_RESPONSE_SCHEMAS.error.safeParse(res.body).success).toBe(true);
  }
});

test("API reports missing fields with field-level details", async ({ api }) => {
  const res = await api.send("POST", "/api/orders", { body: { productId: 1 } });
  expect(res.status).toBe(400);
  const fields = (res.body as { details: { field: string }[] }).details.map((d) => d.field);
  expect(fields).toEqual(expect.arrayContaining(["customerName", "quantity"]));
});

test("API rejects unknown fields and malformed JSON", async ({ api, request, target }) => {
  expect((await api.send("POST", "/api/orders", { body: { customerName: "x", productId: 1, quantity: 1, total: 0 } })).status).toBe(400);
  const res = await request.post(`${target.apiBaseUrl}/api/orders`, { headers: { "Content-Type": "application/json" }, data: "{not json" });
  expect(res.status()).toBe(400);
});

test("API enforces availability: out of stock (409) and above stock (409)", async ({ api }) => {
  const out = await api.send("POST", "/api/orders", { body: { customerName: "Stock check", productId: 5, quantity: 1 } });
  expect(out.status).toBe(409);
  const above = await api.send("POST", "/api/orders", { body: { customerName: "Stock check", productId: 4, quantity: 4 } });
  expect(above.status).toBe(409);
  expect((above.body as { error: string }).error).toBe("Only 3 unit(s) available");
});

test("API creates and retrieves an order with a cents-exact total", async ({ api, db, testTag }) => {
  try {
    const created = await api.send("POST", "/api/orders", { body: { customerName: "API Roundtrip", productId: 2, quantity: 3 } });
    expect(created.status).toBe(201);
    expect(API_RESPONSE_SCHEMAS.order.safeParse(created.body).success).toBe(true);
    const order = created.body as { id: number; total: number };
    expect(order.total).toBe(89.97);
    const fetched = await api.send("GET", `/api/orders/${order.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toMatchObject({ id: order.id, quantity: 3, productId: 2, total: 89.97 });
    expect((await api.send("GET", "/api/orders/0")).status).toBe(400);
    expect((await api.send("GET", "/api/orders/99999999")).status).toBe(404);
  } finally {
    await db.query("DELETE FROM orders WHERE run_tag = $1", [testTag]);
  }
});

test("API login accepts demo credentials and rejects wrong passwords", async ({ api }) => {
  const bad = await api.send("POST", "/api/auth/login", { body: { email: "customer@demo.local", password: "wrong-password" } });
  expect(bad.status).toBe(401);
  expect(JSON.stringify(bad.evidence)).not.toContain("wrong-password");
  const good = await api.send("POST", "/api/auth/login", { body: { email: "customer@demo.local", password: process.env.DEMO_USER_PASSWORD ?? "demo-password-123" } });
  expect(good.status).toBe(200);
  expect((good.body as { displayName: string }).displayName).toBe("Demo Customer");
});

test("health endpoint reports database connectivity", async ({ api }) => {
  const res = await api.send("GET", "/health");
  expect(res.body).toEqual({ status: "ok", database: "connected" });
});