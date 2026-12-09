import React from "react";
import { api } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, Loading, PageHeader, Panel, useApi, useReviewer } from "../components";

interface LocatorEntry {
  id: number;
  appId: string;
  pageId: string;
  elementKey: string;
  primary: Record<string, unknown>;
  alternatives: { locator: Record<string, unknown>; approvedBy: string; approvedAt: string; confidence: number }[];
  context: Record<string, unknown>;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  successCount: number;
  failureCount: number;
  confidence: number;
  version: number;
  pendingProposals: number;
}
interface Proposal {
  id: number;
  locatorId: number;
  runId: string | null;
  specId: string | null;
  failedLocator: Record<string, unknown>;
  candidate: Record<string, unknown>;
  confidence: number;
  rationale: { summary: string; signals: { signal: string; weight: number; score: number; detail: string }[]; evidence: Record<string, unknown> };
  status: string;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  elementKey: string;
  pageId: string;
}

const loc = (l: Record<string, unknown>) =>
  l.strategy === "role" ? `getByRole('${String(l.role)}', { name: '${String(l.name ?? "")}' })` : l.strategy === "testId" ? `getByTestId('${String(l.value)}')` : `${String(l.strategy)}('${String(l.value)}')`;

export function LocatorsPage() {
  const [reviewer] = useReviewer();
  const [filter, setFilter] = React.useState("pending");
  const proposals = useApi<Proposal[]>(`/locators/proposals${filter ? `?status=${filter}` : ""}`);
  const registry = useApi<LocatorEntry[]>("/locators");
  const [error, setError] = React.useState<unknown>();
  const [versions, setVersions] = React.useState<{ id: number; rows: { version: number; reason: string; createdAt: string; snapshot: { primary: Record<string, unknown>; alternatives: { locator: Record<string, unknown> }[] } }[] }>();

  async function decide(id: number, decision: "approved" | "rejected") {
    setError(undefined);
    try {
      await api(`/locators/proposals/${id}/decision`, { body: { decision, reviewer } });
      proposals.reload();
      registry.reload();
    } catch (e) {
      setError(e);
    }
  }
  async function showVersions(id: number) {
    setVersions({ id, rows: await api(`/locators/${id}/versions`) });
  }
  async function rollback(id: number, version: number) {
    setError(undefined);
    try {
      await api(`/locators/${id}/rollback`, { body: { version, reviewer } });
      registry.reload();
      await showVersions(id);
    } catch (e) {
      setError(e);
    }
  }

  return (
    <>
      <PageHeader title="Locator intelligence and healing" subtitle="Failed locators produce evidence-scored proposals. Only human-approved alternatives are ever retried, and repairs are reported as such." />
      <ErrorBox error={error} />
      <Panel
        title="Repair proposals"
        actions={
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Proposal status filter">
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="superseded">Superseded</option>
            <option value="">All</option>
          </select>
        }
      >
        {!reviewer.trim() && <p className="warn">Enter a reviewer name (top right) to approve or reject proposals.</p>}
        {proposals.loading && !proposals.data && <Loading />}
        {proposals.data?.length === 0 && <Empty title={`No ${filter || ""} proposals`}>Proposals appear when an approved locator fails during a run. Try a run with fault injection “locator-drift”.</Empty>}
        {proposals.data?.map((p) => (
          <article key={p.id} className="proposal-card">
            <header>
              <strong>
                {p.pageId}/{p.elementKey}
              </strong>{" "}
              <Badge value={p.status} /> <span className="muted">confidence {Number(p.confidence).toFixed(2)}</span>
              {p.runId && (
                <span className="muted">
                  {" "}
                  · from <a href={`#/execution/${p.runId}`}>{p.runId}</a>
                </span>
              )}
            </header>
            <p>
              Failed: <code>{loc(p.failedLocator)}</code> → Proposed: <code>{loc(p.candidate)}</code>
            </p>
            <p className="small">{p.rationale.summary}</p>
            <table className="table small">
              <thead>
                <tr>
                  <th>Signal</th>
                  <th>Weight</th>
                  <th>Score</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {p.rationale.signals.map((s) => (
                  <tr key={s.signal}>
                    <td>{s.signal}</td>
                    <td>{s.weight.toFixed(2)}</td>
                    <td>{s.score.toFixed(2)}</td>
                    <td>{s.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {p.status === "pending" && (
              <div className="button-row">
                <button className="approve" disabled={!reviewer.trim()} onClick={() => decide(p.id, "approved")}>
                  Approve as alternative
                </button>
                <button className="reject" disabled={!reviewer.trim()} onClick={() => decide(p.id, "rejected")}>
                  Reject
                </button>
                <span className="muted small">Approval never edits the spec source or any business assertion.</span>
              </div>
            )}
            {p.decidedBy && (
              <p className="muted small">
                {p.status} by {p.decidedBy} · {fmtDate(p.decidedAt)}
              </p>
            )}
          </article>
        ))}
      </Panel>

      <Panel title="Locator registry">
        {registry.data?.length === 0 && <Empty title="Registry is empty">Locators are registered the first time an approved spec uses a logical element.</Empty>}
        {registry.data && registry.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Element</th>
                <th>Primary</th>
                <th>Approved alternatives</th>
                <th>Success / failure</th>
                <th>Last success</th>
                <th>Version</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {registry.data.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.pageId}/{l.elementKey}
                    {l.pendingProposals > 0 && <span className="badge b-needs_review">{l.pendingProposals} pending</span>}
                  </td>
                  <td>
                    <code>{loc(l.primary)}</code>
                  </td>
                  <td>
                    {l.alternatives.length === 0
                      ? "—"
                      : l.alternatives.map((a, i) => (
                          <div key={i}>
                            <code>{loc(a.locator)}</code> <span className="muted small">by {a.approvedBy}</span>
                          </div>
                        ))}
                  </td>
                  <td>
                    {l.successCount} / {l.failureCount}
                  </td>
                  <td>{fmtDate(l.lastSuccessAt)}</td>
                  <td>v{l.version}</td>
                  <td>
                    <button className="small" onClick={() => showVersions(l.id)}>
                      History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      {versions && (
        <Panel title={`Version history for locator #${versions.id}`}>
          <ul className="plain">
            {versions.rows.map((v) => (
              <li key={v.version}>
                v{v.version} · {v.reason} · {v.snapshot.alternatives.length} alternative(s) <span className="muted">{fmtDate(v.createdAt)}</span>{" "}
                <button className="small" disabled={!reviewer.trim()} onClick={() => rollback(versions.id, v.version)}>
                  Roll back to v{v.version}
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
