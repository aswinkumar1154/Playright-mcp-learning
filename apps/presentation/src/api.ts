export class LiveError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function studio<T>(path: string, body?: unknown, method?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/studio${path}`, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new LiveError("The Studio is not reachable. Start it with `npm run dev:all`.", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const d = data as { error?: string; details?: { reason: string }[]; issues?: { message: string }[] };
    const extra = d?.details?.map((x) => x.reason).join("; ") ?? d?.issues?.map((x) => x.message).slice(0, 3).join("; ");
    throw new LiveError(`${d?.error ?? `HTTP ${res.status}`}${extra ? ` — ${extra}` : ""}`, res.status);
  }
  return data as T;
}

export function reviewer(): string {
  const name = (window.localStorage.getItem("studio.reviewer") ?? "").trim();
  return /^[\w .@'-]{2,100}$/.test(name) ? name : "Presenter";
}

export interface Spec {
  id: string;
  name: string;
  mode: string;
  version: number;
  category: string;
  objective: string;
  approval: { state: string };
  steps: { type: string; name?: string }[];
  expectedOutcomes: string[];
}
export interface SpecSummary {
  id: string;
  name: string;
  mode: string;
  approvalState: string;
  lastOutcome: string | null;
}
export interface PlanResponse {
  planId: string;
  provider: string;
  model: string;
  notes: string[];
  specs: Spec[];
  rejected: { name: string }[];
}
export interface RunResult {
  specId: string;
  title: string;
  mode: string;
  outcome: string;
  durationMs: number;
  error: string | null;
  steps: { type: string; status: string; description: string; detail?: string; repaired?: { from: string; to: string } }[];
  diagnosis: { category?: string; guidance?: string; details?: { proposals?: { id: number; confidence: number; candidate: Record<string, unknown> }[] } } | null;
}
export interface Run {
  id: string;
  status: string;
  error: string | null;
  summary: { total: number; byOutcome: Record<string, number>; durationMs: number } | null;
  results: RunResult[];
  reportUrl: string | null;
}
export interface Overview {
  specs: { mode: string; approvalState: string; count: number }[];
  runs: { status: string; count: number }[];
  outcomes: { outcome: string; mode: string; count: number }[];
  recentRuns: { id: string; status: string; createdAt: string; specCount: number }[];
  pendingLocatorProposals: number;
  plans: number;
  provider: string;
}
export interface Proposal {
  id: number;
  status: string;
  confidence: number;
  pageId: string;
  elementKey: string;
  failedLocator: Record<string, unknown>;
  candidate: Record<string, unknown>;
  rationale: { summary: string; signals: { signal: string; weight: number; score: number; detail: string }[] };
}
export interface LocatorEntry {
  id: number;
  pageId: string;
  elementKey: string;
  alternatives: unknown[];
  version: number;
}
export interface Exploration {
  id: string;
  status: string;
  error: string | null;
  observations: { pageId: string; url: string; headings: string[]; blockedActions: { control: string }[]; probes: { action: string; observed: string }[]; screenshot?: string }[];
  proposals: { rationale: string; spec?: { id: string; name: string; category: string } }[];
  stats: { pages?: number; actions?: number; durationMs?: number; limits?: string[] };
}

export const TERMINAL = ["completed", "failed", "infrastructure_error", "cancelled"];

export async function approve(id: string): Promise<void> {
  await studio(`/specs/${id}/approval`, { state: "approved", reviewer: reviewer(), comment: "Approved live during the presentation" });
}

export async function runAndWatch(specIds: string[], options: Record<string, unknown>, onUpdate: (run: Run) => void): Promise<Run> {
  const { runId } = await studio<{ runId: string }>("/runs", { specIds, options, requestedBy: reviewer() });
  for (;;) {
    const run = await studio<Run>(`/runs/${runId}`);
    onUpdate(run);
    if (TERMINAL.includes(run.status)) return run;
    await new Promise((r) => setTimeout(r, 1200));
  }
}

export function locatorText(l: Record<string, unknown>): string {
  if (l.strategy === "role") return `getByRole('${String(l.role)}', { name: '${String(l.name ?? "")}' })`;
  if (l.strategy === "testId") return `getByTestId('${String(l.value)}')`;
  return `${String(l.strategy)}('${String(l.value)}')`;
}
