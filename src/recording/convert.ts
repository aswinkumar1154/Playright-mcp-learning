import type { TargetDefinition } from "../config/index.js";
import { ShopElements } from "../framework/pages/shopElements.js";
import { slugify } from "../specification/safety.js";
import { draftEnvelope, LocatorSchema, validateSpec, type Action, type ElementRef, type LocatorDescriptor, type TestSpec, type ValidationIssue } from "../specification/schema.js";
import type { ConvertRequest, RecordedEvent, TimelineItem } from "./types.js";

const STRATEGY_RANK: Record<LocatorDescriptor["strategy"], number> = { testId: 0, role: 1, label: 2, placeholder: 3, text: 4, css: 5 };
const MUTATING_CLICK = /place order|buy|pay\b|checkout|confirm|submit order|delete|remove|complete purchase/i;

export function bestLocator(candidates: LocatorDescriptor[]): LocatorDescriptor | undefined {
  return [...candidates].filter((c) => LocatorSchema.safeParse(c).success).sort((a, b) => STRATEGY_RANK[a.strategy] - STRATEGY_RANK[b.strategy])[0];
}

/** Builds the default editable timeline: best locators chosen, duplicate fills merged, observed navigations excluded. */
export function suggestTimeline(events: RecordedEvent[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const e of events) {
    const prev = items[items.length - 1];
    const locator = bestLocator(e.candidates);
    if (e.kind === "fill" && prev?.kind === "fill" && prev.include && JSON.stringify(prev.locator) === JSON.stringify(locator)) {
      prev.value = e.value;
      prev.sensitive = e.sensitive || prev.sensitive;
      continue;
    }
    items.push({
      include: e.kind !== "unsupported" && !(e.kind === "navigate" && e.observed),
      kind: e.kind,
      url: e.url,
      locator,
      value: e.sensitive ? undefined : e.value,
      sensitive: e.sensitive,
      checked: e.checked,
      assertion: e.assertion,
      expected: e.expected,
      note: e.kind === "unsupported" ? e.detail : e.kind === "navigate" && e.observed ? "Observed page transition (not a user action)" : undefined,
      element: e.element
    });
  }
  return items;
}

function relativePath(url: string, target: TargetDefinition): string {
  if (url.startsWith(target.baseUrl)) return url.slice(target.baseUrl.length) || "./";
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return "./";
  }
}

