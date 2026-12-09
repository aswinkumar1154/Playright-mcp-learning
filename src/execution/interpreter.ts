import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type pg from "pg";
import { ApiClient, API_RESPONSE_SCHEMAS, type CapturedResponse } from "../framework/api/client.js";
import { cleanupRunTag, runNamedQuery } from "../framework/db/queries.js";
import { HealingResolver } from "../framework/locators/healingResolver.js";
import { PlainResolver, describeLocator, type ElementResolver } from "../framework/locators/resolve.js";
import { ShopApp } from "../framework/pages/shopPages.js";
import { redact, resolveTargetUrl, SENSITIVE_KEY } from "../specification/safety.js";
import type { Action, TestSpec } from "../specification/schema.js";
import { compare, getPath } from "./assertions.js";
import { CATEGORY_GUIDANCE, classifyError, StepError, type FailureCategory } from "./errors.js";
import type { Outcome } from "./runModel.js";
import { resolveDeep, resolveText, type TemplateContext } from "./templates.js";

export interface StepResult {
  index: number;
  type: Action["type"];
  description: string;
  status: "passed" | "failed" | "skipped";
  durationMs: number;
  detail?: string;
  evidence?: unknown;
  error?: { category: FailureCategory; message: string; details?: Record<string, unknown> };
  repaired?: { from: string; to: string };
}

export interface Diagnosis {
  category: FailureCategory;
  guidance: string;
  failedStep: number;
  stepDescription: string;
  message: string;
  details: Record<string, unknown>;
}

export interface SpecExecutionResult {
  specId: string;
  specVersion: number;
  mode: TestSpec["mode"];
  parameterIndex: number;
  outcome: Outcome;
  steps: StepResult[];
  error?: string;
  diagnosis?: Diagnosis;
  repairs: { element: string; from: string; to: string; revalidationConfidence: number }[];
  cleanup?: { strategy: string; deletedRows?: number; skipped?: string; error?: string };
  startedAt: string;
  durationMs: number;
}

export interface ExecuteOptions {
  spec: TestSpec;
  parameterIndex: number;
  params: Record<string, unknown>;
  page: Page;
  request: APIRequestContext;
  db?: pg.Pool;
  target: { id: string; baseUrl: string; apiBaseUrl: string; allowStateChange: boolean };
  allowedHosts: string[];
  runId: string;
  testTag: string;
  secrets: TemplateContext["secrets"];
  keepTestData: boolean;
  probeTimeoutMs?: number;
}

const STEP_TIMEOUT = 10000;

