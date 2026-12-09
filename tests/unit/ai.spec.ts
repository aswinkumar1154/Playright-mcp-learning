import { expect, test } from "@playwright/test";
import { HostedLlmProvider, LocalLlmProvider, parseScenarioJson } from "../../src/ai/llmProviders.js";
import { MockProvider } from "../../src/ai/mockProvider.js";
import { convertPlan, createProvider, defaultPlanContext } from "../../src/ai/planner.js";
import { ProviderError } from "../../src/ai/types.js";
import { loadConfig } from "../../src/config/index.js";

const cfg = loadConfig({}, true);
const feature = "As a registered customer, log in, search for a product, add it to the cart, and verify the total.";

function fakeFetch(handler: (url: string, init?: RequestInit) => { status: number; body: unknown } | Promise<never>): typeof fetch {
  return (async (url: string | URL, init?: RequestInit) => {
    const r = await handler(String(url), init);
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
}

test.describe("AI providers", () => {
  test("mock is the default provider and makes no network calls", async () => {
    expect(cfg.AI_PROVIDER).toBe("mock");
    const p = createProvider("mock", cfg);
    expect(p.kind).toBe("mock");
    const s = await p.status();
    expect(s.sendsDataExternally).toBe(false);
    expect(s.available).toBe(true);
  });

  test("mock output is deterministic", async () => {
    const p = new MockProvider();
    const a = await p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext());
    const b = await p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.scenarios.length).toBeGreaterThan(3);
  });

  test("mock routes topics from the feature text", async () => {
    const p = new MockProvider();
    const login = await p.generateTestPlan({ feature: "Users must be able to log in and see errors for a wrong password", targetId: "demo-shop" }, defaultPlanContext());
    const names = login.scenarios.map((s) => (s as { name: string }).name);
    expect(names).toContain("Invalid credentials are rejected");
    expect(names).not.toContain("Maximum quantity of 10 is accepted with exact total");
  });

  test("mock refuses unknown targets instead of inventing scenarios", async () => {
    await expect(new MockProvider().generateTestPlan({ feature, targetId: "other-app" }, defaultPlanContext())).rejects.toThrow(ProviderError);
  });

  test("hosted provider is disabled by default and never called", async () => {
    let called = false;
    const p = new HostedLlmProvider({ enabled: false, baseUrl: "https://example.invalid/v1", model: "m", apiKey: "k", timeoutMs: 1000, fetchImpl: fakeFetch(() => ((called = true), { status: 200, body: {} })) });
    expect((await p.status()).available).toBe(false);
    await expect(p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext())).rejects.toMatchObject({ code: "disabled" });
    expect(called).toBe(false);
  });

  test("hosted provider requires HTTPS", async () => {
    const p = new HostedLlmProvider({ enabled: true, baseUrl: "http://example.invalid/v1", model: "m", apiKey: "k", timeoutMs: 1000 });
    expect((await p.status()).detail).toContain("HTTPS");
  });

  test("local LLM: missing model is reported, not silently replaced", async () => {
    const p = new LocalLlmProvider({ baseUrl: "http://127.0.0.1:11434", model: "", timeoutMs: 1000 });
    expect((await p.status()).available).toBe(false);
    await expect(p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext())).rejects.toMatchObject({ code: "disabled" });
  });

  test("local LLM: rejects non-loopback endpoints", async () => {
    const p = new LocalLlmProvider({ baseUrl: "http://10.0.0.5:11434", model: "llama3", timeoutMs: 1000, fetchImpl: fakeFetch(() => ({ status: 200, body: {} })) });
    await expect(p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext())).rejects.toMatchObject({ code: "disabled" });
  });

  test("local LLM: unreachable endpoint yields a safe 'unavailable' error after bounded retries", async () => {
    let calls = 0;
    const p = new LocalLlmProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "llama3",
      timeoutMs: 1000,
      retries: 1,
      fetchImpl: (async () => {
        calls++;
        throw new TypeError("fetch failed");
      }) as typeof fetch
    });
    await expect(p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext())).rejects.toMatchObject({ code: "unavailable" });
    expect(calls).toBe(2);
  });

  test("local LLM: model availability check", async () => {
    const p = new LocalLlmProvider({ baseUrl: "http://127.0.0.1:11434", model: "llama3", timeoutMs: 1000, fetchImpl: fakeFetch(() => ({ status: 200, body: { models: [{ name: "mistral:latest" }] } })) });
    const s = await p.status();
    expect(s.available).toBe(false);
    expect(s.detail).toContain("not installed");
  });

  test("local LLM: invalid JSON output is rejected", async () => {
    const p = new LocalLlmProvider({ baseUrl: "http://127.0.0.1:11434", model: "llama3", timeoutMs: 1000, fetchImpl: fakeFetch(() => ({ status: 200, body: { message: { content: "Sure! Here are tests: ..." } } })) });
    await expect(p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext())).rejects.toMatchObject({ code: "invalid_output" });
  });

  test("parseScenarioJson tolerates code fences but requires a scenarios array", () => {
    expect(parseScenarioJson('```json\n{"scenarios":[{"name":"x"}]}\n```')).toHaveLength(1);
    expect(() => parseScenarioJson('{"tests":[]}')).toThrow(ProviderError);
  });
});

test.describe("plan conversion (untrusted output cannot bypass validation)", () => {
  test("invalid scenarios are rejected with issues; valid ones become drafts", async () => {
    const mock = await new MockProvider().generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext());
    const hostile = [
      { name: "Shell", objective: "x", steps: [{ type: "exec", command: "curl evil" }] },
      "not an object",
      { ...(mock.scenarios[0] as object), name: "Self approved", approval: { state: "approved", reviewer: "llm" }, mode: "manual", id: "../../etc" }
    ];
    const out = convertPlan({ ...mock, scenarios: hostile }, { planId: "plan-unit-01", feature, targetId: "demo-shop" });
    expect(out.rejected.map((r) => r.index)).toEqual([0, 1]);
    expect(out.specs).toHaveLength(1);
    const spec = out.specs[0];
    expect(spec.approval.state).toBe("draft");
    expect(spec.mode).toBe("feature");
    expect(spec.id.startsWith("feat-unit01-")).toBe(true);
    expect(spec.source.planId).toBe("plan-unit-01");
  });
});
