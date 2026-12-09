import { expect, test } from "@playwright/test";
import { approve, generatePlan, json, runAndWait, STUDIO, uniqueSuffix, type SpecLike } from "./helpers.js";

function manualSpec(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: "Manual price check",
    objective: "The Laptop Pro price shown in the catalogue matches the approved price.",
    target: { id: "demo-shop" },
    category: "regression",
    priority: "medium",
    risk: "low",
    tags: ["manual"],
    preconditions: [],
    expectedOutcomes: ["Laptop Pro shows $1299.00"],
    pageObjects: ["ShopCatalogPage"],
    policy: { timeoutMs: 30000, retries: 0, mutatesState: false },
    cleanup: { strategy: "none" },
    steps: [
      { type: "navigate", path: "#/products" },
      { type: "assertUi", target: { locator: { strategy: "testId", value: "product-price-LAPTOP-PRO" } }, assertion: "textEquals", expected: "$1299.00" }
    ],
    ...overrides
  };
}

test.describe("shared architecture and trustworthy results", () => {
  test.setTimeout(240000);

  test("specs from different creation modes run in one engine run with one report and one result model", async ({ request }) => {
    const plan = await generatePlan(request, "Regression check of the product catalogue API listing");
    const fromFeature = plan.specs.find((s) => s.name.startsWith("Product catalogue API"))!;
    const manual = await json<SpecLike>(await request.post(`${STUDIO}/specs`, { data: manualSpec(`manual-shared-${uniqueSuffix()}`) }));
    expect(manual.mode).toBe("manual");
    await approve(request, fromFeature.id);
    await approve(request, manual.id);

    const run = await runAndWait(request, [fromFeature.id, manual.id]);
    expect(run.status).toBe("completed");
    expect(new Set(run.results.map((r) => r.mode))).toEqual(new Set(["feature", "manual"]));
    expect(run.reportUrl).toBeTruthy();
    for (const r of run.results) expect(Object.keys(r).sort()).toEqual(Object.keys(run.results[0]).sort());
  });

  test("CSV and JSON data providers expand into parameterised executions", async ({ request }) => {
    const csv = await json<SpecLike>(
      await request.post(`${STUDIO}/specs`, {
        data: manualSpec(`manual-csv-${uniqueSuffix()}`, {
          name: "Invalid quantities from CSV are rejected without persistence",
          objective: "Every row of invalid-quantities.csv is rejected by the order API and creates no rows.",
          category: "boundary",
          expectedOutcomes: ["HTTP 400 for each row", "No order rows for the test customer"],
          dataProvider: { kind: "csv", file: "invalid-quantities.csv" },
          policy: { timeoutMs: 30000, retries: 0, mutatesState: true },
          cleanup: { strategy: "run-tag" },
          steps: [
            { type: "apiRequest", method: "POST", path: "/api/orders", body: { customerName: "CSV {{run.unique}}", productId: 2, quantity: "{{param.quantity}}" }, as: "res" },
            { type: "apiAssert", response: "res", status: 400, schema: "error", body: [{ path: "error", op: "equals", value: "Invalid order" }] },
            { type: "dbVerify", query: "ordersByCustomer", params: { customerName: "CSV {{run.unique}}" }, expectRowCount: 0, fields: [] }
          ]
        })
      })
    );
    const jsonSpec = await json<SpecLike>(
      await request.post(`${STUDIO}/specs`, {
        data: manualSpec(`manual-json-${uniqueSuffix()}`, {
          name: "Catalogue prices match the JSON reference data",
          objective: "Each SKU in catalogue.json has the expected price and stock in PostgreSQL and the API.",
          expectedOutcomes: ["Database and API agree with the reference data"],
          dataProvider: { kind: "json", file: "catalogue.json" },
          steps: [
            { type: "dbVerify", query: "productBySku", params: { sku: "{{param.sku}}" }, expectRowCount: 1, fields: [{ path: "price", op: "equals", value: "{{param.price}}" }, { path: "stock", op: "equals", value: "{{param.stock}}" }] },
            { type: "apiRequest", method: "GET", path: "/api/products?search={{param.sku}}", as: "list" },
            { type: "apiAssert", response: "list", status: 200, schema: "productList", body: [{ path: "0.price", op: "equals", value: "{{param.price}}" }] }
          ]
        })
      })
    );
    await approve(request, csv.id);
    await approve(request, jsonSpec.id);
    const run = await runAndWait(request, [csv.id, jsonSpec.id]);
    expect(run.status, JSON.stringify(run.results.map((r) => [r.title, r.outcome, r.error]))).toBe("completed");
    expect(run.results.filter((r) => r.specId === csv.id)).toHaveLength(4);
    expect(run.results.filter((r) => r.specId === jsonSpec.id)).toHaveLength(5);
  });

  test("a rejected specification cannot execute", async ({ request }) => {
    const spec = await json<SpecLike>(await request.post(`${STUDIO}/specs`, { data: manualSpec(`manual-reject-${uniqueSuffix()}`) }));
    await json(await request.post(`${STUDIO}/specs/${spec.id}/approval`, { data: { state: "rejected", reviewer: "Integration Tester", comment: "wrong scope" } }));
    const res = await request.post(`${STUDIO}/runs`, { data: { specIds: [spec.id] } });
    expect(res.status()).toBe(422);
    expect(JSON.stringify(await res.json())).toContain("approval state is 'rejected'");
  });

  test("invalid specifications are refused at the API boundary", async ({ request }) => {
    const res = await request.post(`${STUDIO}/specs`, {
      data: manualSpec(`manual-invalid-${uniqueSuffix()}`, { steps: [{ type: "shell", command: "whoami" }, { type: "assertUrl", contains: "x" }] })
    });
    expect(res.status()).toBe(422);
    const v = await json<{ ok: boolean }>(await request.post(`${STUDIO}/specs/validate`, { data: { name: "x" } }));
    expect(v.ok).toBe(false);
  });

  test("a selected but unavailable AI provider fails loudly instead of falling back", async ({ request }) => {
    const res = await request.post(`${STUDIO}/plans`, { data: { feature: "Customers log in and place an order for a laptop", provider: "local" } });
    expect([409, 502]).toContain(res.status());
    const body = await res.json();
    expect(body.provider).toBe("local");
    expect(body.specs).toBeUndefined();
  });

  test("an execution failure stays a failure in results and reports", async ({ request }) => {
    const wrong = await json<SpecLike>(
      await request.post(`${STUDIO}/specs`, {
        data: manualSpec(`manual-wrong-${uniqueSuffix()}`, {
          name: "Deliberately wrong expectation",
          steps: [
            { type: "navigate", path: "#/products" },
            { type: "assertUi", target: { locator: { strategy: "testId", value: "product-price-LAPTOP-PRO" } }, assertion: "textEquals", expected: "$999.00" }
          ]
        })
      })
    );
    await approve(request, wrong.id);
    const run = await runAndWait(request, [wrong.id]);
    expect(run.status).toBe("failed");
    const r = run.results[0];
    expect(r.outcome).toBe("failed");
    expect(r.diagnosis?.category).toBe("application_defect");
    expect(r.artifacts.some((a) => a.name.startsWith("screenshot"))).toBe(true);
    expect(r.artifacts.some((a) => a.name.startsWith("trace"))).toBe(true);
    expect(run.summary?.byOutcome.failed).toBe(1);
    expect(run.summary?.reportAvailable).toBe(true);
  });
});
