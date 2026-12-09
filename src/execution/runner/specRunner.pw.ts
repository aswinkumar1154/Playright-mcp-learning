/**
 * The single trusted Playwright Test entry point for every generated, recorded, explored, or manual spec.
 * It never imports or evaluates generated code: it reads a validated manifest and interprets specs.
 */
import { test } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "../../config/index.js";
import { closePool, getPool } from "../../framework/db/pool.js";
import { safeJoin } from "../../specification/safety.js";
import { validateSpec } from "../../specification/schema.js";
import { executeSpec } from "../interpreter.js";
import { ManifestSchema, resultFileName, runsRoot, testTagFor } from "../manifest.js";

const cfg = loadConfig();
const runDirEnv = process.env.STUDIO_RUN_DIR ?? "";
const runDir = safeJoin(runsRoot(cfg.artifactsRoot), path.basename(runDirEnv));
if (path.resolve(runDirEnv) !== runDir) throw new Error("STUDIO_RUN_DIR must be a run directory inside the artifacts root");

const manifest = ManifestSchema.parse(JSON.parse(readFileSync(path.join(runDir, "manifest.json"), "utf8")));
const resultsDir = path.join(runDir, "results");
mkdirSync(resultsDir, { recursive: true });

test.afterAll(async () => {
  await closePool();
});

manifest.entries.forEach((entry, specIndex) => {
  const validation = validateSpec(entry.spec);
  if (!validation.ok) {
    test(`[invalid spec #${specIndex}]`, () => {
      throw new Error(`Spec failed validation in the runner: ${validation.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`);
    });
    return;
  }
  const spec = validation.spec;
  test.describe(`${spec.id} · ${spec.name}`, () => {
    test.describe.configure({ retries: spec.policy.retries, timeout: spec.policy.timeoutMs + 15000 });
    entry.parameterSets.forEach((params, paramIndex) => {
      const title = entry.parameterSets.length > 1 ? `[${spec.mode}] ${spec.name} #${paramIndex + 1}` : `[${spec.mode}] ${spec.name}`;
      test(title, { annotation: [{ type: "specId", description: spec.id }, { type: "mode", description: spec.mode }] }, async ({ page, request }, testInfo) => {
        if (spec.approval.state !== "approved") throw new Error(`Policy: spec ${spec.id} is '${spec.approval.state}', only approved specs execute`);
        const target = manifest.targets[spec.target.id];
        if (!target) throw new Error(`Policy: target '${spec.target.id}' is not registered`);

        const testTag = testTagFor(manifest.runId, specIndex, paramIndex, testInfo.retry);
        const fault = manifest.options.faultInjection;
        await page.addInitScript((f) => {
          try {
            if (f === "none") window.localStorage.removeItem("demoFault");
            else window.localStorage.setItem("demoFault", f);
          } catch {
            /* storage may be unavailable on about:blank */
          }
        }, fault);
        // Tag UI-created orders with the test id so they can be verified and cleaned up.
        await page.context().route("**/api/orders", async (route) => {
          await route.continue({ headers: { ...route.request().headers(), "x-test-run-id": testTag } });
        });

        let db;
        try {
          db = getPool();
          await db.query("SELECT 1");
        } catch {
          db = undefined;
        }

        const result = await executeSpec({
          spec,
          parameterIndex: paramIndex,
          params,
          page,
          request,
          db,
          target,
          allowedHosts: manifest.allowedHosts,
          runId: manifest.runId,
          testTag,
          secrets: { DEMO_USER_PASSWORD: cfg.DEMO_USER_PASSWORD },
          keepTestData: manifest.options.keepTestData
        });
        const record = { ...result, title, retry: testInfo.retry, specIndex };
        writeFileSync(path.join(resultsDir, resultFileName(specIndex, paramIndex, testInfo.retry)), JSON.stringify(record, null, 2));
        await testInfo.attach("studio-result", { body: JSON.stringify(record, null, 2), contentType: "application/json" });
        testInfo.annotations.push({ type: "outcome", description: result.outcome });
        if (result.repairs.length) {
          testInfo.annotations.push({ type: "locator-repair", description: result.repairs.map((r) => `${r.element}: ${r.from} → ${r.to}`).join("; ") });
        }
        if (result.outcome !== "passed" && result.outcome !== "passed_after_approved_repair") {
          throw new Error(`${result.outcome}: ${result.error ?? "unknown failure"}${result.diagnosis ? ` [${result.diagnosis.category}]` : ""}`);
        }
      });
    });
  });
});
