import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import type pg from "pg";
import { getTarget, loadConfig } from "../config/index.js";
import { isAllowedUrl, redact, resolveTargetUrl } from "../specification/safety.js";
import { LocatorSchema } from "../specification/schema.js";
import { RECORDER_SCRIPT } from "./recorderScript.js";
import { RawRecorderEventSchema, type RecordedEvent } from "./types.js";

const MAX_EVENTS = 500;
const MAX_DURATION_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 2;

interface Session {
  id: string;
  targetId: string;
  context: BrowserContext;
  page: Page;
  userDataDir: string;
  events: RecordedEvent[];
  status: "recording" | "stopped" | "failed";
  lastClickAt: number;
  timer: NodeJS.Timeout;
  cdpEndpoint?: string;
  droppedEvents: number;
  blockedRequests: number;
}

export interface StartOptions {
  targetId: string;
  startPath: string;
  headless?: boolean;
  /** Test hook: expose a loopback CDP endpoint so an automated test can act as the human tester. */
  exposeCdp?: boolean;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

/** Real browser recorder: launches a local Chromium against an allowlisted target and captures semantic events. */
export class RecorderService {
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly db: pg.Pool) {}

  async start(opts: StartOptions): Promise<{ id: string; cdpEndpoint?: string; headless: boolean }> {
    const cfg = loadConfig();
    const target = getTarget(opts.targetId, cfg);
    if (!target) throw new Error(`Unknown target '${opts.targetId}'`);
    const startUrl = resolveTargetUrl(target.baseUrl, opts.startPath || "./", cfg.allowedHosts);
    if ([...this.sessions.values()].filter((s) => s.status === "recording").length >= MAX_SESSIONS) {
      throw new Error("Too many active recordings; stop one first");
    }
    if (opts.exposeCdp && process.env.RECORDER_TEST_HOOKS !== "1") throw new Error("CDP exposure is only available when RECORDER_TEST_HOOKS=1");

    const id = `rec-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
    const headless = opts.headless ?? cfg.RECORDER_HEADLESS;
    const userDataDir = await mkdtemp(path.join(os.tmpdir(), "studio-rec-"));
    const args: string[] = [];
    let cdpEndpoint: string | undefined;
    if (opts.exposeCdp) {
      const port = await freePort();
      args.push(`--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1");
      cdpEndpoint = `http://127.0.0.1:${port}`;
    }
    const context = await chromium.launchPersistentContext(userDataDir, { headless, args, viewport: { width: 1280, height: 860 } });
    const session: Session = {
      id,
      targetId: target.id,
      context,
      page: context.pages()[0] ?? (await context.newPage()),
      userDataDir,
      events: [],
      status: "recording",
      lastClickAt: 0,
      timer: setTimeout(() => void this.stop(id).catch(() => undefined), MAX_DURATION_MS),
      cdpEndpoint,
      droppedEvents: 0,
      blockedRequests: 0
    };
    this.sessions.set(id, session);

    // Keep the recording local: block any request to a non-allowlisted host.
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url.startsWith("blob:") || isAllowedUrl(url, cfg.allowedHosts)) return route.continue();
      session.blockedRequests++;
      return route.abort("blockedbyclient");
    });
    await context.exposeBinding("__studioRecord", (_source, raw: unknown) => this.onEvent(session, raw));
    await context.addInitScript({ content: RECORDER_SCRIPT });
    session.page.on("framenavigated", (frame) => {
      if (frame !== session.page.mainFrame()) return;
      const url = frame.url();
      if (url === "about:blank") return;
      const last = session.events[session.events.length - 1];
      if (last?.kind === "navigate" && last.url === url) return;
      this.push(session, { kind: "navigate", url, ts: Date.now(), candidates: [], observed: session.events.length > 0 && Date.now() - session.lastClickAt < 2000 });
    });
    context.on("close", () => {
      if (session.status === "recording") void this.stop(id).catch(() => undefined);
    });

    await this.db.query(`INSERT INTO recordings(id, status, target_id, start_path) VALUES ($1,'recording',$2,$3)`, [id, target.id, opts.startPath || "./"]);
    await session.page.goto(startUrl);
    return { id, cdpEndpoint, headless };
  }

  private onEvent(session: Session, raw: unknown) {
    if (session.status !== "recording") return;
    const parsed = RawRecorderEventSchema.safeParse(raw);
    if (!parsed.success || !isAllowedUrl(parsed.data.url, loadConfig().allowedHosts)) {
      session.droppedEvents++;
      return;
    }
    const e = parsed.data;
    const candidates = e.candidates.filter((c) => LocatorSchema.safeParse(c).success) as RecordedEvent["candidates"];
    if (e.kind === "click") session.lastClickAt = Date.now();
    this.push(session, {
      kind: e.kind,
      url: e.url,
      ts: e.ts,
      value: e.sensitive ? undefined : e.value,
      sensitive: e.sensitive,
      checked: e.checked,
      assertion: e.assertion,
      expected: e.expected,
      detail: e.detail,
      candidates,
      element: e.element
    });
  }

  private push(session: Session, e: Omit<RecordedEvent, "seq">) {
    if (session.events.length >= MAX_EVENTS) {
      session.droppedEvents++;
      return;
    }
    session.events.push({ ...e, seq: session.events.length + 1 });
  }

  status(id: string) {
    const s = this.sessions.get(id);
    if (!s) return undefined;
    return { id, status: s.status, events: s.events, droppedEvents: s.droppedEvents, blockedRequests: s.blockedRequests };
  }

  async stop(id: string): Promise<{ events: RecordedEvent[]; pageSummary: { headings: string[]; statuses: { testId?: string; text: string }[] } }> {
    const s = this.sessions.get(id);
    if (!s) throw new Error("Recording session not found or already finished");
    let pageSummary = { headings: [] as string[], statuses: [] as { testId?: string; text: string }[] };
    if (s.status === "recording") {
      s.status = "stopped";
      clearTimeout(s.timer);
      try {
        pageSummary = await s.page.evaluate(
          `(() => ({
            headings: Array.from(document.querySelectorAll('h1,h2')).map(h => h.innerText.trim()).filter(Boolean).slice(0, 10),
            statuses: Array.from(document.querySelectorAll('[role=status],[role=alert],[data-testid]'))
              .filter(e => !e.closest('[data-studio-recorder]') && e.children.length === 0 && e.innerText && e.innerText.trim().length < 120)
              .slice(0, 20).map(e => ({ testId: e.getAttribute('data-testid') || undefined, text: e.innerText.trim() }))
          }))()`
        );
      } catch {
        /* page may already be closed */
      }
      await s.context.close().catch(() => undefined);
      await rm(s.userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
    const events = redact(s.events);
    await this.db.query(`UPDATE recordings SET status='stopped', events=$2, finished_at=NOW() WHERE id=$1`, [id, JSON.stringify(events)]);
    this.sessions.delete(id);
    return { events, pageSummary };
  }

  async shutdown() {
    for (const id of [...this.sessions.keys()]) await this.stop(id).catch(() => undefined);
  }
}
