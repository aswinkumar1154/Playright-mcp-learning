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

// QA Playground-specific API response schemas
export const QA_API_RESPONSE_SCHEMAS = {
  product: z.object({ id: z.number().int(), sku: z.string(), name: z.string(), category: z.string(), price: z.union([z.number(), z.string()]), stock: z.number().int(), description: z.string().optional(), image_emoji: z.string().optional() }).passthrough(),
  productList: z.array(z.object({ id: z.number().int(), sku: z.string(), name: z.string(), category: z.string(), price: z.union([z.number(), z.string()]), stock: z.number().int() })),
  order: z.object({ id: z.number().int(), user_id: z.number().int(), subtotal: z.number(), shipping_fee: z.number(), total: z.number(), status: z.string(), created_at: z.string() }).passthrough(),
  orderList: z.array(z.object({ id: z.number().int(), user_id: z.number().int(), subtotal: z.number(), shipping_fee: z.number(), total: z.number(), status: z.string(), created_at: z.string() })),
  user: z.object({ id: z.number().int(), name: z.string(), email: z.string(), role: z.string(), api_token: z.string().optional(), created_at: z.string() }).passthrough(),
  userList: z.array(z.object({ id: z.number().int(), name: z.string(), email: z.string(), role: z.string(), created_at: z.string() })),
  authResponse: z.object({ message: z.string().optional(), token: z.string().optional(), user: z.object({ id: z.number().int(), name: z.string(), email: z.string(), role: z.string(), api_token: z.string() }).optional() }).passthrough(),
  error: z.object({ error: z.string().min(1) }).passthrough()
} as const;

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

/** Authentication configuration for API clients. */
export interface AuthConfig {
  /** Bearer token for API authentication */
  bearerToken?: string;
  /** Session cookie for UI authentication */
  sessionCookie?: string;
}

/** Extended API client with Bearer token and session cookie support. */
export class ApiClient {
  private readonly auth: AuthConfig;

  constructor(
    private readonly request: APIRequestContext,
    private readonly baseUrl: string,
    private readonly runTag?: string,
    auth?: AuthConfig
  ) {
    this.auth = auth ?? {};
  }

  /** Create a new client with Bearer token authentication. */
  withBearerToken(token: string): ApiClient {
    return new ApiClient(this.request, this.baseUrl, this.runTag, { ...this.auth, bearerToken: token });
  }

  /** Create a new client with session cookie authentication. */
  withSessionCookie(cookie: string): ApiClient {
    return new ApiClient(this.request, this.baseUrl, this.runTag, { ...this.auth, sessionCookie: cookie });
  }

