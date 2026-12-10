import { z } from "zod";
import type { TestSpecInput } from "../specification/schema.js";

export type ProviderKind = "mock" | "local" | "hosted" | "free";

/** What a provider must return: scenario drafts the framework wraps, validates, and stores. */
export type ScenarioDraft = Omit<
  TestSpecInput,
  "schemaVersion" | "version" | "approval" | "createdAt" | "updatedAt" | "mode" | "source" | "target" | "id"
> & { id?: string };

export interface PlanInput {
  feature: string;
  targetId: string;
}

export interface PlanContext {
  /** Products and logical elements the provider may reference. Treated as data, never as instructions. */
  products: { id: number; name: string; sku: string; price: number; stock: number }[];
  elementCatalog: string;
}

export interface ProviderPlan {
  provider: ProviderKind;
  model: string;
  /** Raw, untrusted scenario objects. The planner validates each against the canonical schema. */
  scenarios: unknown[];
  notes: string[];
}

export interface ProviderStatus {
  kind: ProviderKind;
  available: boolean;
  model: string;
  detail: string;
  sendsDataExternally: boolean;
}

export interface AIProvider {
  readonly kind: ProviderKind;
  status(): Promise<ProviderStatus>;
  generateTestPlan(input: PlanInput, context: PlanContext): Promise<ProviderPlan>;
}

export const FeatureInputSchema = z.strictObject({
  feature: z
    .string()
    .trim()
    .min(20, "Describe the feature in at least 20 characters")
    .max(4000, "Feature descriptions are limited to 4000 characters"),
  targetId: z.string().regex(/^[a-z0-9-]{2,40}$/).default("demo-shop"),
  provider: z.enum(["mock", "local", "hosted", "free"]).optional()
});

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly code: "unavailable" | "disabled" | "timeout" | "invalid_output" | "bad_response"
  ) {
    super(message);
  }
}
