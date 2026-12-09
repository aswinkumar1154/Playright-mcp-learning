import React from "react";
import { api, issuesOf, type Spec } from "../api";
import { Badge, ErrorBox, ModeBadge, useReviewer } from "../components";

/** Editable scenario review: business fields + validated step JSON, approval, and run. */
export function SpecEditor({ spec, onChanged, compact }: { spec: Spec; onChanged: (s: Spec) => void; compact?: boolean }) {
  const [reviewer] = useReviewer();
  const [name, setName] = React.useState(spec.name);
  const [objective, setObjective] = React.useState(spec.objective);
  const [outcomes, setOutcomes] = React.useState(spec.expectedOutcomes.join("\n"));
  const [priority, setPriority] = React.useState(spec.priority);
  const [category, setCategory] = React.useState(spec.category);
  const [stepsJson, setStepsJson] = React.useState(JSON.stringify(spec.steps, null, 2));
  const [paramsJson, setParamsJson] = React.useState(spec.parameters ? JSON.stringify(spec.parameters, null, 2) : "");
  const [comment, setComment] = React.useState("");
  const [error, setError] = React.useState<unknown>();
  const [issues, setIssues] = React.useState<{ path?: string; message: string }[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");

  React.useEffect(() => {
    setName(spec.name);
    setObjective(spec.objective);
    setOutcomes(spec.expectedOutcomes.join("\n"));
    setPriority(spec.priority);
    setCategory(spec.category);
    setStepsJson(JSON.stringify(spec.steps, null, 2));
    setParamsJson(spec.parameters ? JSON.stringify(spec.parameters, null, 2) : "");
  }, [spec]);

  const dirty =
    name !== spec.name ||
    objective !== spec.objective ||
    outcomes !== spec.expectedOutcomes.join("\n") ||
    priority !== spec.priority ||
    category !== spec.category ||
    stepsJson !== JSON.stringify(spec.steps, null, 2) ||
    paramsJson !== (spec.parameters ? JSON.stringify(spec.parameters, null, 2) : "");

  function buildCandidate(): Spec | undefined {
    try {
      const steps = JSON.parse(stepsJson);
      const parameters = paramsJson.trim() ? JSON.parse(paramsJson) : undefined;
      return {
        ...spec,
        name,
        objective,
        priority,
        category,
        expectedOutcomes: outcomes.split("\n").map((s) => s.trim()).filter(Boolean),
        steps,
        parameters
      };
    } catch (e) {
      setIssues([{ path: "steps/parameters", message: `JSON syntax error: ${(e as Error).message}` }]);
      return undefined;
    }
  }

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    setIssues([]);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e);
      setIssues(issuesOf(e));
    } finally {
      setBusy(false);
    }
  }

  const needReviewer = !reviewer.trim();

  return (
    <div className="spec-editor">
      <div className="spec-meta">
        <ModeBadge mode={spec.mode} /> <Badge value={spec.approval.state} /> <span className="muted">v{spec.version}</span>{" "}
        <code className="muted">{spec.id}</code>
        {spec.approval.reviewer && (
          <span className="muted">
            {" "}
            · {spec.approval.state} by {spec.approval.reviewer}
          </span>
        )}
        {spec.policy.mutatesState && <span className="badge b-warn">Changes state · cleanup: {spec.cleanup.strategy}</span>}
      </div>
      <div className="grid2">
        <label>
          Scenario name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
        </label>
        <div className="grid2">
          <label>
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {["positive", "negative", "boundary", "regression", "smoke"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              {["critical", "high", "medium", "low"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <label>
        Business objective
        <textarea rows={2} value={objective} onChange={(e) => setObjective(e.target.value)} />
      </label>
      <label>
        Expected outcomes (one per line)
        <textarea rows={3} value={outcomes} onChange={(e) => setOutcomes(e.target.value)} />
      </label>
      {!compact && spec.preconditions.length > 0 && (
        <p className="muted">
          <strong>Preconditions:</strong> {spec.preconditions.join("; ")}
        </p>
      )}
      <details open={!compact}>
        <summary>Steps ({spec.steps.length}) — ordered actions and explicit assertions</summary>
        <ol className="step-list">
          {spec.steps.map((s, i) => (
            <li key={i} className={["assertUi", "assertUrl", "apiAssert", "dbVerify"].includes(s.type) ? "assert" : ""}>
              <code className="type">{s.type}</code> {stepSummary(s)}
            </li>
          ))}
        </ol>
        <label>
          Steps JSON (validated against the canonical schema on save)
          <textarea className="code" rows={12} value={stepsJson} onChange={(e) => setStepsJson(e.target.value)} spellCheck={false} />
        </label>
        <label>
          Parameter sets JSON (optional)
          <textarea className="code" rows={3} value={paramsJson} onChange={(e) => setParamsJson(e.target.value)} spellCheck={false} placeholder='e.g. [{"quantity": 0}, {"quantity": 11}]' />
        </label>
      </details>
      <ErrorBox error={error} issues={issues} />
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <div className="button-row">
        <button
          disabled={busy || !dirty || needReviewer}
          onClick={() =>
            act(async () => {
              const candidate = buildCandidate();
              if (!candidate) return;
              const v = await api<{ ok: boolean; issues?: { path: string; message: string }[] }>("/specs/validate", { body: { ...candidate, version: spec.version + 1, approval: { state: "draft" } } });
              if (!v.ok) {
                setIssues(v.issues ?? []);
                return;
              }
              const saved = await api<Spec>(`/specs/${spec.id}`, { method: "PUT", body: { spec: candidate, note: "edited in review", reviewer } });
              setNotice(`Saved as v${saved.version}. Edited specs return to draft and need approval.`);
              onChanged(saved);
            })
          }
        >
          Save changes
        </button>
        <input className="comment" placeholder="Review comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Review comment" />
        <button
          className="approve"
          disabled={busy || dirty || needReviewer || spec.approval.state === "approved"}
          onClick={() => act(async () => onChanged(await api<Spec>(`/specs/${spec.id}/approval`, { body: { state: "approved", reviewer, comment: comment || undefined } })))}
        >
          Approve
        </button>
        <button
          className="reject"
          disabled={busy || needReviewer || spec.approval.state === "rejected"}
          onClick={() => act(async () => onChanged(await api<Spec>(`/specs/${spec.id}/approval`, { body: { state: "rejected", reviewer, comment: comment || undefined } })))}
        >
          Reject
        </button>
        {needReviewer && <span className="muted">Enter a reviewer name (top right) to edit or approve.</span>}
      </div>
    </div>
  );
}

export function stepSummary(s: Record<string, unknown>): string {
  if (s.description) return String(s.description);
  const t = s.target as { description?: string; locator?: Record<string, unknown> } | undefined;
  const target = t?.description ?? (t?.locator ? JSON.stringify(t.locator) : "");
  switch (s.type) {
    case "navigate":
      return `open ${String(s.path)}`;
    case "fill":
      return `${target} ← ${s.sensitive ? "[sensitive]" : JSON.stringify(s.value)}`;
    case "assertUi":
      return `${target} ${String(s.assertion)}${s.expected !== undefined ? ` ${JSON.stringify(s.expected)}` : ""}`;
    case "assertUrl":
      return `URL contains ${JSON.stringify(s.contains)}`;
    case "apiRequest":
      return `${String(s.method)} ${String(s.path)} → ${String(s.as)}`;
    case "apiAssert":
      return `${String(s.response)}${s.status ? ` status ${String(s.status)}` : ""}${s.schema ? ` schema ${String(s.schema)}` : ""} ${((s.body as unknown[]) ?? []).length} field check(s)`;
    case "dbVerify":
      return `${String(s.query)} ${JSON.stringify(s.params)}${s.expectRowCount !== undefined ? ` rows=${String(s.expectRowCount)}` : ""} ${((s.fields as unknown[]) ?? []).length} field check(s)`;
    case "businessAction":
      return `${String(s.name)} ${JSON.stringify(s.params, (k, v) => (k === "password" ? "[secret]" : v))}`;
    default:
      return target;
  }
}
