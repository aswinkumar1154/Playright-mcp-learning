import React from "react";
import { api, issuesOf, type Spec } from "../api";
import { Badge, Empty, ErrorBox, fmtDate, Loading, PageHeader, Panel, useApi, usePoll } from "../components";
import { RunLauncher } from "./RunLauncher";
import { SpecEditor } from "./SpecEditor";

type Locator = Record<string, unknown> & { strategy: string };
interface TimelineItem {
  include: boolean;
  kind: "navigate" | "click" | "fill" | "select" | "check" | "assert" | "unsupported";
  url: string;
  locator?: Locator;
  value?: string;
  sensitive?: boolean;
  checked?: boolean;
  assertion?: string;
  expected?: string;
  note?: string;
  element?: Record<string, string | undefined>;
}
interface LiveRecording {
  id: string;
  status: string;
  events: { seq: number; kind: string; url: string }[];
  droppedEvents?: number;
  blockedRequests?: number;
  timeline: TimelineItem[];
}
interface PageSummary {
  headings: string[];
  statuses: { testId?: string; text: string }[];
}

function locText(l?: Locator): string {
  if (!l) return "";
  return l.strategy === "role" ? `role=${String(l.role)} "${String(l.name ?? "")}"` : `${l.strategy}="${String(l.value)}"`;
}

