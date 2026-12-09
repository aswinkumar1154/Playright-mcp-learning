export const RUN_STATUSES = ["queued", "running", "completed", "failed", "infrastructure_error", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const OUTCOMES = ["passed", "failed", "flaky", "passed_after_approved_repair", "needs_review", "infrastructure_error", "skipped", "not_run"] as const;
export type Outcome = (typeof OUTCOMES)[number];

const TRANSITIONS: Record<RunStatus, RunStatus[]> = {
  queued: ["running", "cancelled", "infrastructure_error"],
  running: ["completed", "failed", "infrastructure_error", "cancelled"],
  completed: [],
  failed: [],
  infrastructure_error: [],
  cancelled: []
};

export function canTransition(from: RunStatus, to: RunStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: RunStatus, to: RunStatus): void {
  if (!canTransition(from, to)) throw new Error(`Illegal run status transition ${from} → ${to}`);
}

export function isTerminal(status: RunStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

export interface RunSummary {
  total: number;
  byOutcome: Partial<Record<Outcome, number>>;
  durationMs: number;
  reportAvailable: boolean;
  reportingError?: string;
}

/** Derives the terminal run status from per-test outcomes. Any non-pass keeps the run 'failed'. */
export function deriveRunStatus(outcomes: Outcome[], processExitCode: number | null, startedTests: number): RunStatus {
  if (startedTests === 0) return "infrastructure_error";
  if (outcomes.some((o) => o === "infrastructure_error")) return "infrastructure_error";
  if (outcomes.every((o) => o === "passed" || o === "passed_after_approved_repair" || o === "flaky")) {
    return processExitCode === 0 ? "completed" : "failed";
  }
  return "failed";
}

export function summarise(outcomes: Outcome[], durationMs: number, reportAvailable: boolean, reportingError?: string): RunSummary {
  const byOutcome: Partial<Record<Outcome, number>> = {};
  for (const o of outcomes) byOutcome[o] = (byOutcome[o] ?? 0) + 1;
  return { total: outcomes.length, byOutcome, durationMs, reportAvailable, reportingError };
}
