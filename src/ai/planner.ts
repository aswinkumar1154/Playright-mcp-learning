import type { AppConfig } from "../config/index.js";
import { describeElementCatalog, SHOP_PRODUCTS } from "../framework/pages/shopElements.js";
import { draftEnvelope, validateSpec, type CreationMode, type TestSpec, type ValidationIssue } from "../specification/schema.js";
import { slugify } from "../specification/safety.js";
import { HostedLlmProvider, LocalLlmProvider } from "./llmProviders.js";
import { FreeLlmProvider } from "./freeLlmProvider.js";
import { MockProvider } from "./mockProvider.js";
import type { AIProvider, PlanContext, ProviderKind, ProviderPlan } from "./types.js";
import { ProviderError } from "./types.js";

export function createProvider(kind: ProviderKind, cfg: AppConfig, fetchImpl?: typeof fetch): AIProvider {
  switch (kind) {
    case "mock":
      return new MockProvider();
    case "local":
      return new LocalLlmProvider({ baseUrl: cfg.LOCAL_LLM_BASE_URL, model: cfg.LOCAL_LLM_MODEL, timeoutMs: cfg.LOCAL_LLM_TIMEOUT_MS, fetchImpl });
    case "hosted":
      return new HostedLlmProvider({
        enabled: cfg.HOSTED_LLM_ENABLED,
        baseUrl: cfg.HOSTED_LLM_BASE_URL,
        model: cfg.HOSTED_LLM_MODEL,
        apiKey: cfg.HOSTED_LLM_API_KEY,
        timeoutMs: cfg.LOCAL_LLM_TIMEOUT_MS,
        fetchImpl
      });
    case "free":
      return new FreeLlmProvider({
        baseUrl: cfg.FREE_LLM_BASE_URL,
        model: cfg.FREE_LLM_MODEL || "auto",
        apiKey: cfg.FREE_LLM_API_KEY,
        timeoutMs: cfg.LOCAL_LLM_TIMEOUT_MS,
        fetchImpl
      });
    default:
      throw new ProviderError(`Unknown provider: ${String(kind)}`, "disabled");
  }
}

export function defaultPlanContext(): PlanContext {
  return {
    products: SHOP_PRODUCTS.map((p) => ({ ...p })),
    elementCatalog: describeElementCatalog()
  };
}

export interface RejectedScenario {
  index: number;
  name: string;
  issues: ValidationIssue[];
}

export interface PlanConversion {
  specs: TestSpec[];
  rejected: RejectedScenario[];
}

/**
 * Wraps untrusted provider scenarios in the canonical envelope and validates each.
 * Anything that fails validation is reported and never stored as an executable spec.
 */
export function convertPlan(
  plan: ProviderPlan,
  opts: { planId: string; feature: string; targetId: string; mode?: CreationMode; now?: Date }
): PlanConversion {
  const specs: TestSpec[] = [];
  const rejected: RejectedScenario[] = [];
  const used = new Set<string>();
  const prefix = `${opts.mode === "agent" ? "agent" : "feat"}-${opts.planId.replace(/[^a-z0-9]/gi, "").slice(-6).toLowerCase()}`;

  plan.scenarios.forEach((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      rejected.push({ index, name: `Scenario ${index + 1}`, issues: [{ path: "(root)", message: "Scenario must be an object" }] });
      return;
    }
    const draft = { ...(raw as Record<string, unknown>) };
    const name = typeof draft.name === "string" ? draft.name : `Scenario ${index + 1}`;
    delete draft.id;
    // Fields the framework controls are never taken from the provider.
    for (const k of ["schemaVersion", "version", "approval", "createdAt", "updatedAt", "mode", "source", "target"]) delete draft[k];

    let specId = `${prefix}-${slugify(name, 60)}`.slice(0, 80).replace(/-+$/, "");
    for (let n = 2; used.has(specId); n++) specId = `${specId.slice(0, 76)}-${n}`;
    used.add(specId);

    const candidate = draftEnvelope(
      {
        ...(draft as object),
        id: specId,
        mode: opts.mode ?? "feature",
        target: { id: opts.targetId },
        source: { description: opts.feature.slice(0, 4000), planId: opts.planId, provider: plan.provider, model: plan.model.slice(0, 120) }
      } as Parameters<typeof draftEnvelope>[0],
      opts.now
    );
    const result = validateSpec(candidate);
    if (result.ok) specs.push(result.spec);
    else rejected.push({ index, name: name.slice(0, 200), issues: result.issues });
  });

  return { specs, rejected };
}