  async send(method: HttpMethod, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<CapturedResponse> {
    const url = new URL(path, this.baseUrl).toString();
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };

    // Add authentication headers
    if (this.auth.bearerToken) {
      headers["Authorization"] = `Bearer ${this.auth.bearerToken}`;
    }
    if (this.auth.sessionCookie) {
      headers["Cookie"] = this.auth.sessionCookie;
    }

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

/**
 * QA Playground-specific API client with convenience methods.
 */
export class QAPlaygroundApiClient extends ApiClient {
  constructor(request: APIRequestContext, baseUrl: string, runTag?: string) {
    super(request, baseUrl, runTag);
  }

  /** Login and return the API token. */
  async login(email: string, password: string): Promise<{ token: string; user: { id: number; name: string; email: string; role: string; api_token: string } }> {
    const res = await this.send("POST", "/auth/login", { body: { email, password } });
    if (res.status !== 200) throw new Error(`Login failed: ${res.status} ${JSON.stringify(res.body)}`);
    const body = res.body as { token?: string; user?: { id: number; name: string; email: string; role: string; api_token: string } };
    const token = body.token ?? body.user?.api_token;
    if (!token) throw new Error("Login succeeded but no token returned");
    return { token, user: body.user! };
  }

  /** Register a new user. */
  async register(name: string, email: string, password: string, confirmPassword: string): Promise<{ token: string; user: { id: number; name: string; email: string; role: string; api_token: string } }> {
    const res = await this.send("POST", "/auth/register", { body: { name, email, password, confirmPassword } });
    if (res.status !== 200 && res.status !== 201) throw new Error(`Registration failed: ${res.status} ${JSON.stringify(res.body)}`);
    const body = res.body as { token?: string; user?: { id: number; name: string; email: string; role: string; api_token: string } };
    const token = body.token ?? body.user?.api_token;
    if (!token) throw new Error("Registration succeeded but no token returned");
    return { token, user: body.user! };
  }

  /** Get current user profile. */
  async getMe(): Promise<{ id: number; name: string; email: string; role: string; api_token: string }> {
    const res = await this.send("GET", "/auth/me");
    if (res.status !== 200) throw new Error(`Get me failed: ${res.status}`);
    return res.body as { id: number; name: string; email: string; role: string; api_token: string };
  }

  /** List products with optional filters. */
  async listProducts(params?: { category?: string; search?: string; sort?: string }): Promise<{ id: number; sku: string; name: string; category: string; price: number | string; stock: number }[]> {
    const searchParams = new URLSearchParams();
    if (params?.category) searchParams.set("category", params.category);
    if (params?.search) searchParams.set("search", params.search);
    if (params?.sort) searchParams.set("sort", params.sort);
    const path = `/products${searchParams.toString() ? `?${searchParams.toString()}` : ""}`;
    const res = await this.send("GET", path);
    if (res.status !== 200) throw new Error(`List products failed: ${res.status}`);
    return res.body as { id: number; sku: string; name: string; category: string; price: number | string; stock: number }[];
  }

  /** Get product by ID. */
  async getProduct(id: number): Promise<{ id: number; sku: string; name: string; category: string; price: number | string; stock: number; description?: string; image_emoji?: string }> {
    const res = await this.send("GET", `/products/${id}`);
    if (res.status !== 200) throw new Error(`Get product failed: ${res.status}`);
    return res.body as { id: number; sku: string; name: string; category: string; price: number | string; stock: number; description?: string; image_emoji?: string };
  }

  /** Create product (admin only). */
  async createProduct(data: { sku: string; name: string; category: string; price: number; stock: number; description?: string; image_emoji?: string }): Promise<{ id: number; sku: string; name: string; category: string; price: number; stock: number }> {
    const res = await this.send("POST", "/products", { body: data });
    if (res.status !== 200 && res.status !== 201) throw new Error(`Create product failed: ${res.status}`);
    return res.body as { id: number; sku: string; name: string; category: string; price: number; stock: number };
  }

  /** Update product (admin only). */
  async updateProduct(id: number, data: { sku?: string; name?: string; category?: string; price?: number; stock?: number; description?: string; image_emoji?: string }): Promise<{ id: number; sku: string; name: string; category: string; price: number; stock: number }> {
    const res = await this.send("PUT", `/products/${id}`, { body: data });
    if (res.status !== 200) throw new Error(`Update product failed: ${res.status}`);
    return res.body as { id: number; sku: string; name: string; category: string; price: number; stock: number };
  }

  /** Delete product (admin only). */
  async deleteProduct(id: number): Promise<void> {
    const res = await this.send("DELETE", `/products/${id}`);
    if (res.status !== 200 && res.status !== 204) throw new Error(`Delete product failed: ${res.status}`);
  }

  /** List users (admin only). */
  async listUsers(): Promise<{ id: number; name: string; email: string; role: string; created_at: string }[]> {
    const res = await this.send("GET", "/users");
    if (res.status !== 200) throw new Error(`List users failed: ${res.status}`);
    return res.body as { id: number; name: string; email: string; role: string; created_at: string }[];
  }

  /** Get user by ID. */
  async getUser(id: number): Promise<{ id: number; name: string; email: string; role: string; api_token?: string; created_at: string }> {
    const res = await this.send("GET", `/users/${id}`);
    if (res.status !== 200) throw new Error(`Get user failed: ${res.status}`);
    return res.body as { id: number; name: string; email: string; role: string; api_token?: string; created_at: string };
  }

  /** Create order. */
  async createOrder(items: { product_id: number; quantity: number }[]): Promise<{ id: number; user_id: number; subtotal: number; shipping_fee: number; total: number; status: string; created_at: string }> {
    const res = await this.send("POST", "/orders", { body: { items } });
    if (res.status !== 200 && res.status !== 201) throw new Error(`Create order failed: ${res.status}`);
    return res.body as { id: number; user_id: number; subtotal: number; shipping_fee: number; total: number; status: string; created_at: string };
  }

  /** List orders. */
  async listOrders(): Promise<{ id: number; user_id: number; subtotal: number; shipping_fee: number; total: number; status: string; created_at: string }[]> {
    const res = await this.send("GET", "/orders");
    if (res.status !== 200) throw new Error(`List orders failed: ${res.status}`);
    return res.body as { id: number; user_id: number; subtotal: number; shipping_fee: number; total: number; status: string; created_at: string }[];
  }

  /** Get order by ID. */
  async getOrder(id: number): Promise<{ id: number; user_id: number; subtotal: number; shipping_fee: number; total: number; status: string; created_at: string }> {
    const res = await this.send("GET", `/orders/${id}`);
    if (res.status !== 200) throw new Error(`Get order failed: ${res.status}`);
    return res.body as { id: number; user_id: number; subtotal: number; shipping_fee: number; total: number; status: string; created_at: string };
  }

  /** Cancel order. */
  async cancelOrder(id: number): Promise<void> {
    const res = await this.send("POST", `/orders/${id}/cancel`);
    if (res.status !== 200) throw new Error(`Cancel order failed: ${res.status}`);
  }
}