/** Executes one validated, approved spec (one parameter set) through trusted handlers only. */
export async function executeSpec(o: ExecuteOptions): Promise<SpecExecutionResult> {
  const started = Date.now();
  const steps: StepResult[] = [];
  const ctx: TemplateContext = { params: o.params, vars: {}, runId: o.testTag, unique: o.testTag, secrets: o.secrets };
  const responses: Record<string, CapturedResponse> = {};
  const healing = o.db
    ? new HealingResolver(o.page, o.db, { appId: o.target.id, runId: o.runId, specId: o.spec.id, probeTimeoutMs: o.probeTimeoutMs ?? 5000, maxAlternatives: 2 })
    : undefined;
  const resolver: ElementResolver = healing ?? new PlainResolver(o.page);
  const api = new ApiClient(o.request, o.target.apiBaseUrl, o.testTag);
  const navigate = async (p: string) => {
    const url = resolveTargetUrl(o.target.baseUrl, p, o.allowedHosts);
    await o.page.goto(url, { waitUntil: "domcontentloaded" });
  };
  const shop = new ShopApp(o.page, resolver, navigate);

  let failure: { index: number; error: StepError } | undefined;

  if (o.spec.policy.mutatesState && !o.target.allowStateChange) {
    failure = { index: 0, error: new StepError("policy_violation", `Target '${o.target.id}' does not permit state-changing tests`) };
  }

  for (const [index, step] of o.spec.steps.entries()) {
    const description = step.description ?? describeStep(step);
    if (failure) {
      steps.push({ index, type: step.type, description, status: "skipped", durationMs: 0 });
      continue;
    }
    const t0 = Date.now();
    const result: StepResult = { index, type: step.type, description, status: "passed", durationMs: 0 };
    const repairsBefore = healing?.repairs.length ?? 0;
    try {
      await runStep(step, result);
      if (healing && healing.repairs.length > repairsBefore) {
        const r = healing.repairs[healing.repairs.length - 1];
        result.repaired = { from: describeLocator(r.from), to: describeLocator(r.to) };
      }
    } catch (err) {
      const stepError = err instanceof StepError ? err : new StepError(classifyError(err).category, firstLine(classifyError(err).message), {});
      result.status = "failed";
      result.error = { category: stepError.category, message: stepError.message, details: redact(stepError.details) };
      failure = { index, error: stepError };
    }
    result.durationMs = Date.now() - t0;
    steps.push(result);
  }

  let cleanup: SpecExecutionResult["cleanup"];
  if (o.spec.cleanup.strategy === "run-tag") {
    if (o.keepTestData) cleanup = { strategy: "run-tag", skipped: "keepTestData option set; rows remain tagged with the test id" };
    else if (!o.db) cleanup = { strategy: "run-tag", skipped: "database unavailable" };
    else {
      try {
        cleanup = { strategy: "run-tag", deletedRows: await cleanupRunTag(o.db, o.testTag) };
      } catch (err) {
        cleanup = { strategy: "run-tag", error: (err as Error).message };
      }
    }
  }

  const repairs = (healing?.repairs ?? []).map((r) => ({ element: r.element, from: describeLocator(r.from), to: describeLocator(r.to), revalidationConfidence: r.revalidationConfidence }));
  let outcome: Outcome = "passed";
  let diagnosis: Diagnosis | undefined;
  if (failure) {
    const { category, message, details } = failure.error;
    const proposals = Array.isArray(details.proposals) ? details.proposals.length : 0;
    outcome = category === "infrastructure" ? "infrastructure_error" : category === "locator_failure" && proposals > 0 ? "needs_review" : "failed";
    diagnosis = {
      category,
      guidance: CATEGORY_GUIDANCE[category],
      failedStep: failure.index,
      stepDescription: steps[failure.index]?.description ?? "",
      message,
      details: redact(details)
    };
  } else if (repairs.length) {
    outcome = "passed_after_approved_repair";
  }

  return {
    specId: o.spec.id,
    specVersion: o.spec.version,
    mode: o.spec.mode,
    parameterIndex: o.parameterIndex,
    outcome,
    steps,
    error: failure?.error.message,
    diagnosis,
    repairs,
    cleanup,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started
  };

  async function runStep(step: Action, result: StepResult): Promise<void> {
    switch (step.type) {
      case "navigate": {
        const { text } = resolveText(step.path, ctx);
        try {
          await navigate(text);
        } catch (err) {
          const msg = (err as Error).message;
          if (msg.includes("allowlist")) throw new StepError("policy_violation", msg);
          throw new StepError("infrastructure", `Navigation failed: ${firstLine(msg)}`);
        }
        result.detail = `Opened ${o.page.url()}`;
        return;
      }
      case "click": {
        const { locator } = await resolver.resolve(step.target, "interact");
        await locator.click({ timeout: STEP_TIMEOUT });
        return;
      }
      case "fill": {
        const { text, usedSecret } = resolveText(step.value, ctx);
        const { locator } = await resolver.resolve(step.target, "interact");
        await locator.fill(text, { timeout: STEP_TIMEOUT });
        const sensitive = usedSecret || step.sensitive || isSensitiveRef(step.target.description, step.target.locator);
        result.detail = `Entered ${sensitive ? "[REDACTED]" : JSON.stringify(text)}`;
        return;
      }
      case "select": {
        const { text } = resolveText(step.value, ctx);
        const { locator } = await resolver.resolve(step.target, "interact");
        await locator.selectOption(text, { timeout: STEP_TIMEOUT });
        result.detail = `Selected ${JSON.stringify(text)}`;
        return;
      }
      case "check": {
        const { locator } = await resolver.resolve(step.target, "interact");
        await locator.setChecked(step.checked, { timeout: STEP_TIMEOUT });
        return;
      }
      case "waitFor": {
        const purpose = step.state === "hidden" || step.state === "detached" ? "absence" : "interact";
        const { locator } = await resolver.resolve(step.target, purpose);
        try {
          await locator.waitFor({ state: step.state, timeout: step.timeoutMs ?? STEP_TIMEOUT });
        } catch (err) {
          throw new StepError("synchronization", `Element did not become ${step.state}: ${firstLine((err as Error).message)}`);
        }
        return;
      }
      case "assertUi":
        return assertUi(step, result);
      case "assertUrl": {
        const { text } = resolveText(step.contains, ctx);
        try {
          await expect(o.page).toHaveURL(new RegExp(escapeRegExp(text)), { timeout: STEP_TIMEOUT });
        } catch {
          throw new StepError("application_defect", `URL '${o.page.url()}' does not contain '${text}'`, { actualUrl: o.page.url(), expected: text });
        }
        result.detail = `URL contains '${text}'`;
        return;
      }
      case "extract": {
        const { locator } = await resolver.resolve(step.target, "read");
        const raw = (await locator.innerText({ timeout: STEP_TIMEOUT })).trim();
        let value: string = raw;
        if (step.pattern) {
          const m = raw.match(new RegExp(step.pattern));
          if (!m) throw new StepError("application_defect", `Text '${raw.slice(0, 100)}' does not match /${step.pattern}/`);
          value = m[1] ?? m[0];
        }
        ctx.vars[step.as] = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
        result.detail = `${step.as} = ${JSON.stringify(ctx.vars[step.as])}`;
        return;
      }
      case "apiRequest": {
        const { text: p } = resolveText(step.path, ctx);
        resolveTargetUrl(o.target.apiBaseUrl, p, o.allowedHosts);
        const headers = step.headers ? (resolveDeep(step.headers, ctx).value as Record<string, string>) : undefined;
        const body = step.body === undefined ? undefined : resolveDeep(step.body, ctx).value;
        let captured: CapturedResponse;
        try {
          captured = await api.send(step.method, p, { body, headers });
        } catch (err) {
          throw new StepError("api_failure", `API request ${step.method} ${p} failed: ${firstLine((err as Error).message)}`);
        }
        responses[step.as] = captured;
        ctx.vars[step.as] = captured.body;
        result.detail = `${step.method} ${p} → HTTP ${captured.status} in ${captured.durationMs} ms`;
        result.evidence = captured.evidence;
        return;
      }
      case "apiAssert": {
        const captured = responses[step.response];
        if (!captured) throw new StepError("policy_violation", `No captured response named '${step.response}'`);
        const failures: string[] = [];
        if (step.status !== undefined && captured.status !== step.status) failures.push(`status: expected ${step.status}, got ${captured.status}`);
        if (step.schema) {
          const parsed = API_RESPONSE_SCHEMAS[step.schema].safeParse(captured.body);
          if (!parsed.success) failures.push(`schema '${step.schema}': ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
        }
        for (const a of step.body) {
          const expected = a.value === undefined ? undefined : resolveDeep(a.value, ctx).value;
          const r = compare(getPath(captured.body, a.path), a.op, expected);
          if (!r.pass) failures.push(`${a.path}: ${r.message}`);
        }
        result.evidence = captured.evidence;
        if (failures.length) {
          const category: FailureCategory =
            captured.status >= 500 ? "api_failure" : step.status && step.status < 300 && captured.status >= 400 && captured.status < 500 ? "invalid_test_data" : "application_defect";
          throw new StepError(category, `API assertion failed: ${failures.join(" | ")}`, { status: captured.status, response: captured.evidence.response });
        }
        result.detail = `HTTP ${captured.status}${step.schema ? `, schema '${step.schema}' valid` : ""}, ${step.body.length} field assertion(s) passed`;
        return;
      }
      case "dbVerify": {
        if (!o.db) throw new StepError("database_failure", "Database is not available to the execution engine");
        const params = resolveDeep(step.params, ctx).value as Record<string, unknown>;
        let rows: Record<string, unknown>[];
        try {
          rows = await runNamedQuery(o.db, step.query, params);
        } catch (err) {
          const msg = (err as Error).message;
          throw new StepError(msg.startsWith("Invalid parameters") ? "invalid_test_data" : "database_failure", firstLine(msg));
        }
        const failures: string[] = [];
        if (step.expectRowCount !== undefined && rows.length !== step.expectRowCount) failures.push(`row count: expected ${step.expectRowCount}, got ${rows.length}`);
        for (const f of step.fields) {
          if (!rows[0]) {
            failures.push(`${f.path}: no row returned`);
            continue;
          }
          const expected = f.value === undefined ? undefined : resolveDeep(f.value, ctx).value;
          const r = compare(getPath(rows[0], f.path), f.op, expected);
          if (!r.pass) failures.push(`${f.path}: ${r.message}`);
        }
        result.evidence = redact({ query: step.query, params, rows: rows.slice(0, 5) });
        if (failures.length) throw new StepError("application_defect", `Database verification failed: ${failures.join(" | ")}`, { query: step.query, rows: rows.slice(0, 5) });
        result.detail = `${step.query}: ${rows.length} row(s); ${step.fields.length} field assertion(s) passed`;
        return;
      }
      case "businessAction":
        return businessAction(step, result);
    }
  }

  async function assertUi(step: Extract<Action, { type: "assertUi" }>, result: StepResult) {
    const absence = step.assertion === "hidden" || step.assertion === "count";
    const { locator } = await resolver.resolve(step.target, absence ? "absence" : "read");
    const expected = typeof step.expected === "string" ? resolveText(step.expected, ctx).text : step.expected;
    try {
      switch (step.assertion) {
        case "visible":
          await expect(locator).toBeVisible({ timeout: STEP_TIMEOUT });
          break;
        case "hidden":
          await expect(locator).toBeHidden({ timeout: STEP_TIMEOUT });
          break;
        case "enabled":
          await expect(locator).toBeEnabled({ timeout: STEP_TIMEOUT });
          break;
        case "disabled":
          await expect(locator).toBeDisabled({ timeout: STEP_TIMEOUT });
          break;
        case "textEquals":
          await expect(locator).toHaveText(String(expected), { timeout: STEP_TIMEOUT });
          break;
        case "textContains":
          await expect(locator).toContainText(String(expected), { timeout: STEP_TIMEOUT });
          break;
        case "valueEquals":
          await expect(locator).toHaveValue(String(expected), { timeout: STEP_TIMEOUT });
          break;
        case "count":
          await expect(locator).toHaveCount(Number(expected), { timeout: STEP_TIMEOUT });
          break;
      }
    } catch (err) {
      const actual = await locator
        .first()
        .innerText({ timeout: 500 })
        .catch(() => undefined);
      throw new StepError(step.assertion === "visible" ? "synchronization" : "application_defect", `UI assertion '${step.assertion}' failed for ${describeLocator(step.target.locator)}`, {
        expected,
        actualText: actual?.slice(0, 300),
        playwright: firstLine((err as Error).message)
      });
    }
    result.detail = `${step.assertion}${expected !== undefined ? ` ${JSON.stringify(expected)}` : ""} ✓`;
  }

  async function businessAction(step: Extract<Action, { type: "businessAction" }>, result: StepResult) {
    const p = resolveDeep(step.params, ctx);
    const params = p.value as Record<string, unknown>;
    const str = (k: string) => {
      const v = params[k];
      if (typeof v !== "string" || !v) throw new StepError("invalid_test_data", `${step.name} requires string parameter '${k}'`);
      return v;
    };
    const num = (k: string) => {
      const v = Number(params[k]);
      if (!Number.isFinite(v)) throw new StepError("invalid_test_data", `${step.name} requires numeric parameter '${k}'`);
      return v;
    };
    try {
      switch (step.name) {
        case "shop.login":
          await shop.login(str("email"), str("password"));
          result.detail = `Signed in as ${str("email")}`;
          return;
        case "shop.search":
          ctx.vars.resultCount = await shop.search(String(params.term ?? ""));
          result.detail = `Searched '${String(params.term ?? "")}' → ${String(ctx.vars.resultCount)} result(s)`;
          return;
        case "shop.addToCart":
          await shop.addToCart(str("productName"), str("sku"), num("quantity"));
          result.detail = `Added ${num("quantity")} × ${str("productName")}`;
          return;
        case "shop.checkout": {
          const out = await shop.checkout(str("customerName"));
          ctx.vars.orderId = out.orderId;
          ctx.vars.orderTotal = out.orderTotal;
          result.detail = `Order #${out.orderId} placed, total ${out.orderTotal.toFixed(2)}`;
          return;
        }
      }
    } catch (err) {
      if (err instanceof StepError) throw err;
      const c = classifyError(err);
      throw new StepError(c.category, `${step.name} failed: ${firstLine(c.message)}`);
    }
  }
}

export function describeStep(step: Action): string {
  switch (step.type) {
    case "navigate":
      return `Navigate to ${step.path}`;
    case "click":
      return `Click ${step.target.description ?? describeLocator(step.target.locator)}`;
    case "fill":
      return `Fill ${step.target.description ?? describeLocator(step.target.locator)}`;
    case "select":
      return `Select '${step.value}' in ${step.target.description ?? describeLocator(step.target.locator)}`;
    case "check":
      return `${step.checked ? "Check" : "Uncheck"} ${step.target.description ?? describeLocator(step.target.locator)}`;
    case "waitFor":
      return `Wait for ${step.target.description ?? describeLocator(step.target.locator)} to be ${step.state}`;
    case "assertUi":
      return `Assert ${step.target.description ?? describeLocator(step.target.locator)} ${step.assertion}${step.expected !== undefined ? ` ${JSON.stringify(step.expected)}` : ""}`;
    case "assertUrl":
      return `Assert URL contains '${step.contains}'`;
    case "extract":
      return `Read ${step.target.description ?? describeLocator(step.target.locator)} into ${step.as}`;
    case "apiRequest":
      return `${step.method} ${step.path}`;
    case "apiAssert":
      return `Assert response '${step.response}'${step.status ? ` status ${step.status}` : ""}${step.schema ? ` matches ${step.schema}` : ""}`;
    case "dbVerify":
      return `Verify database ${step.query}${step.expectRowCount !== undefined ? ` (${step.expectRowCount} row(s))` : ""}`;
    case "businessAction":
      return `Business action ${step.name}`;
  }
}

function isSensitiveRef(description: string | undefined, locator: object) {
  const l = locator as { value?: string; name?: string };
  return SENSITIVE_KEY.test(description ?? "") || SENSITIVE_KEY.test(l.value ?? "") || SENSITIVE_KEY.test(l.name ?? "");
}

function firstLine(s: string): string {
  // Strip ANSI colour codes Playwright adds to messages.
  const clean = s.replace(/\u001b\[[0-9;]*m/g, "");
  return clean.split("\n").find((l) => l.trim())?.trim().slice(0, 400) ?? clean.slice(0, 400);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
