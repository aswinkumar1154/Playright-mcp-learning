import { z } from "zod";
import type { TestSpecInput } from "./schema.js";

/**
 * QA Playground-specific extensions to the canonical test specification.
 * This file contains all QA Playground-specific types, business actions,
 * API schemas, and database queries.
 */

// QA Playground target ID
export const QA_PLAYGROUND_TARGET_ID = "qa-playground";

/**
 * QA Playground business actions that the AI can reference.
 * These map to common user workflows in the QA Playground application.
 */
export const QA_BUSINESS_ACTIONS = [
  "qa.login",
  "qa.register",
  "qa.searchProducts",
  "qa.addToCart",
  "qa.checkout",
  "qa.viewOrders",
  "qa.viewProfile",
  "qa.adminManageProducts",
  "qa.adminManageUsers"
] as const;

/** Variables each QA business action defines for later steps. */
export const QA_BUSINESS_ACTION_OUTPUTS: Record<(typeof QA_BUSINESS_ACTIONS)[number], string[]> = {
  "qa.login": ["apiToken"],
  "qa.register": ["apiToken"],
  "qa.searchProducts": ["resultCount"],
  "qa.addToCart": ["cartItemCount"],
  "qa.checkout": ["orderId", "orderTotal"],
  "qa.viewOrders": ["orderCount"],
  "qa.viewProfile": [],
  "qa.adminManageProducts": [],
  "qa.adminManageUsers": []
};

/**
 * QA Playground API schemas for apiAssert step validation.
 */
export const QA_API_SCHEMAS = [
  "product",
  "productList",
  "order",
  "orderList",
  "user",
  "userList",
  "authResponse",
  "error"
] as const;

/**
 * QA Playground database queries for dbVerify step.
 */
export const QA_DB_QUERIES = [
  "userById",
  "userByEmail",
  "productById",
  "productBySku",
  "productsByCategory",
  "orderById",
  "ordersByUser",
  "orderItemsByOrder"
] as const;

/**
 * QA Playground element locator pages and keys.
 * These are the logical element identities used by the locator registry.
 */
export const QA_PAGES = [
  "home",
  "products",
  "productDetail",
  "cart",
  "checkout",
  "orders",
  "profile",
  "login",
  "register",
  "adminDashboard",
  "adminProducts",
  "adminUsers"
] as const;

/**
 * Known QA Playground bugs for test tagging and validation.
 * These are the documented intentional bugs in the application.
 */
export const QA_KNOWN_BUGS = {
  // UI Bugs
  "UI-1": "Pricing link in nav bar returns 404",
  "UI-2": "Add to Cart button misaligned on product cards",
  "UI-3": "Confirm Password validation missing on registration form",
  "UI-4": "Email addresses with + sign rejected on registration",
  "UI-5": "Live search filter is case-sensitive (should be case-insensitive)",
  "UI-6": "Price sort asc/desc reversed",
  "UI-7": "Delete product confirmation modal stays open after delete",
  "UI-8": "Cart total does not include shipping fee",
  // API Bugs
  "API-1": "Login returns 200 even with invalid credentials",
  "API-2": "Order creation returns 200 instead of 201",
  "API-3": "Product DELETE returns 200 even when product not found",
  "API-4": "Product PUT does not update price in database",
  "API-5": "Product ID 2 has price as string instead of number",
  "API-6": "Negative price/stock values not rejected on create/update",
  "API-7": "GET /api/users/:id exposes password_hash in response",
  // DB Bugs
  "DB-1": "Product price update not persisted to database",
  "DB-2": "Order items missing product SKU in some cases",
  "DB-3": "User role not properly constrained in database",
  "DB-4": "Foreign key constraints not enforced for order items"
} as const;

export type QABugId = keyof typeof QA_KNOWN_BUGS;

/**
 * Extended TestSpec schema for QA Playground that adds bugIds field.
 * This is an additive extension that maintains backward compatibility.
 */
export const QATestSpecSchema = z
  .strictObject({
    // All base fields from TestSpecSchema
    schemaVersion: z.literal("1.0"),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/),
    version: z.number().int().min(1),
    name: z.string().trim().min(1).max(200),
    objective: z.string().trim().min(1).max(2000),
    mode: z.enum(["feature", "recording", "agent", "manual"]),
    source: z.strictObject({
      description: z.string().max(4000).optional(),
      planId: z.string().max(80).optional(),
      recordingId: z.string().max(80).optional(),
      explorationId: z.string().max(80).optional(),
      provider: z.string().max(80).optional(),
      model: z.string().max(120).optional(),
      evidence: z.array(z.string().max(500)).max(20).optional()
    }),
    target: z.strictObject({ id: z.literal(QA_PLAYGROUND_TARGET_ID) }),
    category: z.enum(["positive", "negative", "boundary", "regression", "smoke"]),
    priority: z.enum(["critical", "high", "medium", "low"]),
    risk: z.enum(["high", "medium", "low"]),
    tags: z.array(z.string().regex(/^[\w-]{1,30}$/)).max(15).default([]),
    preconditions: z.array(z.string().max(300)).max(20).default([]),
    expectedOutcomes: z.array(z.string().trim().min(3).max(300)).min(1).max(30),
    dataProvider: z
      .strictObject({ kind: z.enum(["json", "csv"]), file: z.string().regex(/^[\w-]{1,60}\.(json|csv)$/) })
      .optional(),
    parameters: z.array(z.record(z.string(), z.union([z.string().max(2000), z.number(), z.boolean()]))).max(50).optional(),
    pageObjects: z.array(z.string().regex(/^[\w.-]{1,60}$/)).max(20).default([]),
    policy: z.strictObject({
      timeoutMs: z.number().int().min(1000).max(300000).default(30000),
      retries: z.number().int().min(0).max(2).default(0),
      mutatesState: z.boolean()
    }),
    cleanup: z.strictObject({
      strategy: z.enum(["none", "run-tag"]),
      notes: z.string().max(300).optional()
    }),
    steps: z.array(z.unknown()).min(1).max(100), // Will be validated separately
    approval: z.strictObject({
      state: z.enum(["draft", "approved", "rejected"]),
      reviewer: z.string().max(100).optional(),
      reviewedAt: z.string().datetime().optional(),
      comment: z.string().max(1000).optional()
    }),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    // QA Playground-specific extension
    bugIds: z.array(z.enum(Object.keys(QA_KNOWN_BUGS) as [QABugId, ...QABugId[]])).max(20).optional()
  })
  .superRefine((spec, ctx) => {
    // Ensure target is qa-playground
    if (spec.target.id !== QA_PLAYGROUND_TARGET_ID) {
      ctx.addIssue({ code: "custom", path: ["target", "id"], message: `Target must be '${QA_PLAYGROUND_TARGET_ID}' for QA Playground specs` });
    }
  });

export type QATestSpec = z.infer<typeof QATestSpecSchema>;
export type QATestSpecInput = z.input<typeof QATestSpecSchema>;

/**
 * Build a QA Playground test spec envelope with defaults.
 * Returns a complete QATestSpec (validated output type with all defaults applied).
 */
export function qaDraftEnvelope(
  fields: Omit<QATestSpecInput, "schemaVersion" | "version" | "approval" | "createdAt" | "updatedAt" | "target">,
  now = new Date()
): QATestSpec {
  const ts = now.toISOString();
  return {
    schemaVersion: "1.0" as const,
    version: 1,
    approval: { state: "draft" },
    createdAt: ts,
    updatedAt: ts,
    target: { id: QA_PLAYGROUND_TARGET_ID },
    tags: [],
    ...fields
  } as QATestSpec;
}