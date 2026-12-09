import { test as base, expect } from "@playwright/test";
import pg from "pg";
import { getTarget, loadConfig, type TargetDefinition } from "../../config/index.js";
import { resolveTargetUrl } from "../../specification/safety.js";
import { SECRET_ALLOWLIST } from "../../execution/templates.js";
import { ApiClient } from "../api/client.js";
import "../db/pool.js";
import { PlainResolver } from "../locators/resolve.js";
import { ShopApp } from "../pages/shopPages.js";

export interface StudioFixtures {
  target: TargetDefinition;
  shop: ShopApp;
  api: ApiClient;
  db: pg.Pool;
  /** Unique, test-owned tag; API requests carry it and cleanup deletes rows with it. */
  testTag: string;
}

/**
 * Shared fixtures used by hand-written tests and generated drafts. The execution engine uses the same
 * page objects, API client, and DB helpers through the interpreter.
 */
export const test = base.extend<Omit<StudioFixtures, "db">, { db: pg.Pool }>({
  target: async ({}, use) => {
    const t = getTarget("demo-shop");
    if (!t) throw new Error("demo-shop target is not configured");
    await use(t);
  },
  testTag: async ({}, use, testInfo) => {
    await use(`fx-${Date.now().toString(36)}-${testInfo.workerIndex}-${testInfo.retry}-${Math.random().toString(36).slice(2, 8)}`);
  },
  shop: async ({ page, target }, use) => {
    const cfg = loadConfig();
    await use(new ShopApp(page, new PlainResolver(page), async (p) => void (await page.goto(resolveTargetUrl(target.baseUrl, p, cfg.allowedHosts)))));
  },
  api: async ({ request, target, testTag }, use) => {
    await use(new ApiClient(request, target.apiBaseUrl, testTag));
  },
  db: [
    async ({}, use) => {
      const pool = new pg.Pool({ connectionString: loadConfig().DATABASE_URL, max: 4 });
      await use(pool);
      await pool.end();
    },
    { scope: "worker" }
  ]
});

export { expect };

/** Resolves an allowlisted secret from server-side configuration (same source the engine uses). */
export function secret(name: string): string {
  if (!(SECRET_ALLOWLIST as readonly string[]).includes(name)) throw new Error(`Secret '${name}' is not on the allowlist`);
  const cfg = loadConfig() as unknown as Record<string, unknown>;
  const v = cfg[name];
  if (typeof v !== "string" || !v) throw new Error(`Secret '${name}' is not configured`);
  return v;
}
