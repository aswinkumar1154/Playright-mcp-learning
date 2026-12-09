import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";
import { getTargets, loadConfig, PROJECT_ROOT, type AppConfig } from "../config/index.js";
import { loadDataProvider } from "../framework/data/providers.js";
import { audit, SpecRepository } from "../specification/repository.js";
import { redact } from "../specification/safety.js";
import { validateSpec, type TestSpec } from "../specification/schema.js";
import type { SpecExecutionResult } from "./interpreter.js";
import { ManifestSchema, RunOptionsSchema, resultFileName, runsRoot, type RunManifest } from "./manifest.js";
import { assertTransition, deriveRunStatus, summarise, type Outcome, type RunStatus } from "./runModel.js";

const RUN_TIMEOUT_MS = 20 * 60 * 1000;

export class RunRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown
  ) {
    super(message);
  }
}

interface ArtifactRef {
  name: string;
  contentType: string;
  path: string;
}

interface PwTestInfo {
  specId?: string;
  title: string;
  status: string;
  error?: string;
  retries: number;
  attachments: ArtifactRef[];
}

export function newRunId(now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `run-${stamp}-${randomBytes(3).toString("hex")}`;
}

/** Controlled local job model: validated requests → manifest → fixed Playwright command → ingestion. */
export class JobManager {
  private readonly queue: string[] = [];
  private readonly active = new Map<string, ChildProcess>();
  private readonly cancelRequested = new Set<string>();
  private readonly cfg: AppConfig;
  private readonly specs: SpecRepository;

  constructor(
    private readonly db: pg.Pool,
    cfg?: AppConfig
  ) {
    this.cfg = cfg ?? loadConfig();
    this.specs = new SpecRepository(db);
  }

  /** Marks runs orphaned by an API restart so they never appear to be still running. */
  async recoverOrphans(): Promise<void> {
    await this.db.query(
      `UPDATE test_runs SET status='infrastructure_error', error='The API stopped while this run was active; results are incomplete.', finished_at=NOW()
       WHERE status IN ('queued','running')`
    );
  }

  async createRun(specIds: string[], rawOptions: unknown, requestedBy: string): Promise<{ runId: string }> {
    const unique = [...new Set(specIds)];
    if (unique.length === 0 || unique.length > 200) throw new RunRequestError("Select between 1 and 200 specifications", 400);
    const options = RunOptionsSchema.safeParse(rawOptions ?? {});
    if (!options.success) throw new RunRequestError("Invalid run options", 400, options.error.issues);

    const targets = Object.fromEntries(
      getTargets(this.cfg).map((t) => [t.id, { id: t.id, baseUrl: t.baseUrl, apiBaseUrl: t.apiBaseUrl, allowStateChange: t.allowStateChange }])
    );
    const entries: RunManifest["entries"] = [];
    const problems: { specId: string; reason: string }[] = [];
    for (const id of unique) {
      const stored = await this.specs.get(id);
      if (!stored) {
        problems.push({ specId: id, reason: "not found" });
        continue;
      }
      const v = validateSpec(stored);
      if (!v.ok) {
        problems.push({ specId: id, reason: `invalid: ${v.issues.map((i) => i.message).join("; ")}` });
        continue;
      }
      if (v.spec.approval.state !== "approved") {
        problems.push({ specId: id, reason: `approval state is '${v.spec.approval.state}'; only approved specs can execute` });
        continue;
      }
      if (!targets[v.spec.target.id]) {
        problems.push({ specId: id, reason: `target '${v.spec.target.id}' is not on the allowlist` });
        continue;
      }
      try {
        entries.push({ spec: v.spec, parameterSets: await this.parameterSets(v.spec) });
      } catch (err) {
        problems.push({ specId: id, reason: `data provider: ${(err as Error).message}` });
      }
    }
    if (problems.length) throw new RunRequestError("Some specifications cannot be executed", 422, problems);

    const active = await this.db.query(
      `SELECT id, spec_ids FROM test_runs WHERE status IN ('queued','running') AND spec_ids ?| $1::text[]`,
      [unique]
    );
    if (active.rowCount) {
      throw new RunRequestError(`Run ${active.rows[0].id} is already executing some of these specs; wait for it to finish to avoid conflicting test data.`, 409);
    }

    const runId = newRunId();
    const runDir = path.join(runsRoot(this.cfg.artifactsRoot), runId);
    await mkdir(runDir, { recursive: true });
    const manifest: RunManifest = ManifestSchema.parse({
      runId,
      createdAt: new Date().toISOString(),
      allowedHosts: this.cfg.allowedHosts,
      options: options.data,
      targets,
      entries
    });
    await writeFile(path.join(runDir, "manifest.json"), JSON.stringify(manifest, null, 2));
    const environment = {
      node: process.version,
      platform: process.platform,
      targets: Object.values(targets).map((t) => ({ id: t.id, baseUrl: t.baseUrl, apiBaseUrl: t.apiBaseUrl })),
      browser: "chromium (Playwright)"
    };
    await this.db.query(`INSERT INTO test_runs(id, status, requested_by, spec_ids, options, environment) VALUES ($1,'queued',$2,$3,$4,$5)`, [
      runId,
      requestedBy,
      JSON.stringify(unique),
      JSON.stringify(options.data),
      JSON.stringify(environment)
    ]);
    await audit(this.db, "run", runId, "queued", requestedBy, { specIds: unique, options: options.data });
    this.queue.push(runId);
    void this.pump();
    return { runId };
  }

