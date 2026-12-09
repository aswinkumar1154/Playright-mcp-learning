import type { Page } from "@playwright/test";
import type pg from "pg";
import type { ElementRef, LocatorDescriptor } from "../../specification/schema.js";
import { StepError } from "../../execution/errors.js";
import {
  COLLECT_ELEMENTS_SOURCE,
  CONFIDENCE_THRESHOLDS,
  fingerprintFromDescriptor,
  inPageElementFunction,
  inPageExpression,
  rankCandidates,
  scoreCandidate,
  type ElementFingerprint,
  type ElementSnapshot
} from "./candidates.js";
import { LocatorRegistry } from "./registry.js";
import { describeLocator, toPlaywrightLocator, type ElementResolver, type ResolvedElement, type ResolvePurpose } from "./resolve.js";

export interface HealingOptions {
  appId: string;
  runId: string;
  specId: string;
  probeTimeoutMs: number;
  maxAlternatives: number;
}

export interface RepairEvent {
  element: string;
  from: LocatorDescriptor;
  to: LocatorDescriptor;
  revalidationConfidence: number;
}

/**
 * Resolver that consults the persisted locator registry. On primary-locator failure it tries only
 * human-approved alternatives (bounded), and otherwise records evidence-based proposals for review.
 */
export class HealingResolver implements ElementResolver {
  readonly repairs: RepairEvent[] = [];
  private readonly registry: LocatorRegistry;

  constructor(
    private readonly page: Page,
    db: pg.Pool,
    private readonly opts: HealingOptions
  ) {
    this.registry = new LocatorRegistry(db);
  }

  async resolve(ref: ElementRef, purpose: ResolvePurpose): Promise<ResolvedElement> {
    const primary = toPlaywrightLocator(this.page, ref.locator);
    if (purpose === "absence" || !ref.element) return { locator: primary, descriptor: ref.locator };

    const entry = await this.registry.ensure(this.opts.appId, ref.element.page, ref.element.key, ref.locator);
    const elementName = `${ref.element.page}/${ref.element.key}`;
    const count = await probe(primary, this.opts.probeTimeoutMs);
    if (count > 1) {
      throw new StepError("ambiguous_locator", `${describeLocator(ref.locator)} matched ${count} elements for ${elementName}`, { element: elementName });
    }
    if (count === 1) {
      await this.registry.recordSuccess(entry.id, await this.fingerprint(primary), false);
      return { locator: primary, descriptor: ref.locator };
    }

    await this.registry.recordFailure(entry.id);
    const reference: ElementFingerprint = isFingerprint(entry.context) ? entry.context : fingerprintFromDescriptor(ref.locator);

    for (const [index, alt] of entry.alternatives.slice(0, this.opts.maxAlternatives).entries()) {
      const candidate = toPlaywrightLocator(this.page, alt.locator);
      if ((await probe(candidate, 1500)) !== 1) continue;
      // Revalidate semantics: an approved alternative must still look like the same logical element.
      const fp = await this.fingerprint(candidate);
      const { confidence } = fp ? scoreCandidate(reference, { ...fp, index: 0, visible: true, enabled: true }) : { confidence: 0 };
      if (confidence < CONFIDENCE_THRESHOLDS.propose) continue;
      await this.registry.recordSuccess(entry.id, undefined, true);
      this.repairs.push({ element: elementName, from: ref.locator, to: alt.locator, revalidationConfidence: confidence });
      return { locator: candidate, descriptor: alt.locator, repaired: { from: ref.locator, to: alt.locator, alternativeIndex: index } };
    }

    const snapshots = (await this.page.evaluate(inPageExpression(COLLECT_ELEMENTS_SOURCE, { max: 400 })).catch(() => [])) as ElementSnapshot[];
    const ranked = rankCandidates(reference, snapshots, 5);
    const verified = [];
    for (const r of ranked) {
      if ((await toPlaywrightLocator(this.page, r.locator).count().catch(() => 0)) === 1) verified.push(r);
      if (verified.length === 3) break;
    }
    const proposals = await this.registry.createProposals(
      entry.id,
      this.opts.runId,
      this.opts.specId,
      ref.locator,
      verified.map((v) => ({
        candidate: v.locator,
        confidence: v.confidence,
        rationale: {
          summary: `${describeLocator(v.locator)} scored ${v.confidence.toFixed(2)} against the last successful observation of ${elementName}.`,
          signals: v.signals,
          evidence: { candidate: v.snapshot, reference, url: this.page.url() }
        }
      }))
    );
    throw new StepError(
      "locator_failure",
      `Element ${elementName} not found with ${describeLocator(ref.locator)}. ${proposals.length} repair proposal(s) recorded for review.`,
      {
        element: elementName,
        locatorId: entry.id,
        reference,
        proposals: proposals.map((p) => ({ id: p.id, candidate: p.candidate, confidence: Number(p.confidence), summary: p.rationale.summary })),
        approvedAlternativesTried: Math.min(entry.alternatives.length, this.opts.maxAlternatives)
      }
    );
  }

  private async fingerprint(locator: ReturnType<typeof toPlaywrightLocator>): Promise<ElementFingerprint | undefined> {
    try {
      const src = inPageElementFunction(COLLECT_ELEMENTS_SOURCE);
      const [snap] = (await locator.evaluate((el, code) => (0, eval)(code)(el), src)) as ElementSnapshot[];
      if (!snap) return undefined;
      const { index: _i, visible: _v, enabled: _e, ...fp } = snap;
      return fp;
    } catch {
      return undefined;
    }
  }
}

async function probe(locator: ReturnType<typeof toPlaywrightLocator>, timeoutMs: number): Promise<number> {
  try {
    await locator.first().waitFor({ state: "attached", timeout: timeoutMs });
  } catch {
    return 0;
  }
  return locator.count();
}

function isFingerprint(v: unknown): v is ElementFingerprint {
  return !!v && typeof v === "object" && typeof (v as ElementFingerprint).tag === "string";
}
