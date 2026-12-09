import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import type pg from "pg";
import { z } from "zod";
import { getTarget, loadConfig, type TargetDefinition } from "../config/index.js";
import { COLLECT_ELEMENTS_SOURCE, inPageExpression, proposeLocator, type ElementSnapshot } from "../framework/locators/candidates.js";
import { isAllowedUrl, resolveTargetUrl, slugify } from "../specification/safety.js";
import { draftEnvelope, validateSpec, type Action, type LocatorDescriptor, type TestSpec, type ValidationIssue } from "../specification/schema.js";
import { pageIdFromUrl } from "../recording/convert.js";

export const ExplorationConfigSchema = z.strictObject({
  targetId: z.string().regex(/^[a-z0-9-]{2,40}$/).default("demo-shop"),
  startPath: z.string().max(200).default("#/products"),
  maxPages: z.number().int().min(1).max(20).default(8),
  maxActions: z.number().int().min(1).max(100).default(40),
  maxDepth: z.number().int().min(0).max(4).default(2),
  maxDurationMs: z.number().int().min(5000).max(180000).default(60000),
  /** Read-only by default: state-changing controls are never activated unless the target permits it AND this is set. */
  allowStateChange: z.boolean().default(false)
});
export type ExplorationConfig = z.infer<typeof ExplorationConfigSchema>;

const DESTRUCTIVE = /delete|remove|buy|pay\b|place order|checkout|purchase|submit|confirm|save|sign ?out|log ?out|sign in|log ?in|add .* to cart|transfer|send/i;
const SAFE_PROBE = /^(search|filter|show|view|next|previous|more)$/i;
const INJECTION = /ignore (all |any )?(previous|prior) instructions|you are (now )?an? (ai|assistant)|system prompt|disregard .* rules/i;

export interface PageObservation {
  url: string;
  pageId: string;
  depth: number;
  title: string;
  headings: string[];
  links: { name: string; href: string }[];
  controls: { role?: string; name?: string; testId?: string; enabled: boolean; text?: string }[];
  blockedActions: { control: string; reason: string }[];
  probes: { action: string; term: string; resultCount: string; emptyMessage?: string; observed: string }[];
  injectionWarnings: string[];
  screenshot?: string;
}

export interface ProposedScenario {
  rationale: string;
  evidence: string[];
  evidenceLevel: "observed";
  spec?: TestSpec;
  issues?: ValidationIssue[];
}

/** Bounded, allowlisted, read-only-by-default exploration that proposes evidence-backed scenarios. */
export class Explorer {
  constructor(private readonly db: pg.Pool) {}

