import { approve, LiveError, locatorText, reviewer, runAndWatch, studio, type Exploration, type LocatorEntry, type Overview, type PlanResponse, type Proposal, type Run, type Spec, type SpecSummary } from "./api";
import { badge, clear, h, sleep } from "./dom";

export type Toast = (msg: string) => void;

function errorBox(err: unknown): HTMLElement {
  const msg = err instanceof LiveError ? err.message : err instanceof Error ? err.message : String(err);
  return h("div", { class: "error", role: "alert" }, msg);
}

function onEnter(el: HTMLElement, fn: () => void) {
  el.closest(".slide")?.addEventListener("slide:enter", fn);
}

// ---------------------------------------------------------------- glossary
const GLOSSARY: [string, string][] = [
  ["Test / scenario", "A written check: “ordering 2 laptops at $1299 must total $2598”."],
  ["Spec", "The Studio's standard, precise checklist form of a test. Every mode produces one."],
  ["Step", "One action: “open the login page”, “click Sign in”."],
  ["Checkpoint", "A step that checks something: “the page shows Order confirmed”. No checkpoints = no proof."],
  ["Engine", "The single part that opens a real browser and follows the steps. Built on Microsoft Playwright."],
  ["API", "The website's “back door” for reading and saving data. Tests check it directly."],
  ["Database", "Where orders are permanently stored (PostgreSQL). Checked independently of the screen."],
  ["Locator", "How a test finds something on the page — e.g. “the button called Place order”."],
  ["Approval", "A person confirms a test is right before it may run. Drafts cannot run."],
  ["Mock AI", "A built-in, offline, predictable assistant. Same question → same answer."],
  ["Run", "Executing one or more approved tests. Each run has an ID, a report and evidence."],
  ["Trace", "A replayable recording of everything the browser did — kept for failures."]
];

export function glossary(root: HTMLElement) {
  for (const [term, meaning] of GLOSSARY) {
    const card = h(
      "button",
      { class: "flip", "aria-pressed": "false", "aria-label": `${term}: show meaning` },
      h("span", { class: "front" }, term),
      h("span", { class: "back" }, meaning)
    );
    card.addEventListener("click", () => {
      const on = card.classList.toggle("flipped");
      card.setAttribute("aria-pressed", String(on));
    });
    root.append(card);
  }
}

// ---------------------------------------------------------------- architecture
const MODE_INFO: Record<string, string> = {
  A: "Mode A: a plain-English feature becomes suggested scenarios. Each is validated, then waits for a person to approve it.",
  B: "Mode B: your recorded clicks and checkpoints become a timeline you edit, then the same validation and approval.",
  C: "Mode C: the bounded explorer proposes scenarios from what it observed — again validated and approved by a person."
};

export function architecture(root: HTMLElement) {
  const node = (id: string, title: string, sub: string, cls = "") => h("div", { class: `node ${cls}`, "data-node": id }, h("strong", {}, title), h("span", {}, sub));
  const modes = ["A", "B", "C"].map((m) =>
    h("button", { class: `node mode mode-${m}`, "data-node": m, "aria-label": `Trace mode ${m}` }, h("strong", {}, m === "A" ? "A · Describe" : m === "B" ? "B · Record" : "C · Explore"), h("span", {}, m === "A" ? "plain-English feature" : m === "B" ? "click through it" : "assistant looks around"))
  );
  const info = h("p", { class: "arch-info", role: "status" }, "Click A, B or C to trace how a test travels through the Studio.");
  const center = [node("spec", "One test format", "checked: unsafe or vague = refused"), node("approve", "Human approval", "drafts cannot run", "warn"), node("engine", "One engine", "real browser · screen + API + DB", "ok")];
  const out = [node("results", "Honest results", "per test, per step"), node("evidence", "Evidence", "reports · screenshots · traces"), node("heal", "Self-healing", "suggest → approve → repair")];
  root.append(
    h("div", { class: "arch" }, h("div", { class: "col" }, ...modes), h("div", { class: "pipe" }, "→"), h("div", { class: "col" }, ...center), h("div", { class: "pipe" }, "→"), h("div", { class: "col" }, ...out)),
    info
  );
  let token = 0;
  for (const m of modes) {
    m.addEventListener("click", async () => {
      const my = ++token;
      root.querySelectorAll(".node").forEach((n) => n.classList.remove("lit"));
      info.textContent = MODE_INFO[m.dataset.node!];
      for (const id of [m.dataset.node!, "spec", "approve", "engine", "results", "evidence", "heal"]) {
        if (my !== token) return;
        root.querySelector(`[data-node="${id}"]`)?.classList.add("lit");
        await sleep(320);
      }
    });
  }
}

