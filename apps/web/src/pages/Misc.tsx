import React from "react";
import { api, issuesOf, type SpecSummary } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, Loading, ModeBadge, PageHeader, Panel, useApi, useReviewer } from "../components";
import { RunLauncher } from "./RunLauncher";

// ---------------------------------------------------------------- API testing
export function ApiTestingPage() {
  const [method, setMethod] = React.useState("GET");
  const [path, setPath] = React.useState("/api/products");
  const [body, setBody] = React.useState('{\n  "customerName": "Console Check",\n  "productId": 1,\n  "quantity": 0\n}');
  const [resp, setResp] = React.useState<{ status: number; durationMs: number; body: unknown; testTag: string }>();
  const [error, setError] = React.useState<unknown>();
  const specs = useApi<SpecSummary[]>("/specs?search=");
  const apiSpecs = (specs.data ?? []).filter((s) => s.tags.includes("api"));
  async function send() {
    setError(undefined);
    setResp(undefined);
    try {
      let parsed: unknown;
      if (method !== "GET" && body.trim()) parsed = JSON.parse(body);
      setResp(await api("/api-console", { body: { method, path, body: parsed } }));
    } catch (e) {
      setError(e);
    }
  }
  return (
    <>
      <PageHeader title="API testing" subtitle="Structured API assertions run inside specs via the shared engine. The console sends single requests to the allowlisted demo API." />
      <Panel title="Request console">
        <div className="button-row">
          <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="HTTP method">
            {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <input className="grow code" value={path} onChange={(e) => setPath(e.target.value)} aria-label="Request path" />
          <button className="primary" onClick={send}>
            Send
          </button>
        </div>
        {method !== "GET" && (
          <label>
            JSON body
            <textarea className="code" rows={6} value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} />
          </label>
        )}
        <p className="muted small">Requests are tagged with a console test id so created rows are identifiable as test data. Studio endpoints and non-allowlisted hosts are rejected.</p>
        <ErrorBox error={error} issues={issuesOf(error)} />
        {resp && (
          <div className="response">
            <p>
              <Badge value={resp.status < 400 ? "passed" : "failed"} kind={resp.status < 400 ? "passed" : "failed"} /> HTTP {resp.status} · {resp.durationMs} ms · tag <code>{resp.testTag}</code>
            </p>
            <pre className="code-block">{JSON.stringify(resp.body, null, 2)}</pre>
          </div>
        )}
      </Panel>
      <Panel title={`API specifications (${apiSpecs.length})`}>
        {specs.loading && !specs.data && <Loading />}
        {apiSpecs.length === 0 ? (
          <Empty title="No API-tagged specs">Generate a plan that mentions API behaviour, e.g. “invalid product id” or “missing fields”.</Empty>
        ) : (
          <>
            <ul className="plain">
              {apiSpecs.map((s) => (
                <li key={s.id}>
                  <a href={`#/repository/${s.id}`}>{s.name}</a> <ModeBadge mode={s.mode} /> <Badge value={s.approvalState} /> <Badge value={s.lastOutcome} />
                </li>
              ))}
            </ul>
            <RunLauncher specIds={apiSpecs.filter((s) => s.approvalState === "approved").map((s) => s.id)} label="Run approved API specs" />
          </>
        )}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- data & database
export function DataPage() {
  const summary = useApi<{ products: { id: number; name: string; sku: string; price: number; stock: number }[]; orderCount: number; testOwnedOrders: number }>("/data/summary");
  const files = useApi<string[]>("/data/files");
  const queries = useApi<{ name: string; description: string; params: string[] }[]>("/data/queries");
  const [file, setFile] = React.useState<{ name: string; rows: Record<string, unknown>[] }>();
  const [q, setQ] = React.useState("productBySku");
  const [params, setParams] = React.useState<Record<string, string>>({ sku: "LAPTOP-PRO" });
  const [rows, setRows] = React.useState<Record<string, unknown>[]>();
  const [error, setError] = React.useState<unknown>();
  const current = queries.data?.find((x) => x.name === q);

  async function runQuery() {
    setError(undefined);
    try {
      const typed = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, /^\d+$/.test(v) ? Number(v) : v]));
      setRows((await api<{ rows: Record<string, unknown>[] }>("/data/query", { body: { name: q, params: typed } })).rows);
    } catch (e) {
      setError(e);
    }
  }

  return (
    <>
      <PageHeader title="Test data and database verification" subtitle="Deterministic seed data, JSON/CSV data providers, and allowlisted parameterised verification queries. Credentials stay on the server." />
      <div className="grid2">
        <Panel title="Seeded catalogue">
          <ErrorBox error={summary.error} />
          {summary.data && (
            <>
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>SKU</th>
                    <th>Name</th>
                    <th>Price</th>
                    <th>Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.data.products.map((p) => (
                    <tr key={p.id}>
                      <td>{p.id}</td>
                      <td>
                        <code>{p.sku}</code>
                      </td>
                      <td>{p.name}</td>
                      <td>{Number(p.price).toFixed(2)}</td>
                      <td>{p.stock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted">
                {summary.data.orderCount} order(s) in total, {summary.data.testOwnedOrders} owned by test runs (tagged; removed by run-tag cleanup unless “keep test data” is set).
              </p>
            </>
          )}
        </Panel>
        <Panel title="Data providers (tests/data)">
          {files.data?.length === 0 && <Empty title="No data files" />}
          <ul className="plain">
            {files.data?.map((f) => (
              <li key={f}>
                <button className="link" onClick={async () => setFile(await api(`/data/files/${f}`))}>
                  {f}
                </button>
              </li>
            ))}
          </ul>
          {file && (
            <>
              <h3>{file.name}</h3>
              <pre className="code-block small">{JSON.stringify(file.rows, null, 2)}</pre>
              <p className="muted small">
                Reference from a spec with <code>{`"dataProvider": { "kind": "${file.name.endsWith(".csv") ? "csv" : "json"}", "file": "${file.name}" }`}</code> and use values as <code>{"{{param.column}}"}</code>.
              </p>
            </>
          )}
        </Panel>
      </div>
      <Panel title="Database verification query (read-only, allowlisted)">
        <div className="button-row">
          <select
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setParams({});
              setRows(undefined);
            }}
            aria-label="Named query"
          >
            {queries.data?.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name} — {x.description}
              </option>
            ))}
          </select>
          {current?.params.map((p) => (
            <label key={p} className="inline">
              {p}
              <input value={params[p] ?? ""} onChange={(e) => setParams({ ...params, [p]: e.target.value })} />
            </label>
          ))}
          <button className="primary" onClick={runQuery}>
            Run query
          </button>
        </div>
        <ErrorBox error={error} />
        {rows && (rows.length === 0 ? <Empty title="No rows" /> : <pre className="code-block small">{JSON.stringify(rows, null, 2)}</pre>)}
        <p className="muted small">Specs use the same named queries in <code>dbVerify</code> steps; PostgreSQL is queried independently of the API response.</p>
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- AI providers
export function AiPage() {
  const [reviewer] = useReviewer();
  const p = useApi<{ selected: string; providers: { kind: string; available: boolean; model: string; detail: string; sendsDataExternally: boolean }[] }>("/ai/providers");
  const [error, setError] = React.useState<unknown>();
  async function select(kind: string) {
    setError(undefined);
    try {
      await api("/ai/settings", { method: "PUT", body: { provider: kind, reviewer } });
      p.reload();
    } catch (e) {
      setError(e);
    }
  }
  const names: Record<string, string> = { mock: "Mock provider (default)", local: "Local LLM (Ollama-compatible)", hosted: "Hosted LLM (OpenAI-compatible)" };
  return (
    <>
      <PageHeader title="Local AI provider settings" subtitle="The deterministic mock is the default. Every provider's output is validated against the canonical schema; there is never a silent fallback." />
      <ErrorBox error={error} />
      {p.loading && !p.data && <Loading />}
      <div className="provider-cards">
        {p.data?.providers.map((x) => (
          <article key={x.kind} className={`provider ${p.data!.selected === x.kind ? "selected" : ""}`}>
            <h2>{names[x.kind]}</h2>
            <p>
              <Badge value={x.available ? "passed" : "skipped"} kind={x.available ? "passed" : "skipped"} /> {x.available ? "Available" : "Unavailable"} {x.model && <code>{x.model}</code>}
            </p>
            <p className="small">{x.detail}</p>
            <p className={x.sendsDataExternally ? "warn small" : "muted small"}>{x.sendsDataExternally ? "Sends the feature text and element catalogue to an external service." : "No data leaves this machine."}</p>
            {p.data!.selected === x.kind ? (
              <strong>Selected</strong>
            ) : (
              <button disabled={!reviewer.trim() || (x.kind === "hosted" && !x.available)} onClick={() => select(x.kind)}>
                Use {x.kind}
              </button>
            )}
          </article>
        ))}
      </div>
      <Panel title="Configuration">
        <p>
          Providers are configured through server environment variables (see <code>.env.example</code> and <code>docs/AI_PROVIDERS.md</code>). Local LLM: <code>LOCAL_LLM_BASE_URL</code>, <code>LOCAL_LLM_MODEL</code> — models are never downloaded automatically. Hosted LLM:
          requires <code>HOSTED_LLM_ENABLED=true</code>, <code>HOSTED_LLM_BASE_URL</code> (HTTPS), <code>HOSTED_LLM_MODEL</code>, <code>HOSTED_LLM_API_KEY</code>.
        </p>
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- settings
export function SettingsPage() {
  const s = useApi<{
    allowedHosts: string[];
    targets: { id: string; baseUrl: string; apiBaseUrl: string; allowStateChange: boolean }[];
    artifactsDir: string;
    runConcurrency: number;
    recorderHeadless: boolean;
    ai: Record<string, unknown>;
    database: string;
  }>("/settings");
  const audit = useApi<{ id: number; entityType: string; entityId: string; action: string; actor: string; createdAt: string }[]>("/audit?limit=40");
  return (
    <>
      <PageHeader title="Application and execution settings" subtitle="Read-only view of the server configuration. Change values in the server environment and restart the API." />
      <ErrorBox error={s.error} />
      {s.data && (
        <div className="grid2">
          <Panel title="Targets and allowlist">
            <dl className="facts">
              <dt>Allowed hosts</dt>
              <dd>{s.data.allowedHosts.join(", ")}</dd>
              {s.data.targets.map((t) => (
                <React.Fragment key={t.id}>
                  <dt>{t.id}</dt>
                  <dd>
                    UI {t.baseUrl}
                    <br />
                    API {t.apiBaseUrl}
                    <br />
                    State-changing tests {t.allowStateChange ? "permitted (local demo environment)" : "blocked"}
                  </dd>
                </React.Fragment>
              ))}
            </dl>
          </Panel>
          <Panel title="Execution">
            <dl className="facts">
              <dt>Artifacts</dt>
              <dd>
                <code>{s.data.artifactsDir}</code>
              </dd>
              <dt>Concurrent runs</dt>
              <dd>{s.data.runConcurrency}</dd>
              <dt>Recorder headless</dt>
              <dd>{String(s.data.recorderHeadless)}</dd>
              <dt>Database</dt>
              <dd>{s.data.database}</dd>
              <dt>AI</dt>
              <dd>
                <code>{JSON.stringify(s.data.ai)}</code>
              </dd>
            </dl>
          </Panel>
        </div>
      )}
      <Panel title="Audit trail (latest 40)">
        {audit.data?.length === 0 && <Empty title="No audit entries" />}
        {audit.data && audit.data.length > 0 && (
          <table className="table small">
            <thead>
              <tr>
                <th>When</th>
                <th>Entity</th>
                <th>Action</th>
                <th>Actor</th>
              </tr>
            </thead>
            <tbody>
              {audit.data.map((a) => (
                <tr key={a.id}>
                  <td>{fmtDate(a.createdAt)}</td>
                  <td>
                    {a.entityType} <code>{a.entityId}</code>
                  </td>
                  <td>{a.action}</td>
                  <td>{a.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
