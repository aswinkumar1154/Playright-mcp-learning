import React from "react";
import { api, TERMINAL, type RunDetail, type RunSummaryRow, type SpecSummary } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, fmtMs, Loading, PageHeader, Panel, ResultCard, useApi, usePoll } from "../components";
import { RunLauncher } from "./RunLauncher";

export function ExecutionPage({ runId }: { runId?: string }) {
  if (runId) return <RunView id={runId} />;
  return <ExecutionHome />;
}

function ExecutionHome() {
  const runs = useApi<RunSummaryRow[]>("/runs");
  const approved = useApi<SpecSummary[]>("/specs?approval=approved");
  const [selected, setSelected] = React.useState<string[]>([]);
  const active = (runs.data ?? []).some((r) => !TERMINAL.includes(r.status));
  usePoll(runs.reload, 2000, active);

  return (
    <>
      <PageHeader title="Execution center" subtitle="Approved specifications run through the single shared Playwright engine as validated jobs." />
      <Panel title="Start a run">
        {approved.loading && !approved.data && <Loading />}
        {approved.data?.length === 0 && <Empty title="No approved specifications">Approve specs in the designer or repository first.</Empty>}
        {approved.data && approved.data.length > 0 && (
          <>
            <div className="chip-select" role="group" aria-label="Approved specifications">
              {approved.data.map((s) => (
                <label key={s.id} className={`chip ${selected.includes(s.id) ? "on" : ""}`}>
                  <input type="checkbox" checked={selected.includes(s.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, s.id] : selected.filter((x) => x !== s.id))} />
                  {s.name} <span className="muted small">({s.mode})</span>
                </label>
              ))}
            </div>
            <div className="button-row">
              <button onClick={() => setSelected(approved.data!.map((s) => s.id))}>Select all</button>
              <button onClick={() => setSelected([])}>Clear</button>
            </div>
            <RunLauncher specIds={selected} label="Run selected" />
          </>
        )}
      </Panel>
      <Panel title="Runs">
        <ErrorBox error={runs.error} />
        {runs.data?.length === 0 && <Empty title="No runs yet" />}
        {runs.data && runs.data.length > 0 && <RunsTable runs={runs.data} />}
      </Panel>
    </>
  );
}

export function RunsTable({ runs }: { runs: RunSummaryRow[] }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Run</th>
          <th>Status</th>
          <th>Specs</th>
          <th>Outcomes</th>
          <th>Duration</th>
          <th>Requested by</th>
          <th>Created</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => (
          <tr key={r.id}>
            <td>
              <a href={`#/execution/${r.id}`}>{r.id}</a>
            </td>
            <td>
              <Badge value={r.status} />
            </td>
            <td>{r.specIds.length}</td>
            <td>
              {r.summary
                ? Object.entries(r.summary.byOutcome).map(([k, v]) => (
                    <span key={k} className="outcome-count">
                      <Badge value={k} /> {v}
                    </span>
                  ))
                : r.error ?? "—"}
            </td>
            <td>{fmtMs(r.summary?.durationMs)}</td>
            <td>{r.requestedBy}</td>
            <td>{fmtDate(r.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RunView({ id }: { id: string }) {
  const run = useApi<RunDetail>(`/runs/${id}`);
  const running = !!run.data && !TERMINAL.includes(run.data.status);
  usePoll(run.reload, 1500, running);
  const [cancelErr, setCancelErr] = React.useState<unknown>();
  const r = run.data;
  return (
    <>
      <PageHeader title={`Run ${id}`} subtitle="Results are read from the engine's per-test result files and the Playwright JSON report.">
        <a className="button" href="#/execution">
          ← Execution center
        </a>
      </PageHeader>
      <ErrorBox error={run.error} />
      {!r && run.loading && <Loading />}
      {r && (
        <>
          <Panel>
            <div className="run-head">
              <div>
                <Badge value={r.status} /> {running && <Loading label={r.status === "queued" ? "Queued…" : "Executing in Chromium…"} />}
                {r.error && <p className="step-error">{r.error}</p>}
              </div>
              <dl className="facts">
                <dt>Specs</dt>
                <dd>{r.specIds.length}</dd>
                <dt>Started</dt>
                <dd>{fmtDate(r.startedAt)}</dd>
                <dt>Finished</dt>
                <dd>{fmtDate(r.finishedAt)}</dd>
                <dt>Duration</dt>
                <dd>{fmtMs(r.summary?.durationMs)}</dd>
                <dt>Options</dt>
                <dd>
                  <code>{JSON.stringify(r.options)}</code>
                </dd>
              </dl>
              <div className="links">
                {r.reportUrl && (
                  <a className="button primary" href={r.reportUrl} target="_blank" rel="noreferrer">
                    Playwright HTML report
                  </a>
                )}
                {r.summaryUrl && (
                  <a className="button" href={r.summaryUrl} target="_blank" rel="noreferrer">
                    JSON summary
                  </a>
                )}
                {r.logUrl && (
                  <a className="button" href={r.logUrl} target="_blank" rel="noreferrer">
                    Engine log
                  </a>
                )}
                {running && (
                  <button
                    className="reject"
                    onClick={async () => {
                      try {
                        await api(`/runs/${id}/cancel`, { body: {} });
                        run.reload();
                      } catch (e) {
                        setCancelErr(e);
                      }
                    }}
                  >
                    Cancel run
                  </button>
                )}
              </div>
            </div>
            {r.summary?.reportingError && <p className="warn">Reporting issue: {r.summary.reportingError}</p>}
            {r.summary && (
              <div className="outcome-strip">
                {Object.entries(r.summary.byOutcome).map(([k, v]) => (
                  <span key={k} className="outcome-count">
                    <Badge value={k} /> {v}
                  </span>
                ))}
              </div>
            )}
            <ErrorBox error={cancelErr} />
          </Panel>
          <Panel title={`Test results (${r.results.length})`}>
            {r.results.length === 0 ? <Empty title={running ? "Waiting for results…" : "No results were recorded"} /> : r.results.map((x, i) => <ResultCard key={i} r={x} />)}
          </Panel>
        </>
      )}
    </>
  );
}