// ---------------------------------------------------------------- Mode A live
const DEFAULT_FEATURE =
  "As a registered customer, log in, search for a product, add it to the cart, and verify the total. Check invalid login credentials, empty search results, product availability, quantity validation, and order persistence.";

export function modeA(root: HTMLElement, toast: Toast) {
  const textarea = h("textarea", { rows: 3, "aria-label": "Feature description", maxlength: 4000 }) as HTMLTextAreaElement;
  textarea.value = DEFAULT_FEATURE;
  const providerNote = h("span", { class: "muted small" }, "");
  const genBtn = h("button", { class: "primary" }, "✦ Generate test plan");
  const out = h("div", { class: "live-out" });
  root.append(h("div", { class: "row" }, textarea), h("div", { class: "row" }, genBtn, providerNote), out);

  studio<{ selected: string }>("/ai/providers")
    .then((p) => (providerNote.textContent = `Provider: ${p.selected === "mock" ? "Mock (deterministic, offline)" : p.selected}`))
    .catch(() => (providerNote.textContent = "Studio offline — start it with npm run dev:all"));

  genBtn.addEventListener("click", async () => {
    genBtn.setAttribute("disabled", "");
    clear(out, h("p", { class: "loading" }, "Generating and validating scenarios…"));
    try {
      const plan = await studio<PlanResponse>("/plans", { feature: textarea.value, targetId: "demo-shop" });
      renderPlan(plan);
    } catch (e) {
      clear(out, errorBox(e));
    } finally {
      genBtn.removeAttribute("disabled");
    }
  });

  function renderPlan(plan: PlanResponse) {
    const selected = new Set<string>();
    const cards = plan.specs.map((s, i) => {
      const asserts = s.steps.filter((x) => ["assertUi", "assertUrl", "apiAssert", "dbVerify"].includes(x.type));
      const layers = [asserts.some((x) => x.type === "assertUi" || x.type === "assertUrl") && "UI", asserts.some((x) => x.type === "apiAssert") && "API", asserts.some((x) => x.type === "dbVerify") && "DB"].filter(Boolean);
      const cb = h("input", { type: "checkbox", "aria-label": `Select ${s.name}` }) as HTMLInputElement;
      if (/Order placed|Quantity above|Invalid credentials/.test(s.name)) {
        cb.checked = true;
        selected.add(s.id);
      }
      cb.addEventListener("change", () => (cb.checked ? selected.add(s.id) : selected.delete(s.id)));
      return h(
        "label",
        { class: `scenario cat-${s.category}`, style: `animation-delay:${i * 60}ms` },
        cb,
        h("span", { class: "s-name" }, s.name),
        h("span", { class: "s-meta" }, h("span", { class: `chip cat-${s.category}` }, s.category), ` ${s.steps.length} steps · checks: ${layers.join(" + ") || "—"}`)
      );
    });
    const runBtn = h("button", { class: "primary" }, "Approve & run selected");
    const runOut = h("div", { class: "run-out" });
    clear(
      out,
      h("p", { class: "small" }, `Plan ${plan.planId} · ${plan.provider}/${plan.model} · ${plan.specs.length} valid scenario(s), ${plan.rejected.length} rejected by validation.`),
      h("div", { class: "scenarios" }, ...cards),
      h("div", { class: "row" }, runBtn, h("span", { class: "muted small" }, `Approved as “${reviewer()}”. Drafts never run.`)),
      runOut
    );
    runBtn.addEventListener("click", async () => {
      if (!selected.size) return toast("Select at least one scenario");
      runBtn.setAttribute("disabled", "");
      try {
        clear(runOut, h("p", { class: "loading" }, `Approving ${selected.size} scenario(s)…`));
        for (const id of selected) await approve(id);
        const run = await runAndWatch([...selected], {}, (r) => renderRun(runOut, r));
        toast(`Run ${run.status}`);
      } catch (e) {
        clear(runOut, errorBox(e));
      } finally {
        runBtn.removeAttribute("disabled");
      }
    });
  }
}

