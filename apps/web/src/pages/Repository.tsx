import React from "react";
import { api, type SpecSummary, type Spec } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, Loading, ModeBadge, PageHeader, Panel, useApi } from "../components";
import { RunLauncher } from "./RunLauncher";
import { SpecEditor } from "./SpecEditor";

export function RepositoryPage({ specId }: { specId?: string }) {
  const [mode, setMode] = React.useState("");
  const [approval, setApproval] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [checked, setChecked] = React.useState<string[]>([]);
  const qs = new URLSearchParams({ ...(mode && { mode }), ...(approval && { approval }), ...(search && { search }) }).toString();
  const list = useApi<SpecSummary[]>(`/specs${qs ? `?${qs}` : ""}`);

  if (specId) return <SpecDetail id={specId} onBack={() => (window.location.hash = "#/repository")} />;

  const approvedChecked = checked.filter((id) => list.data?.find((s) => s.id === id)?.approvalState === "approved");
  return (
    <>
      <PageHeader title="Test repository" subtitle="Every specification from every mode, with versions, approval state and last outcome." />
      <Panel>
        <div className="filters">
          <label className="inline">
            Mode
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="">All</option>
              <option value="feature">A · Feature</option>
              <option value="recording">B · Recording</option>
              <option value="agent">C · Agent</option>
              <option value="manual">Manual</option>
            </select>
          </label>
          <label className="inline">
            Approval
            <select value={approval} onChange={(e) => setApproval(e.target.value)}>
              <option value="">All</option>
              <option value="draft">Draft</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <label className="inline grow">
            Search
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or id" />
          </label>
        </div>
        <ErrorBox error={list.error} />
        {list.loading && !list.data && <Loading />}
        {list.data?.length === 0 && <Empty title="No specifications match">Generate scenarios in the designer, record a workflow, or run an exploration.</Empty>}
        {list.data && list.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={checked.length > 0 && checked.length === list.data.length}
                    onChange={(e) => setChecked(e.target.checked ? list.data!.map((s) => s.id) : [])}
                  />
                </th>
                <th>Name</th>
                <th>Mode</th>
                <th>Category</th>
                <th>Approval</th>
                <th>Version</th>
                <th>Last outcome</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((s) => (
                <tr key={s.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${s.name}`}
                      checked={checked.includes(s.id)}
                      onChange={(e) => setChecked(e.target.checked ? [...checked, s.id] : checked.filter((x) => x !== s.id))}
                    />
                  </td>
                  <td>
                    <a href={`#/repository/${s.id}`}>{s.name}</a>
                    <div className="muted small">{s.id}</div>
                  </td>
                  <td>
                    <ModeBadge mode={s.mode} />
                  </td>
                  <td>
                    <span className={`badge cat-${s.category}`}>{s.category}</span>
                  </td>
                  <td>
                    <Badge value={s.approvalState} />
                  </td>
                  <td>v{s.version}</td>
                  <td>{s.lastRunId ? <a href={`#/execution/${s.lastRunId}`}><Badge value={s.lastOutcome} /></a> : <Badge value={null} />}</td>
                  <td>{fmtDate(s.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="Run selection">
        <RunLauncher
          specIds={approvedChecked}
          label="Run selected approved specs"
          disabledReason={checked.length > approvedChecked.length ? `${checked.length - approvedChecked.length} selected spec(s) are not approved and will not run.` : undefined}
        />
      </Panel>
    </>
  );
}

interface SpecDetailData {
  spec: Spec;
  versions: { version: number; changeNote: string; createdAt: string }[];
  history: { action: string; actor: string; details: Record<string, unknown>; createdAt: string }[];
  runs: { runId: string; outcome: string; title: string; durationMs: number; createdAt: string }[];
  code: string;
}

function SpecDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const d = useApi<SpecDetailData>(`/specs/${id}`);
  const [exportMsg, setExportMsg] = React.useState("");
  const [exportErr, setExportErr] = React.useState<unknown>();
  return (
    <>
      <PageHeader title={d.data?.spec.name ?? id} subtitle="Canonical specification detail">
        <button onClick={onBack}>← Repository</button>
      </PageHeader>
      <ErrorBox error={d.error} />
      {d.loading && !d.data && <Loading />}
      {d.data && (
        <>
          <Panel title="Review and edit">
            <SpecEditor spec={d.data.spec} onChanged={() => d.reload()} />
          </Panel>
          <Panel title="Execute">
            <RunLauncher specIds={d.data.spec.approval.state === "approved" ? [d.data.spec.id] : []} label="Run this spec" disabledReason={d.data.spec.approval.state !== "approved" ? "Only approved specs can execute." : undefined} />
          </Panel>
          <div className="grid2">
            <Panel title="Run history">
              {d.data.runs.length === 0 ? (
                <Empty title="Never executed" />
              ) : (
                <ul className="plain">
                  {d.data.runs.map((r, i) => (
                    <li key={i}>
                      <a href={`#/execution/${r.runId}`}>{r.runId}</a> <Badge value={r.outcome} /> <span className="muted">{fmtDate(r.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Versions and approval audit">
              <ul className="plain">
                {d.data.history.map((h, i) => (
                  <li key={i}>
                    <strong>{h.action}</strong> by {h.actor} · v{String(h.details.version ?? "")} {h.details.note ? `· ${String(h.details.note)}` : ""} <span className="muted">{fmtDate(h.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <Panel
            title="Generated Playwright TypeScript draft"
            actions={
              <button
                disabled={d.data.spec.approval.state !== "approved"}
                onClick={async () => {
                  setExportErr(undefined);
                  try {
                    const r = await api<{ file: string }>(`/specs/${id}/export`, { body: {} });
                    setExportMsg(`Written to ${r.file}`);
                  } catch (e) {
                    setExportErr(e);
                  }
                }}
              >
                Export approved draft to tests/generated
              </button>
            }
          >
            <p className="muted">Rendered from fixed templates. The engine executes the JSON specification; this file is a reviewable export using the same fixtures.</p>
            {exportMsg && <p className="notice">{exportMsg}</p>}
            <ErrorBox error={exportErr} />
            <pre className="code-block">{d.data.code}</pre>
          </Panel>
          <Panel title="Canonical JSON">
            <pre className="code-block">{JSON.stringify(d.data.spec, null, 2)}</pre>
          </Panel>
        </>
      )}
    </>
  );
}