export function RecorderPage() {
  const [startPath, setStartPath] = React.useState("#/login");
  const [headless, setHeadless] = React.useState(false);
  const [rec, setRec] = React.useState<LiveRecording>();
  const [timeline, setTimeline] = React.useState<TimelineItem[] | null>(null);
  const [summary, setSummary] = React.useState<PageSummary>();
  const [error, setError] = React.useState<unknown>();
  const [busy, setBusy] = React.useState(false);
  const [spec, setSpec] = React.useState<Spec>();
  const [notes, setNotes] = React.useState<string[]>([]);
  const [form, setForm] = React.useState({ name: "Recorded checkout workflow", objective: "Replays a recorded workflow and verifies the checkpoints added by the tester.", outcomes: "", priority: "high", category: "positive" });
  const history = useApi<{ id: string; status: string; eventCount: number; specId: string | null; createdAt: string }[]>("/recordings", [rec?.status, spec?.id]);

  const recording = rec?.status === "recording";
  const poll = React.useCallback(() => {
    if (!rec) return;
    api<LiveRecording>(`/recordings/${rec.id}`).then(setRec).catch(() => undefined);
  }, [rec]);
  usePoll(poll, 1500, recording);

  async function start() {
    setBusy(true);
    setError(undefined);
    setTimeline(null);
    setSpec(undefined);
    try {
      const r = await api<{ id: string }>("/recordings", { body: { targetId: "demo-shop", startPath, headless } });
      setRec({ id: r.id, status: "recording", events: [], timeline: [] });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    if (!rec) return;
    setBusy(true);
    try {
      const r = await api<{ events: LiveRecording["events"]; timeline: TimelineItem[]; pageSummary: PageSummary }>(`/recordings/${rec.id}/stop`, { body: {} });
      setRec({ ...rec, status: "stopped", events: r.events });
      setTimeline(r.timeline);
      setSummary(r.pageSummary);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function openExisting(id: string) {
    setError(undefined);
    setSpec(undefined);
    try {
      const r = await api<LiveRecording>(`/recordings/${id}`);
      setRec(r);
      setTimeline(r.status === "stopped" ? r.timeline : null);
      setSummary(undefined);
    } catch (e) {
      setError(e);
    }
  }
  function update(i: number, patch: Partial<TimelineItem>) {
    setTimeline((t) => t!.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  }
  function move(i: number, d: -1 | 1) {
    setTimeline((t) => {
      const next = [...t!];
      const j = i + d;
      if (j < 0 || j >= next.length) return next;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }
  function addCheckpoint(item: TimelineItem) {
    setTimeline((t) => [...(t ?? []), item]);
  }
  async function convert() {
    if (!rec || !timeline) return;
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<{ spec: Spec; notes: string[] }>(`/recordings/${rec.id}/convert`, {
        body: {
          name: form.name,
          objective: form.objective,
          expectedOutcomes: form.outcomes.split("\n").map((s) => s.trim()).filter(Boolean),
          priority: form.priority,
          category: form.category,
          timeline: timeline.map(({ element, ...rest }) => ({ ...rest, element: element ? Object.fromEntries(Object.entries(element).filter(([, v]) => v !== undefined && v !== null)) : undefined }))
        }
      });
      setSpec(r.spec);
      setNotes(r.notes);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Record and replay" subtitle="Mode B · Record a real Chromium session against the local demo shop. Semantic locators only — no coordinates; sensitive values are never captured." />
      <Panel title="1 · Record">
        <div className="button-row">
          <label className="inline">
            Start page
            <select value={startPath} onChange={(e) => setStartPath(e.target.value)} disabled={recording}>
              <option value="#/login">Sign in (#/login)</option>
              <option value="#/products">Products (#/products)</option>
              <option value="#/cart">Cart (#/cart)</option>
            </select>
          </label>
          <label className="inline">
            <input type="checkbox" checked={headless} onChange={(e) => setHeadless(e.target.checked)} disabled={recording} /> Headless (no visible window)
          </label>
          {!recording ? (
            <button className="primary" onClick={start} disabled={busy}>
              Start recording
            </button>
          ) : (
            <button className="reject" onClick={stop} disabled={busy}>
              Stop recording
            </button>
          )}
        </div>
        {recording && (
          <div className="notice">
            <Loading label={`Recording ${rec!.id}: ${rec!.events.length} event(s) captured.`} />
            <p>
              A Chromium window opened on this machine. Perform the workflow there. Use the <strong>Assert visible / Assert text / Assert value</strong> buttons in the floating recorder toolbar, then click an element, to add checkpoints. Requests to non-allowlisted hosts are blocked.
            </p>
            <ol className="live">
              {rec!.events.slice(-12).map((e) => (
                <li key={e.seq}>
                  <code>{e.kind}</code> <span className="muted small">{e.url}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <ErrorBox error={error} issues={issuesOf(error)} />
      </Panel>

      {timeline && (
        <Panel title={`2 · Review timeline (${timeline.filter((t) => t.include).length}/${timeline.length} included)`}>
          {rec?.droppedEvents ? <p className="warn">{rec.droppedEvents} malformed or out-of-scope events were dropped.</p> : null}
          {timeline.length === 0 ? (
            <Empty title="Nothing was recorded" />
          ) : (
            <table className="table timeline">
              <thead>
                <tr>
                  <th>Use</th>
                  <th>#</th>
                  <th>Action</th>
                  <th>Locator</th>
                  <th>Value / expectation</th>
                  <th>Annotation</th>
                  <th>Order</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map((t, i) => (
                  <tr key={i} className={!t.include ? "excluded" : t.kind === "assert" ? "assert" : ""}>
                    <td>
                      <input type="checkbox" checked={t.include} onChange={(e) => update(i, { include: e.target.checked })} aria-label={`Include step ${i + 1}`} />
                    </td>
                    <td>{i + 1}</td>
                    <td>
                      <code>{t.kind === "assert" ? `assert ${t.assertion}` : t.kind}</code>
                      {t.kind === "assert" && (
                        <select value={t.assertion} onChange={(e) => update(i, { assertion: e.target.value })} aria-label="Assertion type">
                          {["visible", "hidden", "textEquals", "textContains", "valueEquals", "enabled", "disabled"].map((a) => (
                            <option key={a}>{a}</option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      {t.kind === "navigate" ? (
                        <span className="muted small">{t.url}</span>
                      ) : (
                        <input
                          className="code"
                          defaultValue={t.locator ? JSON.stringify(t.locator) : ""}
                          onBlur={(e) => {
                            try {
                              update(i, { locator: e.target.value ? JSON.parse(e.target.value) : undefined });
                            } catch {
                              setError(new Error(`Step ${i + 1}: locator must be JSON`));
                            }
                          }}
                          aria-label={`Locator for step ${i + 1}`}
                          title={locText(t.locator)}
                        />
                      )}
                    </td>
                    <td>
                      {t.kind === "fill" || t.kind === "select" ? (
                        t.sensitive ? (
                          <span className="badge b-warn">sensitive · not recorded</span>
                        ) : (
                          <input value={t.value ?? ""} onChange={(e) => update(i, { value: e.target.value })} aria-label={`Value for step ${i + 1}`} />
                        )
                      ) : t.kind === "assert" ? (
                        <input value={t.expected ?? ""} onChange={(e) => update(i, { expected: e.target.value })} placeholder="expected" aria-label={`Expected value for step ${i + 1}`} />
                      ) : t.kind === "check" ? (
                        String(t.checked)
                      ) : null}
                    </td>
                    <td>
                      <input value={t.note ?? ""} onChange={(e) => update(i, { note: e.target.value || undefined })} aria-label={`Annotation for step ${i + 1}`} />
                    </td>
                    <td className="nowrap">
                      <button className="icon" onClick={() => move(i, -1)} aria-label={`Move step ${i + 1} up`}>
                        ↑
                      </button>
                      <button className="icon" onClick={() => move(i, 1)} aria-label={`Move step ${i + 1} down`}>
                        ↓
                      </button>
                      <button className="icon" onClick={() => setTimeline(timeline.filter((_, n) => n !== i))} aria-label={`Delete step ${i + 1}`}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {summary && (summary.headings.length > 0 || summary.statuses.length > 0) && (
            <div className="suggestions">
              <h3>Proposed checkpoints from the final page (review before adding)</h3>
              <p className="muted">Observed content is not proof of correctness. Add a checkpoint only if it reflects the expected business outcome.</p>
              <ul className="plain">
                {summary.headings.map((h) => (
                  <li key={`h-${h}`}>
                    Heading “{h}”{" "}
                    <button className="small" onClick={() => addCheckpoint({ include: true, kind: "assert", url: rec?.events.at(-1)?.url ?? "", assertion: "visible", locator: { strategy: "role", role: "heading", name: h } })}>
                      Add visible checkpoint
                    </button>
                  </li>
                ))}
                {summary.statuses
                  .filter((s) => s.testId)
                  .map((s) => (
                    <li key={`s-${s.testId}`}>
                      <code>{s.testId}</code> = “{s.text}”{" "}
                      <button
                        className="small"
                        onClick={() => addCheckpoint({ include: true, kind: "assert", url: rec?.events.at(-1)?.url ?? "", assertion: "textEquals", expected: s.text, locator: { strategy: "testId", value: s.testId! } })}
                      >
                        Add text checkpoint
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <h3>3 · Convert to canonical specification</h3>
          <div className="grid2">
            <label>
              Test name
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <div className="grid2">
              <label>
                Category
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  {["positive", "negative", "boundary", "regression", "smoke"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                  {["critical", "high", "medium", "low"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <label>
            Business objective
            <textarea rows={2} value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} />
          </label>
          <label>
            Expected outcomes (one per line — required)
            <textarea rows={2} value={form.outcomes} onChange={(e) => setForm({ ...form, outcomes: e.target.value })} placeholder="e.g. Order confirmation shows the total $2598.00" />
          </label>
          <button className="primary" onClick={convert} disabled={busy}>
            Convert and validate
          </button>
        </Panel>
      )}

      {spec && (
        <Panel title="4 · Review, approve and replay">
          {notes.map((n, i) => (
            <p className="notice" key={i}>
              {n}
            </p>
          ))}
          <SpecEditor spec={spec} onChanged={setSpec} />
          <RunLauncher specIds={spec.approval.state === "approved" ? [spec.id] : []} label="Replay through shared engine" disabledReason={spec.approval.state !== "approved" ? "Approve the recorded spec to replay it." : undefined} />
        </Panel>
      )}

      <Panel title="Recording history">
        {history.data?.length === 0 && <Empty title="No recordings yet" />}
        {history.data && history.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Recording</th>
                <th>Status</th>
                <th>Events</th>
                <th>Spec</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {history.data.map((h) => (
                <tr key={h.id}>
                  <td>
                    <button className="link" onClick={() => openExisting(h.id)}>
                      {h.id}
                    </button>
                  </td>
                  <td>
                    <Badge value={h.status === "stopped" ? "completed" : h.status} />
                  </td>
                  <td>{h.eventCount}</td>
                  <td>{h.specId ? <a href={`#/repository/${h.specId}`}>{h.specId}</a> : "—"}</td>
                  <td>{fmtDate(h.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
