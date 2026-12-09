import type { LocatorDescriptor } from "../../specification/schema.js";
import { ARIA_ROLES } from "../../specification/schema.js";

/** Observable characteristics of a DOM element used for locator diagnosis. */
export interface ElementFingerprint {
  tag: string;
  role?: string;
  name?: string;
  testId?: string;
  label?: string;
  placeholder?: string;
  type?: string;
  container?: string;
  text?: string;
}

export interface ElementSnapshot extends ElementFingerprint {
  index: number;
  visible: boolean;
  enabled: boolean;
}

export interface ScoreSignal {
  signal: string;
  weight: number;
  score: number;
  detail: string;
}

export interface ScoredCandidate {
  snapshot: ElementSnapshot;
  locator: LocatorDescriptor;
  confidence: number;
  signals: ScoreSignal[];
}

/** Documented weights. They sum to 1.0. */
export const SCORE_WEIGHTS = {
  role: 0.3,
  name: 0.25,
  testId: 0.15,
  container: 0.15,
  tagAndType: 0.1,
  interactable: 0.05
} as const;

export const CONFIDENCE_THRESHOLDS = { propose: 0.45, high: 0.85 } as const;

function tokens(s: string | undefined): string[] {
  return (s ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
}

/** Sørensen–Dice coefficient over word tokens, 0..1. */
export function tokenSimilarity(a: string | undefined, b: string | undefined): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  if (ta.join(" ") === tb.join(" ")) return 1;
  const setB = new Set(tb);
  const shared = new Set(ta.filter((t) => setB.has(t))).size;
  return (2 * shared) / (new Set(ta).size + setB.size);
}

export function scoreCandidate(reference: ElementFingerprint, c: ElementSnapshot): { confidence: number; signals: ScoreSignal[] } {
  const signals: ScoreSignal[] = [];
  const add = (signal: keyof typeof SCORE_WEIGHTS, score: number, detail: string) =>
    signals.push({ signal, weight: SCORE_WEIGHTS[signal], score: Math.max(0, Math.min(1, score)), detail });

  add("role", reference.role && c.role === reference.role ? 1 : 0, `expected role '${reference.role ?? "?"}', candidate '${c.role ?? "none"}'`);

  const nameSim = Math.max(tokenSimilarity(reference.name, c.name), tokenSimilarity(reference.label, c.label));
  add("name", nameSim, `accessible name similarity ${nameSim.toFixed(2)} ('${reference.name ?? ""}' vs '${c.name ?? ""}')`);

  const testIdSim = reference.testId && c.testId ? (reference.testId === c.testId ? 1 : tokenSimilarity(reference.testId, c.testId)) : 0;
  add("testId", testIdSim, reference.testId ? `test id '${reference.testId}' vs '${c.testId ?? "none"}'` : "no reference test id");

  const sameContainer = !!reference.container && reference.container === c.container;
  add("container", sameContainer ? 1 : 0, `container '${reference.container ?? "?"}' vs '${c.container ?? "none"}'`);

  const tagScore = (reference.tag === c.tag ? 0.6 : 0) + ((reference.type ?? "") === (c.type ?? "") ? 0.4 : 0);
  add("tagAndType", tagScore, `<${c.tag}${c.type ? ` type=${c.type}` : ""}> vs <${reference.tag}${reference.type ? ` type=${reference.type}` : ""}>`);

  add("interactable", c.visible && c.enabled ? 1 : 0, `visible=${c.visible}, enabled=${c.enabled}`);

  const confidence = Math.round(signals.reduce((sum, s) => sum + s.weight * s.score, 0) * 1000) / 1000;
  return { confidence, signals };
}

/** Prefers stable test ids, then accessible role+name, then label, then placeholder. */
export function proposeLocator(c: ElementSnapshot): LocatorDescriptor | undefined {
  if (c.testId && /^[\w\-:.]{1,100}$/.test(c.testId)) return { strategy: "testId", value: c.testId };
  if (c.role && c.name && (ARIA_ROLES as readonly string[]).includes(c.role)) {
    return { strategy: "role", role: c.role as (typeof ARIA_ROLES)[number], name: c.name.slice(0, 200) };
  }
  if (c.label) return { strategy: "label", value: c.label.slice(0, 200) };
  if (c.placeholder) return { strategy: "placeholder", value: c.placeholder.slice(0, 200) };
  return undefined;
}

export function rankCandidates(reference: ElementFingerprint, snapshots: ElementSnapshot[], limit = 3): ScoredCandidate[] {
  const ranked: ScoredCandidate[] = [];
  for (const s of snapshots) {
    if (!s.visible) continue;
    const locator = proposeLocator(s);
    if (!locator) continue;
    const { confidence, signals } = scoreCandidate(reference, s);
    if (confidence < CONFIDENCE_THRESHOLDS.propose) continue;
    ranked.push({ snapshot: s, locator, confidence, signals });
  }
  return ranked.sort((a, b) => b.confidence - a.confidence).slice(0, limit);
}

