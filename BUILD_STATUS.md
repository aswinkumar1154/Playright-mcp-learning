# Build status

Last updated: 2026-11-01 · Machine: Windows 11, Node 22.14.0, npm 11.3.0, Playwright 1.64.1 (Chromium), PostgreSQL 17
via `embedded-postgres` · Docker CLI 27.2 present but **daemon unavailable** (WSL not installed).

## Summary

| Area | Status |
| --- | --- |
| Local app (shop UI + API + PostgreSQL) | ✅ Implemented and verified |
| Canonical spec + validation | ✅ Implemented and verified |
| Shared Playwright engine, run model, reports | ✅ Implemented and verified |
| Mode A · feature → tests | ✅ Implemented and verified (mock provider) |
| Mode B · record and replay | ✅ Implemented and verified (headless via CDP-driven test; headed launch smoke-checked) |
| Mode C · bounded agentic exploration | ✅ Implemented and verified |
| Locator intelligence (diagnosis, proposals, approval, repair, rollback) | ✅ Implemented and verified |
| JSON/CSV data providers, DB verification, cleanup | ✅ Implemented and verified |
| Generated TypeScript drafts (export + run) | ✅ Implemented and verified |
| Local LLM adapter (Ollama-compatible) | ⚠️ Implemented, unit-tested with mocked HTTP; **live request unverified** (no local endpoint) |
| Hosted LLM adapter | ⚠️ Implemented, disabled by default, unit-tested with mocked HTTP; **live request unverified** |
| Docker Compose stack | ⚠️ Updated; `docker compose config` valid; **not run** (daemon unavailable) |
| `.env.example` update | ❌ Blocked: the editor's content-exclusion rule prevents editing it; reference moved to `docs/ENVIRONMENT.md` |

## Final verification (commands actually executed, final cold start)

PostgreSQL started with `npm run db:local`; Playwright started the API (with `RECORDER_TEST_HOOKS=1`) and Vite itself.

| Command | Result |
| --- | --- |
| `npm run lint` | ✅ 0 problems |
| `npm run build` (`tsc --noEmit && vite build`) | ✅ studio + shop bundles built |
| `npm run test:unit` | ✅ 54 passed (5.0 s) |
| `npx playwright test` | ✅ 39 passed (3.5 min): api 10, database 7, ui 7, integration 10, generated 5 |
| `docker compose config --quiet` | ✅ valid |
| `npm audit --omit=dev` | ✅ 0 vulnerabilities in runtime deps |
| `npm audit` | ⚠️ 11 moderate, all in the dev-only ESLint chain (`minimatch` ReDoS). Fix requires ESLint 10 (breaking); not applied. |
| `npm run dev:all` → health/shop/specs checks → stop | ✅ starts DB, API, web; data persisted across restarts |
| `npm run db:local:stop` | ✅ stops a cluster orphaned by a hard-killed terminal; idempotent |

Integration tests that prove the acceptance criteria (`tests/integration/`):

1. `mode-a.spec.ts` — plan from a feature, drafts refused (422), approved specs run, UI→API→DB steps all pass, HTML report and JSON summary served.
2. `mode-b.spec.ts` — real recorder browser driven over CDP like a human, toolbar checkpoints, password never captured, conversion, approval, replay passes as mode `recording`.
3. `mode-c.spec.ts` — exploration within limits, add-to-cart blocked (read-only), evidence probes and screenshots, 3 accepted proposals approved and passing as mode `agent`.
4. `shared.spec.ts` — feature + manual specs in one run/report/result model; CSV (4 rows) and JSON (5 rows) data providers; rejected spec refused; invalid spec refused; unavailable local LLM fails loudly (no fallback); deliberate wrong expectation stays **failed** with `application_defect`, screenshot and trace.
5. `locators.spec.ts` — baseline pass → drift → `needs_review` with one proposal (`getByTestId('submit-order')`, ≥ 0.45) → approval → drift → `passed_after_approved_repair` with the repair recorded on the step → no drift → `passed` → rollback restores v1, history retained.

## Phase log

### Phase 0 — Audit (baseline, before any change)

| Check | Result |
| --- | --- |
| `npm install` | 318 packages; no lockfile existed |
| `npx tsc --noEmit` | ❌ 18 syntax errors in `apps/api/src/server.ts` (lines 40, 55: `\\"customerName\\"` broke the string literals) |
| `npx vite build` | ✅ |
| `npm run lint` | ❌ ESLint 9 had no `eslint.config.js` |
| Docker | ❌ daemon not reachable; Docker Desktop could not start (WSL not installed) |
| PostgreSQL on 5432 / Ollama on 11434 | not available |

Other findings: API and DB used `localhost` defaults and `0.0.0.0` bindings; `cors()` allowed every origin; totals
used floating point; seed script only inserted one product; UI tests depended on a public-facing layout that is
replaced; `.gitlab-ci.yml` and README depended on GitLab.

### Phase 1 — Stabilise