  async cancel(runId: string, actor: string): Promise<boolean> {
    const idx = this.queue.indexOf(runId);
    if (idx >= 0) {
      this.queue.splice(idx, 1);
      await this.setStatus(runId, "queued", "cancelled", { error: "Cancelled before start" });
      await audit(this.db, "run", runId, "cancelled", actor);
      return true;
    }
    const child = this.active.get(runId);
    if (!child) return false;
    this.cancelRequested.add(runId);
    child.kill();
    await audit(this.db, "run", runId, "cancel_requested", actor);
    return true;
  }

  private async parameterSets(spec: TestSpec): Promise<Record<string, unknown>[]> {
    if (spec.dataProvider) return loadDataProvider(spec.dataProvider.kind, spec.dataProvider.file);
    return spec.parameters?.length ? spec.parameters : [{}];
  }

  private async pump(): Promise<void> {
    while (this.active.size < this.cfg.RUN_CONCURRENCY && this.queue.length) {
      const runId = this.queue.shift()!;
      void this.execute(runId).catch(async (err) => {
        console.error(`[engine] run ${runId} crashed:`, (err as Error).message);
        await this.db
          .query(`UPDATE test_runs SET status='infrastructure_error', error=$2, finished_at=NOW() WHERE id=$1 AND status IN ('queued','running')`, [
            runId,
            String((err as Error).message).slice(0, 1000)
          ])
          .catch(() => undefined);
      });
    }
  }

  private async setStatus(runId: string, from: RunStatus, to: RunStatus, extra: { error?: string; exitCode?: number | null; summary?: unknown } = {}) {
    assertTransition(from, to);
    await this.db.query(
      `UPDATE test_runs SET status=$3, error=COALESCE($4, error), exit_code=COALESCE($5, exit_code), summary=COALESCE($6, summary),
         started_at = CASE WHEN $3='running' THEN NOW() ELSE started_at END,
         finished_at = CASE WHEN $3 IN ('completed','failed','infrastructure_error','cancelled') THEN NOW() ELSE finished_at END
       WHERE id=$1 AND status=$2`,
      [runId, from, to, extra.error ?? null, extra.exitCode ?? null, extra.summary ? JSON.stringify(extra.summary) : null]
    );
  }

