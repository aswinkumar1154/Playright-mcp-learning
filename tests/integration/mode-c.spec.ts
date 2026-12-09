import { expect, test } from "@playwright/test";
import { approve, json, runAndWait, STUDIO, type SpecLike } from "./helpers.js";

interface Exploration {
  id: string;
  status: string;
  error: string | null;
  observations: { pageId: string; blockedActions: { control: string }[]; probes: { action: string; observed: string }[]; screenshot?: string }[];
  proposals: { rationale: string; evidence: string[]; spec?: SpecLike & { category: string; policy: { mutatesState: boolean } } }[];
  stats: { pages: number; actions: number; limits: string[] };
}

test.describe("Mode C · bounded exploration → evidence-based proposals → approved execution", () => {
  test.setTimeout(240000);

  test("explores within limits, blocks state changes, and its approved proposals execute", async ({ request }) => {
    const { id } = await json<{ id: string }>(
      await request.post(`${STUDIO}/explorations`, { data: { targetId: "demo-shop", startPath: "#/products", maxPages: 4, maxActions: 25, maxDepth: 1, maxDurationMs: 60000 } })
    );
    let exp: Exploration | undefined;
    await expect
      .poll(async () => (exp = await json<Exploration>(await request.get(`${STUDIO}/explorations/${id}`))).status, { timeout: 120000, intervals: [1000, 2000] })
      .not.toBe("running");
    expect(exp!.status, exp!.error ?? "").toBe("completed");
    expect(exp!.stats.pages).toBeGreaterThan(0);
    expect(exp!.stats.pages).toBeLessThanOrEqual(4);
    expect(exp!.stats.actions).toBeLessThanOrEqual(25);

    const catalog = exp!.observations.find((o) => o.pageId === "shop-catalog")!;
    expect(catalog.blockedActions.some((b) => /to cart/i.test(b.control))).toBe(true);
    expect(catalog.probes.some((p) => p.action.includes("zz-no-such-item") && /No products match/.test(p.observed))).toBe(true);
    expect(catalog.screenshot).toMatch(/^explorations\/exp-[\w-]+\/page-\d+\.png$/);
    const shot = await request.get(`${STUDIO}/artifacts/${catalog.screenshot}`);
    expect(shot.status()).toBe(200);

    const valid = exp!.proposals.filter((p) => p.spec);
    expect(valid.length).toBeGreaterThan(2);
    for (const p of valid) {
      expect(p.spec!.mode).toBe("agent");
      expect(p.spec!.policy.mutatesState).toBe(false);
      expect(p.evidence.length).toBeGreaterThan(0);
    }

    const pick = [
      exp!.proposals.findIndex((p) => p.spec?.name.includes("stays disabled")),
      exp!.proposals.findIndex((p) => p.spec?.name.includes("shows the empty state")),
      exp!.proposals.findIndex((p) => p.spec?.name.startsWith("Page shop-catalog renders"))
    ].filter((i) => i >= 0);
    expect(pick.length).toBe(3);
    const accepted: SpecLike[] = [];
    for (const index of pick) accepted.push(await json<SpecLike>(await request.post(`${STUDIO}/explorations/${id}/accept`, { data: { index } })));
    for (const s of accepted) {
      expect(s.approval.state).toBe("draft");
      await approve(request, s.id);
    }
    const run = await runAndWait(request, accepted.map((s) => s.id));
    expect(run.status, JSON.stringify(run.results.map((r) => [r.title, r.outcome, r.error]))).toBe("completed");
    expect(run.results.every((r) => r.mode === "agent" && r.outcome === "passed")).toBe(true);
  });
});