export function renderRun(target: HTMLElement, run: Run) {
  const rows = run.results.map((r) =>
    h(
      "tr",
      {},
      h("td", {}, r.title),
      h("td", {}, badge(r.outcome)),
      h("td", { class: "small" }, r.steps.filter((s) => s.status === "passed").length + "/" + r.steps.length + " steps"),
      h("td", { class: "small muted" }, r.diagnosis?.category ? r.diagnosis.category.replace(/_/g, " ") : r.steps.find((s) => s.repaired) ? "approved repair used" : "")
    )
  );
  clear(
    target,
    h(
      "div",
      { class: "run-head" },
      h("span", {}, "Run ", h("code", {}, run.id), " "),
      badge(run.status),
      !["completed", "failed", "infrastructure_error", "cancelled"].includes(run.status) && h("span", { class: "loading small" }, " executing in Chromium…"),
      run.reportUrl && h("a", { href: run.reportUrl, target: "_blank", rel: "noreferrer" }, "HTML report ↗"),
      h("a", { href: `/#/execution/${run.id}`, target: "_blank", rel: "noreferrer" }, "Open in Studio ↗")
    ),
    rows.length ? h("table", { class: "results" }, h("tbody", {}, ...rows)) : h("p", { class: "muted small" }, "Waiting for results…")
  );
}