  private async execute(runId: string): Promise<void> {
    const runDir = path.join(runsRoot(this.cfg.artifactsRoot), runId);
    const manifest = ManifestSchema.parse(JSON.parse(await readFile(path.join(runDir, "manifest.json"), "utf8")));
    await this.setStatus(runId, "queued", "running");
    const started = Date.now();

    const cli = path.join(PROJECT_ROOT, "node_modules", "@playwright", "test", "cli.js");
    const log = createWriteStream(path.join(runDir, "engine.log"));
    const child = spawn(process.execPath, [cli, "test", "--config", path.join(PROJECT_ROOT, "playwright.engine.config.ts")], {
      cwd: PROJECT_ROOT,
      shell: false,
      env: {
        ...process.env,
        STUDIO_RUN_DIR: runDir,
        STUDIO_VIDEO: manifest.options.video ? "1" : "0",
        STUDIO_WORKERS: String(manifest.options.workers),
        FORCE_COLOR: "0",
        CI: ""
      },
      windowsHide: true
    });
    this.active.set(runId, child);
    const write = (chunk: Buffer) => log.write(String(redact(chunk.toString("utf8"))));
    child.stdout?.on("data", write);
    child.stderr?.on("data", write);
    const timer = setTimeout(() => child.kill(), RUN_TIMEOUT_MS);

    const { exitCode, spawnError } = await new Promise<{ exitCode: number | null; spawnError?: string }>((resolve) => {
      child.on("error", (err) => resolve({ exitCode: null, spawnError: err.message }));
      child.on("close", (code) => resolve({ exitCode: code }));
    });
    clearTimeout(timer);
    this.active.delete(runId);
    await new Promise<void>((r) => log.end(r));

    const cancelled = this.cancelRequested.delete(runId);
    try {
      await this.ingest(runId, runDir, manifest, exitCode, Date.now() - started, spawnError, cancelled);
    } finally {
      void this.pump();
    }
  }

