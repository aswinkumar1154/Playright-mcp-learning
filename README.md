# AI E2E Automation Studio (local-first)

**Three test-creation modes → one canonical test specification → one shared Playwright execution engine → one
reporting and locator-intelligence system.** Everything runs on your machine; the default AI is a deterministic mock.

| Mode | What it does |
| --- | --- |
| A · Describe a feature | Plain-English requirement → validated scenarios (positive/negative/boundary/regression) with UI, API and DB assertions → review/edit/approve → run. |
| B · Record and replay | Record a real Chromium session against the local demo shop with semantic locators and checkpoint assertions → edit the timeline → convert → approve → replay. |
| C · Agentic exploration | Bounded, read-only exploration of the allowlisted demo shop → evidence-backed scenario proposals → approve → run → classified diagnoses. |

Also included: a demo shop (React + Express + PostgreSQL) as the system under test, run history and Playwright
HTML/JSON reports, screenshots/traces/video, JSON/CSV data providers, named DB verification queries, a locator
registry with evidence-scored repair proposals, approval, bounded retries and rollback, and an audit trail.

See [BUILD_STATUS.md](BUILD_STATUS.md) for exactly what has been verified.

**New to testing or programming?** Start with [README-FOR-EVERYONE.md](README-FOR-EVERYONE.md) (plain-language
guide with hands-on exercises) or open the slide deck [docs/presentation/index.html](docs/presentation/index.html)
in any browser (← → to navigate, N for speaker notes, P to save as PDF).

## Prerequisites

* Node.js 22.9+ and npm (verified with Node 22.14 / npm 11.3 on Windows 11)
* Either **no extra software** (PostgreSQL is provided by the `embedded-postgres` npm package) or Docker Desktop
* Chromium for Playwright: `npx playwright install chromium`

## Setup

```powershell
npm ci                          # uses the committed package-lock.json
npx playwright install chromium
```

Configuration is optional — defaults work. To override, create `.env` (git-ignored); see
[docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for every variable.

## Start and stop (no Docker)

```powershell
npm run db:local     # terminal 1: real PostgreSQL 17 on 127.0.0.1:5432, data in .local/pgdata
npm run start:api    # terminal 2: API on 127.0.0.1:3000 (applies schema + deterministic seed on start)
npm run dev:web      # terminal 3: Studio http://127.0.0.1:5173  ·  Demo shop http://127.0.0.1:5173/shop/
```

Or all three in one terminal: `npm run dev:all`. Stop with **Ctrl+C** (the database shuts down cleanly).

Reset the local demo database (deletes only `.local/pgdata`): stop it, then `npm run db:local:reset`.

Demo shop accounts: `customer@demo.local`, `qa@demo.local`, password `DEMO_USER_PASSWORD` (default
`demo-password-123`). This is a local demonstration login, not production identity management. No payments exist.

## Docker (optional)

```powershell
docker compose up --build       # db + api + web, published on 127.0.0.1 only
docker compose down             # stop
docker compose down -v          # stop AND delete the demo database and artifacts volumes
```

The API image is based on `mcr.microsoft.com/playwright:v1.64.1-noble` so the engine, recorder (headless) and
explorer can run in the container. Inside Compose the engine targets `http://web:5173/shop/` and
`http://api:3000`. **Not verified on the build machine** (Docker daemon unavailable) — see BUILD_STATUS.

## Tests

```powershell
npm run test:unit        # 54 framework unit tests (no browser/DB)
npx playwright test      # api, database, ui, integration, generated (needs PostgreSQL; starts API+web if not running)
npm run test:integration # Modes A/B/C, shared engine, locator healing, data providers, negative cases
npm run report           # open the last Playwright report for the verification suite
npm run lint; npm run build
```

The Mode B integration test drives the recorder's own browser over a loopback CDP port, which the API only allows
when started with `RECORDER_TEST_HOOKS=1`. When Playwright starts the API itself this is set automatically; if you
reuse an API you started manually, start it with `$env:RECORDER_TEST_HOOKS='1'; npm run start:api` or the test is
skipped.

## Where things are

* Studio UI `apps/web/` · Demo shop `apps/shop/` · API `apps/api/`
* Canonical spec `src/specification/` · AI `src/ai/` · Engine `src/execution/` · Framework `src/framework/`
* Recorder `src/recording/` · Agent `src/agent/` · Schema/seed `infra/db/init.sql`
* Run artefacts `artifacts/runs/<runId>/` (HTML report, JSON summary, per-test results, traces, screenshots)
* Exported TypeScript drafts `tests/generated/` · Data providers `tests/data/`

Docs: [Architecture](docs/ARCHITECTURE.md) · [Test specification](docs/TEST_SPECIFICATION.md) ·
[AI providers](docs/AI_PROVIDERS.md) · [Security](docs/SECURITY.md) · [Demo script](docs/DEMO_SCRIPT.md) ·
[Environment](docs/ENVIRONMENT.md)

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Database not reachable after 20 attempts` | Start `npm run db:local` (or `docker compose up -d db`) first. |
| `character … has no equivalent in encoding "WIN1252"` | Old local cluster from a pre-UTF8 build: `npm run db:local:reset`. |
| Port 5432/3000/5173 already in use | Stop the other process, or set `LOCAL_PG_PORT`/`DATABASE_URL`, `PORT`/`API_BASE_URL`. Vite uses a strict port. |
| Run shows **Infrastructure error** | Open the run's **Engine log**; most often Chromium is missing (`npx playwright install chromium`). |
| Hosted LLM cannot be selected | It is disabled by design until `HOSTED_LLM_ENABLED=true` plus HTTPS URL, model and key are set. |
| Local LLM "model not installed" | Install it yourself (`ollama pull <model>`); the Studio never downloads models. |

## Safety notes

Local demonstration software — not production-ready and not assessed for compliance. Sample database credentials
are local-only. All services bind to loopback. Generated plans and recordings are validated JSON specs executed
by trusted handlers; no generated code is executed by the engine. See [docs/SECURITY.md](docs/SECURITY.md).
