import type { Action, ElementRef, TestSpec } from "./schema.js";

/**
 * Renders a validated spec as a readable, runnable Playwright TypeScript draft using the shared
 * fixtures. Output is produced from fixed templates only — no model text is emitted as code
 * except as JSON-escaped string literals.
 */
export function generateTypeScript(spec: TestSpec): string {
  const lines: string[] = [];
  const usesDb = spec.steps.some((s) => s.type === "dbVerify");
  const usesCompare = spec.steps.some((s) => (s.type === "apiAssert" && s.body.length) || (s.type === "dbVerify" && s.fields.length));
  const usesSchema = spec.steps.some((s) => s.type === "apiAssert" && s.schema);
  const usesSecret = JSON.stringify(spec.steps).includes("{{secret.");
  const cleanup = spec.cleanup.strategy === "run-tag";

  lines.push(`// GENERATED DRAFT from spec '${safeComment(spec.id)}' v${spec.version} (mode: ${spec.mode}, approval: ${spec.approval.state}).`);
  lines.push(`// The Studio executes the canonical JSON spec through the shared engine. This file is a reviewable export`);
  lines.push(`// that uses the same fixtures, page objects, API client and database helpers.`);
  lines.push(`import { test, expect${usesSecret ? ", secret" : ""} } from "../../src/framework/fixtures/index.js";`);
  if (usesDb || cleanup) lines.push(`import { ${[usesDb ? "runNamedQuery" : "", cleanup ? "cleanupRunTag" : ""].filter(Boolean).join(", ")} } from "../../src/framework/db/queries.js";`);
  if (usesCompare) lines.push(`import { compare, getPath } from "../../src/execution/assertions.js";`);
  if (usesSchema) lines.push(`import { API_RESPONSE_SCHEMAS } from "../../src/framework/api/client.js";`);
  lines.push("");
  const params = spec.parameters?.length ? spec.parameters : [{}];
  lines.push(`const parameterSets: Record<string, string | number | boolean>[] = ${JSON.stringify(params)};`);
  if (spec.dataProvider) lines.push(`// NOTE: the engine loads rows from tests/data/${spec.dataProvider.file}; this export inlines declared parameters only.`);
  lines.push("");
  if (cleanup) {
    lines.push(`test.afterEach(async ({ db, testTag }) => {`);
    lines.push(`  await cleanupRunTag(db, testTag);`);
    lines.push(`});`);
    lines.push("");
  }
  lines.push(`for (const [index, param] of parameterSets.entries()) {`);
  lines.push(`  test(${JSON.stringify(spec.name)} + (parameterSets.length > 1 ? \` #\${index + 1}\` : ""), { tag: ${JSON.stringify(spec.tags.map((t) => `@${t}`))} }, async ({ page, shop, api, db, target, testTag }) => {`);
  lines.push(`    void param; void shop; void api; void db; void target;`);
  lines.push(`    const vars: Record<string, any> = {};`);
  lines.push(`    const responses: Record<string, Awaited<ReturnType<typeof api.send>>> = {};`);
  if (cleanup) {
    lines.push(`    await page.context().route("**/api/orders", (route) => route.continue({ headers: { ...route.request().headers(), "x-test-run-id": testTag } }));`);
  }
  for (const [i, step] of spec.steps.entries()) {
    lines.push(`    // ${i + 1}. ${safeComment(step.description ?? step.type)}`);
    for (const l of renderStep(step)) lines.push(`    ${l}`);
  }
  lines.push(`  });`);
  lines.push(`}`);
  lines.push("");
  return lines.join("\n");
}

function safeComment(s: string): string {
  return s.replace(/[\r\n]+/g, " ").replace(/\*\//g, "* /").slice(0, 200);
}

const TOKEN = /\{\{\s*([^}]+?)\s*\}\}/g;

function tokenExpr(token: string): string {
  const [kind, ...rest] = token.split(".");
  const name = rest.join(".");
  const safePath = (p: string) => p.split(".").map((part) => (/^\d+$/.test(part) ? `[${part}]` : `[${JSON.stringify(part)}]`)).join("");
  switch (kind) {
    case "param":
      return `param${safePath(name)}`;
    case "var":
      return `vars${safePath(name)}`;
    case "run":
      return "testTag";
    case "secret":
      return `secret(${JSON.stringify(name)})`;
    default:
      throw new Error(`Unsupported token ${token}`);
  }
}

