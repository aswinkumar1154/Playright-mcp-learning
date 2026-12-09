# Architecture

```mermaid
flowchart LR
  subgraph Create["Three creation modes"]
    A["Mode A · Feature description<br/>AI provider → planner"]
    B["Mode B · Record & replay<br/>Chromium recorder → timeline"]
    C["Mode C · Agentic exploration<br/>bounded explorer → proposals"]
    M["Manual / API authored"]
  end
  A & B & C & M --> V{"Canonical spec v1.0<br/>Zod validation"}
  V -->|valid| R[("Test repository<br/>PostgreSQL · versions · audit")]
  V -->|invalid| X["Rejected with issues<br/>(never stored as executable)"]
  R -->|approved only| J["Job manager<br/>validated run request → manifest"]
  J -->|fixed command| E["Shared Playwright engine<br/>specRunner.pw.ts + trusted handlers"]
  E --> L["Locator intelligence<br/>registry · proposals · approved repairs"]
  E --> D[("Demo shop · Express API · PostgreSQL")]
  E --> O["Results · HTML report · JSON summary<br/>screenshots · traces · video"]
  O --> H[("Run history in PostgreSQL<br/>artifacts/ on disk")]
```

## Components

| Path | Responsibility |
| --- | --- |
| `apps/web/` | Studio UI (React + Vite, hash routing, 12 sections). Talks only to `/api/studio/*` through the Vite proxy. |
| `apps/shop/`, `shop/index.html` | Demo shop (system under test): login, search, catalogue, cart, checkout, confirmation. |
| `apps/api/src/server.ts` | Express bootstrap: config, migration, CORS (loopback origins only), security headers. |
| `apps/api/src/routes/shop.ts` | Demo shop API (`/api/products`, `/api/orders`, `/api/auth/*`, `/health`). |
| `apps/api/src/routes/studio.ts` | Studio API: plans, specs, approvals, runs, reports/artifacts, recordings, explorations, locators, data, settings, audit. |
| `src/specification/` | Canonical schema (`schema.ts`), safety utilities, spec repository with versions/approvals, trusted TypeScript codegen. |
| `src/ai/` | Provider abstraction, deterministic mock, local (Ollama) and hosted (OpenAI-compatible) adapters, planner/validator. |
| `src/execution/` | Interpreter (trusted step handlers), run model and state machine, manifest, job manager, engine entry `runner/specRunner.pw.ts`. |
| `src/framework/` | Shared page objects, API client, DB pool/migrations/named queries, data providers, locator intelligence, fixtures. |
| `src/recording/` | In-page recorder script, recorder service (real Chromium), timeline → spec conversion. |
| `src/agent/` | Bounded explorer and evidence-based scenario proposals. |
| `infra/db/init.sql` | Idempotent schema + deterministic seed, applied by Docker and by the API on every start. |

## The canonical test specification

One versioned JSON document (`schemaVersion: "1.0"`) is produced by every mode and is the only thing the engine
executes. Details: [TEST_SPECIFICATION.md](TEST_SPECIFICATION.md).

* Mode A: `convertPlan()` wraps each provider scenario in the envelope (id, mode `feature`, provenance, timestamps,
  `approval: draft`) — fields the framework controls are always overwritten — and validates it.
* Mode B: `convertTimeline()` turns the reviewed timeline into steps (best semantic locator, secrets mapped to
  `{{secret.*}}`, checkpoints → `assertUi`), detects state-changing clicks, and validates.
* Mode C: `Explorer.propose()` builds drafts strictly from observed evidence and validates them.
* Manual: `POST /api/studio/specs` (used by tests and power users) applies the same envelope and validation.

Specs are stored in `test_specs` with every version in `test_spec_versions` and every create/edit/approve/reject in
`audit_log`. Editing an approved spec creates a new version and returns it to `draft`.

## Shared execution engine

1. `POST /api/studio/runs` validates the request; the job manager re-validates every spec, requires `approved`,
   checks the target allowlist, expands JSON/CSV data providers, and refuses runs that overlap an active run's specs.
2. It writes `artifacts/runs/<runId>/manifest.json` and spawns **one fixed command**
   (`node @playwright/test/cli.js test --config playwright.engine.config.ts`, `shell: false`). Nothing from the
   request reaches the command line.
3. `specRunner.pw.ts` re-validates the manifest, registers one Playwright test per spec × parameter set, and calls
   `executeSpec()` which dispatches each step to a trusted handler (navigate, click, fill, select, check, waitFor,
   assertUi, assertUrl, extract, apiRequest, apiAssert, dbVerify, businessAction). No generated code is imported.
4. Each test writes a structured result file; Playwright writes HTML + JSON reports, screenshots and traces
   (video optional). The job manager ingests results into `test_runs` / `test_run_results`.

Outcomes: `passed`, `failed`, `flaky` (passed on retry), `passed_after_approved_repair`, `needs_review`,
`infrastructure_error`, `skipped`, `not_run`. Run status is derived from them (`completed` only if every test
passed). A run that never started is `infrastructure_error`, never `failed` or `completed`.

Isolation: each test gets a unique tag (`<runId>-s<i>p<j>r<retry>`). API requests and UI-created orders
(via a Playwright route on `**/api/orders`) carry it as `X-Test-Run-Id`, stored in `orders.run_tag`; `run-tag`
cleanup deletes only those rows.

## API and database

Demo API validates every payload with strict Zod schemas (unknown fields rejected), computes totals in integer
cents, enforces availability (409) and quantity bounds (400), and uses transactions for order creation. Database
verification uses **named, parameterised queries only** (`orderById`, `ordersByCustomer`, `ordersByRunTag`,
`productBySku`, `productById`) — specs, the UI and AI providers can never supply SQL. PostgreSQL is queried
independently of the API response.

## Locator intelligence

* Every element in a spec may carry a logical identity `{page, key}`. The first approved use registers it in
  `locators` (version 1 snapshot in `locator_versions`).
* On success the element's fingerprint (role, accessible name, test id, label, type, container) is stored as the
  "last successful observation".
* On failure: (1) the failure is recorded; (2) only **human-approved** alternatives are tried (max 2), and each is
  re-validated against the stored fingerprint; (3) otherwise visible DOM candidates are collected, scored and
  checked for uniqueness, and up to 3 proposals are stored with signal-by-signal rationale; the step fails
  (`needs_review`).
* Scoring (`src/framework/locators/candidates.ts`): role 0.30, name similarity 0.25, test-id similarity 0.15,
  same container 0.15, tag/type 0.10, visible & enabled 0.05. Proposals require ≥ 0.45.
* Approval adds an alternative and a new registry version; rollback restores any earlier version as a new version.
  The spec source and its business assertions are never modified.
* Fault injection (`faultInjection: "locator-drift"` run option) sets a `localStorage` flag in the engine's own
  browser context only; the demo shop then renders "Complete purchase" (`submit-order`) instead of "Place order".

## Reporting

Per run: `artifacts/runs/<runId>/{html/, playwright-results.json, summary.json, results/*.json, engine.log,
test-results/}`. The API serves the HTML report and allowlisted artefact types through path-validated routes; the
UI only ever sees artefact paths relative to `artifacts/`. Dashboards are computed from `test_run_results`.

## Known limitations

* Single local user; reviewer names are self-declared (no authentication of the Studio itself).
* The explorer's search probe relies on the demo shop's `result-count` / `empty-results` test ids; other targets
  would need their own probe hints.
* The demo cart holds one product line.
* Business actions (`shop.*`) are specific to the demo shop.
