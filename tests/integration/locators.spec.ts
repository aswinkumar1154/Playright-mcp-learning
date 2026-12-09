import { expect, test } from "@playwright/test";
import { approve, json, runAndWait, STUDIO, uniqueSuffix, type SpecLike } from "./helpers.js";

interface Proposal {
  id: number;
  status: string;
  confidence: number;
  candidate: Record<string, unknown>;
  elementKey: string;
}
interface LocatorEntry {
  id: number;
  pageId: string;
  elementKey: string;
  alternatives: { locator: Record<string, unknown> }[];
  version: number;
}

const LOGIN = { type: "businessAction", name: "shop.login", params: { email: "customer@demo.local", password: "{{secret.DEMO_USER_PASSWORD}}" } };

test.describe("locator intelligence · controlled drift, proposal, approval, bounded repair, revalidation", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300000);

  test("drift is diagnosed, proposed, approved, repaired transparently and reversible", async ({ request }) => {
    const spec = await json<SpecLike>(
      await request.post(`${STUDIO}/specs`, {
        data: {
          id: `manual-heal-${uniqueSuffix()}`,
          name: "Checkout survives an approved locator change",
          objective: "Ordering one USB-C Dock succeeds and is persisted.",
          target: { id: "demo-shop" },
          category: "regression",
          priority: "high",
          risk: "medium",
          tags: ["locators"],
          expectedOutcomes: ["Order total is $89.50"],
          policy: { timeoutMs: 45000, retries: 0, mutatesState: true },
          cleanup: { strategy: "run-tag" },
          steps: [
            LOGIN,
            { type: "businessAction", name: "shop.addToCart", params: { productName: "USB-C Dock", sku: "DOCK-USBC", quantity: 1 } },
            { type: "businessAction", name: "shop.checkout", params: { customerName: "Heal {{run.unique}}" } },
            { type: "assertUi", target: { locator: { strategy: "testId", value: "order-total" } }, assertion: "textEquals", expected: "$89.50" },
            { type: "dbVerify", query: "orderById", params: { orderId: "{{var.orderId}}" }, expectRowCount: 1, fields: [{ path: "total", op: "equals", value: 89.5 }] }
          ]
        }
      })
    );
    await approve(request, spec.id);

    // Reset to a known registry state for the logical element (restores v1 if earlier runs approved alternatives).
    const before = (await json<LocatorEntry[]>(await request.get(`${STUDIO}/locators`))).find((l) => l.pageId === "shop-cart" && l.elementKey === "place-order");
    if (before && before.alternatives.length) {
      await json(await request.post(`${STUDIO}/locators/${before.id}/rollback`, { data: { version: 1, reviewer: "Integration Tester" } }));
    }

    // 1. Baseline run records the last successful observation.
    const baseline = await runAndWait(request, [spec.id]);
    expect(baseline.results[0].outcome).toBe("passed");

    // 2. Injected drift: primary locator fails; no approved alternative → needs_review with evidence-backed proposal.
    const drift = await runAndWait(request, [spec.id], { faultInjection: "locator-drift" });
    const failed = drift.results[0];
    expect(drift.status).toBe("failed");
    expect(failed.outcome).toBe("needs_review");
    expect(failed.diagnosis?.category).toBe("locator_failure");
    const proposalRefs = failed.diagnosis?.details?.proposals ?? [];
    expect(proposalRefs.length).toBe(1);

    const pending = await json<Proposal[]>(await request.get(`${STUDIO}/locators/proposals?status=pending`));
    const proposal = pending.find((p) => p.id === proposalRefs[0].id)!;
    expect(proposal.elementKey).toBe("place-order");
    expect(proposal.candidate).toEqual({ strategy: "testId", value: "submit-order" });
    expect(Number(proposal.confidence)).toBeGreaterThanOrEqual(0.45);

    // 3. Human approval adds an alternative; the spec source is unchanged.
    const entry = await json<LocatorEntry>(await request.post(`${STUDIO}/locators/proposals/${proposal.id}/decision`, { data: { decision: "approved", reviewer: "Integration Tester" } }));
    expect(entry.alternatives[0].locator).toEqual({ strategy: "testId", value: "submit-order" });
    const unchanged = await json<{ spec: SpecLike }>(await request.get(`${STUDIO}/specs/${spec.id}`));
    expect(unchanged.spec.version).toBe(spec.version);

    // 4. Drift again: bounded retry with the approved alternative; reported as a repair, not a plain pass.
    const repaired = await runAndWait(request, [spec.id], { faultInjection: "locator-drift" });
    const r = repaired.results[0];
    expect(r.outcome).toBe("passed_after_approved_repair");
    expect(repaired.status).toBe("completed");
    expect(r.diagnosis?.repairs?.[0]).toMatchObject({ from: "getByRole('button', { name: 'Place order' })", to: "getByTestId('submit-order')" });
    expect(r.steps.find((s) => s.repaired)).toBeTruthy();

    // 5. Without drift the primary locator is revalidated and used.
    const normal = await runAndWait(request, [spec.id]);
    expect(normal.results[0].outcome).toBe("passed");

    // 6. Rollback restores the earlier registry version; history is retained.
    const rolled = await json<LocatorEntry>(await request.post(`${STUDIO}/locators/${entry.id}/rollback`, { data: { version: 1, reviewer: "Integration Tester" } }));
    expect(rolled.alternatives).toEqual([]);
    expect(rolled.version).toBeGreaterThan(entry.version);
    const versions = await json<{ version: number; reason: string }[]>(await request.get(`${STUDIO}/locators/${entry.id}/versions`));
    expect(versions.some((v) => v.reason.includes("rolled back"))).toBe(true);
  });
});
