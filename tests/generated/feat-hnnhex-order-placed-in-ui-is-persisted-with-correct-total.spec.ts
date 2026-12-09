// GENERATED DRAFT from spec 'feat-hnnhex-order-placed-in-ui-is-persisted-with-correct-total' v1 (mode: feature, approval: approved).
// The Studio executes the canonical JSON spec through the shared engine. This file is a reviewable export
// that uses the same fixtures, page objects, API client and database helpers.
import { test, expect, secret } from "../../src/framework/fixtures/index.js";
import { runNamedQuery, cleanupRunTag } from "../../src/framework/db/queries.js";
import { compare, getPath } from "../../src/execution/assertions.js";
import { API_RESPONSE_SCHEMAS } from "../../src/framework/api/client.js";

const parameterSets: Record<string, string | number | boolean>[] = [{}];

test.afterEach(async ({ db, testTag }) => {
  await cleanupRunTag(db, testTag);
});

for (const [index, param] of parameterSets.entries()) {
  test("Order placed in UI is persisted with correct total" + (parameterSets.length > 1 ? ` #${index + 1}` : ""), { tag: ["@order","@ui","@api","@database","@e2e"] }, async ({ page, shop, api, db, target, testTag }) => {
    void param; void shop; void api; void db; void target;
    const vars: Record<string, any> = {};
    const responses: Record<string, Awaited<ReturnType<typeof api.send>>> = {};
    await page.context().route("**/api/orders", (route) => route.continue({ headers: { ...route.request().headers(), "x-test-run-id": testTag } }));
    // 1. businessAction
    await shop.login(String("customer@demo.local"), String(secret("DEMO_USER_PASSWORD")));
    // 2. businessAction
    await shop.addToCart(String("Laptop Pro"), String("LAPTOP-PRO"), Number(2));
    // 3. businessAction
    Object.assign(vars, await shop.checkout(String(`UI Order ${testTag}`)));
    // 4. assertUi
    await expect(page.getByRole("heading", { name: "Order confirmed", exact: true })).toBeVisible();
    // 5. assertUi
    await expect(page.getByTestId("order-total")).toHaveText(String("$2598.00"));
    // 6. apiRequest
    responses["order"] = await api.send("GET", String(`/api/orders/${vars["orderId"]}`));
    vars["order"] = responses["order"].body;
    // 7. apiAssert
    expect(responses["order"].status).toBe(200);
    expect(API_RESPONSE_SCHEMAS["order"].safeParse(responses["order"].body).success, "schema order").toBe(true);
    expect(compare(getPath(responses["order"].body, "quantity"), "equals", 2).pass, "quantity equals").toBe(true);
    expect(compare(getPath(responses["order"].body, "total"), "approx", 2598).pass, "total approx").toBe(true);
    expect(compare(getPath(responses["order"].body, "productId"), "equals", 1).pass, "productId equals").toBe(true);
    // 8. dbVerify
    {
      const rows = await runNamedQuery(db, "orderById", { "orderId": vars["orderId"] });
      expect(rows).toHaveLength(1);
      expect(compare(getPath(rows[0], "quantity"), "equals", 2).pass, "quantity equals").toBe(true);
      expect(compare(getPath(rows[0], "unit_price"), "approx", 1299).pass, "unit_price approx").toBe(true);
      expect(compare(getPath(rows[0], "total"), "approx", 2598).pass, "total approx").toBe(true);
      expect(compare(getPath(rows[0], "sku"), "equals", "LAPTOP-PRO").pass, "sku equals").toBe(true);
    }
  });
}