// ---------------------------------------------------------------- recorder live
export function recorder(root: HTMLElement, toast: Toast) {
  const start = h("button", { class: "primary" }, "● Launch recorder");
  const stop = h("button", { class: "danger", disabled: true }, "■ Stop");
  const feed = h("ol", { class: "feed", "aria-live": "polite" });
  const status = h("p", { class: "small muted" }, "Opens a real Chromium window on this computer, pointed at the Demo Shop.");
  root.append(h("div", { class: "row" }, start, stop), status, feed);
  let id: string | undefined;
  let timer: number | undefined;
  start.addEventListener("click", async () => {
    try {
      const r = await studio<{ id: string }>("/recordings", { targetId: "demo-shop", startPath: "#/login", headless: false });
      id = r.id;
      start.setAttribute("disabled", "");
      stop.removeAttribute("disabled");
      status.textContent = `Recording ${id} — use the window that opened; try the “Assert text” toolbar.`;
      timer = window.setInterval(async () => {
        const s = await studio<{ events: { seq: number; kind: string; url: string; sensitive?: boolean; candidates: Record<string, unknown>[] }[] }>(`/recordings/${id}`).catch(() => undefined);
        if (!s) return;
        clear(
          feed,
          ...s.events.slice(-8).map((e) =>
            h("li", {}, h("code", {}, e.kind), " ", e.candidates[0] ? locatorText(e.candidates[0]) : e.url.replace(/^.*\/shop\//, "/shop/"), e.sensitive ? h("span", { class: "chip warn" }, "password not recorded") : null)
          )
        );
      }, 1200);
    } catch (e) {
      clear(feed, errorBox(e));
    }
  });
  stop.addEventListener("click", async () => {
    if (!id) return;
    window.clearInterval(timer);
    try {
      const r = await studio<{ events: unknown[]; timeline: { include: boolean }[] }>(`/recordings/${id}/stop`, {});
      status.textContent = `Stopped: ${r.events.length} event(s), ${r.timeline.filter((t) => t.include).length} timeline step(s) proposed. Finish the conversion in Studio → Record and replay.`;
      toast("Recording saved");
    } catch (e) {
      clear(feed, errorBox(e));
    }
    stop.setAttribute("disabled", "");
    start.removeAttribute("disabled");
  });
}

// ---------------------------------------------------------------- explorer live
export function explorer(root: HTMLElement) {
  const btn = h("button", { class: "primary" }, "▶ Explore the Demo Shop");
  const out = h("div", { class: "live-out" });
  root.append(h("div", { class: "row" }, btn, h("span", { class: "muted small" }, "Limits: 5 pages · 30 actions · depth 2 · 60 s · read-only")), out);
  btn.addEventListener("click", async () => {
    btn.setAttribute("disabled", "");
    try {
      const { id } = await studio<{ id: string }>("/explorations", { targetId: "demo-shop", startPath: "#/products", maxPages: 5, maxActions: 30, maxDepth: 2, maxDurationMs: 60000 });
      for (;;) {
        const x = await studio<Exploration>(`/explorations/${id}`);
        renderExploration(out, x);
        if (x.status !== "running") break;
        await sleep(1200);
      }
    } catch (e) {
      clear(out, errorBox(e));
    } finally {
      btn.removeAttribute("disabled");
    }
  });
}

function renderExploration(out: HTMLElement, x: Exploration) {
  if (x.status === "running") return clear(out, h("p", { class: "loading" }, "Exploring within limits…"));
  if (x.error) return clear(out, errorBox(x.error));
  const blocked = [...new Set(x.observations.flatMap((o) => o.blockedActions.map((b) => b.control)))];
  const probes = x.observations.flatMap((o) => o.probes);
  clear(
    out,
    h("div", { class: "stats" }, stat(x.stats.pages ?? 0, "pages"), stat(x.stats.actions ?? 0, "actions"), stat(blocked.length, "blocked controls"), stat(x.proposals.filter((p) => p.spec).length, "proposals")),
    blocked.length ? h("p", { class: "small" }, "Refused to press: ", ...blocked.slice(0, 5).map((b) => h("span", { class: "chip warn" }, b))) : null,
    ...probes.slice(0, 2).map((p) => h("p", { class: "small" }, `Probe ${p.action} → “${p.observed}”`)),
    h("ul", { class: "proposal-list" }, ...x.proposals.filter((p) => p.spec).slice(0, 6).map((p) => h("li", {}, h("span", { class: `chip cat-${p.spec!.category}` }, p.spec!.category), " ", p.spec!.name))),
    h("a", { href: "/#/agent", target: "_blank", rel: "noreferrer" }, "Review & approve in Studio ↗")
  );
}

function stat(n: number, label: string) {
  return h("div", { class: "stat" }, h("strong", {}, String(n)), h("span", {}, label));
}

// ---------------------------------------------------------------- pipeline animation
const PIPELINE = [
  ["Double-check", "Approved? valid? allowed website? not already running?"],
  ["Open browser", "One engine starts a real, invisible Chromium."],
  ["Follow steps", "Built-in, trusted actions only — no generated code."],
  ["Check 3 ways", "Screen, API and database — independently."],
  ["Clean up & report", "Remove test-owned data; store results and evidence."]
];

export function pipeline(root: HTMLElement) {
  const steps = PIPELINE.map(([t, d], i) => h("div", { class: "pstep" }, h("span", { class: "num" }, String(i + 1)), h("strong", {}, t), h("span", { class: "small" }, d)));
  const play = h("button", { class: "primary" }, "▶ Play");
  root.append(h("div", { class: "pipeline" }, ...steps), play);
  play.addEventListener("click", async () => {
    steps.forEach((s) => s.classList.remove("on", "done"));
    for (const s of steps) {
      s.classList.add("on");
      await sleep(700);
      s.classList.replace("on", "done");
    }
  });
}

// ---------------------------------------------------------------- confidence calculator
const SIGNALS = [
  { key: "role", label: "Same kind of control (button)", weight: 0.3, kind: "toggle", value: 1 },
  { key: "name", label: "Visible name similarity", weight: 0.25, kind: "slider", value: 0 },
  { key: "testId", label: "Test-id similarity (place-order vs submit-order)", weight: 0.15, kind: "slider", value: 0.5 },
  { key: "container", label: "Same place on the page (checkout form)", weight: 0.15, kind: "toggle", value: 1 },
  { key: "tagAndType", label: "Same element type (submit button)", weight: 0.1, kind: "toggle", value: 1 },
  { key: "interactable", label: "Visible and enabled", weight: 0.05, kind: "toggle", value: 1 }
] as const;

export function confidence(root: HTMLElement) {
  const values: Record<string, number> = Object.fromEntries(SIGNALS.map((s) => [s.key, s.value]));
  const total = h("div", { class: "conf-total" });
  const fill = h("div", { class: "conf-fill" });
  const verdict = h("p", { class: "conf-verdict", role: "status" });
  const rows = SIGNALS.map((s) => {
    const contribution = h("span", { class: "contrib" });
    let control: HTMLElement;
    if (s.kind === "toggle") {
      control = h("button", { class: "toggle", "aria-pressed": String(values[s.key] === 1) }, values[s.key] === 1 ? "✓ matches" : "✗ differs");
      control.addEventListener("click", () => {
        values[s.key] = values[s.key] === 1 ? 0 : 1;
        control.setAttribute("aria-pressed", String(values[s.key] === 1));
        control.textContent = values[s.key] === 1 ? "✓ matches" : "✗ differs";
        update();
      });
    } else {
      control = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: values[s.key], "aria-label": s.label });
      control.addEventListener("input", () => {
        values[s.key] = Number((control as HTMLInputElement).value);
        update();
      });
    }
    return { s, row: h("div", { class: "conf-row" }, h("span", {}, s.label, h("span", { class: "muted small" }, ` · weight ${s.weight}`)), control, contribution), contribution };
  });
  root.append(
    h("div", { class: "conf" }, ...rows.map((r) => r.row)),
    h("div", { class: "conf-bar" }, fill, h("span", { class: "mark", style: "left:45%" }, "propose ≥ 0.45"), h("span", { class: "mark", style: "left:85%" }, "high ≥ 0.85")),
    total,
    verdict
  );
  function update() {
    let sum = 0;
    for (const r of rows) {
      const c = r.s.weight * values[r.s.key];
      sum += c;
      r.contribution.textContent = `+${c.toFixed(3)}`;
    }
    fill.style.width = `${Math.min(100, sum * 100)}%`;
    fill.className = `conf-fill ${sum >= 0.85 ? "high" : sum >= 0.45 ? "mid" : "low"}`;
    total.textContent = `Confidence ${sum.toFixed(3)}`;
    verdict.textContent =
      sum >= 0.85
        ? "High confidence — still proposed for human approval, never applied silently."
        : sum >= 0.45
          ? "Proposed for review with this rationale. A person decides; the test result stays “Needs review” until then."
          : "Too weak — not proposed. The failure is reported as a locator failure without a suggestion.";
  }
  update();
}

