// GENERATED DRAFT from spec 'feat-hnnhex-api-rejects-quantities-outside-1-10' v1 (mode: feature, approval: approved).
// The Studio executes the canonical JSON spec through the shared engine. This file is a reviewable export
// that uses the same fixtures, page objects, API client and database helpers.
import { test, expect } from "../../src/framework/fixtures/index.js";
import { runNamedQuery, cleanupRunTag } from "../../src/framework/db/queries.js";
import { compare, getPath } from "../../src/execution/assertions.js";
import { API_RESPONSE_SCHEMAS } from "../../src/framework/api/client.js";

const parameterSets: Record<string, string | number | boolean>[] = [{"quantity":0},{"quantity":-1},{"quantity":11}];

test.afterEach(async ({ db, testTag }) => {
  await cleanupRunTag(db, testTag);
});

for (const [index, param] of parameterSets.entries()) {
  test("API rejects quantities outside 1-10" + (parameterSets.length > 1 ? ` #${index + 1}` : ""), { tag: ["@quantity","@api","@database","@validation"] }, async ({ page, shop, api, db, target, testTag }) => {
    void param; void shop; void api; void db; void target;
    const vars: Record<string, any> = {};
    const responses: Record<string, Awaited<ReturnType<typeof api.send>>> = {};
    await page.context().route("**/api/orders", (route) => route.continue({ headers: { ...route.request().headers(), "x-test-run-id": testTag } }));
    // 1. apiRequest
    responses["response"] = await api.send("POST", String("/api/orders"), { body: { "quantity": param["quantity"], "productId": 2, "customerName": `Boundary ${testTag}` } });
    vars["response"] = responses["response"].body;
    // 2. apiAssert
    expect(responses["response"].status).toBe(400);
    expect(API_RESPONSE_SCHEMAS["error"].safeParse(responses["response"].body).success, "schema error").toBe(true);
    expect(compare(getPath(responses["response"].body, "error"), "equals", "Invalid order").pass, "error equals").toBe(true);
    // 3. dbVerify
    {
      const rows = await runNamedQuery(db, "ordersByCustomer", { "customerName": `Boundary ${testTag}` });
      expect(rows).toHaveLength(0);
    }
  });
}
