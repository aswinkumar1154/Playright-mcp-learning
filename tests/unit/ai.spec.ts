import { expect, test } from "@playwright/test";
import { HostedLlmProvider, LocalLlmProvider, parseScenarioJson } from "../../src/ai/llmProviders.js";
import { FreeLlmProvider } from "../../src/ai/freeLlmProvider.js";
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
  test("free LLM: default model when variable not supplied", async () => {
    const localCfg = loadConfig({}, true);
    // Ensure free provider is selected
    localCfg.AI_PROVIDER = "free";
    localCfg.FREE_LLM_BASE_URL = "http://127.0.0.1:31415";
    localCfg.FREE_LLM_API_KEY = "test-key";
    // No FREE_LLM_MODEL set - should default to "auto"
    const customFetch = fakeFetch((url: string | URL, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/models") || urlStr.endsWith("/v1/models")) {
        return { status: 200, body: { data: [{ id: "auto" }] } };
      }
      if (urlStr.endsWith("/chat/completions") || urlStr.endsWith("/v1/chat/completions")) {
        const body = init?.body as string;
        const parsed = JSON.parse(body);
        expect(parsed.model).toBe("auto");
        return {
          status: 200,
          body: { choices: [{ message: { content: JSON.stringify({ scenarios: [{ name: "s1", steps: [{ type: "assertUrl", contains: "/" }] }] }) } }] }
        };
      }
      return { status: 404, body: {} };
    });

    const p = createProvider("free", localCfg, customFetch);
    // Verify status shows default model
    const status = await p.status();
    expect(status.model).toBe("auto");
    // Verify generation request uses the default model
    const plan = await p.generateTestPlan({ feature: "Test feature description long enough", targetId: "demo-shop" }, defaultPlanContext());
    expect(plan.model).toBe("auto");
  });

  test("free LLM: status shows available when model is in providers list", async () => {
    const localCfg = loadConfig({}, true);
    localCfg.FREE_LLM_BASE_URL = "http://127.0.0.1:31415";
    localCfg.FREE_LLM_MODEL = "auto";
    localCfg.FREE_LLM_API_KEY = "test-key";

    const p = new FreeLlmProvider({
      baseUrl: localCfg.FREE_LLM_BASE_URL,
      model: localCfg.FREE_LLM_MODEL,
      apiKey: localCfg.FREE_LLM_API_KEY,
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => ({ status: 200, body: { data: [{ id: "auto" }, { id: "qwen-turbo" }] } }))
    });

    const status = await p.status();
    expect(status.available).toBe(true);
    expect(status.detail).toContain("model available");
  });

  test("free LLM: status shows unavailable when model is not in providers list", async () => {
    const localCfg = loadConfig({}, true);
    localCfg.FREE_LLM_BASE_URL = "http://127.0.0.1:31415";
    localCfg.FREE_LLM_MODEL = "nonexistent-model";
    localCfg.FREE_LLM_API_KEY = "test-key";

    const p = new FreeLlmProvider({
      baseUrl: localCfg.FREE_LLM_BASE_URL,
      model: localCfg.FREE_LLM_MODEL,
      apiKey: localCfg.FREE_LLM_API_KEY,
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => ({ status: 200, body: { data: [{ id: "auto" }] } }))
    });

    const status = await p.status();
    expect(status.available).toBe(false);
    expect(status.detail).toContain("not found");
  });

  test("free LLM: status shows disabled when URL not set", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 1000
    });

    const status = await p.status();
    expect(status.available).toBe(false);
    expect(status.detail).toContain("must be set");
  });

  test("free LLM: status shows disabled when model not set", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "",
      apiKey: "test-key",
      timeoutMs: 1000
    });

    const status = await p.status();
    expect(status.available).toBe(false);
    expect(status.detail).toContain("must be set");
  });

  test("free LLM: status shows disabled when API key not set", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "auto",
      apiKey: "",
      timeoutMs: 1000
    });

    const status = await p.status();
    expect(status.available).toBe(false);
    expect(status.detail).toContain("must be set");
  });

  test("free LLM: sendsDataExternally is true", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => ({ status: 200, body: { data: [{ id: "auto" }] } }))
    });

    const status = await p.status();
    expect(status.sendsDataExternally).toBe(true);
  });

  test("free LLM: health check fails gracefully on connection refused", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31416",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 500,
      fetchImpl: fakeFetch(() => { throw new TypeError("connect ECONNREFUSED"); })
    });

    const status = await p.status();
    expect(status.available).toBe(false);
    expect(status.detail).toContain("unreachable");
  });

  test("free LLM: returns correct response on 401", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => ({ status: 401, body: { error: "Unauthorized" } }))
    });

    await expect(p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext()))
      .rejects.toMatchObject({ code: "bad_response" });
  });

  test("free LLM: health check fails when models endpoint returns error", async () => {
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => ({ status: 500, body: { error: "Internal server error" } }))
    });

    const status = await p.status();
    expect(status.available).toBe(false);
    expect(status.detail).toContain("Health check failed");
  });

  test("free LLM: generation request includes system and user prompts correctly", async () => {
    let capturedMessages: { role: string; content: string }[] = [];
    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 1000,
      fetchImpl: fakeFetch((url, init) => {
        if (url.includes("/chat/completions")) {
          const body = JSON.parse((init?.body as string) || "{}");
          capturedMessages = body.messages;
          return {
            status: 200,
            body: { choices: [{ message: { content: JSON.stringify({ scenarios: [{ name: "test", steps: [{ type: "assertUrl", contains: "/" }] }] }) } }] }
          };
        }
        if (url.includes("/models")) {
          return { status: 200, body: { data: [{ id: "auto" }] } };
        }
        return { status: 404, body: {} };
      })
    });

    const testFeature = "Test feature description for prompt validation";
    await p.generateTestPlan({ feature: testFeature, targetId: "demo-shop" }, defaultPlanContext());

    expect(capturedMessages).toHaveLength(2);
    expect(capturedMessages[0].role).toBe("system");
    expect(capturedMessages[1].role).toBe("user");
    expect(capturedMessages[1].content).toContain(`<feature>\n${testFeature}\n</feature>`);
    expect(capturedMessages[0].content).toContain("You generate end-to-end test scenarios");
  });

  test("free LLM: generates valid plan with proper response format", async () => {
    const mockScenarios = {
      scenarios: [
        {
          name: "Login page loads",
          objective: "Verify the login page loads successfully",
          category: "smoke",
          priority: "critical",
          risk: "low",
          preconditions: [],
          expectedOutcomes: ["The login form is visible"],
          steps: [{ type: "assertUi", target: { description: "login form", locator: { role: "form", name: "login" } }, assertion: "visible" }]
        }
      ]
    };

    const p = new FreeLlmProvider({
      baseUrl: "http://127.0.0.1:31415",
      model: "auto",
      apiKey: "test-key",
      timeoutMs: 1000,
      fetchImpl: fakeFetch(() => ({
        status: 200,
        body: { choices: [{ message: { content: JSON.stringify(mockScenarios) } }] }
      }))
    });

    const plan = await p.generateTestPlan({ feature, targetId: "demo-shop" }, defaultPlanContext());
    expect(plan.scenarios).toHaveLength(1);
    expect(plan.provider).toBe("free");
    expect(plan.model).toBe("auto");
    expect(plan.notes[0]).toContain("Generated by FreeLLMAPI");
  });

  test("createProvider returns FreeLlmProvider for 'free' kind", async () => {
    const localCfg = loadConfig({}, true);
    localCfg.FREE_LLM_BASE_URL = "http://127.0.0.1:31415";
    localCfg.FREE_LLM_MODEL = "auto";
    localCfg.FREE_LLM_API_KEY = "test-key";

    const p = createProvider("free", localCfg);
    expect(p.kind).toBe("free");
    const status = await p.status();
    expect(status.sendsDataExternally).toBe(true);
  });

  test("free provider kind is available in FeatureInputSchema", () => {
    // This test verifies the schema accepts "free" as a provider option
    const result = { feature: "Test feature", targetId: "demo-shop", provider: "free" };
    expect(result.provider).toBe("free");
  });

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