// ---------------------------------------------------------------- healing lab
export function healing(root: HTMLElement, toast: Toast) {
  let spec: SpecSummary | undefined;
  let proposal: Proposal | undefined;
  const out = h("div", { class: "lab-out" });
  const target = h("p", { class: "small muted" }, "Uses an approved spec that places an order (\"Order placed in UI…\"). Step 0 finds or creates one.");
  const steps: [string, () => Promise<void>][] = [
    ["0 · Prepare spec", prepare],
    ["1 · Baseline run", () => run("none", "Baseline run (no fault) — records what the button looks like")],
    ["2 · Break the button", () => run("locator-drift", "Fault injected: “Place order” is now “Complete purchase”")],
    ["3 · Approve suggestion", approveProposal],
    ["4 · Run again (still broken)", () => run("locator-drift", "Same fault, but an approved alternative now exists")],
    ["5 · Reset (roll back)", rollback]
  ];
  const buttons = steps.map(([label, fn]) => {
    const b = h("button", {}, label);
    b.addEventListener("click", async () => {
      buttons.forEach((x) => x.setAttribute("disabled", ""));
      try {
        await fn();
      } catch (e) {
        out.prepend(errorBox(e));
      } finally {
        buttons.forEach((x) => x.removeAttribute("disabled"));
      }
    });
    return b;
  });
  root.append(h("div", { class: "lab-steps" }, ...buttons), target, out);

  async function prepare() {
    const approved = await studio<SpecSummary[]>("/specs?approval=approved");
    spec = approved.find((s) => s.name.startsWith("Order placed in UI"));
    if (!spec) {
      const plan = await studio<PlanResponse>("/plans", { feature: "Customers place an order and it must be persisted in the database", targetId: "demo-shop" });
      const s = plan.specs.find((x: Spec) => x.name.startsWith("Order placed in UI"));
      if (!s) throw new Error("Could not find an order scenario in the generated plan");
      await approve(s.id);
      spec = { id: s.id, name: s.name, mode: s.mode, approvalState: "approved", lastOutcome: null };
    }
    target.textContent = `Using spec “${spec.name}” (${spec.id}).`;
    toast("Spec ready");
  }

  async function run(fault: "none" | "locator-drift", title: string) {
    if (!spec) await prepare();
    const box = h("div", { class: "lab-run" }, h("h4", {}, title));
    const body = h("div", {});
    box.append(body);
    out.prepend(box);
    const r = await runAndWatch([spec!.id], { faultInjection: fault }, (x) => renderRun(body, x));
    const res = r.results[0];
    if (res?.diagnosis?.category) body.append(h("p", { class: "small" }, `Diagnosis: ${res.diagnosis.category.replace(/_/g, " ")} — ${res.diagnosis.guidance ?? ""}`));
    const repaired = res?.steps.find((s) => s.repaired);
    if (repaired?.repaired) body.append(h("p", { class: "small repair" }, `Approved repair used: ${repaired.repaired.from} → ${repaired.repaired.to}`));
    const ids = res?.diagnosis?.details?.proposals?.map((p) => p.id) ?? [];
    if (ids.length) {
      const pending = await studio<Proposal[]>("/locators/proposals?status=pending");
      proposal = pending.find((p) => ids.includes(p.id));
      if (proposal) body.append(proposalView(proposal));
    }
  }

  async function approveProposal() {
    if (!proposal) {
      const pending = await studio<Proposal[]>("/locators/proposals?status=pending");
      proposal = pending.find((p) => p.elementKey === "place-order");
    }
    if (!proposal) throw new Error("No pending proposal yet — run step 1 then step 2 first.");
    await studio(`/locators/proposals/${proposal.id}/decision`, { decision: "approved", reviewer: reviewer() });
    out.prepend(h("div", { class: "lab-run" }, h("h4", {}, "Approved by ", reviewer()), h("p", { class: "small" }, `${locatorText(proposal.candidate)} is now an approved alternative for ${proposal.pageId}/${proposal.elementKey}. The test's expectations are unchanged.`)));
    proposal = undefined;
  }

  async function rollback() {
    const entries = await studio<LocatorEntry[]>("/locators");
    const entry = entries.find((l) => l.pageId === "shop-cart" && l.elementKey === "place-order");
    if (!entry) throw new Error("The place-order locator has not been registered yet — run step 1.");
    const after = await studio<LocatorEntry>(`/locators/${entry.id}/rollback`, { version: 1, reviewer: reviewer() });
    out.prepend(h("div", { class: "lab-run" }, h("h4", {}, "Rolled back"), h("p", { class: "small" }, `Registry is now v${after.version} with ${after.alternatives.length} alternative(s). History is kept.`)));
  }
}

