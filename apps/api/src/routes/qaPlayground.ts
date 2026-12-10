import express, { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { loadConfig, getTarget, PROJECT_ROOT } from "../../../../src/config/index.js";
import { createProvider, defaultPlanContext, convertPlan } from "../../../../src/ai/planner.js";
import { FeatureInputSchema, ProviderError, type ProviderKind } from "../../../../src/ai/types.js";
import { JobManager, newRunId } from "../../../../src/execution/jobManager.js";
import { SpecRepository, SpecValidationError } from "../../../../src/specification/repository.js";
import { redact, safeUrlForLog } from "../../../../src/specification/safety.js";
import { draftEnvelope, validateSpec, type TestSpec } from "../../../../src/specification/schema.js";
import { qaDraftEnvelope, QA_KNOWN_BUGS, type QABugId, QA_PLAYGROUND_TARGET_ID } from "../../../../src/specification/qaPlaygroundSchema.js";
import { QAPlaygroundSqliteAdapter, getSqliteAdapter } from "../../../../src/framework/db/sqliteAdapter.js";
import { getPool } from "../../../../src/framework/db/pool.js";

const reviewer = z.string().trim().min(2).max(100).regex(/^[\w .@'-]+$/, "Reviewer name contains unsupported characters");
const idParam = z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/);

type Handler = (req: Request, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

function bad(res: Response, issues: unknown, message = "Invalid request") {
  return res.status(400).json({ error: message, issues });
}

interface QAPlaygroundServices {
  jobs?: JobManager;
  sqlite: QAPlaygroundSqliteAdapter;
}

export function createQAPlaygroundServices(): QAPlaygroundServices {
  const sqlite = getSqliteAdapter();
  return { sqlite };
}

export function qaPlaygroundRouter(services: QAPlaygroundServices): Router {
  const r = Router();
  const cfg = loadConfig();
  const target = getTarget(QA_PLAYGROUND_TARGET_ID, cfg);
  const specs = new SpecRepository(getPool());
  const sqlite = services.sqlite;

  // Note: The target is used in the routes below, so we keep the reference
  void target;

  // Build all routes on r, then return

  // Connect to SQLite on first use
  async function ensureSqlite(): Promise<void> {
    if (!sqlite.getDb()) {
      await sqlite.connect();
      const verified = await sqlite.verifySchema();
      if (!verified) {
        console.warn("[QA Playground] SQLite schema verification failed - tables may be missing");
      }
    }
  }

  // ---------------------------------------------------------------- QA Playground Overview
  r.get(
    "/overview",
    h(async (_req, res) => {
      await ensureSqlite();
      const counts = await sqlite.getRowCounts();
      const targets = [target].filter(Boolean).map((t) => ({
        id: t!.id,
        name: t!.name,
        baseUrl: t!.baseUrl,
        apiBaseUrl: t!.apiBaseUrl,
        description: t!.description,
        allowStateChange: t!.allowStateChange
      }));

      res.json({
        target: targets[0] ?? null,
        database: { connected: !!sqlite.getDb(), rowCounts: counts },
        knownBugs: Object.entries(QA_KNOWN_BUGS).map(([id, description]) => ({ id, description })),
        businessActions: [
          "qa.login", "qa.register", "qa.searchProducts",
          "qa.addToCart", "qa.checkout", "qa.viewOrders",
          "qa.viewProfile", "qa.adminManageProducts", "qa.adminManageUsers"
        ],
        apiSchemas: ["product", "productList", "order", "orderList", "user", "userList", "authResponse", "error"],
        dbQueries: ["userById", "userByEmail", "productById", "productBySku", "productsByCategory", "orderById", "ordersByUser", "orderItemsByOrder"]
      });
    })
  );

  // ---------------------------------------------------------------- Known Bugs
  r.get(
    "/bugs",
    h(async (_req, res) => {
      res.json(Object.entries(QA_KNOWN_BUGS).map(([id, description]) => ({ id, description })));
    })
  );

  r.get(
    "/bugs/:bugId",
    h(async (req, res) => {
      const bugId = req.params.bugId as QABugId;
      const description = QA_KNOWN_BUGS[bugId];
      if (!description) return res.status(404).json({ error: "Bug not found" });
      res.json({ id: bugId, description });
    })
  );

  // ---------------------------------------------------------------- Database Queries
  r.post(
    "/db/query",
    h(async (req, res) => {
      await ensureSqlite();
      const body = z.object({
        query: z.enum([
          "userById", "userByEmail", "productById", "productBySku",
          "productsByCategory", "orderById", "ordersByUser", "orderItemsByOrder"
        ]),
        params: z.record(z.string(), z.unknown())
      }).safeParse(req.body);

      if (!body.success) return bad(res, body.error.issues);

      try {
        const rows = await sqlite.runNamedQuery(body.data.query, body.data.params);
        res.json({ query: body.data.query, params: body.data.params, rows });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    })
  );

  r.get(
    "/db/verify",
    h(async (_req, res) => {
      await ensureSqlite();
      const verified = await sqlite.verifySchema();
      const counts = await sqlite.getRowCounts();
      res.json({ verified, rowCounts: counts });
    })
  );

  // ---------------------------------------------------------------- Mode A: AI Plan Generation for QA Playground
  r.post(
    "/plans",
    h(async (req, res) => {
      await ensureSqlite();
      const input = FeatureInputSchema.safeParse(req.body);
      if (!input.success) return bad(res, input.error.issues, input.error.issues[0]?.message);

      // Force target to qa-playground
      if (input.data.targetId !== QA_PLAYGROUND_TARGET_ID) {
        return bad(res, [], `QA Playground plans must target '${QA_PLAYGROUND_TARGET_ID}'`);
      }

      const kind = input.data.provider ?? (await selectedProvider());
      const provider = createProvider(kind, cfg);
      const planId = `plan-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      let plan;

      try {
        plan = await provider.generateTestPlan(
          { feature: input.data.feature, targetId: QA_PLAYGROUND_TARGET_ID },
          defaultPlanContext()
        );
      } catch (err) {
        const pe = err instanceof ProviderError ? err : new ProviderError("Provider failed", "bad_response");
        return res.status(pe.code === "disabled" ? 409 : 502).json({
          error: pe.message,
          code: pe.code,
          provider: kind,
          planId
        });
      }

      // Convert with QA Playground-specific envelope
      const conversion = convertPlan(plan, {
        planId,
        feature: input.data.feature,
        targetId: QA_PLAYGROUND_TARGET_ID,
        mode: "feature"
      });

      // Wrap in QA Playground envelope to add bugIds support
      const qaSpecs = conversion.specs.map((spec) => {
        const { target, ...rest } = spec as Record<string, unknown>;
        const qaSpec = qaDraftEnvelope({
          ...rest,
        } as Parameters<typeof qaDraftEnvelope>[0]);
        return qaSpec;
      });

      const saved: TestSpec[] = [];
      for (const spec of qaSpecs) {
        const validated = validateSpec(spec);
        if (validated.ok) {
          saved.push(await specs.create(validated.spec, "ai-planner", `generated by ${plan.provider}/${plan.model} for QA Playground`));
        }
      }

      res.status(201).json({
        planId,
        provider: plan.provider,
        model: plan.model,
        notes: plan.notes,
        specs: saved,
        rejected: conversion.rejected
      });
    })
  );

  // ---------------------------------------------------------------- QA Playground Spec Validation
  r.post(
    "/specs/validate",
    h(async (req, res) => {
      await ensureSqlite();
      const body = req.body as Record<string, unknown>;
      const candidate = qaDraftEnvelope({
        ...body,
        mode: "manual",
        source: { description: "Manually authored for QA Playground" }
      } as Parameters<typeof qaDraftEnvelope>[0]);
      const v = validateSpec(candidate);
      res.json(v.ok ? { ok: true } : v);
    })
  );

  // ---------------------------------------------------------------- AI Provider Selection
  async function selectedProvider(): Promise<ProviderKind> {
    const r = await getPool().query(`SELECT value FROM studio_settings WHERE key='ai.provider'`);
    const v = r.rows[0]?.value;
    return v === "local" || v === "hosted" || v === "mock" || v === "free" ? v : loadConfig().AI_PROVIDER;
  }

  return r;
}