  private async ingest(runId: string, runDir: string, manifest: RunManifest, exitCode: number | null, durationMs: number, spawnError?: string, cancelled = false) {
    const resultsDir = path.join(runDir, "results");
    const files = existsSync(resultsDir) ? await readdir(resultsDir) : [];
    const latest = new Map<string, SpecExecutionResult & { title: string; retry: number; specIndex: number }>();
    for (const f of files) {
      const m = f.match(/^s(\d+)-p(\d+)-r(\d+)\.json$/);
      if (!m) continue;
      const rec = JSON.parse(await readFile(path.join(resultsDir, f), "utf8"));
      const key = `${m[1]}-${m[2]}`;
      if (!latest.has(key) || latest.get(key)!.retry < rec.retry) latest.set(key, rec);
    }

    let reportingError: string | undefined;
    let pwTests: PwTestInfo[] = [];
    try {
      pwTests = parsePlaywrightJson(JSON.parse(await readFile(path.join(runDir, "playwright-results.json"), "utf8")));
    } catch (err) {
      reportingError = `Playwright JSON report unavailable: ${(err as Error).message}`;
    }
    const reportAvailable = existsSync(path.join(runDir, "html", "index.html"));
    if (!reportAvailable) reportingError = [reportingError, "HTML report was not generated"].filter(Boolean).join("; ");

    const outcomes: Outcome[] = [];
    let startedTests = 0;
    await this.db.query("DELETE FROM test_run_results WHERE run_id=$1", [runId]);
    for (const [specIndex, entry] of manifest.entries.entries()) {
      const spec = entry.spec as TestSpec;
      for (let p = 0; p < entry.parameterSets.length; p++) {
        const rec = latest.get(`${specIndex}-${p}`);
        const title = entry.parameterSets.length > 1 ? `[${spec.mode}] ${spec.name} #${p + 1}` : `[${spec.mode}] ${spec.name}`;
        const pw = pwTests.find((t) => t.specId === spec.id && t.title === title);
        let outcome: Outcome;
        let error = rec?.error ?? null;
        if (rec) {
          startedTests++;
          outcome = rec.outcome;
          if (rec.retry > 0 && outcome === "passed") outcome = "flaky";
        } else if (pw && pw.status !== "skipped") {
          startedTests++;
          outcome = pw.status === "passed" ? "passed" : /executable doesn't exist|browserType\.launch|ECONNREFUSED/i.test(pw.error ?? "") ? "infrastructure_error" : "failed";
          error = pw.error ?? "Test failed before the engine produced a result";
        } else {
          outcome = pw?.status === "skipped" ? "skipped" : "not_run";
          error = spawnError ?? (cancelled ? "Run was cancelled" : "The engine never started this test");
        }
        outcomes.push(outcome);
        const artifacts = (pw?.attachments ?? [])
          .map((a) => ({ ...a, path: this.relativeArtifact(a.path) }))
          .filter((a): a is ArtifactRef => !!a.path);
        await this.db.query(
          `INSERT INTO test_run_results(run_id, spec_id, spec_version, mode, title, parameter_index, outcome, playwright_status, retry_count, duration_ms, steps, error, diagnosis, artifacts)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            runId,
            spec.id,
            spec.version,
            spec.mode,
            title,
            p,
            outcome,
            pw?.status ?? null,
            rec?.retry ?? pw?.retries ?? 0,
            rec?.durationMs ?? 0,
            JSON.stringify(rec?.steps ?? []),
            error,
            JSON.stringify(rec ? { ...(rec.diagnosis ?? {}), repairs: rec.repairs, cleanup: rec.cleanup } : null),
            JSON.stringify(artifacts)
          ]
        );
      }
    }

    const summary = summarise(outcomes, durationMs, reportAvailable, reportingError);
    let status: RunStatus = cancelled ? "cancelled" : deriveRunStatus(outcomes, exitCode, startedTests);
    if (spawnError) status = "infrastructure_error";
    await writeFile(path.join(runDir, "summary.json"), JSON.stringify({ runId, status, exitCode, summary }, null, 2));
    await this.setStatus(runId, "running", status, {
      exitCode,
      summary,
      error: spawnError ?? (status === "infrastructure_error" && startedTests === 0 ? "No tests started. See engine.log for details." : undefined)
    });
    await audit(this.db, "run", runId, `finished_${status}`, "engine", { summary });
  }

  /** Converts an absolute artifact path to a safe artifacts-root-relative POSIX path, or drops it. */
  private relativeArtifact(abs: string | undefined): string | undefined {
    if (!abs) return undefined;
    const rel = path.relative(this.cfg.artifactsRoot, path.resolve(abs));
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
    return rel.split(path.sep).join("/");
  }
}

interface PwJsonSuite {
  title: string;
  suites?: PwJsonSuite[];
  specs?: {
    title: string;
    tests: {
      annotations?: { type: string; description?: string }[];
      status: string;
      results: { status: string; retry: number; error?: { message?: string }; attachments?: { name: string; contentType: string; path?: string }[] }[];
    }[];
  }[];
}

export function parsePlaywrightJson(report: { suites?: PwJsonSuite[] }): PwTestInfo[] {
  const out: PwTestInfo[] = [];
  const walk = (suite: PwJsonSuite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        const last = t.results[t.results.length - 1];
        const status = t.status === "expected" ? "passed" : t.status === "flaky" ? "flaky" : t.status === "skipped" ? "skipped" : "failed";
        out.push({
          specId: t.annotations?.find((a) => a.type === "specId")?.description,
          title: spec.title,
          status,
          error: last?.error?.message?.replace(/\u001b\[[0-9;]*m/g, "").slice(0, 2000),
          retries: Math.max(0, t.results.length - 1),
          attachments: t.results.flatMap((r) =>
            (r.attachments ?? []).filter((a) => a.path && a.name !== "studio-result").map((a) => ({ name: `${a.name}${r.retry ? ` (retry ${r.retry})` : ""}`, contentType: a.contentType, path: a.path! }))
          )
        });
      }
    }
    (suite.suites ?? []).forEach(walk);
  };
  (report.suites ?? []).forEach(walk);
  return out;
}

export { resultFileName };