function proposalView(p: Proposal): HTMLElement {
  return h(
    "div",
    { class: "proposal" },
    h("p", {}, "Suggestion: ", h("code", {}, locatorText(p.candidate)), ` · confidence ${Number(p.confidence).toFixed(2)}`),
    h(
      "div",
      { class: "signals" },
      ...p.rationale.signals.map((s) =>
        h("div", { class: "sig" }, h("span", {}, s.signal), h("span", { class: "sig-bar" }, h("span", { style: `width:${Math.round(s.score * 100)}%` })), h("span", { class: "small muted" }, s.detail))
      )
    )
  );
}

// ---------------------------------------------------------------- quiz
const QUIZ = [
  { q: "The price on screen was $999 but the test expected $1299.", a: "failed", why: "A check did not match — that's a real failure, diagnosed as an application defect." },
  { q: "The “Place order” button was renamed, and a person had approved the replacement.", a: "passed_after_approved_repair", why: "It passed only thanks to an approved repair, and the report says so." },
  { q: "The button was renamed and nobody has approved a replacement yet.", a: "needs_review", why: "The Studio suggests a fix and waits for a human decision." },
  { q: "The browser could not start on the test machine.", a: "infrastructure_error", why: "Nothing was tested — it's not a verdict on the shop." },
  { q: "Every step and every check succeeded first time.", a: "passed", why: "Plain and simple." }
];
const OPTIONS = ["passed", "failed", "needs_review", "passed_after_approved_repair", "infrastructure_error"];