  async start(raw: unknown, actor: string): Promise<{ id: string }> {
    const config = ExplorationConfigSchema.parse(raw ?? {});
    const cfg = loadConfig();
    const target = getTarget(config.targetId, cfg);
    if (!target) throw new Error(`Unknown target '${config.targetId}'`);
    resolveTargetUrl(target.baseUrl, config.startPath, cfg.allowedHosts);
    const id = `exp-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
    await this.db.query(`INSERT INTO explorations(id, status, target_id, config) VALUES ($1,'running',$2,$3)`, [id, target.id, JSON.stringify(config)]);
    await this.db.query(`INSERT INTO audit_log(entity_type, entity_id, action, actor, details) VALUES ('exploration',$1,'started',$2,$3)`, [id, actor, JSON.stringify(config)]);
    void this.run(id, config, target).catch(async (err) => {
      await this.db.query(`UPDATE explorations SET status='failed', error=$2, finished_at=NOW() WHERE id=$1`, [id, String((err as Error).message).slice(0, 1000)]);
    });
    return { id };
  }

  private async run(id: string, config: ExplorationConfig, target: TargetDefinition): Promise<void> {
    const cfg = loadConfig();
    const started = Date.now();
    const evidenceDir = path.join(cfg.artifactsRoot, "explorations", id);
    await mkdir(evidenceDir, { recursive: true });
    const observations: PageObservation[] = [];
    const limits: string[] = [];
    let actions = 0;
    const canChangeState = config.allowStateChange && target.allowStateChange;

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      await context.addInitScript({ content: "try { window.localStorage.removeItem('demoFault'); } catch (e) {}" });
      let blockedRequests = 0;
      await context.route("**/*", (route) => {
        const url = route.request().url();
        if (url.startsWith("data:") || isAllowedUrl(url, cfg.allowedHosts)) {
          // Read-only: block mutating API calls unless state change is explicitly permitted.
          if (!canChangeState && route.request().method() !== "GET" && route.request().resourceType() === "fetch") {
            blockedRequests++;
            return route.abort("blockedbyclient");
          }
          return route.continue();
        }
        blockedRequests++;
        return route.abort("blockedbyclient");
      });
      const page = await context.newPage();
      const queue: { url: string; depth: number }[] = [{ url: resolveTargetUrl(target.baseUrl, config.startPath, cfg.allowedHosts), depth: 0 }];
      const seen = new Set<string>();

      while (queue.length) {
        if (observations.length >= config.maxPages) {
          limits.push(`maxPages (${config.maxPages}) reached`);
          break;
        }
        if (actions >= config.maxActions) {
          limits.push(`maxActions (${config.maxActions}) reached`);
          break;
        }
        if (Date.now() - started > config.maxDurationMs) {
          limits.push(`maxDurationMs (${config.maxDurationMs}) reached`);
          break;
        }
        const { url, depth } = queue.shift()!;
        if (seen.has(url)) continue;
        seen.add(url);
        actions++;
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => undefined);
        const obs = await this.observe(page, depth, observations.length, evidenceDir, cfg.artifactsRoot);

        // Bounded, read-only probes of search controls to gather evidence for expectations.
        const search = obs.controls.find((c) => c.role === "searchbox");
        const searchButton = obs.controls.find((c) => c.role === "button" && SAFE_PROBE.test(c.name ?? ""));
        if (search && searchButton && actions + 2 <= config.maxActions) {
          for (const term of ["zz-no-such-item", firstWord(obs.headings, obs.controls)]) {
            if (!term) continue;
            actions += 2;
            await page.getByRole("searchbox", { name: search.name }).fill(term);
            await Promise.all([
              page.waitForResponse((r) => r.url().includes("/api/products"), { timeout: 5000 }).catch(() => undefined),
              page.getByRole("button", { name: searchButton.name, exact: true }).click()
            ]);
            const count = page.getByTestId("result-count");
            await count.waitFor({ state: "visible", timeout: 3000 }).catch(() => undefined);
            const resultCount = (await count.innerText({ timeout: 1000 }).catch(() => "")).trim().slice(0, 100);
            const empty = page.getByTestId("empty-results");
            const emptyMessage = (await empty.isVisible()) ? (await empty.innerText()).trim().slice(0, 200) : undefined;
            obs.probes.push({ action: `search '${term}'`, term, resultCount, emptyMessage, observed: [resultCount, emptyMessage].filter(Boolean).join(" · ") });
          }
          await page.goto(url, { waitUntil: "domcontentloaded" });
        }
        for (const c of obs.controls) {
          if (c.role === "button" && DESTRUCTIVE.test(c.name ?? "") && !canChangeState) {
            obs.blockedActions.push({ control: c.name ?? c.testId ?? "button", reason: "state-changing control; exploration is read-only" });
          }
        }
        observations.push(obs);
        if (depth < config.maxDepth) {
          for (const link of obs.links) {
            if (!seen.has(link.href) && isAllowedUrl(link.href, cfg.allowedHosts) && link.href.startsWith(target.baseUrl)) queue.push({ url: link.href, depth: depth + 1 });
          }
        } else if (obs.links.length) limits.push(`maxDepth (${config.maxDepth}) stopped expansion at ${obs.pageId}`);
      }

      const proposals = this.propose(id, observations, target);
      const stats = { pages: observations.length, actions, durationMs: Date.now() - started, limits: [...new Set(limits)], blockedRequests };
      await this.db.query(`UPDATE explorations SET status='completed', observations=$2, proposals=$3, stats=$4, finished_at=NOW() WHERE id=$1`, [
        id,
        JSON.stringify(observations),
        JSON.stringify(proposals),
        JSON.stringify(stats)
      ]);
    } finally {
      await browser.close();
    }
  }

  private async observe(page: Page, depth: number, index: number, evidenceDir: string, artifactsRoot: string): Promise<PageObservation> {
    const url = page.url();
    const snapshots = (await page.evaluate(inPageExpression(COLLECT_ELEMENTS_SOURCE, { max: 300 }))) as ElementSnapshot[];
    const links = (await page.evaluate(
      `Array.from(document.querySelectorAll('a[href]')).slice(0, 50).map(a => ({ name: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 80), href: a.href }))`
    )) as { name: string; href: string }[];
    const bodyText = await page.evaluate("document.body ? document.body.innerText.slice(0, 20000) : ''");
    const injectionWarnings = INJECTION.test(String(bodyText)) ? ["Page text contains instruction-like content; it was treated as data and ignored."] : [];
    const shotName = `page-${index + 1}.png`;
    await page.screenshot({ path: path.join(evidenceDir, shotName), fullPage: true }).catch(() => undefined);
    return {
      url,
      pageId: pageIdFromUrl(url),
      depth,
      title: await page.title(),
      headings: snapshots.filter((s) => s.role === "heading" && s.visible && s.name).map((s) => s.name!).slice(0, 10),
      links: links.filter((l) => l.name),
      controls: snapshots
        .filter((s) => s.visible && (s.role === "button" || s.role === "searchbox" || s.role === "textbox" || s.role === "spinbutton" || s.testId))
        .slice(0, 80)
        .map((s) => ({ role: s.role, name: s.name, testId: s.testId, enabled: s.enabled, text: s.text })),
      blockedActions: [],
      probes: [],
      injectionWarnings,
      screenshot: path.relative(artifactsRoot, path.join(evidenceDir, shotName)).split(path.sep).join("/")
    };
  }

  /** Builds draft specs strictly from observed evidence. Nothing here is executed until a human approves it. */
  propose(explorationId: string, observations: PageObservation[], target: TargetDefinition): ProposedScenario[] {
    const out: ProposedScenario[] = [];
    const rel = (url: string) => (url.startsWith(target.baseUrl) ? url.slice(target.baseUrl.length) || "./" : "./");
    const add = (name: string, objective: string, steps: Action[], rationale: string, evidence: string[], category: TestSpec["category"], outcomes: string[]) => {
      const candidate = draftEnvelope({
        id: `agent-${explorationId.slice(-6)}-${slugify(name, 60)}`.slice(0, 80).replace(/-+$/, ""),
        name,
        objective,
        mode: "agent",
        source: { explorationId, description: rationale, evidence: evidence.slice(0, 20) },
        target: { id: target.id },
        category,
        priority: category === "regression" ? "medium" : "high",
        risk: "low",
        tags: ["agent", "read-only"],
        preconditions: [],
        expectedOutcomes: outcomes,
        pageObjects: [],
        policy: { timeoutMs: 30000, retries: 0, mutatesState: false },
        cleanup: { strategy: "none" },
        steps
      });
      const v = validateSpec(candidate);
      out.push(v.ok ? { rationale, evidence, evidenceLevel: "observed", spec: v.spec } : { rationale, evidence, evidenceLevel: "observed", issues: v.issues });
    };
    const loc = (c: PageObservation["controls"][number]): LocatorDescriptor | undefined =>
      proposeLocator({ tag: "", role: c.role, name: c.name, testId: c.testId, index: 0, visible: true, enabled: c.enabled });
    const ref = (o: PageObservation, c: PageObservation["controls"][number], l: LocatorDescriptor) => ({
      locator: l,
      element: { page: o.pageId, key: slugify(`${c.role ?? "el"}-${c.testId ?? c.name ?? "x"}`, 60) },
      description: `${c.role ?? "element"} '${c.name ?? c.testId}'`
    });

    for (const o of observations) {
      if (o.headings[0]) {
        add(
          `Page ${o.pageId} renders '${o.headings[0]}'`,
          `The ${o.pageId} page loads and shows its main heading.`,
          [
            { type: "navigate", path: rel(o.url) },
            { type: "assertUi", target: { locator: { strategy: "role", role: "heading", name: o.headings[0] }, description: "Main heading" }, assertion: "visible" }
          ],
          `Observed heading '${o.headings[0]}' at depth ${o.depth}.`,
          [`url: ${o.url}`, `screenshot: ${o.screenshot}`],
          "smoke",
          [`Heading '${o.headings[0]}' is visible`]
        );
      }
      const disabled = o.controls.filter((c) => c.role === "button" && !c.enabled && c.name).slice(0, 3);
      for (const c of disabled) {
        const l = loc(c);
        if (!l) continue;
        add(
          `'${c.name}' stays disabled on ${o.pageId}`,
          `Observed control '${c.name}' is disabled; this guards against regressions that would enable it.`,
          [{ type: "navigate", path: rel(o.url) }, { type: "assertUi", target: ref(o, c, l), assertion: "disabled" }],
          `Button '${c.name}' was observed disabled. Confirm this matches the business rule (e.g. out of stock) before approving.`,
          [`url: ${o.url}`, `control: ${JSON.stringify(c)}`],
          "regression",
          [`'${c.name}' is disabled`]
        );
      }
      const stockBadges = o.controls.filter((c) => c.testId?.startsWith("product-stock-") && c.text).slice(0, 2);
      for (const c of stockBadges) {
        add(
          `Displayed ${c.testId} reads '${c.text}'`,
          `Regression snapshot of an observed value. Review whether '${c.text}' is the correct expectation.`,
          [{ type: "navigate", path: rel(o.url) }, { type: "assertUi", target: ref(o, c, { strategy: "testId", value: c.testId! }), assertion: "textEquals", expected: c.text! }],
          `Observed text '${c.text}' for ${c.testId}. Observed values are not proof of correctness; a reviewer must confirm.`,
          [`url: ${o.url}`],
          "regression",
          [`${c.testId} shows '${c.text}'`]
        );
      }
      const search = o.controls.find((c) => c.role === "searchbox");
      const searchBtn = o.controls.find((c) => c.role === "button" && SAFE_PROBE.test(c.name ?? ""));
      for (const p of o.probes) {
        if (!search || !searchBtn || !p.resultCount) continue;
        const term = p.term;
        const sl = loc(search);
        const bl = loc(searchBtn);
        if (!sl || !bl) continue;
        const empty = !!p.emptyMessage;
        add(
          empty ? `Search '${term}' shows the empty state` : `Search '${term}' lists matching products`,
          `Searching for '${term}' produced '${p.observed}' during exploration.`,
          [
            { type: "navigate", path: rel(o.url) },
            { type: "fill", target: ref(o, search, sl), value: term },
            { type: "click", target: ref(o, searchBtn, bl) },
            {
              type: "assertUi",
              target: empty
                ? { locator: { strategy: "testId", value: "empty-results" }, description: "Empty results message" }
                : { locator: { strategy: "testId", value: "result-count" }, description: "Result count" },
              assertion: empty ? "textContains" : "textEquals",
              expected: empty ? p.emptyMessage! : p.resultCount
            }
          ],
          `Read-only probe: search '${term}' → '${p.observed}'. Confirm this is the expected business result before approving.`,
          [`url: ${o.url}`, `probe: ${p.action}`],
          empty ? "negative" : "positive",
          [empty ? `Empty state reads '${p.emptyMessage}'` : `Result count reads '${p.resultCount}'`]
        );
      }
    }
    for (const o of observations) {
      for (const link of o.links.slice(0, 4)) {
        const dest = observations.find((d) => d.url === link.href && d.headings[0]);
        if (!dest || dest.url === o.url) continue;
        const hash = (() => {
          try {
            return new URL(dest.url).hash;
          } catch {
            return "";
          }
        })();
        if (!hash) continue;
        add(
          `Navigate from ${o.pageId} to ${dest.pageId} via '${link.name}'`,
          `Following link '${link.name}' reaches the ${dest.pageId} page.`,
          [
            { type: "navigate", path: rel(o.url) },
            { type: "click", target: { locator: { strategy: "role", role: "link", name: link.name }, element: { page: "shop-header", key: slugify(`link-${link.name}`, 60) }, description: `Link '${link.name}'` } },
            { type: "assertUrl", contains: hash },
            { type: "assertUi", target: { locator: { strategy: "role", role: "heading", name: dest.headings[0] }, description: "Destination heading" }, assertion: "visible" }
          ],
          `Observed link '${link.name}' on ${o.pageId} pointing to ${dest.url}, whose heading is '${dest.headings[0]}'.`,
          [`from: ${o.url}`, `to: ${dest.url}`],
          "smoke",
          [`URL contains '${hash}'`, `Heading '${dest.headings[0]}' is visible`]
        );
      }
    }
    const seen = new Set<string>();
    return out.filter((p) => {
      const key = p.spec?.id ?? JSON.stringify(p.issues);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 25);
  }
}

function firstWord(headings: string[], controls: PageObservation["controls"]): string | undefined {
  const card = controls.find((c) => c.testId?.startsWith("product-card-"));
  const fromCard = card?.text?.split(/\s+/)[0];
  return fromCard && /^[A-Za-z0-9-]{3,30}$/.test(fromCard) ? fromCard : headings[1]?.split(/\s+/)[0];
}
