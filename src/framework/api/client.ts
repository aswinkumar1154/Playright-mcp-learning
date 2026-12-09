import type { APIRequestContext } from "@playwright/test";
import { z } from "zod";
import { redact } from "../../specification/safety.js";
import type { API_SCHEMAS } from "../../specification/schema.js";

const product = z.object({ id: z.number().int(), name: z.string(), price: z.number(), sku: z.string(), stock: z.number().int() }).passthrough();

export const API_RESPONSE_SCHEMAS: Record<(typeof API_SCHEMAS)[number], z.ZodType> = {
  product,
  productList: z.array(product),
  order: z
    .object({
      id: z.number().int().positive(),
      customerName: z.string(),
      productId: z.number().int(),
      quantity: z.number().int().positive(),
      total: z.number(),
      createdAt: z.string()
    })
    .passthrough(),
  error: z.object({ error: z.string().min(1) }).passthrough(),
  health: z.object({ status: z.string(), database: z.string() })
};

export interface CapturedResponse {
  method: string;
  path: string;
  status: number;
  ok: boolean;
  body: unknown;
  durationMs: number;
  /** Redacted copy suitable for reports. */
  evidence: { request: unknown; response: unknown };
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Thin API client that tags requests with the test-run id and redacts evidence. */
export class ApiClient {
  constructor(
    private readonly request: APIRequestContext,
    private readonly baseUrl: string,
    private readonly runTag?: string
  ) {}

  async send(method: HttpMethod, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<CapturedResponse> {
    const url = new URL(path, this.baseUrl).toString();
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (this.runTag) headers["X-Test-Run-Id"] = this.runTag;
    const started = Date.now();
    const res = await this.request.fetch(url, { method, headers, data: opts.body, failOnStatusCode: false, timeout: 15000 });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON bodies are kept as text */
    }
    return {
      method,
      path,
      status: res.status(),
      ok: res.ok(),
      body,
      durationMs: Date.now() - started,
      evidence: { request: redact({ method, path, headers, body: opts.body }), response: redact({ status: res.status(), body: truncate(body) }) }
    };
  }
}

function truncate(body: unknown): unknown {
  const s = JSON.stringify(body);
  return s && s.length > 4000 ? `${s.slice(0, 4000)}…[truncated]` : body;
}