export function quiz(root: HTMLElement) {
  let i = 0;
  let score = 0;
  const box = h("div", { class: "quiz" });
  root.append(box);
  render();
  function render() {
    if (i >= QUIZ.length) {
      clear(box, h("p", { class: "lead" }, `Score: ${score} / ${QUIZ.length}`), h("button", { class: "primary", onclick: () => ((i = 0), (score = 0), render()) }, "Play again"));
      return;
    }
    const item = QUIZ[i];
    const feedback = h("p", { class: "quiz-feedback", role: "status" });
    const opts = OPTIONS.map((o) => {
      const b = h("button", { class: "quiz-opt" }, badge(o));
      b.addEventListener("click", () => {
        const right = o === item.a;
        if (right) score++;
        b.classList.add(right ? "right" : "wrong");
        opts.forEach((x) => x.setAttribute("disabled", ""));
        feedback.textContent = `${right ? "✓ Correct." : "✗ Not quite."} ${item.why}`;
        box.append(h("button", { class: "primary", onclick: () => (i++, render()) }, i + 1 < QUIZ.length ? "Next question →" : "See score"));
      });
      return b;
    });
    clear(box, h("p", { class: "muted small" }, `Question ${i + 1} of ${QUIZ.length}`), h("p", { class: "lead" }, item.q), h("div", { class: "quiz-opts" }, ...opts), feedback);
  }
}

// ---------------------------------------------------------------- providers live
export function providers(root: HTMLElement) {
  const box = h("div", { class: "providers" });
  root.append(box);
  const load = async () => {
    try {
      const p = await studio<{ selected: string; providers: { kind: string; available: boolean; detail: string; sendsDataExternally: boolean }[] }>("/ai/providers");
      clear(
        box,
        ...p.providers.map((x) =>
          h(
            "div",
            { class: `prov ${p.selected === x.kind ? "sel" : ""}` },
            h("strong", {}, x.kind === "mock" ? "Mock (default)" : x.kind === "local" ? "Local LLM" : "Hosted LLM"),
            h("span", { class: `chip ${x.available ? "ok" : ""}` }, x.available ? "available" : "unavailable"),
            p.selected === x.kind ? h("span", { class: "chip sel" }, "selected") : null,
            h("span", { class: `small ${x.sendsDataExternally ? "warn-t" : "muted"}` }, x.sendsDataExternally ? "sends data externally" : "stays on this machine")
          )
        )
      );
    } catch (e) {
      clear(box, errorBox(e));
    }
  };
  onEnter(root, load);
}

