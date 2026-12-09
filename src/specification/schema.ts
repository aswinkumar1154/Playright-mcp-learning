import { z } from "zod";

/**
 * Canonical, versioned test specification shared by all creation modes
 * (feature description, recording, agentic exploration, manual authoring).
 */
export const SPEC_SCHEMA_VERSION = "1.0" as const;

const MAX_TEXT = 2000;
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/, "Must be a lowercase slug (a-z, 0-9, -), 2-80 chars");
const varName = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/, "Invalid variable name");
const shortText = z.string().trim().min(1).max(200);
const longText = z.string().trim().min(1).max(MAX_TEXT);

const TEMPLATE_TOKEN = /\{\{\s*([^}]*)\s*\}\}/g;
const ALLOWED_TEMPLATE = /^(param\.[a-zA-Z][\w]{0,39}|var\.[a-zA-Z][\w]{0,39}(\.[\w]{1,40}){0,4}|run\.(id|unique)|secret\.[A-Z][A-Z0-9_]{0,39})$/;

/** A string that may contain only recognised template tokens. */
const templated = z
  .string()
  .max(MAX_TEXT)
  .superRefine((value, ctx) => {
    for (const m of value.matchAll(TEMPLATE_TOKEN)) {
      if (!ALLOWED_TEMPLATE.test(m[1].trim())) {
        ctx.addIssue({ code: "custom", message: `Unsupported template token: {{${m[1].trim().slice(0, 50)}}}` });
      }
    }
  });

export const ARIA_ROLES = [
  "button", "link", "textbox", "searchbox", "spinbutton", "combobox", "checkbox", "radio", "heading",
  "listitem", "list", "row", "cell", "table", "dialog", "alert", "status", "navigation", "main",
  "region", "img", "tab", "tabpanel", "option", "form", "article", "banner", "contentinfo"
] as const;

export const LocatorSchema = z.discriminatedUnion("strategy", [
  z.strictObject({ strategy: z.literal("role"), role: z.enum(ARIA_ROLES), name: z.string().min(1).max(200).optional(), exact: z.boolean().optional() }),
  z.strictObject({ strategy: z.literal("label"), value: z.string().min(1).max(200), exact: z.boolean().optional() }),
  z.strictObject({ strategy: z.literal("testId"), value: z.string().regex(/^[\w\-:.]{1,100}$/) }),
  z.strictObject({ strategy: z.literal("text"), value: z.string().min(1).max(200), exact: z.boolean().optional() }),
  z.strictObject({ strategy: z.literal("placeholder"), value: z.string().min(1).max(200) }),
  z.strictObject({
    strategy: z.literal("css"),
    value: z
      .string()
      .min(1)
      .max(300)
      .refine((v) => !/>>|^\s*(xpath|javascript|internal):/i.test(v), "Chained or engine-prefixed selectors are not allowed")
  })
]);
export type LocatorDescriptor = z.infer<typeof LocatorSchema>;

export const ElementRefSchema = z.strictObject({
  locator: LocatorSchema,
  /** Logical element identity used by the locator registry. */
  element: z.strictObject({ page: id, key: id }).optional(),
  description: z.string().max(300).optional()
});
export type ElementRef = z.infer<typeof ElementRefSchema>;

export const COMPARISON_OPS = ["equals", "notEquals", "contains", "gt", "gte", "lt", "lte", "approx", "exists", "notExists"] as const;
const scalar = z.union([z.string().max(MAX_TEXT), z.number(), z.boolean(), z.null()]);

export const FieldAssertionSchema = z
  .strictObject({
    path: z.string().regex(/^[\w]+(\.[\w]+){0,6}$/, "Path must be dot-separated identifiers/indexes"),
    op: z.enum(COMPARISON_OPS),
    value: z.union([scalar, templated]).optional()
  })
  .refine((a) => a.op === "exists" || a.op === "notExists" || a.value !== undefined, "A value is required for this operator");

export const DB_QUERIES = ["orderById", "ordersByCustomer", "ordersByRunTag", "productBySku", "productById"] as const;
export const API_SCHEMAS = ["product", "productList", "order", "error", "health"] as const;
export const BUSINESS_ACTIONS = ["shop.login", "shop.search", "shop.addToCart", "shop.checkout"] as const;

/** Variables each business action defines for later steps. */
export const BUSINESS_ACTION_OUTPUTS: Record<(typeof BUSINESS_ACTIONS)[number], string[]> = {
  "shop.login": [],
  "shop.search": ["resultCount"],
  "shop.addToCart": [],
  "shop.checkout": ["orderId", "orderTotal"]
};

const stepBase = {
  id: z.string().regex(/^[\w-]{1,40}$/).optional(),
  description: z.string().max(300).optional(),
  checkpoint: z.boolean().optional()
};

const UI_ASSERTIONS = ["visible", "hidden", "enabled", "disabled", "textEquals", "textContains", "valueEquals", "count"] as const;

