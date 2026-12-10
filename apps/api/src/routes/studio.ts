import express, { Router, type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { Explorer } from "../../../../src/agent/explorer.js";
import { convertPlan, createProvider, defaultPlanContext } from "../../../../src/ai/planner.js";
import { FeatureInputSchema, ProviderError, type ProviderKind } from "../../../../src/ai/types.js";
import { getTarget, getTargets, loadConfig, PROJECT_ROOT } from "../../../../src/config/index.js";
import { JobManager, RunRequestError, newRunId } from "../../../../src/execution/jobManager.js";
import { runsRoot } from "../../../../src/execution/manifest.js";
import { DATA_DIR, loadDataProvider } from "../../../../src/framework/data/providers.js";
import { getPool } from "../../../../src/framework/db/pool.js";
import { NAMED_QUERIES, runNamedQuery } from "../../../../src/framework/db/queries.js";
import { LocatorRegistry } from "../../../../src/framework/locators/registry.js";
import { convertTimeline, suggestTimeline } from "../../../../src/recording/convert.js";
import { RecorderService } from "../../../../src/recording/recorderService.js";
import { ConvertRequestSchema } from "../../../../src/recording/types.js";
import { generateTypeScript } from "../../../../src/specification/codegen.js";
import { audit, SpecRepository, SpecValidationError } from "../../../../src/specification/repository.js";
import { redact, resolveTargetUrl, safeJoin } from "../../../../src/specification/safety.js";
import { APPROVAL_STATES, draftEnvelope, validateSpec, type TestSpec } from "../../../../src/specification/schema.js";
import { qaPlaygroundRouter, createQAPlaygroundServices } from "./qaPlayground.js";
import { QA_PLAYGROUND_TARGET_ID } from "../../../../src/specification/qaPlaygroundSchema.js";
import { QAPlaygroundSqliteAdapter, getSqliteAdapter } from "../../../../src/framework/db/sqliteAdapter.js";

const reviewer = z.string().trim().min(2).max(100).regex(/^[\w .@'-]+$/, "Reviewer name contains unsupported characters");
const idParam = z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/);
const ARTIFACT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webm": "video/webm",
  ".zip": "application/zip",
  ".json": "application/json",
  ".log": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8"
};

type Handler = (req: Request, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

function bad(res: Response, issues: unknown, message = "Invalid request") {
  return res.status(400).json({ error: message, issues });
}

export interface StudioServices {
  jobs: JobManager;
  recorder: RecorderService;
  explorer: Explorer;
}

export function createStudioServices(): StudioServices {
  const db = getPool();
  return { jobs: new JobManager(db), recorder: new RecorderService(db), explorer: new Explorer(db) };
}

async function selectedProvider(): Promise<ProviderKind> {
  const r = await getPool().query(`SELECT value FROM studio_settings WHERE key='ai.provider'`);
  const v = r.rows[0]?.value;
  return v === "local" || v === "hosted" || v === "mock" ? v : loadConfig().AI_PROVIDER;
}

export function studioRouter(services: StudioServices): Router {
  const r = Router();
  const db = getPool();
  const specs = new SpecRepository(db);
  const locators = new LocatorRegistry(db);
  const cfg = loadConfig();
  const qaSqlite = getSqliteAdapter();

  // Connect to SQLite on first use
  async function ensureSqlite(): Promise<void> {
    if (!qaSqlite.getDb()) {
      await qaSqlite.connect();
      const verified = await qaSqlite.verifySchema();
      if (!verified) {
        console.warn("[QA Playground] SQLite schema verification failed - tables may be missing");
      }
    }
  }

  // ---------------------------------------------------------------- overview
  r.get(
    "/overview",
    h(async (_req, res) => {
      const [specCounts, runCounts, outcomeCounts, recentRuns, pending, plans] = await Promise.all([
        db.query(`SELECT mode, approval_state AS "approvalState", COUNT(*)::int AS count FROM test_specs GROUP BY mode, approval_state`),
        db.query(`SELECT status, COUNT(*)::int AS count FROM test_runs GROUP BY status`),
        db.query(`SELECT outcome, mode, COUNT(*)::int AS count FROM test_run_results GROUP BY outcome, mode`),
        db.query(`SELECT id, status, summary, created_at AS "createdAt", finished_at AS "finishedAt", jsonb_array_length(spec_ids) AS "specCount" FROM test_runs ORDER BY created_at DESC LIMIT 8`),
        db.query(`SELECT COUNT(*)::int AS count FROM locator_proposals WHERE status='pending'`),
        db.query(`SELECT COUNT(*)::int AS count FROM test_plans`)
      ]);
      res.json({
        specs: specCounts.rows,
        runs: runCounts.rows,
        outcomes: outcomeCounts.rows,
        recentRuns: recentRuns.rows,
        pendingLocatorProposals: pending.rows[0].count,
        plans: plans.rows[0].count,
        provider: await selectedProvider()
      });
    })
  );

  r.get("/targets", (_req, res) => {
    res.json(getTargets(cfg).map((t) => ({ id: t.id, name: t.name, baseUrl: t.baseUrl, apiBaseUrl: t.apiBaseUrl, description: t.description, allowStateChange: t.allowStateChange })));
  });

  // ---------------------------------------------------------------- AI providers
  r.get(
    "/ai/providers",
    h(async (_req, res) => {
      const statuses = await Promise.all((["mock", "local", "hosted", "free"] as const).map((k) => createProvider(k, cfg).status()));
      res.json({ selected: await selectedProvider(), providers: statuses });
    })
  );

  r.put(
    "/ai/settings",
    h(async (req, res) => {
      const body = z.strictObject({ provider: z.enum(["mock", "local", "hosted", "free"]), reviewer }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      if (body.data.provider === "hosted" && !cfg.HOSTED_LLM_ENABLED) {
        return res.status(409).json({ error: "Hosted LLM is disabled. Set HOSTED_LLM_ENABLED=true and its credentials in the server environment first." });
      }
      if (body.data.provider === "free" && !cfg.FREE_LLM_BASE_URL) {
        return res.status(409).json({ error: "FreeLLMAPI is not configured. Set FREE_LLM_BASE_URL, FREE_LLM_MODEL, and FREE_LLM_API_KEY in the server environment first." });
      }
      await db.query(
        `INSERT INTO studio_settings(key, value, updated_at) VALUES ('ai.provider', $1, NOW()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
        [JSON.stringify(body.data.provider)]
      );
      await audit(db, "settings", "ai.provider", "changed", body.data.reviewer, { provider: body.data.provider });
      res.json({ selected: body.data.provider });
    })
  );

  // ---------------------------------------------------------------- Mode A: plans
  r.post(
    "/plans",
    h(async (req, res) => {
      const input = FeatureInputSchema.safeParse(req.body);
      if (!input.success) return bad(res, input.error.issues, input.error.issues[0]?.message);
      const target = getTarget(input.data.targetId, cfg);
      if (!target) return bad(res, [], `Unknown target '${input.data.targetId}'`);
      const kind = input.data.provider ?? (await selectedProvider());
      const provider = createProvider(kind, cfg);
      const planId = `plan-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      let plan;
      try {
        plan = await provider.generateTestPlan({ feature: input.data.feature, targetId: target.id }, defaultPlanContext());
      } catch (err) {
        const pe = err instanceof ProviderError ? err : new ProviderError("Provider failed", "bad_response");
        await db.query(`INSERT INTO test_plans(id, feature_text, target_id, provider, status, validation_issues) VALUES ($1,$2,$3,$4,'provider_error',$5)`, [
          planId,
          input.data.feature,
          target.id,
          kind,
          JSON.stringify([{ path: "(provider)", message: pe.message }])
        ]);
        return res.status(pe.code === "disabled" ? 409 : 502).json({ error: pe.message, code: pe.code, provider: kind, planId });
      }
      const conversion = convertPlan(plan, { planId, feature: input.data.feature, targetId: target.id });
      const saved: TestSpec[] = [];
      for (const spec of conversion.specs) saved.push(await specs.create(spec, "ai-planner", `generated by ${plan.provider}/${plan.model}`));
      await db.query(
        `INSERT INTO test_plans(id, feature_text, target_id, provider, model, status, validation_issues, spec_ids) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          planId,
          input.data.feature,
          target.id,
          plan.provider,
          plan.model,
          conversion.rejected.length ? (saved.length ? "partially_valid" : "invalid") : "valid",
          JSON.stringify(conversion.rejected),
          JSON.stringify(saved.map((s) => s.id))
        ]
      );
      res.status(201).json({ planId, provider: plan.provider, model: plan.model, notes: plan.notes, specs: saved, rejected: conversion.rejected });
    })
  );

  r.get(
    "/plans",
    h(async (_req, res) => {
      const rows = await db.query(
        `SELECT id, left(feature_text, 200) AS feature, target_id AS "targetId", provider, model, status, jsonb_array_length(spec_ids) AS "specCount",
                jsonb_array_length(validation_issues) AS "rejectedCount", created_at AS "createdAt" FROM test_plans ORDER BY created_at DESC LIMIT 50`
      );
      res.json(rows.rows);
    })
  );

  r.get(
    "/plans/:id",
    h(async (req, res) => {
      const row = await db.query(`SELECT * FROM test_plans WHERE id=$1`, [String(req.params.id)]);
      if (!row.rowCount) return res.status(404).json({ error: "Plan not found" });
      const plan = row.rows[0];
      const planSpecs = await Promise.all((plan.spec_ids as string[]).map((id) => specs.get(id)));
      res.json({ ...plan, specs: planSpecs.filter(Boolean) });
    })
  );

  // ---------------------------------------------------------------- repository
  r.get(
    "/specs",
    h(async (req, res) => {
      const q = z.object({ mode: z.string().max(20).optional(), approval: z.string().max(20).optional(), search: z.string().max(100).optional() }).safeParse(req.query);
      if (!q.success) return bad(res, q.error.issues);
      res.json(await specs.list(q.data));
    })
  );

  r.post(
    "/specs/validate",
    h(async (req, res) => {
      const v = validateSpec(req.body);
      res.json(v.ok ? { ok: true } : v);
    })
  );

  r.post(
    "/specs",
    h(async (req, res) => {
      const body = req.body as Record<string, unknown>;
      const candidate = draftEnvelope({ ...(body as object), mode: "manual", source: { description: "Manually authored in the Studio" } } as Parameters<typeof draftEnvelope>[0]);
      const spec = await specs.create(candidate, "studio-user", "manually authored");
      res.status(201).json(spec);
    })
  );

  r.get(
    "/specs/:id",
    h(async (req, res) => {
      const id = idParam.safeParse(req.params.id);
      if (!id.success) return bad(res, id.error.issues);
      const spec = await specs.get(id.data);
      if (!spec) return res.status(404).json({ error: "Spec not found" });
      const [versions, history, runs] = await Promise.all([
        specs.versions(id.data),
        specs.history(id.data),
        db.query(`SELECT run_id AS "runId", outcome, title, duration_ms AS "durationMs", created_at AS "createdAt" FROM test_run_results WHERE spec_id=$1 ORDER BY id DESC LIMIT 20`, [id.data])
      ]);
      res.json({ spec, versions: versions.map((v) => ({ version: v.version, changeNote: v.changeNote, createdAt: v.createdAt })), history, runs: runs.rows, code: generateTypeScript(spec) });
    })
  );

  r.put(
    "/specs/:id",
    h(async (req, res) => {
      const id = idParam.safeParse(req.params.id);
      const body = z.object({ spec: z.unknown(), note: z.string().max(300).default(""), reviewer }).safeParse(req.body);
      if (!id.success || !body.success) return bad(res, [...(id.error?.issues ?? []), ...(body.error?.issues ?? [])]);
      res.json(await specs.update(id.data, body.data.spec, body.data.reviewer, body.data.note));
    })
  );

  r.post(
    "/specs/:id/approval",
    h(async (req, res) => {
      const id = idParam.safeParse(req.params.id);
      const body = z.strictObject({ state: z.enum(APPROVAL_STATES), reviewer, comment: z.string().max(1000).optional() }).safeParse(req.body);
      if (!id.success || !body.success) return bad(res, [...(id.error?.issues ?? []), ...(body.error?.issues ?? [])]);
      res.json(await specs.setApproval(id.data, body.data.state, body.data.reviewer, body.data.comment));
    })
  );

  /** Writes the reviewed TypeScript draft into tests/generated (approved specs only, fixed safe path). */
  r.post(
    "/specs/:id/export",
    h(async (req, res) => {
      const id = idParam.safeParse(req.params.id);
      if (!id.success) return bad(res, id.error.issues);
      const spec = await specs.get(id.data);
      if (!spec) return res.status(404).json({ error: "Spec not found" });
      if (spec.approval.state !== "approved") return res.status(409).json({ error: "Only approved specs can be exported to the generated test repository" });
      const dir = path.join(PROJECT_ROOT, "tests", "generated");
      await mkdir(dir, { recursive: true });
      const file = safeJoin(dir, `${spec.id}.spec.ts`);
      await writeFile(file, generateTypeScript(spec));
      await audit(db, "spec", spec.id, "exported", "studio-user", { file: `tests/generated/${spec.id}.spec.ts`, version: spec.version });
      res.json({ file: `tests/generated/${spec.id}.spec.ts` });
    })
  );

  // ---------------------------------------------------------------- runs
  r.post(
    "/runs",
    h(async (req, res) => {
      const body = z.strictObject({ specIds: z.array(idParam).min(1).max(200), options: z.unknown().optional(), requestedBy: reviewer.default("studio-user") }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      const out = await services.jobs.createRun(body.data.specIds, body.data.options, body.data.requestedBy);
      res.status(202).json(out);
    })
  );

  r.get(
    "/runs",
    h(async (_req, res) => {
      const rows = await db.query(
        `SELECT id, status, requested_by AS "requestedBy", spec_ids AS "specIds", options, summary, error, created_at AS "createdAt", started_at AS "startedAt", finished_at AS "finishedAt"
         FROM test_runs ORDER BY created_at DESC LIMIT 100`
      );
      res.json(rows.rows);
    })
  );

  r.get(
    "/runs/:id",
    h(async (req, res) => {
      const id = String(req.params.id);
      const run = await db.query(
        `SELECT id, status, requested_by AS "requestedBy", spec_ids AS "specIds", options, environment, summary, error, exit_code AS "exitCode",
                created_at AS "createdAt", started_at AS "startedAt", finished_at AS "finishedAt" FROM test_runs WHERE id=$1`,
        [id]
      );
      if (!run.rowCount) return res.status(404).json({ error: "Run not found" });
      const results = await db.query(
        `SELECT spec_id AS "specId", spec_version AS "specVersion", mode, title, parameter_index AS "parameterIndex", outcome, playwright_status AS "playwrightStatus",
                retry_count AS "retryCount", duration_ms AS "durationMs", steps, error, diagnosis, artifacts FROM test_run_results WHERE run_id=$1 ORDER BY id`,
        [id]
      );
      const runDir = path.join(runsRoot(cfg.artifactsRoot), id);
      res.json({
        ...run.rows[0],
        results: results.rows,
        reportUrl: existsSync(path.join(runDir, "html", "index.html")) ? `/api/studio/runs/${id}/report/index.html` : null,
        summaryUrl: existsSync(path.join(runDir, "summary.json")) ? `/api/studio/artifacts/runs/${id}/summary.json` : null,
        logUrl: existsSync(path.join(runDir, "engine.log")) ? `/api/studio/artifacts/runs/${id}/engine.log` : null
      });
    })
  );

  r.post(
    "/runs/:id/cancel",
    h(async (req, res) => {
      const ok = await services.jobs.cancel(String(req.params.id), "studio-user");
      res.status(ok ? 202 : 409).json({ cancelled: ok });
    })
  );

  const staticCache = new Map<string, express.Handler>();
  r.use("/runs/:id/report", (req, res, next) => {
    const id = String(req.params.id);
    if (!/^run-[\w-]{6,60}$/.test(id)) return res.status(400).end();
    const dir = path.join(runsRoot(cfg.artifactsRoot), id, "html");
    if (!existsSync(dir)) return res.status(404).json({ error: "Report not available" });
    if (!staticCache.has(id)) staticCache.set(id, express.static(dir, { dotfiles: "deny", index: "index.html", fallthrough: false }));
    return staticCache.get(id)!(req, res, next);
  });

  r.get(
    "/artifacts/*file",
    h(async (req, res) => {
      const parts = (req.params as unknown as { file: string[] }).file;
      const rel = Array.isArray(parts) ? parts.join("/") : String(parts);
      let full: string;
      try {
        full = safeJoin(cfg.artifactsRoot, rel);
      } catch {
        return res.status(400).json({ error: "Invalid artifact path" });
      }
      const type = ARTIFACT_TYPES[path.extname(full).toLowerCase()];
      if (!type || path.basename(full) === "manifest.json") return res.status(403).json({ error: "Artifact type not served" });
      const st = await stat(full).catch(() => undefined);
      if (!st?.isFile()) return res.status(404).json({ error: "Artifact not found" });
      res.setHeader("Content-Type", type);
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (type === "application/zip") res.setHeader("Content-Disposition", `attachment; filename="${path.basename(full)}"`);
      res.sendFile(full);
    })
  );

  // ---------------------------------------------------------------- Mode B: recordings
  r.post(
    "/recordings",
    h(async (req, res) => {
      const body = z
        .strictObject({ targetId: z.string().default("demo-shop"), startPath: z.string().max(200).default("#/login"), headless: z.boolean().optional(), exposeCdp: z.boolean().optional() })
        .safeParse(req.body ?? {});
      if (!body.success) return bad(res, body.error.issues);
      try {
        res.status(201).json(await services.recorder.start(body.data));
      } catch (err) {
        res.status(409).json({ error: (err as Error).message });
      }
    })
  );

  r.get(
    "/recordings",
    h(async (_req, res) => {
      const rows = await db.query(
        `SELECT id, status, target_id AS "targetId", start_path AS "startPath", jsonb_array_length(events) AS "eventCount", spec_id AS "specId", created_at AS "createdAt", finished_at AS "finishedAt"
         FROM recordings ORDER BY created_at DESC LIMIT 50`
      );
      res.json(rows.rows);
    })
  );

  r.get(
    "/recordings/:id",
    h(async (req, res) => {
      const id = String(req.params.id);
      const live = services.recorder.status(id);
      if (live) return res.json({ ...live, timeline: suggestTimeline(live.events) });
      const row = await db.query(`SELECT id, status, events, spec_id AS "specId" FROM recordings WHERE id=$1`, [id]);
      if (!row.rowCount) return res.status(404).json({ error: "Recording not found" });
      res.json({ ...row.rows[0], timeline: suggestTimeline(row.rows[0].events) });
    })
  );

  r.post(
    "/recordings/:id/stop",
    h(async (req, res) => {
      try {
        const out = await services.recorder.stop(String(req.params.id));
        res.json({ ...out, timeline: suggestTimeline(out.events) });
      } catch (err) {
        res.status(404).json({ error: (err as Error).message });
      }
    })
  );

  r.post(
    "/recordings/:id/convert",
    h(async (req, res) => {
      const id = String(req.params.id);
      const row = await db.query(`SELECT target_id FROM recordings WHERE id=$1 AND status='stopped'`, [id]);
      if (!row.rowCount) return res.status(404).json({ error: "Stopped recording not found" });
      const body = ConvertRequestSchema.safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      const target = getTarget(row.rows[0].target_id, cfg)!;
      const result = convertTimeline(body.data, { recordingId: id, target });
      if (!result.spec) return res.status(422).json({ error: "Recording could not be converted", issues: result.issues, notes: result.notes });
      const existing = await specs.get(result.spec.id);
      const saved = existing ? await specs.update(result.spec.id, result.spec, "recorder", "re-converted recording") : await specs.create(result.spec, "recorder", "converted from recording");
      await db.query(`UPDATE recordings SET spec_id=$2 WHERE id=$1`, [id, saved.id]);
      res.status(201).json({ spec: saved, notes: result.notes, code: generateTypeScript(saved) });
    })
  );

  // ---------------------------------------------------------------- Mode C: explorations
  r.post(
    "/explorations",
    h(async (req, res) => {
      try {
        res.status(202).json(await services.explorer.start(req.body ?? {}, "studio-user"));
      } catch (err) {
        if (err instanceof z.ZodError) return bad(res, err.issues);
        res.status(400).json({ error: (err as Error).message });
      }
    })
  );

  r.get(
    "/explorations",
    h(async (_req, res) => {
      const rows = await db.query(
        `SELECT id, status, target_id AS "targetId", config, stats, error, jsonb_array_length(proposals) AS "proposalCount", created_at AS "createdAt", finished_at AS "finishedAt"
         FROM explorations ORDER BY created_at DESC LIMIT 50`
      );
      res.json(rows.rows);
    })
  );

  r.get(
    "/explorations/:id",
    h(async (req, res) => {
      const row = await db.query(`SELECT id, status, target_id AS "targetId", config, observations, proposals, stats, error, created_at AS "createdAt", finished_at AS "finishedAt" FROM explorations WHERE id=$1`, [
        String(req.params.id)
      ]);
      if (!row.rowCount) return res.status(404).json({ error: "Exploration not found" });
      res.json(row.rows[0]);
    })
  );

  r.post(
    "/explorations/:id/accept",
    h(async (req, res) => {
      const body = z.strictObject({ index: z.number().int().min(0).max(100) }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      const row = await db.query(`SELECT proposals FROM explorations WHERE id=$1 AND status='completed'`, [String(req.params.id)]);
      if (!row.rowCount) return res.status(404).json({ error: "Completed exploration not found" });
      const proposal = row.rows[0].proposals[body.data.index];
      if (!proposal?.spec) return res.status(422).json({ error: "Proposal has no valid specification" });
      const existing = await specs.get(proposal.spec.id);
      if (existing) return res.json(existing);
      res.status(201).json(await specs.create(proposal.spec, "agent", "accepted from exploration"));
    })
  );

  // ---------------------------------------------------------------- locator intelligence
  r.get("/locators", h(async (_req, res) => res.json(await locators.list())));
  r.get(
    "/locators/proposals",
    h(async (req, res) => {
      const status = z.enum(["pending", "approved", "rejected", "superseded"]).optional().safeParse(req.query.status);
      res.json(await locators.proposals(status.success ? status.data : undefined));
    })
  );
  r.post(
    "/locators/proposals/:id/decision",
    h(async (req, res) => {
      const body = z.strictObject({ decision: z.enum(["approved", "rejected"]), reviewer }).safeParse(req.body);
      const id = Number(req.params.id);
      if (!body.success || !Number.isInteger(id)) return bad(res, body.error?.issues ?? []);
      try {
        res.json(await locators.decide(id, body.data.decision, body.data.reviewer));
      } catch (err) {
        res.status(409).json({ error: (err as Error).message });
      }
    })
  );
  r.get("/locators/:id/versions", h(async (req, res) => res.json(await locators.versions(Number(req.params.id)))));
  r.post(
    "/locators/:id/rollback",
    h(async (req, res) => {
      const body = z.strictObject({ version: z.number().int().min(1), reviewer }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      try {
        res.json(await locators.rollback(Number(req.params.id), body.data.version, body.data.reviewer));
      } catch (err) {
        res.status(404).json({ error: (err as Error).message });
      }
    })
  );

  // ---------------------------------------------------------------- data & database verification
  r.get(
    "/data/files",
    h(async (_req, res) => {
      const files = existsSync(DATA_DIR) ? (await readdir(DATA_DIR)).filter((f) => /^[\w-]{1,60}\.(json|csv)$/.test(f)) : [];
      res.json(files);
    })
  );
  r.get(
    "/data/files/:name",
    h(async (req, res) => {
      const name = String(req.params.name);
      const kind = name.endsWith(".csv") ? "csv" : "json";
      try {
        res.json({ name, rows: await loadDataProvider(kind, name) });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    })
  );
  r.get("/data/queries", (_req, res) => {
    res.json(Object.entries(NAMED_QUERIES).map(([name, q]) => ({ name, description: q.description, params: q.order })));
  });
  r.post(
    "/data/query",
    h(async (req, res) => {
      const body = z.strictObject({ name: z.enum(Object.keys(NAMED_QUERIES) as [keyof typeof NAMED_QUERIES]), params: z.record(z.string(), z.union([z.string(), z.number()])) }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      try {
        res.json({ rows: redact(await runNamedQuery(db, body.data.name, body.data.params)) });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    })
  );
  r.get(
    "/data/summary",
    h(async (_req, res) => {
      const [products, orders, tagged] = await Promise.all([
        db.query(`SELECT id, name, sku, price, stock FROM products ORDER BY id`),
        db.query(`SELECT COUNT(*)::int AS count FROM orders`),
        db.query(`SELECT COUNT(*)::int AS count FROM orders WHERE run_tag IS NOT NULL`)
      ]);
      res.json({ products: products.rows, orderCount: orders.rows[0].count, testOwnedOrders: tagged.rows[0].count });
    })
  );

  // ---------------------------------------------------------------- API console (allowlisted target only)
  r.post(
    "/api-console",
    h(async (req, res) => {
      const body = z
        .strictObject({
          targetId: z.string().default("demo-shop"),
          method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
          path: z.string().regex(/^\/(api|health)(\/|\?|$)/).refine((p) => !p.startsWith("/api/studio"), "Studio endpoints are not testable through the console"),
          body: z.unknown().optional()
        })
        .safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      const target = getTarget(body.data.targetId, cfg);
      if (!target) return bad(res, [], "Unknown target");
      const url = resolveTargetUrl(target.apiBaseUrl, body.data.path, cfg.allowedHosts);
      const started = Date.now();
      const tag = `console-${newRunId().slice(4)}`;
      try {
        const resp = await fetch(url, {
          method: body.data.method,
          headers: { "Content-Type": "application/json", "X-Test-Run-Id": tag },
          body: body.data.body === undefined || body.data.method === "GET" ? undefined : JSON.stringify(body.data.body),
          signal: AbortSignal.timeout(10000)
        });
        const text = await resp.text();
        let parsed: unknown = text;
        try {
          parsed = JSON.parse(text);
        } catch {
          /* keep text */
        }
        res.json({ status: resp.status, durationMs: Date.now() - started, body: redact(parsed), testTag: tag });
      } catch (err) {
        res.status(502).json({ error: `Request failed: ${(err as Error).message}`, kind: "transport" });
      }
    })
  );

  // ---------------------------------------------------------------- settings & audit
  r.get(
    "/settings",
    h(async (_req, res) => {
      res.json({
        allowedHosts: cfg.allowedHosts,
        targets: getTargets(cfg).map((t) => ({ id: t.id, baseUrl: t.baseUrl, apiBaseUrl: t.apiBaseUrl, allowStateChange: t.allowStateChange })),
        artifactsDir: path.relative(PROJECT_ROOT, cfg.artifactsRoot) || ".",
        runConcurrency: cfg.RUN_CONCURRENCY,
        recorderHeadless: cfg.RECORDER_HEADLESS,
        ai: {
          default: cfg.AI_PROVIDER,
          selected: await selectedProvider(),
          localEndpoint: cfg.LOCAL_LLM_BASE_URL,
          localModel: cfg.LOCAL_LLM_MODEL || null,
          hostedEnabled: cfg.HOSTED_LLM_ENABLED,
          hostedModel: cfg.HOSTED_LLM_MODEL || null,
          hostedKeyConfigured: Boolean(cfg.HOSTED_LLM_API_KEY),
          freeEndpoint: cfg.FREE_LLM_BASE_URL,
          freeModel: cfg.FREE_LLM_MODEL || "auto",
          freeKeyConfigured: Boolean(cfg.FREE_LLM_API_KEY)
        },
        database: "configured on the server (connection string is never exposed)"
      });
    })
  );

  r.get(
    "/audit",
    h(async (req, res) => {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));
      const rows = await db.query(`SELECT id, entity_type AS "entityType", entity_id AS "entityId", action, actor, details, created_at AS "createdAt" FROM audit_log ORDER BY id DESC LIMIT $1`, [limit]);
      res.json(rows.rows);
    })
  );

  r.get(
    "/runs/:id/manifest-summary",
    h(async (req, res) => {
      const id = String(req.params.id);
      if (!/^run-[\w-]{6,60}$/.test(id)) return res.status(400).end();
      const file = path.join(runsRoot(cfg.artifactsRoot), id, "manifest.json");
      if (!existsSync(file)) return res.status(404).end();
      const m = JSON.parse(await readFile(file, "utf8"));
      res.json({ runId: m.runId, options: m.options, specs: m.entries.map((e: { spec: TestSpec; parameterSets: unknown[] }) => ({ id: e.spec.id, version: e.spec.version, parameterSets: e.parameterSets.length })) });
    })
  );

  // ---------------------------------------------------------------- QA Playground Integration
  // Mount the QA Playground sub-router under /qa-playground
  const qaServices = createQAPlaygroundServices();
  // Mount QA Playground sub-router at /api/studio/qa-playground/
  r.use("/qa-playground", qaPlaygroundRouter(qaServices));

  // ---------------------------------------------------------------- QA Playground Integration
  // Add API routes for QA Playground-specific operations
  r.post(
    "/qa-playground/api",
    h(async (req, res) => {
      const body = z.strictObject({
        targetId: z.string().default("qa-playground"),
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
        path: z.string().regex(/^\/(api|health)(\/|\?|$)/, "API paths must start with /api or /health"),
        body: z.unknown().optional()
      }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      const target = getTarget(body.data.targetId, cfg);
      if (!target) return bad(res, [], "Unknown target");
      const url = resolveTargetUrl(target.apiBaseUrl, body.data.path, cfg.allowedHosts);
      const started = Date.now();
      const tag = `console-${newRunId().slice(4)}`;
      try {
        const resp = await fetch(url, {
          method: body.data.method,
          headers: { "Content-Type": "application/json", "X-Test-Run-Id": tag },
          body: body.data.body === undefined || body.data.method === "GET" ? undefined : JSON.stringify(body.data.body),
          signal: AbortSignal.timeout(10000)
        });
        const text = await resp.text();
        let parsed: unknown = text;
        try {
          parsed = JSON.parse(text);
        } catch {
          /* keep text */
        }
        res.json({ status: resp.status, durationMs: Date.now() - started, body: redact(parsed), testTag: tag });
      } catch (err) {
        res.status(502).json({ error: `Request failed: ${(err as Error).message}`, kind: "transport" });
      }
    })
  );

  // ---------------------------------------------------------------- QA Playground API Console
  r.post(
    "/qa-playground/console",
    h(async (req, res) => {
      const body = z.strictObject({
        targetId: z.string().default("qa-playground"),
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
        path: z.string().regex(/^\/(api|health)(\/|\?|$)/, "API paths must start with /api or /health"),
        body: z.unknown().optional()
      }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      const target = getTarget(body.data.targetId, cfg);
      if (!target) return bad(res, [], "Unknown target");
      const url = resolveTargetUrl(target.apiBaseUrl, body.data.path, cfg.allowedHosts);
      const started = Date.now();
      const tag = `console-${newRunId().slice(4)}`;
      try {
        const resp = await fetch(url, {
          method: body.data.method,
          headers: { "Content-Type": "application/json", "X-Test-Run-Id": tag },
          body: body.data.body === undefined || body.data.method === "GET" ? undefined : JSON.stringify(body.data.body),
          signal: AbortSignal.timeout(10000)
        });
        const text = await resp.text();
        let parsed: unknown = text;
        try {
          parsed = JSON.parse(text);
        } catch {
          /* keep text */
        }
        res.json({ status: resp.status, durationMs: `Response took ${Date.now() - started}ms`, body: redact(parsed), testTag: tag });
      } catch (err) {
        res.status(502).json({ error: `Request failed: ${(err as Error).message}`, kind: "transport" });
      }
    })
  );

  // ---------------------------------------------------------------- QA Playground Database Access
  r.post(
    "/qa-playground/db",
    h(async (req, res) => {
      const body = z.strictObject({
        query: z.enum([
          "userById", "userByEmail", "productById", "productBySku",
          "productsByCategory", "orderById", "ordersByUser", "orderItemsByOrder"
        ]),
        params: z.record(z.string(), z.unknown())
      }).safeParse(req.body);
      if (!body.success) return bad(res, body.error.issues);
      await ensureSqlite();
      try {
        const rows = await qaSqlite.runNamedQuery(body.data.query, body.data.params);
        res.json({ query: body.data.query, params: body.data.params, rows });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    })
  );

  // ---------------------------------------------------------------- error mapping
  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SpecValidationError) return res.status(422).json({ error: err.message, issues: err.issues });
    if (err instanceof RunRequestError) return res.status(err.status).json({ error: err.message, details: err.details });
    const message = (err as Error)?.message ?? "Unexpected error";
    if (/already exists/.test(message)) return res.status(409).json({ error: message });
    if (/not found/i.test(message)) return res.status(404).json({ error: message });
    console.error("[studio] unhandled error:", message);
    return res.status(500).json({ error: "Internal error" });
  });

  return r;
}
