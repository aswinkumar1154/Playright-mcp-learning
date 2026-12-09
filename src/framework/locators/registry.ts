import type pg from "pg";
import type { LocatorDescriptor } from "../../specification/schema.js";
import type { ElementFingerprint, ScoreSignal } from "./candidates.js";

export interface LocatorAlternative {
  locator: LocatorDescriptor;
  approvedBy: string;
  approvedAt: string;
  proposalId?: number;
  confidence: number;
}

export interface LocatorEntry {
  id: number;
  appId: string;
  pageId: string;
  elementKey: string;
  primary: LocatorDescriptor;
  alternatives: LocatorAlternative[];
  context: ElementFingerprint | Record<string, never>;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  successCount: number;
  failureCount: number;
  confidence: number;
  approvalStatus: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LocatorProposal {
  id: number;
  locatorId: number;
  runId: string | null;
  specId: string | null;
  failedLocator: LocatorDescriptor;
  candidate: LocatorDescriptor;
  confidence: number;
  rationale: { signals: ScoreSignal[]; summary: string; evidence: Record<string, unknown> };
  status: "pending" | "approved" | "rejected" | "superseded";
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

const ENTRY_COLS = `id, app_id AS "appId", page_id AS "pageId", element_key AS "elementKey", primary_locator AS "primary",
  alternatives, context, last_success_at AS "lastSuccessAt", last_failure_at AS "lastFailureAt", success_count AS "successCount",
  failure_count AS "failureCount", confidence, approval_status AS "approvalStatus", version, created_at AS "createdAt", updated_at AS "updatedAt"`;

const PROPOSAL_COLS = `id, locator_id AS "locatorId", run_id AS "runId", spec_id AS "specId", failed_locator AS "failedLocator", candidate,
  confidence, rationale, status, decided_by AS "decidedBy", decided_at AS "decidedAt", created_at AS "createdAt"`;

export class LocatorRegistry {
  constructor(private readonly db: pg.Pool) {}

  async ensure(appId: string, pageId: string, key: string, primary: LocatorDescriptor): Promise<LocatorEntry> {
    const existing = await this.db.query(`SELECT ${ENTRY_COLS} FROM locators WHERE app_id=$1 AND page_id=$2 AND element_key=$3`, [appId, pageId, key]);
    if (existing.rowCount) return existing.rows[0];
    const created = await this.db.query(
      `INSERT INTO locators(app_id, page_id, element_key, primary_locator) VALUES ($1,$2,$3,$4)
       ON CONFLICT (app_id, page_id, element_key) DO UPDATE SET updated_at = locators.updated_at
       RETURNING ${ENTRY_COLS}`,
      [appId, pageId, key, JSON.stringify(primary)]
    );
    const entry: LocatorEntry = created.rows[0];
    await this.snapshot(entry, "registered from approved specification");
    return entry;
  }

  async get(id: number): Promise<LocatorEntry | undefined> {
    const r = await this.db.query(`SELECT ${ENTRY_COLS} FROM locators WHERE id=$1`, [id]);
    return r.rows[0];
  }

  async list(): Promise<(LocatorEntry & { pendingProposals: number })[]> {
    const r = await this.db.query(
      `SELECT ${ENTRY_COLS}, (SELECT COUNT(*) FROM locator_proposals p WHERE p.locator_id = locators.id AND p.status='pending')::int AS "pendingProposals"
       FROM locators ORDER BY app_id, page_id, element_key`
    );
    return r.rows;
  }

  async recordSuccess(id: number, fingerprint: ElementFingerprint | undefined, viaAlternative: boolean): Promise<void> {
    await this.db.query(
      `UPDATE locators SET success_count = success_count + 1, last_success_at = NOW(),
         context = CASE WHEN $2::jsonb IS NULL OR $3 THEN context ELSE $2::jsonb END, updated_at = NOW() WHERE id=$1`,
      [id, fingerprint ? JSON.stringify(fingerprint) : null, viaAlternative]
    );
  }

  async recordFailure(id: number): Promise<void> {
    await this.db.query(
      `UPDATE locators SET failure_count = failure_count + 1, last_failure_at = NOW(),
         confidence = GREATEST(0, ROUND((success_count::numeric / NULLIF(success_count + failure_count + 1, 0)), 3)), updated_at = NOW() WHERE id=$1`,
      [id]
    );
  }

  async createProposals(
    locatorId: number,
    runId: string,
    specId: string,
    failed: LocatorDescriptor,
    proposals: { candidate: LocatorDescriptor; confidence: number; rationale: LocatorProposal["rationale"] }[]
  ): Promise<LocatorProposal[]> {
    const out: LocatorProposal[] = [];
    for (const p of proposals) {
      // Reuse an identical pending proposal instead of duplicating it on every failing run.
      const dup = await this.db.query(`SELECT ${PROPOSAL_COLS} FROM locator_proposals WHERE locator_id=$1 AND status='pending' AND candidate=$2::jsonb`, [
        locatorId,
        JSON.stringify(p.candidate)
      ]);
      if (dup.rowCount) {
        out.push(dup.rows[0]);
        continue;
      }
      const r = await this.db.query(
        `INSERT INTO locator_proposals(locator_id, run_id, spec_id, failed_locator, candidate, confidence, rationale)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${PROPOSAL_COLS}`,
        [locatorId, runId, specId, JSON.stringify(failed), JSON.stringify(p.candidate), p.confidence, JSON.stringify(p.rationale)]
      );
      out.push(r.rows[0]);
    }
    return out;
  }

  async proposals(status?: string): Promise<(LocatorProposal & { elementKey: string; pageId: string; appId: string })[]> {
    const r = await this.db.query(
      `SELECT p.id, p.locator_id AS "locatorId", p.run_id AS "runId", p.spec_id AS "specId", p.failed_locator AS "failedLocator",
        p.candidate, p.confidence, p.rationale, p.status, p.decided_by AS "decidedBy", p.decided_at AS "decidedAt", p.created_at AS "createdAt",
        l.element_key AS "elementKey", l.page_id AS "pageId", l.app_id AS "appId"
       FROM locator_proposals p JOIN locators l ON l.id = p.locator_id
       WHERE ($1::text IS NULL OR p.status = $1) ORDER BY p.created_at DESC LIMIT 200`,
      [status ?? null]
    );
    return r.rows;
  }

  async decide(proposalId: number, decision: "approved" | "rejected", reviewer: string): Promise<LocatorEntry> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const pr = await client.query(`SELECT ${PROPOSAL_COLS} FROM locator_proposals WHERE id=$1 FOR UPDATE`, [proposalId]);
      const proposal: LocatorProposal | undefined = pr.rows[0];
      if (!proposal) throw new Error("Proposal not found");
      if (proposal.status !== "pending") throw new Error(`Proposal is already ${proposal.status}`);
      await client.query(`UPDATE locator_proposals SET status=$2, decided_by=$3, decided_at=NOW() WHERE id=$1`, [proposalId, decision, reviewer]);
      const lr = await client.query(`SELECT ${ENTRY_COLS} FROM locators WHERE id=$1 FOR UPDATE`, [proposal.locatorId]);
      let entry: LocatorEntry = lr.rows[0];
      if (decision === "approved") {
        const alternatives = entry.alternatives.filter((a) => JSON.stringify(a.locator) !== JSON.stringify(proposal.candidate));
        alternatives.unshift({
          locator: proposal.candidate,
          approvedBy: reviewer,
          approvedAt: new Date().toISOString(),
          proposalId,
          confidence: Number(proposal.confidence)
        });
        const up = await client.query(
          `UPDATE locators SET alternatives=$2, version=version+1, updated_at=NOW() WHERE id=$1 RETURNING ${ENTRY_COLS}`,
          [entry.id, JSON.stringify(alternatives.slice(0, 5))]
        );
        entry = up.rows[0];
        await client.query(`INSERT INTO locator_versions(locator_id, version, snapshot, reason) VALUES ($1,$2,$3,$4)`, [
          entry.id,
          entry.version,
          JSON.stringify(snapshotOf(entry)),
          `approved proposal #${proposalId} by ${reviewer}`
        ]);
        await client.query(`UPDATE locator_proposals SET status='superseded' WHERE locator_id=$1 AND status='pending'`, [entry.id]);
      }
      await client.query(`INSERT INTO audit_log(entity_type, entity_id, action, actor, details) VALUES ('locator', $1, $2, $3, $4)`, [
        String(entry.id),
        `proposal_${decision}`,
        reviewer,
        JSON.stringify({ proposalId, candidate: proposal.candidate })
      ]);
      await client.query("COMMIT");
      return entry;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async versions(locatorId: number) {
    const r = await this.db.query(`SELECT version, snapshot, reason, created_at AS "createdAt" FROM locator_versions WHERE locator_id=$1 ORDER BY version DESC`, [
      locatorId
    ]);
    return r.rows as { version: number; snapshot: ReturnType<typeof snapshotOf>; reason: string; createdAt: string }[];
  }

  /** Restores primary + alternatives from an earlier version as a new version (history is kept). */
  async rollback(locatorId: number, toVersion: number, reviewer: string): Promise<LocatorEntry> {
    const v = await this.db.query(`SELECT snapshot FROM locator_versions WHERE locator_id=$1 AND version=$2`, [locatorId, toVersion]);
    if (!v.rowCount) throw new Error("Version not found");
    const snap = v.rows[0].snapshot as ReturnType<typeof snapshotOf>;
    const r = await this.db.query(
      `UPDATE locators SET primary_locator=$2, alternatives=$3, version=version+1, updated_at=NOW() WHERE id=$1 RETURNING ${ENTRY_COLS}`,
      [locatorId, JSON.stringify(snap.primary), JSON.stringify(snap.alternatives)]
    );
    const entry: LocatorEntry = r.rows[0];
    await this.snapshot(entry, `rolled back to v${toVersion} by ${reviewer}`);
    await this.db.query(`INSERT INTO audit_log(entity_type, entity_id, action, actor, details) VALUES ('locator', $1, 'rollback', $2, $3)`, [
      String(locatorId),
      reviewer,
      JSON.stringify({ toVersion })
    ]);
    return entry;
  }

  private async snapshot(entry: LocatorEntry, reason: string) {
    await this.db.query(
      `INSERT INTO locator_versions(locator_id, version, snapshot, reason) VALUES ($1,$2,$3,$4) ON CONFLICT (locator_id, version) DO NOTHING`,
      [entry.id, entry.version, JSON.stringify(snapshotOf(entry)), reason]
    );
  }
}

function snapshotOf(entry: LocatorEntry) {
  return { primary: entry.primary, alternatives: entry.alternatives };
}
