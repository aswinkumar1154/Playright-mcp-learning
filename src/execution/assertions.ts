import type { COMPARISON_OPS } from "../specification/schema.js";

type Op = (typeof COMPARISON_OPS)[number];

export function getPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(part)) cur = cur[Number(part)];
    else if (typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, part)) cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return cur;
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return undefined;
}

export interface ComparisonResult {
  pass: boolean;
  message: string;
}

/** Evaluates one field assertion. The framework decides pass/fail; generated text never does. */
export function compare(actual: unknown, op: Op, expected: unknown): ComparisonResult {
  const fmt = (v: unknown) => JSON.stringify(v);
  switch (op) {
    case "exists":
      return { pass: actual !== undefined && actual !== null, message: `expected value to exist, got ${fmt(actual)}` };
    case "notExists":
      return { pass: actual === undefined || actual === null, message: `expected no value, got ${fmt(actual)}` };
    case "equals": {
      const an = asNumber(actual);
      const en = asNumber(expected);
      const pass = typeof expected === "number" && an !== undefined ? an === en : actual === expected || String(actual) === String(expected);
      return { pass, message: `expected ${fmt(expected)}, got ${fmt(actual)}` };
    }
    case "notEquals":
      return { pass: String(actual) !== String(expected), message: `expected not ${fmt(expected)}, got ${fmt(actual)}` };
    case "contains":
      return { pass: typeof actual === "string" ? actual.includes(String(expected)) : Array.isArray(actual) ? actual.includes(expected) : false, message: `expected ${fmt(actual)} to contain ${fmt(expected)}` };
    case "approx": {
      const a = asNumber(actual);
      const e = asNumber(expected);
      return { pass: a !== undefined && e !== undefined && Math.abs(a - e) < 0.005, message: `expected ≈${fmt(expected)} (±0.005), got ${fmt(actual)}` };
    }
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const a = asNumber(actual);
      const e = asNumber(expected);
      if (a === undefined || e === undefined) return { pass: false, message: `expected numeric comparison, got ${fmt(actual)} vs ${fmt(expected)}` };
      const pass = op === "gt" ? a > e : op === "gte" ? a >= e : op === "lt" ? a < e : a <= e;
      return { pass, message: `expected ${fmt(actual)} ${op} ${fmt(expected)}` };
    }
  }
}
