import type { RunSummaryRow } from "../api";
import { Badge, Empty, ErrorBox, Loading, PageHeader, Panel, useApi } from "../components";
import { RunsTable } from "./Execution";

interface Overview {
  outcomes: { outcome: string; mode: string; count: number }[];
}

export function ReportsPage() {
  const runs = useApi<RunSummaryRow[]>("/runs");
  const overview = useApi<Overview>("/overview");
  const modes = ["feature", "recording", "agent", "manual"];
  const outcomes = [...new Set((overview.data?.outcomes ?? []).map((o) => o.outcome))];
  const cell = (mode: string, outcome: string) => overview.data?.outcomes.find((o) => o.mode === mode && o.outcome === outcome)?.count ?? 0;

  return (
    <>
      <PageHeader title="Reports and run history" subtitle="All three creation modes report through the same result model, HTML report and JSON summary." />
      <Panel title="Outcomes by creation mode (persisted results)">
        <ErrorBox error={overview.error} />
        {overview.loading && !overview.data && <Loading />}
        {overview.data && outcomes.length === 0 && <Empty title="No results yet" />}
        {overview.data && outcomes.length > 0 && (
          <table className="table matrix">
            <thead>
              <tr>
                <th>Mode</th>
                {outcomes.map((o) => (
                  <th key={o}>
                    <Badge value={o} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {modes.map((m) => (
                <tr key={m}>
                  <td>{m}</td>
                  {outcomes.map((o) => (
                    <td key={o}>{cell(m, o) || ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="Run history">
        <ErrorBox error={runs.error} />
        {runs.data?.length === 0 && <Empty title="No runs yet" />}
        {runs.data && runs.data.length > 0 && <RunsTable runs={runs.data} />}
        <p className="muted">Open a run to reach its Playwright HTML report, JSON summary, engine log, screenshots, traces and optional video. All artefacts stay under the local artifacts directory.</p>
      </Panel>
    </>
  );
}
