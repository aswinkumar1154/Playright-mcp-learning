import path from "node:path";

/** Returns true only for http(s) URLs whose host is in the allowlist. */
export function isAllowedUrl(raw: string, allowedHosts: string[]): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return allowedHosts.includes(url.hostname.toLowerCase());
}

/**
 * Resolves a spec path (relative like "/shop/cart" or "cart") or absolute URL against a base,
 * enforcing that the result stays on an allowlisted host.
 */
export function resolveTargetUrl(base: string, target: string, allowedHosts: string[]): string {
  const resolved = new URL(target, base).toString();
  if (!isAllowedUrl(resolved, allowedHosts)) {
    throw new Error(`URL is not on the target allowlist: ${safeUrlForLog(resolved)}`);
  }
  return resolved;
}

export function safeUrlForLog(raw: string): string {
  try {
    const u = new URL(raw);
    u.username = "";
    u.password = "";
    for (const key of [...u.searchParams.keys()]) {
      if (SENSITIVE_KEY.test(key)) u.searchParams.set(key, REDACTED);
    }
    return u.toString();
  } catch {
    return "[invalid-url]";
  }
}

/** Resolves `relative` inside `root`, rejecting traversal, absolute paths, and odd characters. */
export function safeJoin(root: string, relative: string): string {
  if (typeof relative !== "string" || relative.length === 0 || relative.length > 300) {
    throw new Error("Invalid path");
  }
  if (path.isAbsolute(relative) || /^[a-zA-Z]:/.test(relative) || relative.includes("\0")) {
    throw new Error("Absolute paths are not allowed");
  }
  if (!/^[\w\-./ ]+$/.test(relative)) throw new Error("Path contains unsupported characters");
  const rootResolved = path.resolve(root);
  const resolved = path.resolve(rootResolved, relative);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    throw new Error("Path escapes the permitted directory");
  }
  return resolved;
}

export const REDACTED = "[REDACTED]";
export const SENSITIVE_KEY = /pass(word)?|secret|token|api[-_]?key|authorization|cookie|session|credential|bearer/i;

/** Deep-redacts values whose keys look sensitive; also masks bearer tokens inside strings. */
export function redact<T>(value: T, depth = 0): T {
  if (depth > 12) return value;
  if (typeof value === "string") {
    return value
      .replace(/(bearer\s+)[a-z0-9._\-+/=]{8,}/gi, `$1${REDACTED}`)
      .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+@/gi, `$1${REDACTED}@`) as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? REDACTED : redact(v, depth + 1);
    }
    return out as T;
  }
  return value;
}

/** Identifier-safe slug used for spec IDs and file names. */
export function slugify(input: string, max = 60): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
  return slug || "item";
}
