import React from "react";
import { api, issuesOf } from "../api";
import { ErrorBox, useReviewer } from "../components";

export interface RunOptionsState {
  keepTestData: boolean;
  video: boolean;
  faultInjection: "none" | "locator-drift";
}

/** Starts a run through the controlled backend job model. The browser never runs commands itself. */
export function RunLauncher({ specIds, label = "Run approved", disabledReason }: { specIds: string[]; label?: string; disabledReason?: string }) {
  const [reviewer] = useReviewer();
  const [opts, setOpts] = React.useState<RunOptionsState>({ keepTestData: false, video: false, faultInjection: "none" });
  const [error, setError] = React.useState<unknown>();
  const [busy, setBusy] = React.useState(false);
  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      const { runId } = await api<{ runId: string }>("/runs", { body: { specIds, options: opts, requestedBy: reviewer.trim() || "studio-user" } });
      window.location.hash = `#/execution/${runId}`;
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="run-launcher">
      <div className="button-row">
        <button className="primary" disabled={busy || specIds.length === 0 || !!disabledReason} onClick={start}>
          {busy ? "Starting…" : `${label} (${specIds.length})`}
        </button>
        <label className="inline">
          <input type="checkbox" checked={opts.keepTestData} onChange={(e) => setOpts({ ...opts, keepTestData: e.target.checked })} /> Keep test data
        </label>
        <label className="inline">
          <input type="checkbox" checked={opts.video} onChange={(e) => setOpts({ ...opts, video: e.target.checked })} /> Record video on failure
        </label>
        <label className="inline">
          Fault injection
          <select value={opts.faultInjection} onChange={(e) => setOpts({ ...opts, faultInjection: e.target.value as RunOptionsState["faultInjection"] })}>
            <option value="none">none</option>
            <option value="locator-drift">locator-drift (demo shop UI variant B)</option>
          </select>
        </label>
      </div>
      {disabledReason && <p className="muted">{disabledReason}</p>}
      <ErrorBox error={error} issues={issuesOf(error)} />
    </div>
  );
}