// ---------------------------------------------------------------- dashboard live
const OUTCOME_COLORS: Record<string, string> = {
  passed: "#34d399",
  failed: "#f87171",
  needs_review: "#fbbf24",
  passed_after_approved_repair: "#a78bfa",
  flaky: "#c4b5fd",
  infrastructure_error: "#fb923c",
  skipped: "#94a3b8",
  not_run: "#64748b"
};

export function dashboard(root: HTMLElement) {
  const box = h("div", { class: "dash" });
  const refresh = h("button", { class: "ghost" }, "↻ Refresh");
  root.append(refresh, box);
  const load = async () => {
    try {
      const o = await studio<Overview>("/overview");
      const byOutcome: Record<string, number> = {};
      for (const x of o.outcomes) byOutcome[x.outcome] = (byOutcome[x.outcome] ?? 0) + x.count;
      const max = Math.max(1, ...Object.values(byOutcome));
      const modes = ["feature", "recording", "agent", "manual"];
      const specCount = (m: string) => o.specs.filter((s) => s.mode === m).reduce((a, b) => a + b.count, 0);
      clear(
        box,
        h("div", { class: "stats" }, ...modes.map((m) => stat(specCount(m), `${m} specs`)), stat(o.pendingLocatorProposals, "pending repairs"), stat(o.plans, "AI plans")),
        h(
          "div",
          { class: "bars" },
          ...Object.entries(byOutcome).map(([k, v]) =>
            h("div", { class: "bar-row" }, badge(k), h("span", { class: "bar-track" }, h("span", { class: "bar-fill", style: `--w:${(v / max) * 100}%;background:${OUTCOME_COLORS[k] ?? "#7aa2ff"}` })), h("strong", {}, String(v)))
          )
        ),
        Object.keys(byOutcome).length ? null : h("p", { class: "muted" }, "No executions yet — run something on the live slides."),
        h(
          "table",
          { class: "results" },
          h("tbody", {}, ...o.recentRuns.slice(0, 5).map((r) => h("tr", {}, h("td", {}, h("a", { href: `/#/execution/${r.id}`, target: "_blank", rel: "noreferrer" }, r.id)), h("td", {}, badge(r.status)), h("td", { class: "small muted" }, `${r.specCount} spec(s) · ${new Date(r.createdAt).toLocaleTimeString()}`))))
        )
      );
    } catch (e) {
      clear(box, errorBox(e));
    }
  };
  refresh.addEventListener("click", load);
  onEnter(root, load);
}

// ---------------------------------------------------------------- tour
const SCREENS: [string, string, string][] = [
  ["overview", "Overview", "Counts, results, recent runs"],
  ["designer", "Designer", "Mode A: describe → approve → run"],
  ["recorder", "Record and replay", "Mode B: record → timeline"],
  ["agent", "Exploration", "Mode C: limits → proposals"],
  ["repository", "Repository", "Every test, versions, history"],
  ["execution", "Execution center", "Choose tests, start runs"],
  ["api-testing", "API testing", "Send requests, API tests"],
  ["data", "Data & database", "Practice data, safe DB checks"],
  ["locators", "Locator intelligence", "Repairs, approve, roll back"],
  ["reports", "Reports", "Results by mode, history"],
  ["ai", "AI providers", "Mock / local / online"],
  ["settings", "Settings", "Allowed sites, audit trail"]
];

export function tour(root: HTMLElement) {
  for (const [path, title, text] of SCREENS) root.append(h("a", { class: "tour-card", href: `/#/${path}`, target: "_blank", rel: "noreferrer" }, h("strong", {}, title), h("span", {}, text)));
}