/** Best-effort fingerprint derived from a locator when no observation was recorded. */
export function fingerprintFromDescriptor(d: LocatorDescriptor): ElementFingerprint {
  switch (d.strategy) {
    case "role":
      return { tag: d.role === "button" ? "button" : d.role === "link" ? "a" : "", role: d.role, name: d.name };
    case "label":
      return { tag: "input", label: d.value, name: d.value };
    case "testId":
      return { tag: "", testId: d.value };
    case "text":
      return { tag: "", name: d.value, text: d.value };
    case "placeholder":
      return { tag: "input", placeholder: d.value, name: d.value };
    case "css":
      return { tag: "" };
  }
}

/**
 * Builds an evaluate-able expression from a self-contained function. A local `__name` shim is
 * declared because some TS loaders (tsx/esbuild keepNames) inject that helper into function bodies.
 */
export function inPageExpression(fn: string, arg: unknown): string {
  return `(() => { const __name = (f) => f; return (${fn})(${JSON.stringify(arg)}); })()`;
}

/** Same as inPageExpression but produces a function taking the element (for locator.evaluate). */
export function inPageElementFunction(fn: string): string {
  return `(el) => { const __name = (f) => f; return (${fn})({ max: 1, only: el }); }`;
}

/**
 * Serialisable in-page collector. Runs inside the browser via page.evaluate; must stay self-contained.
 * Collects interactive and test-id-bearing elements only, capped for bounded cost.
 */
export const COLLECT_ELEMENTS_SOURCE = String(function collect(arg: { max: number; only?: Element }) {
  const implicitRole = (el: Element): string | undefined => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (tag === "button") return "button";
    if (tag === "a" && el.hasAttribute("href")) return "link";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "input") {
      if (["submit", "button", "reset"].includes(type)) return "button";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "number") return "spinbutton";
      if (type === "search") return "searchbox";
      if (["", "text", "email", "tel", "url"].includes(type)) return "textbox";
    }
    return undefined;
  };
  const labelFor = (el: Element): string | undefined => {
    const id = el.getAttribute("id");
    if (id) {
      const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (l?.textContent) return l.textContent.trim();
    }
    const wrap = el.closest("label");
    return wrap?.textContent?.trim() || undefined;
  };
  const nameOf = (el: Element): string | undefined => {
    const aria = el.getAttribute("aria-label");
    if (aria) return aria.trim();
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const t = by.split(/\s+/).map((i) => document.getElementById(i)?.textContent?.trim() ?? "").join(" ").trim();
      if (t) return t;
    }
    const tag = el.tagName.toLowerCase();
    if (["input", "select", "textarea"].includes(tag)) {
      const type = el.getAttribute("type");
      if (type === "submit" || type === "button") return (el as HTMLInputElement).value;
      return labelFor(el) ?? el.getAttribute("title") ?? el.getAttribute("placeholder") ?? undefined;
    }
    const text = (el as HTMLElement).innerText?.replace(/\s+/g, " ").trim();
    return text ? text.slice(0, 120) : el.getAttribute("title") ?? undefined;
  };
  const containerOf = (el: Element): string | undefined => {
    const c = el.parentElement?.closest("[data-testid], form[id], form[aria-label], section[aria-label], main, nav, header");
    if (!c) return undefined;
    return c.getAttribute("data-testid") ?? c.getAttribute("aria-label") ?? c.getAttribute("id") ?? c.tagName.toLowerCase();
  };
  const describe = (el: Element, index: number) => {
    const html = el as HTMLElement;
    const rect = html.getBoundingClientRect();
    const style = getComputedStyle(html);
    const visible = rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    const tag = el.tagName.toLowerCase();
    return {
      index,
      tag,
      role: implicitRole(el),
      name: nameOf(el),
      testId: el.getAttribute("data-testid") ?? undefined,
      label: ["input", "select", "textarea"].includes(tag) ? labelFor(el) : undefined,
      placeholder: el.getAttribute("placeholder") ?? undefined,
      type: el.getAttribute("type") ?? undefined,
      container: containerOf(el),
      text: html.innerText?.replace(/\s+/g, " ").trim().slice(0, 120) || undefined,
      visible,
      enabled: !(el as HTMLButtonElement).disabled && el.getAttribute("aria-disabled") !== "true"
    };
  };
  if (arg.only) return [describe(arg.only, 0)];
  const selector = "button, a[href], input:not([type=hidden]), select, textarea, [role], [data-testid], h1, h2, h3";
  return Array.from(document.querySelectorAll(selector))
    .slice(0, arg.max)
    .map((el, i) => describe(el, i));
});
