import { expect, type APIRequestContext } from "@playwright/test";

export const STUDIO = "http://127.0.0.1:3000/api/studio";
export const REVIEWER = "Integration Tester";

export interface SpecLike {
  id: string;
  name: string;
  mode: string;
  version: number;
  approval: { state: string; reviewer?: string; reviewedAt?: string; comment?: string };
  steps: { type: string }[];
  target: { id: string };
  source: { provider: string };
  category: string;
  policy?: { mutatesState?: boolean };
}

export interface RunResultLike {
  specId: string;
  mode: string;
  title: string;
  outcome: string;
  steps: { type: string; status: string; detail?: string; error?: { category: string; message: string }; repaired?: { from: string; to: string } }[];
  error: string | null;
  diagnosis: { category?: string; details?: { proposals?: { id: number; confidence: number }[] }; repairs?: { from: string; to: string }[] } | null;
  artifacts: { name: string; path: string }[];
}

export interface RunLike {
  id: string;
  status: string;
  error: string | null;
  summary: { total: number; byOutcome: Record<string, number>; reportAvailable: boolean } | null;
  results: RunResultLike[];
  reportUrl: string | null;
  summaryUrl: string | null;
}

export async function json<T>(res: Awaited<ReturnType<APIRequestContext["get"]>>, expected = [200, 201, 202]): Promise<T> {
  const body = await res.text();
  expect(expected, `HTTP ${res.status()} ${body.slice(0, 500)}`).toContain(res.status());
  return JSON.parse(body) as T;
}

export async function generatePlan(request: APIRequestContext, feature: string): Promise<{ planId: string; specs: SpecLike[]; rejected: unknown[] }> {
  return json(await request.post(`${STUDIO}/plans`, { data: { feature, targetId: "demo-shop", provider: "mock" } }));
}

export async function approve(request: APIRequestContext, specId: string): Promise<SpecLike> {
  return json(await request.post(`${STUDIO}/specs/${specId}/approval`, { data: { state: "approved", reviewer: REVIEWER } }));
}

export async function startRun(request: APIRequestContext, specIds: string[], options: Record<string, unknown> = {}): Promise<string> {
  const r = await json<{ runId: string }>(await request.post(`${STUDIO}/runs`, { data: { specIds, options, requestedBy: REVIEWER } }));
  return r.runId;
}

export async function waitForRun(request: APIRequestContext, runId: string, timeoutMs = 150000): Promise<RunLike> {
  const deadline = Date.now() + timeoutMs;
  let run: RunLike | undefined;
  await expect
    .poll(
      async () => {
        run = await json<RunLike>(await request.get(`${STUDIO}/runs/${runId}`));
        return ["completed", "failed", "infrastructure_error", "cancelled"].includes(run.status);
      },
      { timeout: Math.max(1000, deadline - Date.now()), intervals: [1000, 2000] }
    )
    .toBe(true);
  return run!;
}

export async function runAndWait(request: APIRequestContext, specIds: string[], options: Record<string, unknown> = {}): Promise<RunLike> {
  return waitForRun(request, await startRun(request, specIds, options));
}

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
