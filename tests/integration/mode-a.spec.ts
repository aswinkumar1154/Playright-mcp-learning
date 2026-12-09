import { expect, test } from "@playwright/test";
import { approve, generatePlan, json, runAndWait, STUDIO } from "./helpers.js";

test.describe("Mode A · feature description → validated plan → approved execution", () => {
  test("generated scenarios execute through the shared engine with UI, API and independent DB verification", async ({ request }) => {
    const plan = await generatePlan(request, "Customers search the catalogue and place orders; the order total must be persisted in the database and invalid quantities rejected by the API.");
    expect(plan.rejected).toEqual([]);
    expect(plan.specs.length).toBeGreaterThan(2);
    for (const s of plan.specs) {
      expect(s.mode).toBe("feature");
      expect(s.approval.state).toBe("draft");
    }

    // Drafts must not execute.
    const order = plan.specs.find((s) => s.name.startsWith("Order placed in UI"))!;
    const boundary = plan.specs.find((s) => s.name.startsWith("API rejects quantities"))!;
    expect(order && boundary).toBeTruthy();
    const draftRun = await request.post(`${STUDIO}/runs`, { data: { specIds: [order.id] } });
    expect(draftRun.status()).toBe(422);

    await approve(request, order.id);
    await approve(request, boundary.id);
    const run = await runAndWait(request, [order.id, boundary.id]);

    expect(run.status, JSON.stringify(run.results.map((r) => [r.title, r.outcome, r.error]))).toBe("completed");
    expect(run.summary?.byOutcome.passed).toBe(4);
    expect(run.reportUrl).toBeTruthy();
    const e2e = run.results.find((r) => r.specId === order.id)!;
    expect(e2e.mode).toBe("feature");
    expect(e2e.steps.map((s) => s.type)).toEqual(expect.arrayContaining(["businessAction", "assertUi", "apiAssert", "dbVerify"]));
    expect(e2e.steps.every((s) => s.status === "passed")).toBe(true);
    expect(e2e.steps.find((s) => s.type === "dbVerify")!.detail).toContain("orderById: 1 row(s)");

    const report = await request.get(`http://127.0.0.1:3000${run.reportUrl}`);
    expect(report.status()).toBe(200);
    expect(await report.text()).toContain("Playwright");
    const summary = await json<{ status: string; summary: { total: number } }>(await request.get(`http://127.0.0.1:3000${run.summaryUrl}`));
    expect(summary.status).toBe("completed");
    expect(summary.summary.total).toBe(4);
  });
});