export const ActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...stepBase, type: z.literal("navigate"), path: templated.pipe(z.string().min(1)) }),
  z.strictObject({ ...stepBase, type: z.literal("click"), target: ElementRefSchema }),
  z.strictObject({ ...stepBase, type: z.literal("fill"), target: ElementRefSchema, value: templated, sensitive: z.boolean().optional() }),
  z.strictObject({ ...stepBase, type: z.literal("select"), target: ElementRefSchema, value: templated.pipe(z.string().min(1)) }),
  z.strictObject({ ...stepBase, type: z.literal("check"), target: ElementRefSchema, checked: z.boolean() }),
  z.strictObject({
    ...stepBase,
    type: z.literal("waitFor"),
    target: ElementRefSchema,
    state: z.enum(["visible", "hidden", "attached", "detached"]),
    timeoutMs: z.number().int().min(100).max(60000).optional()
  }),
  z
    .strictObject({
      ...stepBase,
      type: z.literal("assertUi"),
      target: ElementRefSchema,
      assertion: z.enum(UI_ASSERTIONS),
      expected: z.union([templated, z.number().int().min(0)]).optional()
    })
    .refine(
      (a) => ["visible", "hidden", "enabled", "disabled"].includes(a.assertion) || a.expected !== undefined,
      "This assertion requires an expected value"
    ),
  z.strictObject({ ...stepBase, type: z.literal("assertUrl"), contains: templated.pipe(z.string().min(1)) }),
  z.strictObject({
    ...stepBase,
    type: z.literal("extract"),
    target: ElementRefSchema,
    as: varName,
    pattern: z
      .string()
      .max(200)
      .refine((p) => {
        try {
          new RegExp(p);
          return true;
        } catch {
          return false;
        }
      }, "Invalid regular expression")
      .optional()
  }),
  z.strictObject({
    ...stepBase,
    type: z.literal("apiRequest"),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
    path: templated.pipe(z.string().regex(/^\/(api|health)(\/|\?|$)/, "API paths must start with /api or /health")),
    headers: z.record(z.string().regex(/^[A-Za-z0-9-]{1,60}$/), templated).optional(),
    body: z.unknown().optional(),
    as: varName
  }),
  z.strictObject({
    ...stepBase,
    type: z.literal("apiAssert"),
    response: varName,
    status: z.number().int().min(100).max(599).optional(),
    schema: z.enum(API_SCHEMAS).optional(),
    body: z.array(FieldAssertionSchema).max(30).default([])
  }),
  z.strictObject({
    ...stepBase,
    type: z.literal("dbVerify"),
    query: z.enum(DB_QUERIES),
    params: z.record(varName, z.union([templated, z.number()])),
    expectRowCount: z.number().int().min(0).max(1000).optional(),
    fields: z.array(FieldAssertionSchema).max(30).default([])
  }),
  z.strictObject({
    ...stepBase,
    type: z.literal("businessAction"),
    name: z.enum(BUSINESS_ACTIONS),
    params: z.record(varName, z.union([templated, z.number()])).default({})
  })
]);
export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action["type"];
export const ASSERTION_ACTIONS: ActionType[] = ["assertUi", "assertUrl", "apiAssert", "dbVerify"];

export const CREATION_MODES = ["feature", "recording", "agent", "manual"] as const;
export type CreationMode = (typeof CREATION_MODES)[number];
export const APPROVAL_STATES = ["draft", "approved", "rejected"] as const;
export type ApprovalState = (typeof APPROVAL_STATES)[number];

const parameterSet = z.record(varName, z.union([z.string().max(MAX_TEXT), z.number(), z.boolean()]));

