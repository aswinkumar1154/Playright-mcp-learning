import { approve, LiveError, reviewer, runAndWatch, studio, type Exploration, type Overview, type PlanResponse, type Proposal, type Run, type SpecSummary } from "./api";
import { badge, clear, h, sleep } from "./dom";

/**
 * "Ask the Studio": an offline, rule-based assistant. It answers from a fixed knowledge base and can trigger
 * live Studio actions through the same validated API the UI uses. No question text leaves this machine.
 */

interface Kb {
  id: string;
  keywords: string[];
  answer: string;
  slide?: string;
}

const KB: Kb[] = [
  { id: "what", keywords: ["what", "studio", "framework", "overview", "about", "purpose", "explain"], answer: "The Studio turns a description, a recording or an exploration into one standard, checked test. A person approves it, one Playwright engine runs it in a real browser, and you get honest results with evidence — all on your own computer.", slide: "The idea" },
  { id: "modeA", keywords: ["mode a", "describe", "feature", "plain english", "generate", "plan", "requirement"], answer: "Mode A: type a requirement in plain English. The assistant (offline mock by default) suggests positive, negative, boundary and regression scenarios. Each is validated; vague or unsafe ones are refused. You approve, then run.", slide: "Mode A" },
  { id: "modeB", keywords: ["mode b", "record", "recorder", "replay", "recording", "click through"], answer: "Mode B: a real Chromium window records what you click by name (never coordinates). A floating toolbar adds checkpoints. Passwords are never recorded. You edit the timeline, convert it to a spec, approve and replay.", slide: "Mode B" },
  { id: "modeC", keywords: ["mode c", "agent", "agentic", "explore", "exploration", "discover", "crawl"], answer: "Mode C: a bounded, read-only explorer visits the allowed site within page/action/depth/time limits, refuses state-changing buttons, and proposes scenarios based only on what it observed — as drafts for you to approve.", slide: "Live · Mode C" },
  { id: "heal", keywords: ["heal", "healing", "self-healing", "locator", "button changed", "renamed", "repair", "selector"], answer: "When an element can't be found the test fails as “Needs review” and the Studio proposes replacements scored on role, name, test id, position, type and visibility. Only a person can approve one. Next time it's used, the result says “Passed after approved repair”. Expectations are never changed, and every change can be rolled back.", slide: "Live · Healing lab" },
  { id: "privacy", keywords: ["privacy", "data", "internet", "cloud", "upload", "chatgpt", "openai", "external", "leave", "secure", "security", "safe"], answer: "Everything runs on this computer and listens only on 127.0.0.1. The default AI is offline. An online AI is disabled by default and clearly labelled. Passwords stay on the server and are redacted in reports. Nothing is uploaded.", slide: "Privacy" },
  { id: "trust", keywords: ["trust", "fake", "real", "honest", "believe", "accurate", "proof"], answer: "Dashboards come only from stored runs. Failures stay failures, with diagnosis, screenshot and trace. AI suggestions must pass strict validation and human approval. The engine never runs AI-written code — only checked steps with built-in actions.", slide: "Trust" },
  { id: "engine", keywords: ["engine", "playwright", "run", "execute", "how does it run", "browser"], answer: "One engine (Playwright) runs every approved test: it double-checks approval and the allowed site, opens a real browser, follows the steps with trusted actions, checks the screen, the API and the database independently, cleans up its test data, and stores the report and evidence.", slide: "The engine" },
  { id: "labels", keywords: ["label", "outcome", "result", "needs review", "infrastructure", "flaky", "status mean"], answer: "Passed = all good first time. Passed on retry = maybe unreliable. Passed after approved repair = passed thanks to a person-approved replacement. Failed = a check did not match. Needs review = a repair was suggested. Infrastructure error = could not run; not a verdict.", slide: "Quiz" },
  { id: "install", keywords: ["install", "setup", "start", "run it", "launch", "stop", "command", "how do i"], answer: "Install once: `npm ci` then `npx playwright install chromium` (Node.js 22+). Start: `npm run dev:all`. Studio at http://127.0.0.1:5173, this deck at /presentation/. Stop with Ctrl+C, or `npm run db:local:stop` if the window was closed.", slide: "Getting started" },
  { id: "approval", keywords: ["approve", "approval", "review", "reviewer", "draft", "reject"], answer: "Every test starts as a draft. A reviewer edits, approves or rejects it; only approved tests run. Editing an approved test creates a new version and returns it to draft. Every decision is in the audit trail." },
  { id: "db", keywords: ["database", "postgres", "sql", "persist", "stored"], answer: "Orders are stored in PostgreSQL. Tests verify persistence with pre-written, parameterised queries — no SQL from tests or AI is ever accepted. Test-created rows are tagged and removed after the test." },
  { id: "llm", keywords: ["llm", "ollama", "local model", "hosted", "gpt", "model", "ai provider", "mock"], answer: "Three providers: Mock (default, deterministic, offline), Local (Ollama-compatible, loopback only, never downloads models), Hosted (OpenAI-compatible, disabled by default, HTTPS only, labelled as sending data externally). There is never a silent fallback.", slide: "Privacy" },
  { id: "status", keywords: ["finished", "done", "missing", "limitation", "roadmap", "next", "docker"], answer: "Finished and tested: demo shop, all three modes, approvals, one engine, three-way checks, self-healing, data providers, reports. Built but not tried live here: local/online AI models and Docker. Not built yet: Studio sign-in, public practice-site adapters, multi-product carts.", slide: "Status" }
];

