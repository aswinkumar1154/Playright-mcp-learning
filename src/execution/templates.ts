import { getPath } from "./assertions.js";

/** Only these environment values may be referenced as {{secret.NAME}}. They are never written to reports. */
export const SECRET_ALLOWLIST = ["DEMO_USER_PASSWORD"] as const;

export interface TemplateContext {
  params: Record<string, unknown>;
  vars: Record<string, unknown>;
  runId: string;
  unique: string;
  secrets: Partial<Record<(typeof SECRET_ALLOWLIST)[number], string>>;
}

const TOKEN = /\{\{\s*([^}]+?)\s*\}\}/g;

function lookup(token: string, ctx: TemplateContext): { value: unknown; secret: boolean } {
  const [kind, ...rest] = token.split(".");
  const name = rest.join(".");
  switch (kind) {
    case "param":
      if (!(name in ctx.params)) throw new Error(`Missing parameter '${name}'`);
      return { value: ctx.params[name], secret: false };
    case "var": {
      const v = getPath(ctx.vars, name);
      if (v === undefined) throw new Error(`Variable '${name}' is not defined`);
      return { value: v, secret: false };
    }
    case "run":
      if (name === "id") return { value: ctx.runId, secret: false };
      if (name === "unique") return { value: ctx.unique, secret: false };
      break;
    case "secret":
      if ((SECRET_ALLOWLIST as readonly string[]).includes(name)) {
        const v = ctx.secrets[name as (typeof SECRET_ALLOWLIST)[number]];
        if (!v) throw new Error(`Secret '${name}' is not configured`);
        return { value: v, secret: true };
      }
      throw new Error(`Secret '${name}' is not on the allowlist`);
  }
  throw new Error(`Unsupported template token '${token}'`);
}

/** Resolves templates in a string. A string consisting of exactly one token keeps the value's type. */
export function resolveString(input: string, ctx: TemplateContext): { value: unknown; usedSecret: boolean } {
  let usedSecret = false;
  const single = input.match(/^\{\{\s*([^}]+?)\s*\}\}$/);
  if (single) {
    const r = lookup(single[1], ctx);
    return { value: r.value, usedSecret: r.secret };
  }
  const value = input.replace(TOKEN, (_m, token: string) => {
    const r = lookup(token, ctx);
    usedSecret ||= r.secret;
    return String(r.value);
  });
  return { value, usedSecret };
}

export function resolveDeep(input: unknown, ctx: TemplateContext): { value: unknown; usedSecret: boolean } {
  let usedSecret = false;
  const walk = (v: unknown, depth: number): unknown => {
    if (depth > 10) throw new Error("Template structure too deep");
    if (typeof v === "string") {
      const r = resolveString(v, ctx);
      usedSecret ||= r.usedSecret;
      return r.value;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, depth + 1)]));
    return v;
  };
  return { value: walk(input, 0), usedSecret };
}

export function resolveText(input: string, ctx: TemplateContext): { text: string; usedSecret: boolean } {
  const r = resolveString(input, ctx);
  return { text: String(r.value), usedSecret: r.usedSecret };
}
