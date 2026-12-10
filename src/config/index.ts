import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Optional local overrides; variables already set in the environment take precedence.
const envFile = path.join(PROJECT_ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const boolFromEnv = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const envSchema = z.object({
  DATABASE_URL: z.string().default("postgres://showcase:showcase_local_only@127.0.0.1:5432/showcase"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_HOST: z.string().default("127.0.0.1"),
  API_BASE_URL: z.string().default("http://127.0.0.1:3000"),
  WEB_BASE_URL: z.string().default("http://127.0.0.1:5173"),
  ALLOWED_TARGET_HOSTS: z.string().default("localhost,127.0.0.1"),
  ARTIFACTS_DIR: z.string().default("artifacts"),
  AI_PROVIDER: z.enum(["mock", "local", "hosted", "free"]).default("mock"),
  LOCAL_LLM_BASE_URL: z.string().default("http://127.0.0.1:11434"),
  LOCAL_LLM_MODEL: z.string().default(""),
  LOCAL_LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(120000),
  HOSTED_LLM_ENABLED: boolFromEnv,
  HOSTED_LLM_BASE_URL: z.string().default(""),
  HOSTED_LLM_MODEL: z.string().default(""),
  HOSTED_LLM_API_KEY: z.string().default(""),
  FREE_LLM_BASE_URL: z.string().default("http://127.0.0.1:31415/v1"),
  FREE_LLM_MODEL: z.string().default(""),
  FREE_LLM_API_KEY: z.string().default(""),
  DEMO_USER_PASSWORD: z.string().min(8).default("demo-password-123"),
  RUN_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(2),
  RECORDER_HEADLESS: boolFromEnv
});

export type AppConfig = z.infer<typeof envSchema> & {
  allowedHosts: string[];
  artifactsRoot: string;
};

let cached: AppConfig | undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env, fresh = false): AppConfig {
  if (cached && !fresh) return cached;
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  const cfg: AppConfig = {
    ...parsed.data,
    allowedHosts: parsed.data.ALLOWED_TARGET_HOSTS.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
    artifactsRoot: path.resolve(PROJECT_ROOT, parsed.data.ARTIFACTS_DIR)
  };
  if (!fresh) cached = cfg;
  return cfg;
}

/** Registered, allowlisted applications that tests and agents may target. */
export interface TargetDefinition {
  id: string;
  name: string;
  baseUrl: string;
  apiBaseUrl: string;
  description: string;
  /** Whether state-changing actions (orders, logins) are permitted in this environment. */
  allowStateChange: boolean;
}

export function getTargets(cfg: AppConfig = loadConfig()): TargetDefinition[] {
  return [
    {
      id: "demo-shop",
      name: "Demo Shop (local)",
      baseUrl: `${cfg.WEB_BASE_URL.replace(/\/$/, "")}/shop/`,
      apiBaseUrl: cfg.API_BASE_URL.replace(/\/$/, ""),
      description: "Local React/Express/PostgreSQL product and order workflow with deterministic seed data.",
      allowStateChange: true
    },
    {
      id: "qa-playground",
      name: "QA Playground",
      baseUrl: "http://127.0.0.1:3020",
      apiBaseUrl: "http://127.0.0.1:3020/api",
      description: "Demo e-commerce app for UI/API/SQL automation practice with intentional bugs.",
      allowStateChange: true
    }
  ];
}

export function getTarget(id: string, cfg?: AppConfig): TargetDefinition | undefined {
  return getTargets(cfg).find((t) => t.id === id);
}
