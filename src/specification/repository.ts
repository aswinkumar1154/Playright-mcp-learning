import type pg from "pg";
import { validateSpec, type ApprovalState, type TestSpec, type ValidationIssue } from "./schema.js";

export interface StoredSpecSummary {
  id: string;
  version: number;
  name: string;
  mode: string;
  approvalState: ApprovalState;
  category: string;
  priority: string;
  tags: string[];
  updatedAt: string;
  lastOutcome: string | null;
  lastRunId: string | null;
}

export class SpecValidationError extends Error {
  constructor(readonly issues: ValidationIssue[]) {
    super(`Specification failed validation (${issues.length} issue(s))`);
  }
}

export async function audit(db: pg.Pool | pg.PoolClient, entityType: string, entityId: string, action: string, actor: string, details: unknown = {}) {
  await db.query(`INSERT INTO audit_log(entity_type, entity_id, action, actor, details) VALUES ($1,$2,$3,$4,$5)`, [
    entityType,
    entityId,
    action,
    actor,
    JSON.stringify(details)
  ]);
}

/** Persistence for canonical specs with full version and approval history. */
export class SpecRepository {
  constructor(private readonly db: pg.Pool) {}

  async create(input: unknown, actor: string, note: string): Promise<TestSpec> {
    const v = validateSpec(input);
    if (!v.ok) throw new SpecValidationError(v.issues);
    const spec = v.spec;
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const exists = await client.query("SELECT 1 FROM test_specs WHERE id=$1", [spec.id]);
      if (exists.rowCount) throw new Error(`A spec with id '${spec.id}' already exists`);
      await client.query(`INSERT INTO test_specs(id, version, name, mode, approval_state, spec) VALUES ($1,$2,$3,$4,$5,$6)`, [
        spec.id,
        spec.version,
        spec.name,
        spec.mode,
        spec.approval.state,
        JSON.stringify(spec)
      ]);
      await client.query(`INSERT INTO test_spec_versions(spec_id, version, spec, change_note) VALUES ($1,$2,$3,$4)`, [spec.id, spec.version, JSON.stringify(spec), note]);
      await audit(client, "spec", spec.id, "created", actor, { mode: spec.mode, version: spec.version, note });
      await client.query("COMMIT");
      return spec;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async get(id: string): Promise<TestSpec | undefined> {
    const r = await this.db.query("SELECT spec FROM test_specs WHERE id=$1", [id]);
    return r.rows[0]?.spec;
  }

  async list(filter: { mode?: string; approval?: string; search?: string } = {}): Promise<StoredSpecSummary[]> {
    const r = await this.db.query(
      `SELECT s.id, s.version, s.name, s.mode, s.approval_state AS "approvalState", s.spec->>'category' AS category, s.spec->>'priority' AS priority,
              COALESCE(s.spec->'tags', '[]'::jsonb) AS tags, s.updated_at AS "updatedAt", lr.outcome AS "lastOutcome", lr.run_id AS "lastRunId"
       FROM test_specs s
       LEFT JOIN LATERAL (SELECT outcome, run_id FROM test_run_results rr WHERE rr.spec_id = s.id ORDER BY rr.id DESC LIMIT 1) lr ON TRUE
       WHERE ($1::text IS NULL OR s.mode = $1) AND ($2::text IS NULL OR s.approval_state = $2)
         AND ($3::text IS NULL OR s.name ILIKE '%' || $3 || '%' OR s.id ILIKE '%' || $3 || '%')
       ORDER BY s.updated_at DESC LIMIT 500`,
      [filter.mode ?? null, filter.approval ?? null, filter.search ?? null]
    );
    return r.rows;
  }

  /** Saves an edited spec as a new version. Any content change returns the spec to draft for re-review. */
  async update(id: string, input: unknown, actor: string, note: string): Promise<TestSpec> {
    const current = await this.get(id);
    if (!current) throw new Error("Spec not found");
    const candidate = {
      ...(input as object),
      id,
      schemaVersion: current.schemaVersion,
      mode: current.mode,
      source: current.source,
      createdAt: current.createdAt,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      approval: { state: "draft" }
    };
    const v = validateSpec(candidate);
    if (!v.ok) throw new SpecValidationError(v.issues);
    await this.write(v.spec, actor, "edited", note || "edited");
    return v.spec;
  }

  async setApproval(id: string, state: ApprovalState, reviewer: string, comment?: string): Promise<TestSpec> {
    const current = await this.get(id);
    if (!current) throw new Error("Spec not found");
    const candidate = { ...current, approval: { state, reviewer, reviewedAt: new Date().toISOString(), comment }, updatedAt: new Date().toISOString() };
    const v = validateSpec(candidate);
    if (!v.ok) throw new SpecValidationError(v.issues);
    await this.write(v.spec, reviewer, state === "approved" ? "approved" : state === "rejected" ? "rejected" : "returned_to_draft", comment ?? "", false);
    return v.spec;
  }

  async versions(id: string) {
    const r = await this.db.query(`SELECT version, change_note AS "changeNote", created_at AS "createdAt", spec FROM test_spec_versions WHERE spec_id=$1 ORDER BY version DESC`, [id]);
    return r.rows;
  }

  async history(id: string) {
    const r = await this.db.query(`SELECT action, actor, details, created_at AS "createdAt" FROM audit_log WHERE entity_type='spec' AND entity_id=$1 ORDER BY id DESC LIMIT 100`, [id]);
    return r.rows;
  }

  private async write(spec: TestSpec, actor: string, action: string, note: string, newVersion = true) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      await client.query(`UPDATE test_specs SET version=$2, name=$3, approval_state=$4, spec=$5, updated_at=NOW() WHERE id=$1`, [
        spec.id,
        spec.version,
        spec.name,
        spec.approval.state,
        JSON.stringify(spec)
      ]);
      if (newVersion) {
        await client.query(`INSERT INTO test_spec_versions(spec_id, version, spec, change_note) VALUES ($1,$2,$3,$4)`, [spec.id, spec.version, JSON.stringify(spec), note]);
      }
      await audit(client, "spec", spec.id, action, actor, { version: spec.version, note });
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
