import { expect, test } from "@playwright/test";
import {
  CONFIDENCE_THRESHOLDS,
  proposeLocator,
  rankCandidates,
  scoreCandidate,
  SCORE_WEIGHTS,
  tokenSimilarity,
  type ElementFingerprint,
  type ElementSnapshot
} from "../../src/framework/locators/candidates.js";

const placeOrder: ElementFingerprint = { tag: "button", role: "button", name: "Place order", testId: "place-order", type: "submit", container: "checkout-form" };
const snap = (s: Partial<ElementSnapshot>): ElementSnapshot => ({ tag: "button", index: 0, visible: true, enabled: true, ...s });

test.describe("locator intelligence", () => {
  test("score weights sum to 1", () => {
    expect(Object.values(SCORE_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });

  test("token similarity", () => {
    expect(tokenSimilarity("Place order", "place order")).toBe(1);
    expect(tokenSimilarity("place-order", "submit-order")).toBeCloseTo(0.5, 5);
    expect(tokenSimilarity("Sign out", "Place order")).toBe(0);
    expect(tokenSimilarity(undefined, "x")).toBe(0);
  });

  test("an identical element scores 1.0", () => {
    const r = scoreCandidate(placeOrder, snap({ ...placeOrder }));
    expect(r.confidence).toBe(1);
  });

  test("renamed submit button in the same form is proposed; unrelated buttons are not", () => {
    const drifted = snap({ role: "button", name: "Complete purchase", testId: "submit-order", type: "submit", container: "checkout-form", index: 1 });
    const signOut = snap({ role: "button", name: "Sign out", container: "Main", index: 2 });
    const search = snap({ role: "button", name: "Search", type: "submit", container: "search", index: 3 });
    const ranked = rankCandidates(placeOrder, [signOut, drifted, search]);
    expect(ranked[0].snapshot.index).toBe(1);
    expect(ranked[0].confidence).toBeGreaterThanOrEqual(CONFIDENCE_THRESHOLDS.propose);
    expect(ranked[0].confidence).toBeLessThan(CONFIDENCE_THRESHOLDS.high);
    expect(ranked.find((r) => r.snapshot.index === 2)).toBeUndefined();
    expect(ranked[0].locator).toEqual({ strategy: "testId", value: "submit-order" });
  });

  test("invisible candidates are never proposed", () => {
    expect(rankCandidates(placeOrder, [snap({ ...placeOrder, visible: false })])).toHaveLength(0);
  });

  test("proposeLocator prefers test id, then role+name, then label, then placeholder", () => {
    expect(proposeLocator(snap({ testId: "t", role: "button", name: "x" }))).toEqual({ strategy: "testId", value: "t" });
    expect(proposeLocator(snap({ role: "button", name: "Go" }))).toEqual({ strategy: "role", role: "button", name: "Go" });
    expect(proposeLocator(snap({ tag: "input", label: "Email" }))).toEqual({ strategy: "label", value: "Email" });
    expect(proposeLocator(snap({ tag: "input", placeholder: "Search" }))).toEqual({ strategy: "placeholder", value: "Search" });
    expect(proposeLocator(snap({ tag: "div" }))).toBeUndefined();
  });

  test("every signal carries an explanation", () => {
    const r = scoreCandidate(placeOrder, snap({ role: "button", name: "Complete purchase" }));
    expect(r.signals.map((s) => s.signal).sort()).toEqual(Object.keys(SCORE_WEIGHTS).sort());
    for (const s of r.signals) expect(s.detail.length).toBeGreaterThan(5);
  });
});