const SUGGESTIONS = ["What does the Studio do?", "Generate tests for the login page", "How does self-healing work?", "Show the latest run", "Is my data sent to the internet?", "Explore the shop", "Pending repairs?", "Go to the healing lab"];

type Nav = { goTo: (title: string) => void; slideTitles: () => string[] };

export function initAssistant(nav: Nav) {
  const panel = document.getElementById("assistant")!;
  const chat = document.getElementById("chat")!;
  const form = document.getElementById("ask-form") as HTMLFormElement;
  const input = document.getElementById("ask-input") as HTMLInputElement;
  const toggleBtn = document.getElementById("assistant-toggle")!;
  const suggest = document.getElementById("suggest")!;
  let pendingConfirm: (() => Promise<void>) | undefined;

  for (const s of SUGGESTIONS) suggest.append(h("button", { class: "chip-btn", onclick: () => ask(s) }, s));

  const open = (on = panel.hidden) => {
    panel.hidden = !on;
    toggleBtn.setAttribute("aria-expanded", String(on));
    if (on) {
      if (!chat.childElementCount) bot("Hi! I'm the Studio's offline assistant. Ask me how anything works, or ask me to do something live — generate tests, run them, explore the shop, or show results.");
      input.focus();
    }
  };
  toggleBtn.addEventListener("click", () => open());
  document.getElementById("assistant-close")!.addEventListener("click", () => open(false));

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q) ask(q);
    input.value = "";
  });

  function user(text: string) {
    chat.append(h("div", { class: "msg user" }, text));
    chat.scrollTop = chat.scrollHeight;
  }

  async function bot(text: string, ...extra: (Node | null)[]) {
    const p = h("p", {});
    const msg = h("div", { class: "msg bot" }, p);
    chat.append(msg);
    // Typewriter effect for a conversational feel; skipped when reduced motion is preferred.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) p.textContent = text;
    else for (let i = 0; i <= text.length; i += 3) {
      p.textContent = text.slice(0, i);
      chat.scrollTop = chat.scrollHeight;
      await sleep(8);
    }
    p.textContent = text;
    for (const x of extra) if (x) msg.append(x);
    chat.scrollTop = chat.scrollHeight;
    return msg;
  }

  function slideLink(title?: string) {
    if (!title) return null;
    return h("button", { class: "link", onclick: () => nav.goTo(title) }, `→ Go to slide “${title}”`);
  }

  async function ask(q: string) {
    open(true);
    user(q);
    const text = q.toLowerCase();
    try {
      if (pendingConfirm && /^(y|yes|ok|sure|go|do it|confirm)\b/.test(text)) {
        const fn = pendingConfirm;
        pendingConfirm = undefined;
        return await fn();
      }
      if (pendingConfirm && /^(n|no|cancel|stop)\b/.test(text)) {
        pendingConfirm = undefined;
        return void bot("Cancelled — nothing was run.");
      }
      pendingConfirm = undefined;

      const goto = text.match(/(?:go to|open|show)\s+(?:the\s+)?(?:slide\s+)?(.+?)(?:\s+slide)?$/);
      if (/^(go to|open)\b/.test(text) && goto) {
        const want = goto[1];
        const title = nav.slideTitles().find((t) => t.toLowerCase().includes(want.replace(/^the\s+/, "")));
        if (title) {
          nav.goTo(title);
          return void bot(`Opened “${title}”.`);
        }
        if (/studio/.test(want)) {
          window.open("/", "_blank", "noopener");
          return void bot("Opened the Studio in a new tab.");
        }
      }
      if (/^(help|what can you do)/.test(text)) return void bot("I can explain any part of the framework, and do live actions: “generate tests for …”, “run approved tests”, “show the latest run”, “explore the shop”, “pending repairs?”, “studio status”, “go to <slide>”.");
      if (/(status|health|is .* running|online)/.test(text) && !/label|mean/.test(text)) return await status();
      if (/(generate|create|write|make).*(test|scenario|plan)|tests? for /.test(text)) return await generate(q);
      if (/(latest|last|recent).*(run|result)|show .*results?/.test(text)) return await latestRun();
      if (/run .*(approved|all|tests)/.test(text)) return confirmRun();
      if (/explore|crawl|discover/.test(text) && !/how|what|explain/.test(text)) return await explore();
      if (/(pending|open).*(repair|proposal|locator)|repairs\?/.test(text)) return await repairs();
      return answer(text);
    } catch (e) {
      bot(e instanceof LiveError || e instanceof Error ? `Sorry — ${e.message}` : "Sorry — that didn't work.");
    }
  }

  function answer(text: string) {
    const scored = KB.map((k) => ({ k, score: k.keywords.reduce((s, w) => s + (text.includes(w) ? w.split(" ").length * 2 : 0), 0) })).sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score === 0) {
      return void bot(
        "I'm a rule-based offline assistant, so I only know this framework. Try one of these:",
        h("div", { class: "chips" }, ...SUGGESTIONS.slice(0, 5).map((s) => h("button", { class: "chip-btn", onclick: () => ask(s) }, s)))
      );
    }
    const related = scored.slice(1, 3).filter((x) => x.score > 0);
    bot(
      best.k.answer,
      slideLink(best.k.slide),
      related.length ? h("div", { class: "chips" }, h("span", { class: "muted small" }, "Related: "), ...related.map((r) => h("button", { class: "chip-btn", onclick: () => ask(r.k.keywords[0]) }, r.k.keywords[0]))) : null
    );
  }

  async function status() {
    const [health, prov, o] = await Promise.all([
      fetch("/health").then((r) => r.json() as Promise<{ status: string; database: string }>),
      studio<{ selected: string }>("/ai/providers"),
      studio<Overview>("/overview")
    ]);
    const specs = o.specs.reduce((a, b) => a + b.count, 0);
    const runs = o.runs.reduce((a, b) => a + b.count, 0);
    bot(`Studio is ${health.status}, database ${health.database}. AI provider: ${prov.selected}. ${specs} spec(s), ${runs} run(s), ${o.pendingLocatorProposals} pending repair proposal(s).`);
  }

  async function generate(q: string) {
    const topic = q.replace(/^.*?\b(for|about|on|covering)\b\s*/i, "").trim();
    const feature = topic.length >= 8 ? `As a customer I want ${topic}; verify the expected behaviour, invalid input handling and that results are stored correctly.` : "As a customer, log in, search, add to cart, check the total and place an order that is persisted.";
    await bot(`Asking the configured AI provider to draft scenarios for: “${topic || "the core shop flow"}”…`);
    const plan = await studio<PlanResponse>("/plans", { feature, targetId: "demo-shop" });
    const list = h("ul", { class: "mini" }, ...plan.specs.slice(0, 8).map((s) => h("li", {}, h("span", { class: `chip cat-${s.category}` }, s.category), " ", s.name)));
    const approveRun = h("button", { class: "primary small-btn" }, `Approve & run ${Math.min(3, plan.specs.length)} of them`);
    approveRun.addEventListener("click", async () => {
      approveRun.setAttribute("disabled", "");
      const ids = plan.specs.slice(0, 3).map((s) => s.id);
      for (const id of ids) await approve(id);
      await watchRun(ids);
    });
    bot(
      `${plan.specs.length} validated draft(s) from ${plan.provider === "mock" ? "the offline mock" : plan.provider}; ${plan.rejected.length} rejected by validation. They are drafts until approved (approver: “${reviewer()}”).`,
      list,
      plan.specs.length ? approveRun : null
    );
  }

  function confirmRun() {
    pendingConfirm = async () => {
      const approved = await studio<SpecSummary[]>("/specs?approval=approved");
      if (!approved.length) return void bot("There are no approved specs yet. Generate and approve some first.");
      const ids = approved.slice(0, 10).map((s) => s.id);
      await watchRun(ids);
    };
    bot("This will run up to 10 approved specs against the local Demo Shop (test data is cleaned up afterwards). Type “yes” to continue or “no” to cancel.");
  }

  async function watchRun(ids: string[]) {
    const holder = h("div", {});
    const msg = await bot(`Running ${ids.length} spec(s) through the shared engine…`, holder);
    const run = await runAndWatch(ids, {}, (r) => renderMini(holder, r));
    msg.append(h("p", { class: "small" }, `Finished: ${run.status}.`));
    if (run.reportUrl) msg.append(h("a", { href: run.reportUrl, target: "_blank", rel: "noreferrer" }, "Open HTML report ↗"));
  }

  function renderMini(holder: HTMLElement, r: Run) {
    clear(
      holder,
      h("p", { class: "small" }, badge(r.status), " ", r.id),
      h("ul", { class: "mini" }, ...r.results.map((x) => h("li", {}, badge(x.outcome), " ", x.title.replace(/^\[\w+\]\s*/, ""))))
    );
    chat.scrollTop = chat.scrollHeight;
  }

  async function latestRun() {
    const runs = await studio<{ id: string }[]>("/runs");
    if (!runs.length) return void bot("No runs yet. Try “generate tests for the login page”.");
    const r = await studio<Run>(`/runs/${runs[0].id}`);
    const holder = h("div", {});
    renderMini(holder, r);
    const failed = r.results.find((x) => x.diagnosis?.category);
    bot(
      `Latest run ${r.id}: ${r.status}${r.summary ? ` — ${Object.entries(r.summary.byOutcome).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ")}` : ""}.${failed ? ` First diagnosis: ${failed.diagnosis!.category!.replace(/_/g, " ")}.` : ""}`,
      holder,
      h("a", { href: `/#/execution/${r.id}`, target: "_blank", rel: "noreferrer" }, "Open in Studio ↗")
    );
  }

  async function explore() {
    await bot("Starting a small read-only exploration (4 pages, 25 actions, 45 s)…");
    const { id } = await studio<{ id: string }>("/explorations", { targetId: "demo-shop", startPath: "#/products", maxPages: 4, maxActions: 25, maxDepth: 1, maxDurationMs: 45000 });
    let x: Exploration;
    do {
      await sleep(1200);
      x = await studio<Exploration>(`/explorations/${id}`);
    } while (x.status === "running");
    if (x.error) return void bot(`Exploration failed: ${x.error}`);
    const blocked = [...new Set(x.observations.flatMap((o) => o.blockedActions.map((b) => b.control)))];
    bot(
      `Visited ${x.stats.pages} page(s) with ${x.stats.actions} action(s). Refused ${blocked.length} state-changing control(s). Proposed ${x.proposals.filter((p) => p.spec).length} scenario(s) from observed evidence:`,
      h("ul", { class: "mini" }, ...x.proposals.filter((p) => p.spec).slice(0, 6).map((p) => h("li", {}, p.spec!.name))),
      h("a", { href: "/#/agent", target: "_blank", rel: "noreferrer" }, "Review in Studio ↗")
    );
  }

  async function repairs() {
    const p = await studio<Proposal[]>("/locators/proposals?status=pending");
    if (!p.length) return void bot("No pending repair proposals. The healing lab slide can create one safely.", slideLink("Live · Healing lab"));
    bot(
      `${p.length} pending proposal(s):`,
      h("ul", { class: "mini" }, ...p.slice(0, 5).map((x) => h("li", {}, `${x.pageId}/${x.elementKey} — confidence ${Number(x.confidence).toFixed(2)}`))),
      h("a", { href: "/#/locators", target: "_blank", rel: "noreferrer" }, "Decide in Studio ↗")
    );
  }

  document.getElementById("ask-final")?.addEventListener("click", () => open(true));
  return { open };
}
