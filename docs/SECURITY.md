# Security and privacy controls

This is a local demonstration platform. It has **not** been assessed for production use or any compliance regime.

## Local-only boundaries

* API binds to `127.0.0.1:3000`; Vite to `127.0.0.1:5173`; local PostgreSQL to `127.0.0.1:5432`. Docker Compose
  publishes ports on `127.0.0.1` only.
* CORS allows only `http://localhost:5173` and `http://127.0.0.1:5173`; the browser normally uses the same-origin
  Vite proxy.
* No remote CI, telemetry, analytics or uploads. Reports, traces, screenshots, recordings and DB data stay in
  `artifacts/` and `.local/`.
* The Studio has no user authentication; reviewer names are self-declared. Do not expose it beyond loopback.

## Target allowlisting

`ALLOWED_TARGET_HOSTS` (default `localhost,127.0.0.1`) is enforced for: spec `navigate` and `apiRequest` steps,
the engine, every recorder request (non-allowlisted requests are aborted and counted), every explorer request and
link, and the API console. URLs with credentials or non-HTTP schemes are rejected. Only registered targets
(`demo-shop`) can be used, and state-changing specs need a target with `allowStateChange`.

## Secrets and redaction

* Credentials live in the server environment (`DATABASE_URL`, `DEMO_USER_PASSWORD`, `HOSTED_LLM_API_KEY`).
  None is sent to the frontend; `/settings` exposes only booleans/model names.
* Specs reference secrets only as `{{secret.NAME}}` from an allowlist; resolved values are never written to step
  details (`[REDACTED]`).
* `redact()` masks keys matching password/secret/token/api-key/authorization/cookie/session/credential/bearer,
  bearer tokens and connection-string passwords in evidence, engine logs and recordings.

## Browser recording

* The recorder runs a real local Chromium with a temporary profile that is deleted on stop.
* Password-type and sensitive-looking fields (name/id/label/autocomplete matching password, secret, token, otp, pin,
  card, cvv, ssn, api key) are captured **without a value**. Conversion maps them to `{{secret.DEMO_USER_PASSWORD}}`
  and tells the reviewer.
* Cookies, storage and auth tokens are never read or stored. Coordinates are never recorded.
* Events from the page are untrusted: validated with a schema, size-limited, capped at 500, dropped if their URL is
  not allowlisted. Sessions auto-stop after 30 minutes; max 2 concurrent sessions.
* The CDP debugging port is only available when `RECORDER_TEST_HOOKS=1` (automated tests) and binds to 127.0.0.1.

## Agentic execution controls

* Limits: pages ≤ 20, actions ≤ 100, depth ≤ 4, duration ≤ 180 s (defaults 8/40/2/60 s).
* Read-only by default: all non-GET fetch requests are aborted; state-changing controls (sign in, add to cart,
  place order, delete, pay, submit…) are never activated and are listed as "blocked".
* Only safe probes (search/filter) are performed. Page text matching instruction-injection patterns is flagged and
  ignored. Proposals are template-built from observations, start as drafts, and require approval.
* The agent never edits assertions. Failure "fixes" are limited to locator proposals that a human must approve.

## Generated code and execution

* The engine never imports or evaluates generated or model-written code. It interprets validated JSON through
  fixed handlers; the run is a fixed `node … playwright test --config playwright.engine.config.ts` command with
  `shell: false`.
* Only `approved` specs run (checked by the API, the job manager and again inside the runner).
* TypeScript drafts are rendered from fixed templates with all spec text JSON-escaped, and written only for approved
  specs to `tests/generated/<id>.spec.ts` via `safeJoin`.
* SQL from specs is impossible: `dbVerify` uses named, parameterised queries with Zod-validated parameters.

## Input validation and HTTP hardening

* Every Studio and shop endpoint validates input with Zod (strict objects). JSON body limit 1 MB.
* `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `x-powered-by` disabled.
* Artefact downloads: `safeJoin` within `artifacts/`, extension allowlist, manifests not served.
* Demo passwords are stored as scrypt hashes; login comparison is constant-time. Sessions are in-memory, 1 h TTL.

## Test data safety

* Test-created rows are tagged with the per-test id and removed by `run-tag` cleanup (only rows with that tag;
  the tag format is validated before deletion).
* Duplicate/conflicting runs of the same specs are refused while one is active.
* `npm run db:local:reset` deletes only `.local/pgdata`.
