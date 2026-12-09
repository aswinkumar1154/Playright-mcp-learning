type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

/** Safe element builder: text is always set via text nodes, never innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = String(v);
    else if (k === "style") el.setAttribute("style", String(v));
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function $(sel: string, root: ParentNode = document): HTMLElement {
  const el = root.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`Missing element ${sel}`);
  return el;
}

export function clear(el: Element, ...children: Child[]) {
  el.replaceChildren();
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const LABELS: Record<string, string> = {
  passed: "Passed",
  failed: "Failed",
  flaky: "Passed on retry",
  passed_after_approved_repair: "Passed after approved repair",
  needs_review: "Needs review",
  infrastructure_error: "Infrastructure error",
  skipped: "Skipped",
  not_run: "Not run",
  completed: "Completed",
  running: "Running",
  queued: "Queued",
  cancelled: "Cancelled",
  draft: "Draft",
  approved: "Approved",
  rejected: "Rejected",
  pending: "Pending"
};

export function badge(value: string): HTMLElement {
  return h("span", { class: `badge b-${value}` }, LABELS[value] ?? value);
}