Fixed the API syntax error by restructuring (`apps/api/src/routes/shop.ts`); strict validation, cents-exact totals,
stock/availability rules (409), search, demo login (scrypt, in-memory sessions), `X-Test-Run-Id` run tags;
idempotent schema + seed applied on start; loopback bindings; CORS restricted; `package-lock.json` committed;
ESLint config; `"type": "module"`. Added `embedded-postgres` so a real PostgreSQL runs without Docker
(fixed: initdb inherited WIN1252 on Windows → now `--encoding=UTF8 --locale=C`). Removed `.gitlab-ci.yml`.

### Phase 2 — Canonical spec + shared engine

`src/specification/schema.ts`, repository with versions/approvals/audit, job manager, manifest, fixed-command engine,
interpreter with trusted handlers, run state machine and outcome model. First real run: 14 generated specs → 16
tests passed (bug found and fixed on the way: manifest rejected extra target fields → "Internal error").

### Phases 3–4 — Mode A and presentation workflow

Mock provider with 14 reviewed templates; planner that overwrites framework fields and validates; designer UI with
editing, validation feedback, approval/rejection, run, real results, evidence links; overview/reports from DB.

### Phase 5 — Mode B

In-page recorder (semantic locators, sensitive-field detection, checkpoint toolbar), recorder service (persistent
temp profile, allowlist routing, event validation), timeline editing UI, conversion with secret mapping, page-object
identification and mutating-click detection. Shadow root switched to `open` so automated tests can operate the
toolbar.

### Phase 6 — Mode C

Explorer with page/action/depth/time limits, read-only request blocking, destructive-control blocking, injection
flagging, screenshots, search probes. Bug fixed: probes read stale text — now wait for the API response and record
count and empty-state separately.

### Phase 7 — Locator intelligence

Registry, fingerprints, scoring with documented weights, uniqueness checks, proposals with rationale, approval,
bounded alternative retries with revalidation, rollback, audit.

### Phase 8 — AI providers

Local (Ollama) and hosted (OpenAI-compatible, HTTPS, disabled by default) adapters with timeouts, bounded retries,
size limits and status checks; provider selection persisted; no fallback.

### Phase 9 — Hardening

Artefact serving with path validation and type allowlist; redaction in evidence/logs/recordings; `.env` loading;
Docker Compose on loopback with healthchecks and Playwright base image; `db:local:stop`. Bug fixed: Vite watched
`artifacts/` and reloaded the Studio during runs — now ignored. Bug fixed: exported drafts required the secret in
the shell environment — now resolved through the shared config.

### Phase 10 — Final verification

See the tables above.

## Acceptance criteria

| Criterion | Status | Evidence |
| --- | --- | --- |
| Starts locally; UI/API/DB connectivity | ✅ | `dev:all`, health check, all suites |
| Local business workflow works; errors visible | ✅ | `tests/ui/shop.spec.ts`, `tests/api/api.spec.ts` |
| A: description → validated plan → review/approve → real execution | ✅ | `mode-a.spec.ts`, `tests/ui/smoke.spec.ts` |
| B: real recording → edit → canonical spec → shared engine | ✅ | `mode-b.spec.ts`, unit conversion tests |
| C: bounded exploration → evidence-based proposals → execution → reasoned diagnoses | ✅ | `mode-c.spec.ts`; diagnoses in every failed result |
| Same spec, engine, reporting for all modes | ✅ | `shared.spec.ts`; single `specRunner.pw.ts` |
| Locator failure captured, alternatives explained, approval + bounded retry, original failure visible, persisted + revalidated | ✅ | `locators.spec.ts`, `tests/database/database.spec.ts` |
| Independent UI/API/DB checks; positive and negative cases | ✅ | step evidence in run results |
| Results reflect runner outcomes; invalid specs and LLM output cannot execute | ✅ | `shared.spec.ts`, `tests/unit/ai.spec.ts`, `tests/unit/schema.spec.ts` |
| Reports and evidence stored locally | ✅ | `artifacts/runs/<id>/` |
| No GitHub/GitLab dependency, no remote deployment, no external LLM required, no public site dependency | ✅ | `.gitlab-ci.yml` removed; mock default; demo shop local |
| Repeatable local startup and shutdown | ✅ (Node) / ⚠️ unverified (Docker) | `dev:all`, `db:local:stop` |
| Live local/hosted LLM | ⚠️ unverified | no endpoint/credentials available |

## Environment limitations

* Docker daemon unavailable → Docker path unverified (config validated only). The Compose file switches the API
  image to `mcr.microsoft.com/playwright:v1.64.1-noble`; first build will download it.
* No Ollama endpoint and no hosted credentials → live AI adapters unverified.
* The build machine session was unattended; the headed recorder was launched and stopped successfully, but a human
  has not yet recorded a session through the visible window.

## Known gaps and next steps

1. Run `docker compose up --build` on a machine with Docker and record the result here.
2. Configure an Ollama model (`LOCAL_LLM_MODEL`) and verify a live plan; expect some scenarios to be rejected by
   validation — that is the intended safety behaviour.
3. Update `.env.example` from `docs/ENVIRONMENT.md` (editor restriction).
4. Upgrade the ESLint toolchain to clear the dev-only `minimatch` advisory.
5. Studio authentication and role-based approval before any shared use.
6. Optional adapters for external practice sites (not part of the mandatory scope).
