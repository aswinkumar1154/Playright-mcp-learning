import React from "react";
import { api, issuesOf, TERMINAL, type RunSummaryRow, type Spec } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, fmtMs, Loading, PageHeader, Panel, useApi, usePoll } from "../components";

interface Observation {
  url: string;
  pageId: string;
  depth: number;
  title: string;
  headings: string[];
  links: { name: string; href: string }[];
  controls: { role?: string; name?: string; testId?: string; enabled: boolean }[];
  blockedActions: { control: string; reason: string }[];
  probes: { action: string; observed: string }[];
  injectionWarnings: string[];
  screenshot?: string;
}
interface Proposal {
  rationale: string;
  evidence: string[];
  evidenceLevel: string;
  spec?: Spec;
  issues?: { path: string; message: string }[];
}
interface Exploration {
  id: string;
  status: string;
  config: Record<string, unknown>;
  observations: Observation[];
  proposals: Proposal[];
  stats: { pages?: number; actions?: number; durationMs?: number; limits?: string[]; blockedRequests?: number };
  error: string | null;
  createdAt: string;
}

export function AgentPage() {
  const [config, setConfig] = React.useState({ startPath: "#/products", maxPages: 6, maxActions: 30, maxDepth: 2, maxDurationMs: 60000 });
  const [current, setCurrent] = React.useState<Exploration>();
  const [error, setError] = React.useState<unknown>();
  const [accepted, setAccepted] = React.useState<Record<number, string>>({});
  const list = useApi<{ id: string; status: string; proposalCount: number; stats: Exploration["stats"]; createdAt: string }[]>("/explorations", [current?.status]);
  const runs = useApi<RunSummaryRow[]>("/runs");

  const running = current?.status === "running";
  const poll = React.useCallback(() => {
    if (current) api<Exploration>(`/explorations/${current.id}`).then(setCurrent).catch(() => undefined);
  }, [current]);
  usePoll(poll, 1500, running);

  async function start() {
    setError(undefined);
    setAccepted({});
    try {
      const r = await api<{ id: string }>("/explorations", { body: { targetId: "demo-shop", ...config, allowStateChange: false } });
      setCurrent({ id: r.id, status: "running", config, observations: [], proposals: [], stats: {}, error: null, createdAt: new Date().toISOString() });
    } catch (e) {
      setError(e);
    }
  }
  async function open(id: string) {
    setAccepted({});
    setCurrent(await api<Exploration>(`/explorations/${id}`));
  }
  async function accept(index: number) {
    setError(undefined);
    try {
      const spec = await api<Spec>(`/explorations/${current!.id}/accept`, { body: { index } });
      setAccepted({ ...accepted, [index]: spec.id });
    } catch (e) {
      setError(e);
    }
  }

  const agentRuns = (runs.data ?? []).filter((r) => TERMINAL.includes(r.status)).slice(0, 5);

  return (
    <>
      <PageHeader title="Agentic exploration" subtitle="Mode C · A bounded, read-only agent explores the allowlisted demo shop and proposes evidence-backed scenarios for human review." />
      <Panel title="Exploration limits">
        <div className="limits">
          <label>
            Start page
            <select value={config.startPath} onChange={(e) => setConfig({ ...config, startPath: e.target.value })}>
              <option value="#/products">#/products</option>
              <option value="#/login">#/login</option>
              <option value="#/cart">#/cart</option>
            </select>
          </label>
          <label>
            Max pages
            <input type="number" min={1} max={20} value={config.maxPages} onChange={(e) => setConfig({ ...config, maxPages: Number(e.target.value) })} />
          </label>
          <label>
            Max actions
            <input type="number" min={1} max={100} value={config.maxActions} onChange={(e) => setConfig({ ...config, maxActions: Number(e.target.value) })} />
          </label>
          <label>
            Max depth
            <input type="number" min={0} max={4} value={config.maxDepth} onChange={(e) => setConfig({ ...config, maxDepth: Number(e.target.value) })} />
          </label>
          <label>
            Max duration (ms)
            <input type="number" min={5000} max={180000} step={5000} value={config.maxDurationMs} onChange={(e) => setConfig({ ...config, maxDurationMs: Number(e.target.value) })} />
          </label>
        </div>
        <p className="muted">
          Read-only: non-GET API calls are blocked, state-changing controls (sign in, add to cart, place order…) are never activated, only allowlisted hosts are reachable, and page text is treated as untrusted data.
        </p>
        <button className="primary" onClick={start} disabled={running}>
          {running ? "Exploring…" : "Start exploration"}
        </button>
        <ErrorBox error={error} issues={issuesOf(error)} />
      </Panel>

      {current && (
        <Panel title={`Exploration ${current.id}`} actions={<Badge value={current.status === "running" ? "running" : current.status} />}>
          {running && <Loading label="Exploring within limits…" />}
          {current.error && <p className="step-error">{current.error}</p>}
          {current.stats.pages !== undefined && (
            <p>
              {current.stats.pages} page(s) · {current.stats.actions} action(s) · {fmtMs(current.stats.durationMs)} · {current.stats.blockedRequests ?? 0} request(s) blocked
              {current.stats.limits?.length ? ` · limits: ${current.stats.limits.join("; ")}` : ""}
            </p>
          )}
          {current.observations.length > 0 && (
            <details>
              <summary>Observed evidence ({current.observations.length} pages)</summary>
              <div className="observations">
                {current.observations.map((o, i) => (
                  <article key={i} className="observation">
                    <h4>
                      {o.pageId} <span className="muted small">depth {o.depth}</span>
                    </h4>
                    <p className="muted small">{o.url}</p>
                    <p>Headings: {o.headings.join(" · ") || "—"}</p>
                    <p>
                      {o.controls.length} controls · {o.links.length} links
                    </p>
                    {o.probes.map((p, n) => (
                      <p key={n} className="small">
                        Probe {p.action} → “{p.observed}”
                      </p>
                    ))}
                    {o.blockedActions.length > 0 && <p className="small warn">Blocked: {o.blockedActions.map((b) => b.control).join(", ")}</p>}
                    {o.injectionWarnings.map((w, n) => (
                      <p key={n} className="small warn">
                        {w}
                      </p>
                    ))}
                    {o.screenshot && <img className="shot" src={`/api/studio/artifacts/${o.screenshot}`} alt={`Screenshot of ${o.pageId}`} />}
                  </article>
                ))}
              </div>
            </details>
          )}
          <h3>Proposed scenarios ({current.proposals.length})</h3>
          {current.status === "completed" && current.proposals.length === 0 && <Empty title="No evidence-backed scenarios were found within the limits" />}
          <ul className="proposals">
            {current.proposals.map((p, i) => (
              <li key={i} className="proposal">
                <div>
                  <strong>{p.spec?.name ?? "Invalid proposal"}</strong> {p.spec && <span className={`badge cat-${p.spec.category}`}>{p.spec.category}</span>}
                  <p className="small">{p.rationale}</p>
                  <details>
                    <summary>Evidence and steps</summary>
                    <ul className="small">
                      {p.evidence.map((e, n) => (
                        <li key={n}>{e}</li>
                      ))}
                    </ul>
                    {p.spec && <pre className="code-block small">{JSON.stringify(p.spec.steps, null, 2)}</pre>}
                    {p.issues && <ErrorBox issues={p.issues} />}
                  </details>
                </div>
                <div>
                  {accepted[i] ? (
                    <a href={`#/repository/${accepted[i]}`}>In repository → review &amp; approve</a>
                  ) : (
                    <button onClick={() => accept(i)} disabled={!p.spec}>
                      Add to repository (draft)
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Diagnose executed agent scenarios">
        <p className="muted">
          After approval, agent scenarios run through the shared engine. Each failure is classified (application defect, locator failure, ambiguous locator, synchronisation, invalid data, API/DB failure, infrastructure) with
          the evidence used. The agent may propose locator repairs; it never changes business assertions.
        </p>
        {agentRuns.length === 0 ? <Empty title="No finished runs yet" /> : (
          <ul className="plain">
            {agentRuns.map((r) => (
              <li key={r.id}>
                <a href={`#/execution/${r.id}`}>{r.id}</a> <Badge value={r.status} /> <span className="muted">{fmtDate(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Exploration history">
        {list.data?.length === 0 && <Empty title="No explorations yet" />}
        {list.data && list.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Exploration</th>
                <th>Status</th>
                <th>Pages</th>
                <th>Proposals</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((x) => (
                <tr key={x.id}>
                  <td>
                    <button className="link" onClick={() => open(x.id)}>
                      {x.id}
                    </button>
                  </td>
                  <td>
                    <Badge value={x.status} />
                  </td>
                  <td>{x.stats?.pages ?? "—"}</td>
                  <td>{x.proposalCount}</td>
                  <td>{fmtDate(x.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