export const TestSpecSchema = z
  .strictObject({
    schemaVersion: z.literal(SPEC_SCHEMA_VERSION),
    id,
    version: z.number().int().min(1),
    name: shortText,
    objective: longText,
    mode: z.enum(CREATION_MODES),
    source: z.strictObject({
      description: z.string().max(4000).optional(),
      planId: z.string().max(80).optional(),
      recordingId: z.string().max(80).optional(),
      explorationId: z.string().max(80).optional(),
      provider: z.string().max(80).optional(),
      model: z.string().max(120).optional(),
      evidence: z.array(z.string().max(500)).max(20).optional()
    }),
    target: z.strictObject({ id }),
    category: z.enum(["positive", "negative", "boundary", "regression", "smoke"]),
    priority: z.enum(["critical", "high", "medium", "low"]),
    risk: z.enum(["high", "medium", "low"]),
    tags: z.array(z.string().regex(/^[\w-]{1,30}$/)).max(15).default([]),
    preconditions: z.array(z.string().max(300)).max(20).default([]),
    expectedOutcomes: z.array(z.string().trim().min(3).max(300)).min(1).max(30),
    dataProvider: z
      .strictObject({ kind: z.enum(["json", "csv"]), file: z.string().regex(/^[\w-]{1,60}\.(json|csv)$/, "Data files must be plain names in tests/data") })
      .optional(),
    parameters: z.array(parameterSet).max(50).optional(),
    pageObjects: z.array(z.string().regex(/^[\w.-]{1,60}$/)).max(20).default([]),
    policy: z.strictObject({
      timeoutMs: z.number().int().min(1000).max(300000).default(30000),
      retries: z.number().int().min(0).max(2).default(0),
      mutatesState: z.boolean()
    }),
    cleanup: z.strictObject({
      strategy: z.enum(["none", "run-tag"]),
      notes: z.string().max(300).optional()
    }),
    steps: z.array(ActionSchema).min(1).max(100),
    approval: z.strictObject({
      state: z.enum(APPROVAL_STATES),
      reviewer: z.string().max(100).optional(),
      reviewedAt: z.string().datetime().optional(),
      comment: z.string().max(1000).optional()
    }),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime()
  })
  .superRefine((spec, ctx) => {
    if (!spec.steps.some((s) => ASSERTION_ACTIONS.includes(s.type))) {
      ctx.addIssue({ code: "custom", path: ["steps"], message: "A test must contain at least one explicit assertion (assertUi, assertUrl, apiAssert or dbVerify)" });
    }
    const mutating = spec.steps.some(
      (s) => (s.type === "apiRequest" && s.method !== "GET") || (s.type === "businessAction" && s.name === "shop.checkout")
    );
    if (mutating && !spec.policy.mutatesState) {
      ctx.addIssue({ code: "custom", path: ["policy", "mutatesState"], message: "Spec performs state-changing operations; policy.mutatesState must be true" });
    }
    if (mutating && spec.cleanup.strategy === "none") {
      ctx.addIssue({ code: "custom", path: ["cleanup", "strategy"], message: "State-changing specs must declare a cleanup strategy" });
    }
    if (spec.approval.state !== "draft" && !spec.approval.reviewer) {
      ctx.addIssue({ code: "custom", path: ["approval", "reviewer"], message: "Approved or rejected specs require reviewer metadata" });
    }

    const paramKeys = spec.parameters?.length ? new Set(Object.keys(spec.parameters[0])) : undefined;
    if (spec.parameters?.length) {
      spec.parameters.forEach((p, i) => {
        const keys = Object.keys(p);
        if (keys.length !== paramKeys!.size || keys.some((k) => !paramKeys!.has(k))) {
          ctx.addIssue({ code: "custom", path: ["parameters", i], message: "All parameter sets must define the same keys" });
        }
      });
    }

    const defined = new Set<string>();
    spec.steps.forEach((step, index) => {
      for (const token of templateTokens(step)) {
        const [kind, name] = token.split(".");
        if (kind === "var" && !defined.has(name)) {
          ctx.addIssue({ code: "custom", path: ["steps", index], message: `Variable '${name}' is used before it is defined` });
        }
        if (kind === "param" && !spec.dataProvider && !paramKeys?.has(name)) {
          ctx.addIssue({ code: "custom", path: ["steps", index], message: `Parameter '${name}' is not provided by parameters or a data provider` });
        }
      }
      if (step.type === "apiAssert" && !defined.has(step.response)) {
        ctx.addIssue({ code: "custom", path: ["steps", index, "response"], message: `Response '${step.response}' has not been captured by an earlier apiRequest` });
      }
      if (step.type === "extract" || step.type === "apiRequest") defined.add(step.as);
      if (step.type === "businessAction") BUSINESS_ACTION_OUTPUTS[step.name].forEach((v) => defined.add(v));
    });
  });

export type TestSpec = z.infer<typeof TestSpecSchema>;
export type TestSpecInput = z.input<typeof TestSpecSchema>;

function templateTokens(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    for (const m of value.matchAll(TEMPLATE_TOKEN)) out.push(m[1].trim());
  } else if (Array.isArray(value)) {
    value.forEach((v) => templateTokens(v, out));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((v) => templateTokens(v, out));
  }
  return out;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult = { ok: true; spec: TestSpec } | { ok: false; issues: ValidationIssue[] };

export function validateSpec(input: unknown): ValidationResult {
  const parsed = TestSpecSchema.safeParse(input);
  if (parsed.success) return { ok: true, spec: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.slice(0, 50).map((i) => ({ path: i.path.join(".") || "(root)", message: i.message }))
  };
}

/** Builds a draft spec envelope with timestamps and defaults, ready for validation. */
export function draftEnvelope(
  fields: Omit<TestSpecInput, "schemaVersion" | "version" | "approval" | "createdAt" | "updatedAt">,
  now = new Date()
): TestSpecInput {
  const ts = now.toISOString();
  return { schemaVersion: SPEC_SCHEMA_VERSION, version: 1, approval: { state: "draft" }, createdAt: ts, updatedAt: ts, ...fields };
}
