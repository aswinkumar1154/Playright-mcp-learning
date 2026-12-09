import React from "react";
import type { RunSummaryRow } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, fmtMs, Loading, PageHeader, Panel, useApi } from "../components";

interface Overview {
  specs: { mode: string; approvalState: string; count: number }[];
  runs: { status: string; count: number }[];
  outcomes: { outcome: string; mode: string; count: number }[];
  recentRuns: (Pick<RunSummaryRow, "id" | "status" | "summary" | "createdAt" | "finishedAt"> & { specCount: number })[];
  pendingLocatorProposals: number;
  plans: number;
  provider: string;
}

const MODES = [
  { mode: "feature", title: "A · Describe a feature", href: "#/designer", text: "Plain-English requirement → validated scenarios → review → run." },
  { mode: "recording", title: "B · Record and replay", href: "#/recorder", text: "Record a real browser workflow, add checkpoints, convert to a spec." },
  { mode: "agent", title: "C · Agentic exploration", href: "#/agent", text: "Bounded read-only exploration proposes evidence-based scenarios." }
];

export function OverviewPage() {
  const { data, error, loading } = useApi<Overview>("/overview");
  const count = (mode: string, state?: string) => (data?.specs ?? []).filter((s) => s.mode === mode && (!state || s.approvalState === state)).reduce((a, b) => a + b.count, 0);
  const outcomes = (data?.outcomes ?? []).reduce<Record<string, number>>((acc, o) => ({ ...acc, [o.outcome]: (acc[o.outcome] ?? 0) + o.count }), {});
  const totalResults = Object.values(outcomes).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader title="Overview" subtitle="Three test-creation modes → one canonical specification → one Playwright engine → one reporting system." />
      <ErrorBox error={error} />
      {loading && !data && <Loading />}
      {data && (
        <>
          <div className="mode-cards">
            {MODES.map((m) => (
              <a key={m.mode} className="mode-card" href={m.href}>
                <h2>{m.title}</h2>
                <p>{m.text}</p>
                <p className="stat-line">
                  <strong>{count(m.mode)}</strong> specs · <strong>{count(m.mode, "approved")}</strong> approved · <strong>{count(m.mode, "draft")}</strong> awaiting review
                </p>
              </a>
            ))}
          </div>
          <div className="grid2">
            <Panel title="Execution outcomes (all persisted results)">
              {totalResults === 0 ? (
                <Empty title="No executions yet">Approve a spec and start a run from the Execution center.</Empty>
              ) : (
                <ul className="bars">
                  {Object.entries(outcomes).map(([o, n]) => (
                    <li key={o}>
                      <Badge value={o} />
                      <span className="bar" style={{ width: `${Math.max(4, (n / totalResults) * 100)}%` }} aria-hidden="true" />
                      <span>{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Attention">
              <ul className="plain">
                <li>
                  <a href="#/locators">{data.pendingLocatorProposals} locator repair proposal(s)</a> awaiting review
                </li>
                <li>
                  <a href="#/repository">{data.specs.filter((s) => s.approvalState === "draft").reduce((a, b) => a + b.count, 0)} draft spec(s)</a> awaiting approval
                </li>
                <li>{data.plans} feature plan(s) generated</li>
                <li>
                  AI provider: <a href="#/ai">{data.provider}</a>
                  {data.provider === "mock" && " (deterministic, offline)"}
                </li>
              </ul>
            </Panel>
          </div>
          <Panel title="Recent runs">
            {data.recentRuns.length === 0 ? (
              <Empty title="No runs recorded" />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Status</th>
                    <th>Specs</th>
                    <th>Outcomes</th>
                    <th>Duration</th>
                    <th>Started</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentRuns.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <a href={`#/execution/${r.id}`}>{r.id}</a>
                      </td>
                      <td>
                        <Badge value={r.status} />
                      </td>
                      <td>{r.specCount}</td>
                      <td>
                        {r.summary
                          ? Object.entries(r.summary.byOutcome)
                              .map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`)
                              .join(", ")
                          : "—"}
                      </td>
                      <td>{fmtMs(r.summary?.durationMs)}</td>
                      <td>{fmtDate(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
