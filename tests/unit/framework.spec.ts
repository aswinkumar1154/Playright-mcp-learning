import { expect, test } from "@playwright/test";
import path from "node:path";
import { compare, getPath } from "../../src/execution/assertions.js";
import { assertTransition, canTransition, deriveRunStatus, isTerminal } from "../../src/execution/runModel.js";
import { resolveDeep, resolveString, type TemplateContext } from "../../src/execution/templates.js";
import { classifyError, StepError } from "../../src/execution/errors.js";
import { parseCsv } from "../../src/framework/data/providers.js";
import { isAllowedUrl, redact, resolveTargetUrl, safeJoin, slugify } from "../../src/specification/safety.js";

const hosts = ["localhost", "127.0.0.1"];

test.describe("safety", () => {
  test("URL allowlist", () => {
    expect(isAllowedUrl("http://127.0.0.1:5173/shop/", hosts)).toBe(true);
    expect(isAllowedUrl("https://example.com/", hosts)).toBe(false);
    expect(isAllowedUrl("javascript:alert(1)", hosts)).toBe(false);
    expect(isAllowedUrl("file:///etc/passwd", hosts)).toBe(false);
    expect(isAllowedUrl("http://user:pw@localhost/", hosts)).toBe(false);
    expect(isAllowedUrl("http://localhost.evil.com/", hosts)).toBe(false);
  });

  test("relative targets resolve against the base and cannot escape the allowlist", () => {
    expect(resolveTargetUrl("http://127.0.0.1:5173/shop/", "#/cart", hosts)).toBe("http://127.0.0.1:5173/shop/#/cart");
    expect(() => resolveTargetUrl("http://127.0.0.1:5173/shop/", "//evil.example/x", hosts)).toThrow(/allowlist/);
    expect(() => resolveTargetUrl("http://127.0.0.1:5173/shop/", "https://evil.example/", hosts)).toThrow(/allowlist/);
  });

  test("safeJoin blocks traversal and absolute paths", () => {
    const root = path.resolve("artifacts");
    expect(safeJoin(root, "runs/run-1/summary.json")).toBe(path.join(root, "runs", "run-1", "summary.json"));
    expect(() => safeJoin(root, "../package.json")).toThrow();
    expect(() => safeJoin(root, "runs/../../x")).toThrow();
    expect(() => safeJoin(root, "C:/Windows/system.ini")).toThrow();
    expect(() => safeJoin(root, "/etc/passwd")).toThrow();
    expect(() => safeJoin(root, "a\0b")).toThrow();
  });

  test("redaction of secrets in nested structures and strings", () => {
    const out = redact({
      headers: { Authorization: "Bearer abcdefghijklmnop", "X-Test-Run-Id": "run-1" },
      body: { password: "hunter2", note: "token is Bearer 1234567890abcdef", db: "postgres://u:secretpw@host/db" }
    });
    expect(out.headers.Authorization).toBe("[REDACTED]");
    expect(out.headers["X-Test-Run-Id"]).toBe("run-1");
    expect(out.body.password).toBe("[REDACTED]");
    expect(out.body.note).not.toContain("1234567890abcdef");
    expect(out.body.db).not.toContain("secretpw");
  });

  test("slugify", () => {
    expect(slugify("Order placed in UI is persisted!")).toBe("order-placed-in-ui-is-persisted");
    expect(slugify("../../etc")).toBe("etc");
    expect(slugify("")).toBe("item");
  });
});

test.describe("execution state", () => {
  test("legal and illegal run transitions", () => {
    expect(canTransition("queued", "running")).toBe(true);
    expect(canTransition("running", "completed")).toBe(true);
    expect(canTransition("completed", "running")).toBe(false);
    expect(canTransition("queued", "completed")).toBe(false);
    expect(() => assertTransition("failed", "completed")).toThrow();
    expect(isTerminal("cancelled")).toBe(true);
  });

  test("run status reflects outcomes truthfully", () => {
    expect(deriveRunStatus(["passed", "passed"], 0, 2)).toBe("completed");
    expect(deriveRunStatus(["passed", "failed"], 1, 2)).toBe("failed");
    expect(deriveRunStatus(["passed_after_approved_repair"], 0, 1)).toBe("completed");
    expect(deriveRunStatus(["needs_review"], 1, 1)).toBe("failed");
    expect(deriveRunStatus(["not_run"], 1, 0)).toBe("infrastructure_error");
    expect(deriveRunStatus(["passed", "infrastructure_error"], 1, 2)).toBe("infrastructure_error");
    expect(deriveRunStatus(["passed"], 1, 1)).toBe("failed");
  });

  test("error classification", () => {
    expect(classifyError(new StepError("locator_failure", "x")).category).toBe("locator_failure");
    expect(classifyError(new Error("strict mode violation: getByRole('button') resolved to 2 elements")).category).toBe("ambiguous_locator");
    expect(classifyError(new Error("page.goto: net::ERR_CONNECTION_REFUSED")).category).toBe("infrastructure");
    expect(classifyError(new Error("Timeout 5000ms exceeded")).category).toBe("synchronization");
  });
});

test.describe("templates and assertions", () => {
  const ctx: TemplateContext = { params: { quantity: 3 }, vars: { created: { id: 42 } }, runId: "run-x", unique: "u-1", secrets: { DEMO_USER_PASSWORD: "pw-123456" } };

  test("single tokens keep their type; mixed strings interpolate", () => {
    expect(resolveString("{{param.quantity}}", ctx).value).toBe(3);
    expect(resolveString("/api/orders/{{var.created.id}}", ctx).value).toBe("/api/orders/42");
    expect(resolveString("Name {{run.unique}}", ctx).value).toBe("Name u-1");
    expect(resolveDeep({ q: "{{param.quantity}}", n: ["{{run.id}}"] }, ctx).value).toEqual({ q: 3, n: ["run-x"] });
  });

  test("secrets resolve only from the allowlist and are flagged", () => {
    expect(resolveString("{{secret.DEMO_USER_PASSWORD}}", ctx)).toEqual({ value: "pw-123456", usedSecret: true });
    expect(() => resolveString("{{secret.DATABASE_URL}}", ctx)).toThrow(/allowlist/);
    expect(() => resolveString("{{var.missing}}", ctx)).toThrow(/not defined/);
  });

  test("comparison operators", () => {
    expect(compare(2598, "approx", 2598.001).pass).toBe(true);
    expect(compare(299.9, "equals", 299.9).pass).toBe(true);
    expect(compare("299.90", "equals", 299.9).pass).toBe(true);
    expect(compare("Only 3 unit(s) available", "contains", "Only 3").pass).toBe(true);
    expect(compare(undefined, "exists", undefined).pass).toBe(false);
    expect(compare(5, "gt", 3).pass).toBe(true);
    expect(compare("abc", "gt", 3).pass).toBe(false);
    expect(getPath({ details: [{ field: "customerName" }] }, "details.0.field")).toBe("customerName");
    expect(getPath({ a: 1 }, "constructor")).toBeUndefined();
  });
});

test.describe("data providers", () => {
  test("CSV parsing with quotes and type coercion", () => {
    const rows = parseCsv('quantity,label,flag\r\n0,"zero, invalid",true\n11,"say ""hi""",false\n');
    expect(rows).toEqual([
      { quantity: 0, label: "zero, invalid", flag: true },
      { quantity: 11, label: 'say "hi"', flag: false }
    ]);
  });

  test("CSV headers must be identifiers", () => {
    expect(() => parseCsv("bad header,x\n1,2\n")).toThrow();
  });
});
