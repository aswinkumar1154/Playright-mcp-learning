import React from "react";
import { api, issuesOf, type Spec } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, Loading, ModeBadge, PageHeader, Panel, useApi } from "../components";
import { RunLauncher } from "./RunLauncher";
import { SpecEditor } from "./SpecEditor";

interface PlanResponse {
  planId: string;
  provider: string;
  model: string;
  notes: string[];
  specs: Spec[];
  rejected: { index: number; name: string; issues: { path: string; message: string }[] }[];
}

const EXAMPLE =
  "As a registered customer, log in, search for a product, add it to the cart, and verify the total. Check invalid login credentials, empty search results, product availability, quantity validation, and order persistence.";

export function DesignerPage() {
  const [feature, setFeature] = React.useState(EXAMPLE);
  const [provider, setProvider] = React.useState<string>("");
  const [plan, setPlan] = React.useState<PlanResponse>();
  const [specs, setSpecs] = React.useState<Spec[]>([]);
  const [selected, setSelected] = React.useState<string>();
  const [error, setError] = React.useState<unknown>();
  const [busy, setBusy] = React.useState(false);
  const providers = useApi<{ selected: string; providers: { kind: string; available: boolean; detail: string; sendsDataExternally: boolean }[] }>("/ai/providers");
  const history = useApi<{ id: string; feature: string; provider: string; status: string; specCount: number; rejectedCount: number; createdAt: string }[]>("/plans", [plan?.planId]);

  React.useEffect(() => {
    if (providers.data && !provider) setProvider(providers.data.selected);
  }, [providers.data, provider]);

  async function generate() {
    setBusy(true);
    setError(undefined);
    try {
      const res = await api<PlanResponse>("/plans", { body: { feature, targetId: "demo-shop", provider: provider || undefined } });
      setPlan(res);
      setSpecs(res.specs);
      setSelected(res.specs[0]?.id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function openPlan(id: string) {
    setError(undefined);
    try {
      const p = await api<{ id: string; provider: string; model: string; validation_issues: PlanResponse["rejected"]; specs: Spec[] }>(`/plans/${id}`);
      setPlan({ planId: p.id, provider: p.provider, model: p.model, notes: [], specs: p.specs, rejected: p.validation_issues });
      setSpecs(p.specs);
      setSelected(p.specs[0]?.id);
    } catch (e) {
      setError(e);
    }
  }

  const current = specs.find((s) => s.id === selected);
  const approved = specs.filter((s) => s.approval.state === "approved").map((s) => s.id);
  const providerInfo = providers.data?.providers.find((p) => p.kind === provider);

  return (
    <>
      <PageHeader title="Feature-to-test designer" subtitle="Mode A · Describe a feature in plain English. Generated scenarios are drafts until a reviewer approves them." />
      <Panel title="1 · Describe the feature" id="describe">
        <label htmlFor="feature">Feature description</label>
        <textarea id="feature" rows={4} value={feature} onChange={(e) => setFeature(e.target.value)} maxLength={4000} />
        <div className="button-row">
          <label className="inline">
            AI provider
            <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="AI provider">
              {(providers.data?.providers ?? []).map((p) => (
                <option key={p.kind} value={p.kind} disabled={!p.available}>
                  {p.kind === "mock"
                    ? "Mock (deterministic, offline)"
                    : p.kind === "local"
                    ? "Local LLM"
                    : p.kind === "hosted"
                    ? "Hosted LLM (sends data externally)"
                    : p.kind === "free"
                    ? "FreeLLMAPI (OpenAI-compatible)"
                    : p.kind}
                  {!p.available ? " — unavailable" : ""}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" onClick={generate} disabled={busy || feature.trim().length < 20}>
            {busy ? "Generating…" : "Generate test plan"}
          </button>
          <span className="muted">{providerInfo?.detail}</span>
        </div>
        {(providerInfo?.sendsDataExternally || providerInfo?.kind === "free") && (
          <p className="warn">
            {providerInfo?.kind === "free"
              ? "FreeLLMAPI sends the feature text and element catalogue to the configured OpenAI-compatible endpoint."
              : "The hosted provider sends the feature text and element catalogue to an external service."}
          </p>
        )}
        <ErrorBox error={error} issues={issuesOf(error)} />
      </Panel>

      {plan && (
        <Panel
          title={`2 · Review scenarios (${specs.length})`}
          id="review"
          actions={
            <span className="muted">
              Plan <code>{plan.planId}</code> · {plan.provider === "mock" ? "Mock AI" : plan.provider} / {plan.model}
            </span>
          }
        >
          {plan.notes.map((n, i) => (
            <p key={i} className="muted">
              {n}
            </p>
          ))}
          {plan.rejected.length > 0 && (
            <div className="error-box" role="alert">
              <strong>{plan.rejected.length} generated scenario(s) failed schema validation and were not stored:</strong>
              <ul>
                {plan.rejected.map((r) => (
                  <li key={r.index}>
                    {r.name}: {r.issues.slice(0, 3).map((i) => `${i.path} ${i.message}`).join("; ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {specs.length === 0 ? (
            <Empty title="No valid scenarios" />
          ) : (
            <div className="split">
              <ul className="scenario-list" aria-label="Generated scenarios">
                {specs.map((s) => (
                  <li key={s.id}>
                    <button className={`scenario ${s.id === selected ? "active" : ""}`} onClick={() => setSelected(s.id)} aria-current={s.id === selected}>
                      <span className="scenario-name">{s.name}</span>
                      <span>
                        <span className={`badge cat-${s.category}`}>{s.category}</span> <Badge value={s.approval.state} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div>{current && <SpecEditor spec={current} onChanged={(s) => setSpecs(specs.map((x) => (x.id === s.id ? s : x)))} />}</div>
            </div>
          )}
        </Panel>
      )}

      {plan && specs.length > 0 && (
        <Panel title="3 · Execute approved scenarios" id="execute">
          <RunLauncher specIds={approved} label="Run approved scenarios" disabledReason={approved.length === 0 ? "Approve at least one scenario to run it." : undefined} />
        </Panel>
      )}

      <Panel title="Plan history">
        {history.loading && !history.data && <Loading />}
        {history.data?.length === 0 && <Empty title="No plans generated yet" />}
        {history.data && history.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Plan</th>
                <th>Feature</th>
                <th>Provider</th>
                <th>Status</th>
                <th>Specs</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {history.data.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button className="link" onClick={() => openPlan(p.id)}>
                      {p.id}
                    </button>
                  </td>
                  <td className="clip">{p.feature}</td>
                  <td>
                    <ModeBadge mode="feature" /> {p.provider}
                  </td>
                  <td>{p.status}</td>
                  <td>
                    {p.specCount}
                    {p.rejectedCount > 0 && ` (+${p.rejectedCount} rejected)`}
                  </td>
                  <td>{fmtDate(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