export function pageIdFromUrl(url: string): string {
  let hash = "";
  try {
    hash = new URL(url).hash;
  } catch {
    /* ignore */
  }
  const route = hash.replace(/^#\/?/, "").split("/")[0];
  const known: Record<string, string> = { login: "shop-login", products: "shop-catalog", "": "shop-catalog", cart: "shop-cart", order: "shop-confirmation" };
  return known[route] ?? `rec-${slugify(route || "home", 40)}`;
}

/** Reuses the registry identity of a known element when the locator matches it exactly. */
function elementRef(locator: LocatorDescriptor, item: TimelineItem): ElementRef {
  const knownLocator = JSON.stringify(locator);
  for (const v of Object.values(ShopElements)) {
    if (typeof v !== "function" && JSON.stringify(v.locator) === knownLocator) return { ...v };
  }
  const name = item.element?.testId ?? item.element?.name ?? item.element?.label ?? locator.strategy;
  return {
    locator,
    element: { page: pageIdFromUrl(item.url), key: slugify(`${item.element?.role ?? item.element?.tag ?? "el"}-${name}`, 60) },
    description: item.note ?? (item.element?.name ? `${item.element.role ?? item.element.tag} '${item.element.name}'` : undefined)
  };
}

export interface ConversionResult {
  spec?: TestSpec;
  issues: ValidationIssue[];
  notes: string[];
}

export function convertTimeline(req: ConvertRequest, ctx: { recordingId: string; target: TargetDefinition; now?: Date }): ConversionResult {
  const notes: string[] = [];
  const issues: ValidationIssue[] = [];
  const steps: Action[] = [];
  const pages = new Set<string>();
  let mutates = false;
  const included = req.timeline.filter((t) => t.include);

  if (included[0] && included[0].kind !== "navigate") {
    steps.push({ type: "navigate", path: relativePath(included[0].url, ctx.target), description: "Open the recorded start page" });
  }

  included.forEach((item, i) => {
    const where = `timeline.${req.timeline.indexOf(item)}`;
    if (item.kind === "unsupported") {
      issues.push({ path: where, message: `Unsupported action: ${item.note ?? "not convertible"}` });
      return;
    }
    if (item.kind === "navigate") {
      steps.push({ type: "navigate", path: relativePath(item.url, ctx.target), description: item.note });
      return;
    }
    if (!item.locator) {
      issues.push({ path: where, message: "No usable semantic locator was captured for this action; choose or edit a locator" });
      return;
    }
    const target = elementRef(item.locator, item);
    if (target.element) pages.add(target.element.page);
    const description = item.note && i >= 0 ? item.note : undefined;
    switch (item.kind) {
      case "click":
        if (item.locator.strategy === "role" && item.locator.role === "button" && MUTATING_CLICK.test(item.locator.name ?? "")) mutates = true;
        if (item.locator.strategy === "testId" && MUTATING_CLICK.test((item.element?.name ?? "") + " " + item.locator.value.replace(/-/g, " "))) mutates = true;
        steps.push({ type: "click", target, description });
        break;
      case "fill":
        if (item.sensitive) {
          notes.push(`Sensitive value for ${target.description ?? "a field"} was not recorded; mapped to {{secret.DEMO_USER_PASSWORD}}. Change it if another secret applies.`);
          steps.push({ type: "fill", target, value: "{{secret.DEMO_USER_PASSWORD}}", sensitive: true, description });
        } else {
          steps.push({ type: "fill", target, value: item.value ?? "", description });
        }
        break;
      case "select":
        steps.push({ type: "select", target, value: item.value ?? "", description });
        break;
      case "check":
        steps.push({ type: "check", target, checked: item.checked ?? true, description });
        break;
      case "assert": {
        const assertion = item.assertion ?? "visible";
        const needsValue = assertion === "textEquals" || assertion === "textContains" || assertion === "valueEquals";
        if (needsValue && (item.expected === undefined || item.expected === "")) {
          issues.push({ path: where, message: `Checkpoint '${assertion}' needs an expected value` });
          return;
        }
        steps.push({ type: "assertUi", target, assertion, expected: needsValue ? item.expected : undefined, description, checkpoint: true });
        break;
      }
    }
  });

  if (issues.length) return { issues, notes };

  const specId = `rec-${ctx.recordingId.slice(-6).toLowerCase()}-${slugify(req.name, 60)}`.slice(0, 80).replace(/-+$/, "");
  const candidate = draftEnvelope(
    {
      id: specId,
      name: req.name,
      objective: req.objective,
      mode: "recording",
      source: { recordingId: ctx.recordingId, description: `Recorded against ${ctx.target.name}` },
      target: { id: ctx.target.id },
      category: req.category,
      priority: req.priority,
      risk: mutates ? "high" : "medium",
      tags: ["recorded"],
      preconditions: [],
      expectedOutcomes: req.expectedOutcomes,
      pageObjects: [...pages].map((p) => `${p.replace(/(^|-)(\w)/g, (_m, _d, c: string) => c.toUpperCase())}Page`),
      policy: { timeoutMs: 45000, retries: 0, mutatesState: mutates },
      cleanup: mutates ? { strategy: "run-tag", notes: "UI-created orders are tagged with the test id and removed after the test." } : { strategy: "none" },
      steps
    },
    ctx.now
  );
  if (mutates) notes.push("A state-changing click was detected; the spec is marked mutatesState with run-tag cleanup.");
  const v = validateSpec(candidate);
  if (!v.ok) return { issues: v.issues, notes };
  return { spec: v.spec, issues: [], notes };
}
