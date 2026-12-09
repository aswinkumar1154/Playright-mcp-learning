import { expect, test } from "@playwright/test";
import { getTarget, loadConfig } from "../../src/config/index.js";
import { convertTimeline, pageIdFromUrl, suggestTimeline } from "../../src/recording/convert.js";
import type { RecordedEvent } from "../../src/recording/types.js";
import { generateTypeScript, expr } from "../../src/specification/codegen.js";
import { MockProvider } from "../../src/ai/mockProvider.js";
import { convertPlan, defaultPlanContext } from "../../src/ai/planner.js";

const target = getTarget("demo-shop", loadConfig({}, true))!;
const base = target.baseUrl;

const events: RecordedEvent[] = [
  { seq: 1, kind: "navigate", url: `${base}#/login`, ts: 1, candidates: [] },
  { seq: 2, kind: "fill", url: `${base}#/login`, ts: 2, value: "customer@demo.local", candidates: [{ strategy: "testId", value: "login-email" }, { strategy: "label", value: "Email" }], element: { tag: "input", label: "Email" } },
  { seq: 3, kind: "fill", url: `${base}#/login`, ts: 3, sensitive: true, candidates: [{ strategy: "testId", value: "login-password" }], element: { tag: "input", type: "password" } },
  { seq: 4, kind: "click", url: `${base}#/login`, ts: 4, candidates: [{ strategy: "role", role: "button", name: "Sign in" }], element: { tag: "button", role: "button", name: "Sign in" } },
  { seq: 5, kind: "navigate", url: `${base}#/products`, ts: 5, candidates: [], observed: true },
  { seq: 6, kind: "assert", url: `${base}#/products`, ts: 6, assertion: "textEquals", expected: "Demo Customer", candidates: [{ strategy: "testId", value: "signed-in-user" }], element: { tag: "span", testId: "signed-in-user" } },
  { seq: 7, kind: "unsupported", url: `${base}#/products`, ts: 7, detail: "Enter key pressed", candidates: [] }
];

test.describe("recording conversion (Mode B)", () => {
  test("default timeline excludes observed navigations and unsupported events; never carries sensitive values", () => {
    const t = suggestTimeline(events);
    expect(t.find((x) => x.kind === "navigate" && x.url.endsWith("#/products"))?.include).toBe(false);
    expect(t.find((x) => x.kind === "unsupported")?.include).toBe(false);
    expect(t.find((x) => x.sensitive)?.value).toBeUndefined();
    expect(t[1].locator).toEqual({ strategy: "testId", value: "login-email" });
  });

  test("converts to a valid canonical spec with secrets mapped and checkpoints as assertions", () => {
    const r = convertTimeline(
      { name: "Recorded login", objective: "Customer signs in", expectedOutcomes: ["Header shows Demo Customer"], priority: "high", category: "positive", timeline: suggestTimeline(events) },
      { recordingId: "rec-unit-abc123", target, now: new Date("2026-01-01T00:00:00Z") }
    );
    expect(r.issues).toEqual([]);
    const spec = r.spec!;
    expect(spec.mode).toBe("recording");
    expect(spec.approval.state).toBe("draft");
    expect(spec.steps[0]).toMatchObject({ type: "navigate", path: "#/login" });
    expect(JSON.stringify(spec)).not.toContain("hunter");
    expect(spec.steps.find((s) => s.type === "fill" && s.sensitive)).toMatchObject({ value: "{{secret.DEMO_USER_PASSWORD}}" });
    expect(spec.steps.at(-1)).toMatchObject({ type: "assertUi", assertion: "textEquals", expected: "Demo Customer", checkpoint: true });
    // Known elements reuse the shared registry identity.
    expect(spec.steps.find((s) => s.type === "click")).toMatchObject({ target: { element: { page: "shop-login", key: "sign-in" } } });
    expect(r.notes.some((n) => n.includes("Sensitive"))).toBe(true);
  });

  test("a recording without checkpoints cannot become a spec", () => {
    const t = suggestTimeline(events.filter((e) => e.kind !== "assert"));
    const r = convertTimeline({ name: "No checks", objective: "Missing assertions", expectedOutcomes: ["Something"], priority: "low", category: "positive", timeline: t }, { recordingId: "rec-unit-x", target });
    expect(r.spec).toBeUndefined();
    expect(r.issues.some((i) => i.message.includes("explicit assertion"))).toBe(true);
  });

  test("including an unsupported action is explained, not silently dropped", () => {
    const t = suggestTimeline(events).map((x) => ({ ...x, include: true }));
    const r = convertTimeline({ name: "Bad", objective: "Includes unsupported", expectedOutcomes: ["x y z"], priority: "low", category: "positive", timeline: t }, { recordingId: "rec-unit-y", target });
    expect(r.issues.some((i) => i.message.startsWith("Unsupported action"))).toBe(true);
  });

  test("page identity from URL", () => {
    expect(pageIdFromUrl(`${base}#/cart`)).toBe("shop-cart");
    expect(pageIdFromUrl(`${base}#/order/12`)).toBe("shop-confirmation");
    expect(pageIdFromUrl(`${base}#/weird`)).toBe("rec-weird");
  });
});

test.describe("trusted code generation", () => {
  test("generated drafts escape all spec text and reference shared fixtures", async () => {
    const plan = await new MockProvider().generateTestPlan({ feature: "order persistence with database checks", targetId: "demo-shop" }, defaultPlanContext());
    const { specs } = convertPlan(plan, { planId: "plan-codegen1", feature: "x", targetId: "demo-shop" });
    const order = specs.find((s) => s.name.startsWith("Order placed"))!;
    const code = generateTypeScript(order);
    expect(code).toContain('from "../../src/framework/fixtures/index.js"');
    expect(code).toContain("runNamedQuery(db, \"orderById\"");
    expect(code).toContain("cleanupRunTag");
    expect(code).toContain('secret("DEMO_USER_PASSWORD")');
    expect(code).not.toContain("{{");
  });

  test("expr() cannot be used to inject code", () => {
    expect(expr("`); process.exit(1); (`")).toBe(JSON.stringify("`); process.exit(1); (`"));
    expect(expr("a ${process.exit()} {{run.unique}}")).toBe("`a \\${process.exit()} ${testTag}`");
    expect(expr("{{var.created.id}}")).toBe('vars["created"]["id"]');
  });
});
