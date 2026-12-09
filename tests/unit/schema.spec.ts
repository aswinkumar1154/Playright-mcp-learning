import { expect, test } from "@playwright/test";
import { SHOP_SCENARIOS } from "../../src/ai/shopScenarios.js";
import { draftEnvelope, validateSpec, type TestSpecInput } from "../../src/specification/schema.js";

function base(overrides: Partial<TestSpecInput> = {}): TestSpecInput {
  return draftEnvelope(
    {
      id: "unit-sample-spec",
      name: "Sample",
      objective: "Validate the schema",
      mode: "manual",
      source: {},
      target: { id: "demo-shop" },
      category: "positive",
      priority: "medium",
      risk: "low",
      tags: [],
      preconditions: [],
      expectedOutcomes: ["Heading visible"],
      pageObjects: [],
      policy: { timeoutMs: 30000, retries: 0, mutatesState: false },
      cleanup: { strategy: "none" },
      steps: [
        { type: "navigate", path: "#/products" },
        { type: "assertUi", target: { locator: { strategy: "role", role: "heading", name: "Products" } }, assertion: "visible" }
      ],
      ...overrides
    },
    new Date("2026-01-01T00:00:00Z")
  );
}

test.describe("canonical specification schema", () => {
  test("accepts a minimal valid spec", () => {
    const r = validateSpec(base());
    expect(r.ok).toBe(true);
  });

  test("every built-in mock scenario validates", () => {
    for (const s of SHOP_SCENARIOS) {
      const r = validateSpec(base({ ...s.draft, id: "unit-mock-check" } as Partial<TestSpecInput>));
      expect(r.ok, `${s.draft.name}: ${r.ok ? "" : JSON.stringify(r.issues)}`).toBe(true);
    }
  });

  test("rejects unknown action types", () => {
    const r = validateSpec(base({ steps: [{ type: "runShell", command: "rm -rf /" } as never, { type: "assertUrl", contains: "x" }] }));
    expect(r.ok).toBe(false);
  });

  test("rejects unknown fields (strict objects)", () => {
    const r = validateSpec({ ...base(), executeCode: "process.exit()" });
    expect(r.ok).toBe(false);
  });

  test("requires at least one explicit assertion", () => {
    const r = validateSpec(base({ steps: [{ type: "navigate", path: "#/products" }] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.message.includes("explicit assertion"))).toBe(true);
  });

  test("rejects chained or engine-prefixed CSS selectors", () => {
    for (const value of ["div >> text=Buy", "xpath://button"]) {
      const r = validateSpec(base({ steps: [{ type: "click", target: { locator: { strategy: "css", value } } }, { type: "assertUrl", contains: "x" }] }));
      expect(r.ok, value).toBe(false);
    }
  });

  test("rejects unsupported template tokens", () => {
    const r = validateSpec(base({ steps: [{ type: "navigate", path: "{{process.env.SECRET}}" }, { type: "assertUrl", contains: "x" }] }));
    expect(r.ok).toBe(false);
  });

  test("rejects variables used before they are defined", () => {
    const r = validateSpec(
      base({
        steps: [{ type: "dbVerify", query: "orderById", params: { orderId: "{{var.orderId}}" }, expectRowCount: 1, fields: [] }]
      })
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0].message).toContain("used before it is defined");
  });

  test("state-changing specs must declare mutatesState and cleanup", () => {
    const steps: TestSpecInput["steps"] = [
      { type: "apiRequest", method: "POST", path: "/api/orders", body: {}, as: "r" },
      { type: "apiAssert", response: "r", status: 400, body: [] }
    ];
    expect(validateSpec(base({ steps })).ok).toBe(false);
    expect(validateSpec(base({ steps, policy: { timeoutMs: 30000, retries: 0, mutatesState: true } })).ok).toBe(false);
    expect(validateSpec(base({ steps, policy: { timeoutMs: 30000, retries: 0, mutatesState: true }, cleanup: { strategy: "run-tag" } })).ok).toBe(true);
  });

  test("API paths are restricted to /api and /health", () => {
    const r = validateSpec(
      base({ steps: [{ type: "apiRequest", method: "GET", path: "http://evil.example/x", as: "r" }, { type: "apiAssert", response: "r", status: 200, body: [] }] })
    );
    expect(r.ok).toBe(false);
  });

  test("approved specs require reviewer metadata", () => {
    expect(validateSpec({ ...base(), approval: { state: "approved" } }).ok).toBe(false);
    expect(validateSpec({ ...base(), approval: { state: "approved", reviewer: "QA", reviewedAt: "2026-01-01T00:00:00.000Z" } }).ok).toBe(true);
  });

  test("parameter sets must share keys and cover referenced params", () => {
    const steps: TestSpecInput["steps"] = [
      { type: "apiRequest", method: "GET", path: "/api/products/{{param.id}}", as: "r" },
      { type: "apiAssert", response: "r", status: 200, body: [] }
    ];
    expect(validateSpec(base({ steps })).ok).toBe(false);
    expect(validateSpec(base({ steps, parameters: [{ id: 1 }, { other: 2 }] })).ok).toBe(false);
    expect(validateSpec(base({ steps, parameters: [{ id: 1 }, { id: 2 }] })).ok).toBe(true);
  });

  test("assertions that compare values require an expected value", () => {
    const r = validateSpec(base({ steps: [{ type: "assertUi", target: { locator: { strategy: "testId", value: "x" } }, assertion: "textEquals" }] }));
    expect(r.ok).toBe(false);
  });

  test("rejects malformed data provider file names", () => {
    expect(validateSpec(base({ dataProvider: { kind: "csv", file: "../../etc/passwd.csv" } })).ok).toBe(false);
    expect(validateSpec(base({ dataProvider: { kind: "csv", file: "quantities.csv" } })).ok).toBe(true);
  });
});
