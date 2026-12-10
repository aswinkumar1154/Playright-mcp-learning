import { expect, test } from "@playwright/test";
import { loadConfig } from "../../src/config/index.js";
import { json, REVIEWER, STUDIO, type SpecLike } from "./helpers.js";

test.describe("Phase 2 · FreeLLMAPI real-provider integration (opt-in)", () => {
  // This test is opt-in: it runs only when all FreeLLMAPI env vars are set AND the endpoint is reachable.
  // It is skipped automatically in CI or when configuration is missing.
  // Unit tests with mocked fetch remain the primary deterministic coverage.

  const cfg = loadConfig();

  const isConfigured =
    cfg.FREE_LLM_BASE_URL &&
    cfg.FREE_LLM_MODEL &&
    cfg.FREE_LLM_API_KEY &&
    cfg.FREE_LLM_BASE_URL.trim().length > 0 &&
    cfg.FREE_LLM_MODEL.trim().length > 0 &&
    cfg.FREE_LLM_API_KEY.trim().length > 0;

  const skipReason = "FreeLLMAPI not configured (FREE_LLM_BASE_URL, FREE_LLM_MODEL, FREE_LLM_API_KEY) — set in .env to enable this integration test";

  test.skip(!isConfigured, skipReason);

  test.setTimeout(180000);

  let freeProviderAvailable = false;

  test.beforeAll(async ({ request }) => {
    if (!isConfigured) return;
    const status = await json<{ selected: string; providers: { kind: string; available: boolean; detail: string; sendsDataExternally: boolean }[] }>(
      await request.get(`${STUDIO}/ai/providers`)
    );
    const free = status.providers.find((p) => p.kind === "free");
    freeProviderAvailable = free?.available === true;
  });

  test("FreeLLMAPI provider status shows available when endpoint is reachable", async ({ request }) => {
    test.skip(!freeProviderAvailable, "FreeLLMAPI endpoint not available (check FREE_LLM_BASE_URL, FREE_LLM_MODEL, FREE_LLM_API_KEY)");
    const status = await json<{ selected: string; providers: { kind: string; available: boolean; detail: string; sendsDataExternally: boolean }[] }>(
      await request.get(`${STUDIO}/ai/providers`)
    );
    const free = status.providers.find((p) => p.kind === "free");
    expect(free).toBeTruthy();
    expect(free!.available).toBe(true);
    expect(free!.sendsDataExternally).toBe(true);
    expect(free!.detail.toLowerCase()).toContain("available");
  });

  test("FreeLLMAPI generates a valid plan with structured scenarios", async ({ request }) => {
    test.skip(!freeProviderAvailable, "FreeLLMAPI endpoint not available");
    const feature = "As a registered customer, log in and verify the dashboard shows my name.";
    const plan = await generatePlan(request, feature, "free");
    expect(plan.planId).toMatch(/^plan-/);
    expect(plan.provider).toBe("free");
    expect(plan.model).toBeTruthy();

    // All generated specs must be drafts (never auto-approved)
    for (const s of plan.specs) {
      expect(s.mode).toBe("feature");
      expect(s.approval.state).toBe("draft");
      expect(s.target.id).toBe("demo-shop");
      expect(s.source.provider).toBe("free");
      expect(s.steps.length).toBeGreaterThan(0);
      // Must contain at least one assertion step
      const hasAssertion = s.steps.some((st) => st.type.startsWith("assert") || st.type === "apiAssert" || st.type === "dbVerify");
      expect(hasAssertion).toBe(true);
    }

    // Rejected scenarios are reported but not stored as executable specs
    expect(Array.isArray(plan.rejected)).toBe(true);
  });

  test("Generated draft specs can be retrieved and approved", async ({ request }) => {
    test.skip(!freeProviderAvailable, "FreeLLMAPI endpoint not available");
    const feature = "Search for a product and verify results display correctly.";
    const plan = await generatePlan(request, feature, "free");
    expect(plan.specs.length).toBeGreaterThan(0);

    // Pick the first valid spec
    const spec = plan.specs[0];

    // Verify it can be retrieved by ID
    const retrieved = await json<SpecLike>(await request.get(`${STUDIO}/specs/${spec.id}`));
    expect(retrieved.id).toBe(spec.id);
    expect(retrieved.approval.state).toBe("draft");

    // Approve it
    const approved = await json<SpecLike>(
      await request.post(`${STUDIO}/specs/${spec.id}/approval`, { data: { state: "approved", reviewer: REVIEWER } })
    );
    expect(approved.approval.state).toBe("approved");
    expect(approved.approval.reviewer).toBe(REVIEWER);
    expect(approved.approval.reviewedAt).toBeTruthy();
  });

  test("Approved FreeLLMAPI-generated spec executes through the shared engine", async ({ request }) => {
    test.skip(!freeProviderAvailable, "FreeLLMAPI endpoint not available");
    const feature = "As a customer, I want to view the product catalogue and see prices.";
    const plan = await generatePlan(request, feature, "free");
    expect(plan.specs.length).toBeGreaterThan(0);

    // Find a smoke/positive scenario that does NOT mutate state
    const candidate = plan.specs.find(
      (s) => s.category === "smoke" || (s.category === "positive" && s.policy?.mutatesState === false)
    );
    expect(candidate).toBeTruthy();

    // Approve it
    await json(await request.post(`${STUDIO}/specs/${candidate!.id}/approval`, { data: { state: "approved", reviewer: REVIEWER } }));

    // Execute
    const run = await json<{ runId: string }>(await request.post(`${STUDIO}/runs`, { data: { specIds: [candidate!.id], requestedBy: REVIEWER } }));

    // Poll for completion
    const deadline = Date.now() + 150000;
    let runStatus: { status: string; results: any[] } | undefined;
    await expect
      .poll(async () => {
        runStatus = await json(await request.get(`${STUDIO}/runs/${run.runId}`));
        return ["completed", "failed", "infrastructure_error", "cancelled"].includes(runStatus!.status);
      }, { timeout: 150000, intervals: [1000, 2000] })
      .toBe(true);

    expect(runStatus!.status).toBe("completed");
    expect(runStatus!.results.length).toBe(1);
    expect(runStatus!.results[0].mode).toBe("feature");
    expect(runStatus!.results[0].outcome).toBe("passed");
  });

  test("Editing an approved FreeLLMAPI spec returns it to draft and blocks execution", async ({ request }) => {
    test.skip(!freeProviderAvailable, "FreeLLMAPI endpoint not available");
    const feature = "Verify the login page loads correctly.";
    const plan = await generatePlan(request, feature, "free");
    expect(plan.specs.length).toBeGreaterThan(0);
    const spec = plan.specs[0];

    // Approve
    await json(await request.post(`${STUDIO}/specs/${spec.id}/approval`, { data: { state: "approved", reviewer: REVIEWER } }));

    // Edit (change name) — this should create a new draft revision
    const updated = await json<SpecLike>(
      await request.put(`${STUDIO}/specs/${spec.id}`, { data: { spec: { ...spec, name: "Updated: " + spec.name }, reviewer: REVIEWER, note: "renamed for test" } })
    );
    expect(updated.approval.state).toBe("draft");
    expect(updated.version).toBe(spec.version + 1);

    // Draft must not execute
    const res = await request.post(`${STUDIO}/runs`, { data: { specIds: [spec.id], requestedBy: REVIEWER } });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(JSON.stringify(body)).toContain("approval state is 'draft'");
  });
});

// Helper function for provider-specific generation
async function generatePlan(
  request: any,
  feature: string,
  provider?: string
): Promise<{ planId: string; specs: SpecLike[]; rejected: unknown[]; provider: string; model: string }> {
  const body = { feature, targetId: "demo-shop", provider };
  return json(await request.post(`${STUDIO}/plans`, { data: body }));
}