import React from "react";
import { api, ApiError, issuesOf, type RunResult, type StepResult } from "./api";

export function useReviewer(): [string, (v: string) => void] {
  const [name, setName] = React.useState(() => window.localStorage.getItem("studio.reviewer") ?? "");
  const set = (v: string) => {
    setName(v);
    window.localStorage.setItem("studio.reviewer", v);
    window.dispatchEvent(new Event("studio-reviewer"));
  };
  React.useEffect(() => {
    const on = () => setName(window.localStorage.getItem("studio.reviewer") ?? "");
    window.addEventListener("studio-reviewer", on);
    return () => window.removeEventListener("studio-reviewer", on);
  }, []);
  return [name, set];
}

/** Loads data from the Studio API with loading/error state and a manual reload. */
export function useApi<T>(path: string | null, deps: unknown[] = []): { data: T | undefined; error: string; loading: boolean; reload: () => void } {
  const [data, setData] = React.useState<T>();
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    api<T>(path)
      .then((d) => {
        if (alive) {
          setData(d);
          setError("");
        }
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

export function usePoll(fn: () => void, ms: number, active: boolean) {
  React.useEffect(() => {
    if (!active) return;
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [fn, ms, active]);
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

export function Panel({ title, children, actions, id }: { title?: string; children: React.ReactNode; actions?: React.ReactNode; id?: string }) {
  return (
    <section className="panel" aria-labelledby={title && id ? id : undefined}>
      {(title || actions) && (
        <div className="panel-head">
          {title && <h2 id={id}>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p className="loading" role="status">
      <span className="spinner" aria-hidden="true" /> {label}
    </p>
  );
}

export function ErrorBox({ error, issues }: { error?: unknown; issues?: { path?: string; message: string }[] }) {
  if (!error && !issues?.length) return null;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const list = issues ?? (error ? issuesOf(error) : []);
  return (
    <div className="error-box" role="alert">
      {message && <strong>{message}</strong>}
      {error instanceof ApiError && error.status === 0 && <p>API unreachable.</p>}
      {list.length > 0 && (
        <ul>
          {list.map((i, n) => (
            <li key={n}>
              {i.path && <code>{i.path}</code>} {i.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

const OUTCOME_LABEL: Record<string, string> = {
  passed: "Passed",
  failed: "Failed",
  flaky: "Passed on retry",
  passed_after_approved_repair: "Passed after approved repair",
  needs_review: "Needs review",
  infrastructure_error: "Infrastructure error",
  skipped: "Skipped",
  not_run: "Not run",
  completed: "Completed",
  running: "Running",
  queued: "Queued",
  cancelled: "Cancelled",
  draft: "Draft",
  approved: "Approved",
  rejected: "Rejected",
  pending: "Pending",
  superseded: "Superseded"
};

export function Badge({ value, kind }: { value: string | null | undefined; kind?: string }) {
  if (!value) return <span className="badge muted">—</span>;
  return <span className={`badge b-${kind ?? value}`}>{OUTCOME_LABEL[value] ?? value}</span>;
}

export function ModeBadge({ mode }: { mode: string }) {
  const label: Record<string, string> = { feature: "A · Feature", recording: "B · Recording", agent: "C · Agent", manual: "Manual" };
  return <span className={`badge mode-${mode}`}>{label[mode] ?? mode}</span>;
}

export function fmtDate(s: string | null | undefined): string {
  if (!s) return "—";
  return new Date(s).toLocaleString();
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function ReviewerField() {
  const [name, setName] = useReviewer();
  return (
    <label className="reviewer">
      Reviewer
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Reviewer name" maxLength={100} />
    </label>
  );
}

export function StepTable({ steps }: { steps: StepResult[] }) {
  return (
    <table className="table steps">
      <thead>
        <tr>
          <th>#</th>
          <th>Step</th>
          <th>Status</th>
          <th>Detail</th>
          <th>Time</th>
        </tr>
      </thead>
      <tbody>
        {steps.map((s) => (
          <tr key={s.index} className={`row-${s.status}`}>
            <td>{s.index + 1}</td>
            <td>
              <code className="type">{s.type}</code> {s.description}
            </td>
            <td>
              <Badge value={s.status === "passed" ? "passed" : s.status === "failed" ? "failed" : "skipped"} />
            </td>
            <td>
              {s.detail}
              {s.repaired && (
                <div className="repair-note">
                  Locator repaired (approved): <code>{s.repaired.from}</code> → <code>{s.repaired.to}</code>
                </div>
              )}
              {s.error && (
                <div className="step-error">
                  <strong>{s.error.category}</strong>: {s.error.message}
                </div>
              )}
              {s.evidence !== undefined && (
                <details>
                  <summary>Evidence</summary>
                  <pre>{JSON.stringify(s.evidence, null, 2)}</pre>
                </details>
              )}
            </td>
            <td>{fmtMs(s.durationMs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ResultCard({ r }: { r: RunResult }) {
  const [open, setOpen] = React.useState(r.outcome !== "passed");
  return (
    <article className={`result result-${r.outcome}`}>
      <header>
        <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "▾" : "▸"} {r.title}
        </button>
        <span className="result-meta">
          <ModeBadge mode={r.mode} /> <Badge value={r.outcome} /> <span className="muted">{fmtMs(r.durationMs)}</span>
          {r.retryCount > 0 && <span className="muted"> · {r.retryCount} retr{r.retryCount === 1 ? "y" : "ies"}</span>}
        </span>
      </header>
      {open && (
        <div className="result-body">
          <p className="muted">
            Spec <a href={`#/repository/${r.specId}`}>{r.specId}</a> v{r.specVersion}
            {r.parameterIndex > 0 && ` · parameter set #${r.parameterIndex + 1}`}
          </p>
          {r.error && <p className="step-error">{r.error}</p>}
          {r.diagnosis?.category && (
            <div className="diagnosis">
              <h4>Diagnosis: {r.diagnosis.category.replace(/_/g, " ")}</h4>
              <p>{r.diagnosis.guidance}</p>
              {Array.isArray((r.diagnosis.details as { proposals?: unknown[] })?.proposals) && (
                <p>
                  Locator repair proposals were recorded: <a href="#/locators">review them in Locator intelligence</a>.
                </p>
              )}
            </div>
          )}
          {r.diagnosis?.repairs && r.diagnosis.repairs.length > 0 && (
            <div className="diagnosis repair">
              <h4>Approved locator repair used</h4>
              <ul>
                {r.diagnosis.repairs.map((x, i) => (
                  <li key={i}>
                    {x.element}: <code>{x.from}</code> failed → <code>{x.to}</code> (revalidation confidence {x.revalidationConfidence.toFixed(2)})
                  </li>
                ))}
              </ul>
            </div>
          )}
          {r.diagnosis?.cleanup && (
            <p className="muted">
              Cleanup ({r.diagnosis.cleanup.strategy}):{" "}
              {r.diagnosis.cleanup.deletedRows !== undefined ? `${r.diagnosis.cleanup.deletedRows} test-owned row(s) removed` : r.diagnosis.cleanup.skipped ?? r.diagnosis.cleanup.error}
            </p>
          )}
          {r.steps.length > 0 ? <StepTable steps={r.steps} /> : <p className="muted">No step results were produced.</p>}
          {r.artifacts.length > 0 && (
            <div className="artifacts">
              <h4>Evidence</h4>
              <ul>
                {r.artifacts.map((a, i) => (
                  <li key={i}>
                    <a href={`/api/studio/artifacts/${a.path}`} target="_blank" rel="noreferrer">
                      {a.name}
                    </a>{" "}
                    <span className="muted">({a.contentType})</span>
                    {a.contentType === "image/png" && <img src={`/api/studio/artifacts/${a.path}`} alt={`Screenshot: ${r.title}`} className="shot" />}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