/** Converts a (possibly templated) value into a TypeScript expression. */
export function expr(value: unknown): string {
  if (typeof value === "string") {
    const single = value.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
    if (single) return tokenExpr(single[1]);
    if (!TOKEN.test(value)) return JSON.stringify(value);
    TOKEN.lastIndex = 0;
    let out = "`";
    let last = 0;
    for (const m of value.matchAll(TOKEN)) {
      out += escapeTemplate(value.slice(last, m.index)) + "${" + tokenExpr(m[1]) + "}";
      last = (m.index ?? 0) + m[0].length;
    }
    return out + escapeTemplate(value.slice(last)) + "`";
  }
  if (Array.isArray(value)) return `[${value.map(expr).join(", ")}]`;
  if (value && typeof value === "object") return `{ ${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${expr(v)}`).join(", ")} }`;
  return JSON.stringify(value ?? null);
}

function escapeTemplate(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

export function locatorCode(ref: ElementRef): string {
  const d = ref.locator;
  switch (d.strategy) {
    case "role":
      return `page.getByRole(${JSON.stringify(d.role)}${d.name ? `, { name: ${JSON.stringify(d.name)}, exact: ${d.exact ?? true} }` : ""})`;
    case "label":
      return `page.getByLabel(${JSON.stringify(d.value)}, { exact: ${d.exact ?? true} })`;
    case "testId":
      return `page.getByTestId(${JSON.stringify(d.value)})`;
    case "text":
      return `page.getByText(${JSON.stringify(d.value)}${d.exact ? ", { exact: true }" : ""})`;
    case "placeholder":
      return `page.getByPlaceholder(${JSON.stringify(d.value)}, { exact: true })`;
    case "css":
      return `page.locator(${JSON.stringify(d.value)})`;
  }
}

function fieldChecks(subject: string, assertions: { path: string; op: string; value?: unknown }[]): string[] {
  return assertions.map(
    (a) => `expect(compare(getPath(${subject}, ${JSON.stringify(a.path)}), ${JSON.stringify(a.op)}, ${expr(a.value)}).pass, ${JSON.stringify(`${a.path} ${a.op}`)}).toBe(true);`
  );
}

function renderStep(step: Action): string[] {
  switch (step.type) {
    case "navigate":
      return [`await page.goto(new URL(${expr(step.path)}, target.baseUrl).toString());`];
    case "click":
      return [`await ${locatorCode(step.target)}.click();`];
    case "fill":
      return [`await ${locatorCode(step.target)}.fill(String(${expr(step.value)}));`];
    case "select":
      return [`await ${locatorCode(step.target)}.selectOption(String(${expr(step.value)}));`];
    case "check":
      return [`await ${locatorCode(step.target)}.setChecked(${step.checked});`];
    case "waitFor":
      return [`await ${locatorCode(step.target)}.waitFor({ state: ${JSON.stringify(step.state)} });`];
    case "assertUi": {
      const l = locatorCode(step.target);
      const e = step.expected === undefined ? "" : typeof step.expected === "number" ? String(step.expected) : `String(${expr(step.expected)})`;
      const map: Record<string, string> = {
        visible: `await expect(${l}).toBeVisible();`,
        hidden: `await expect(${l}).toBeHidden();`,
        enabled: `await expect(${l}).toBeEnabled();`,
        disabled: `await expect(${l}).toBeDisabled();`,
        textEquals: `await expect(${l}).toHaveText(${e});`,
        textContains: `await expect(${l}).toContainText(${e});`,
        valueEquals: `await expect(${l}).toHaveValue(${e});`,
        count: `await expect(${l}).toHaveCount(Number(${e}));`
      };
      return [map[step.assertion]];
    }
    case "assertUrl":
      return [`expect(page.url()).toContain(String(${expr(step.contains)}));`];
    case "extract": {
      const out = [`vars[${JSON.stringify(step.as)}] = (await ${locatorCode(step.target)}.innerText()).trim();`];
      if (step.pattern) {
        out.push(`{ const m = String(vars[${JSON.stringify(step.as)}]).match(new RegExp(${JSON.stringify(step.pattern)})); expect(m).not.toBeNull(); vars[${JSON.stringify(step.as)}] = m![1] ?? m![0]; }`);
      }
      return out;
    }
    case "apiRequest":
      return [
        `responses[${JSON.stringify(step.as)}] = await api.send(${JSON.stringify(step.method)}, String(${expr(step.path)})${step.body !== undefined || step.headers ? `, { ${step.body !== undefined ? `body: ${expr(step.body)}` : ""}${step.body !== undefined && step.headers ? ", " : ""}${step.headers ? `headers: ${expr(step.headers)}` : ""} }` : ""});`,
        `vars[${JSON.stringify(step.as)}] = responses[${JSON.stringify(step.as)}].body;`
      ];
    case "apiAssert": {
      const r = `responses[${JSON.stringify(step.response)}]`;
      const out: string[] = [];
      if (step.status !== undefined) out.push(`expect(${r}.status).toBe(${step.status});`);
      if (step.schema) out.push(`expect(API_RESPONSE_SCHEMAS[${JSON.stringify(step.schema)}].safeParse(${r}.body).success, "schema ${step.schema}").toBe(true);`);
      return [...out, ...fieldChecks(`${r}.body`, step.body)];
    }
    case "dbVerify": {
      const out = [`{`, `  const rows = await runNamedQuery(db, ${JSON.stringify(step.query)}, ${expr(step.params)});`];
      if (step.expectRowCount !== undefined) out.push(`  expect(rows).toHaveLength(${step.expectRowCount});`);
      for (const l of fieldChecks("rows[0]", step.fields)) out.push(`  ${l}`);
      out.push(`}`);
      return out;
    }
    case "businessAction": {
      const p = step.params as Record<string, unknown>;
      switch (step.name) {
        case "shop.login":
          return [`await shop.login(String(${expr(p.email)}), String(${expr(p.password)}));`];
        case "shop.search":
          return [`vars.resultCount = await shop.search(String(${expr(p.term ?? "")}));`];
        case "shop.addToCart":
          return [`await shop.addToCart(String(${expr(p.productName)}), String(${expr(p.sku)}), Number(${expr(p.quantity)}));`];
        case "shop.checkout":
          return [`Object.assign(vars, await shop.checkout(String(${expr(p.customerName)})));`];
      }
    }
  }
}
