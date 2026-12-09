export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api/studio${path}`, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const msg = (body as { error?: string })?.error ?? `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, body);
  }
  return body as T;
}

export function issuesOf(err: unknown): { path?: string; message: string }[] {
  if (err instanceof ApiError) {
    const b = err.body as { issues?: { path?: string | (string | number)[]; message: string }[]; details?: { specId: string; reason: string }[] };
    if (Array.isArray(b?.issues)) return b.issues.map((i) => ({ path: Array.isArray(i.path) ? i.path.join(".") : i.path, message: i.message }));
    if (Array.isArray(b?.details)) return b.details.map((d) => ({ path: d.specId, message: d.reason }));
  }
  return [];
}

// ---- shared types (subset of server responses)
export interface SpecSummary {
  id: string;
  version: number;
  name: string;
  mode: string;
  approvalState: "draft" | "approved" | "rejected";
  category: string;
  priority: string;
  tags: string[];
  updatedAt: string;
  lastOutcome: string | null;
  lastRunId: string | null;
}

export type Spec = {
  schemaVersion: string;
  id: string;
  version: number;
  name: string;
  objective: string;
  mode: string;
  source: Record<string, unknown>;
  target: { id: string };
  category: string;
  priority: string;
  risk: string;
  tags: string[];
  preconditions: string[];
  expectedOutcomes: string[];
  parameters?: Record<string, unknown>[];
  dataProvider?: { kind: string; file: string };
  pageObjects: string[];
  policy: { timeoutMs: number; retries: number; mutatesState: boolean };
  cleanup: { strategy: string; notes?: string };
  steps: (Record<string, unknown> & { type: string; description?: string })[];
  approval: { state: "draft" | "approved" | "rejected"; reviewer?: string; reviewedAt?: string; comment?: string };
  createdAt: string;
  updatedAt: string;
};

export interface RunSummaryRow {
  id: string;
  status: string;
  requestedBy: string;
  specIds: string[];
  options: Record<string, unknown>;
  summary: { total: number; byOutcome: Record<string, number>; durationMs: number; reportAvailable: boolean; reportingError?: string } | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface StepResult {
  index: number;
  type: string;
  description: string;
  status: "passed" | "failed" | "skipped";
  durationMs: number;
  detail?: string;
  evidence?: unknown;
  error?: { category: string; message: string; details?: Record<string, unknown> };
  repaired?: { from: string; to: string };
}

export interface RunResult {
  specId: string;
  specVersion: number;
  mode: string;
  title: string;
  parameterIndex: number;
  outcome: string;
  playwrightStatus: string | null;
  retryCount: number;
  durationMs: number;
  steps: StepResult[];
  error: string | null;
  diagnosis: {
    category?: string;
    guidance?: string;
    failedStep?: number;
    message?: string;
    details?: Record<string, unknown>;
    repairs?: { element: string; from: string; to: string; revalidationConfidence: number }[];
    cleanup?: { strategy: string; deletedRows?: number; skipped?: string; error?: string };
  } | null;
  artifacts: { name: string; contentType: string; path: string }[];
}

export interface RunDetail extends RunSummaryRow {
  environment: Record<string, unknown>;
  exitCode: number | null;
  results: RunResult[];
  reportUrl: string | null;
  summaryUrl: string | null;
  logUrl: string | null;
}

export const TERMINAL = ["completed", "failed", "infrastructure_error", "cancelled"];
