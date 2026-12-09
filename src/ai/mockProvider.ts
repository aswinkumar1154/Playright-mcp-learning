import { SHOP_SCENARIOS, detectTopics } from "./shopScenarios.js";
import type { AIProvider, PlanContext, PlanInput, ProviderPlan, ProviderStatus } from "./types.js";
import { ProviderError } from "./types.js";

export const MOCK_MODEL = "deterministic-shop-templates-v1";

/**
 * Deterministic provider: selects reviewed scenario templates by keyword. No network, no model.
 * The same input always yields the same plan.
 */
export class MockProvider implements AIProvider {
  readonly kind = "mock" as const;

  async status(): Promise<ProviderStatus> {
    return { kind: "mock", available: true, model: MOCK_MODEL, detail: "Deterministic templates. No network access.", sendsDataExternally: false };
  }

  async generateTestPlan(input: PlanInput, _context: PlanContext): Promise<ProviderPlan> {
    if (input.targetId !== "demo-shop") {
      throw new ProviderError(`The mock provider only has templates for 'demo-shop', not '${input.targetId}'`, "unavailable");
    }
    const topics = detectTopics(input.feature);
    const notes: string[] = [];
    let selected = SHOP_SCENARIOS.filter((s) => s.topics.some((t) => topics.includes(t)));
    if (selected.length === 0) {
      notes.push("No specific topics recognised; returning the core catalogue and order-persistence scenarios.");
      selected = SHOP_SCENARIOS.filter((s) => s.topics.includes("smoke") || s.topics.includes("persistence"));
    } else {
      notes.push(`Recognised topics: ${topics.join(", ")}.`);
    }
    return {
      provider: "mock",
      model: MOCK_MODEL,
      scenarios: structuredClone(selected.map((s) => s.draft)),
      notes
    };
  }
}
