// GENERATED DRAFT from spec 'feat-gkdeko-search-with-no-matches-shows-empty-state' v1 (mode: feature, approval: approved).
// The Studio executes the canonical JSON spec through the shared engine. This file is a reviewable export
// that uses the same fixtures, page objects, API client and database helpers.
import { test, expect, secret } from "../../src/framework/fixtures/index.js";

const parameterSets: Record<string, string | number | boolean>[] = [{}];

for (const [index, param] of parameterSets.entries()) {
  test("Search with no matches shows empty state" + (parameterSets.length > 1 ? ` #${index + 1}` : ""), { tag: ["@search","@ui","@negative"] }, async ({ page, shop, api, db, target, testTag }) => {
    void param; void shop; void api; void db; void target;
    const vars: Record<string, any> = {};
    const responses: Record<string, Awaited<ReturnType<typeof api.send>>> = {};
    // 1. businessAction
    await shop.login(String("customer@demo.local"), String(secret("DEMO_USER_PASSWORD")));
    // 2. businessAction
    vars.resultCount = await shop.search(String("zz-no-such-product"));
    // 3. assertUi
    await expect(page.getByTestId("empty-results")).toContainText(String("No products match"));
    // 4. assertUi
    await expect(page.locator("[data-testid^='product-card-']")).toHaveCount(Number(0));
  });
}
