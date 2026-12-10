# Environment reference

All settings are optional; the defaults below work for the local demo. To override, create a `.env` file in the
project root (it is git-ignored and loaded by `src/config/index.ts`; variables already set in the shell take precedence).
Never put real credentials in any file in this repository.

```dotenv
# PostgreSQL (local demo database only; these credentials are not secret and must not be reused elsewhere)
DATABASE_URL=postgres://showcase:showcase_local_only@127.0.0.1:5432/showcase

# API
PORT=3000
API_HOST=127.0.0.1
API_BASE_URL=http://127.0.0.1:3000
WEB_BASE_URL=http://127.0.0.1:5173

# Hosts the engine, recorder and agent may reach (comma separated)
ALLOWED_TARGET_HOSTS=localhost,127.0.0.1

# Execution
ARTIFACTS_DIR=artifacts
RUN_CONCURRENCY=2
RECORDER_HEADLESS=false
# Test hook: lets automated tests drive the recorder browser over a loopback CDP port. Leave unset for demos.
RECORDER_TEST_HOOKS=

# Demo shop accounts (customer@demo.local, qa@demo.local). Demo-only password.
DEMO_USER_PASSWORD=demo-password-123

# AI provider: mock (default, deterministic, offline) | local | hosted | free
AI_PROVIDER=mock

# Optional local LLM (Ollama-compatible). Loopback only. Models are never downloaded automatically.
LOCAL_LLM_BASE_URL=http://127.0.0.1:11434
LOCAL_LLM_MODEL=
LOCAL_LLM_TIMEOUT_MS=120000

# Optional hosted LLM (OpenAI-compatible). DISABLED by default.
# Enabling it sends the feature text and element catalogue to the configured provider.
HOSTED_LLM_ENABLED=false
HOSTED_LLM_BASE_URL=
HOSTED_LLM_MODEL=
HOSTED_LLM_API_KEY=

# Optional FreeLLMAPI (OpenAI-compatible). DISABLED by default.
# Enabling it sends the feature text and element catalogue to the configured endpoint.
FREE_LLM_BASE_URL=
FREE_LLM_MODEL=auto
FREE_LLM_API_KEY=

# Vite dev server (Docker only)
WEB_HOST=127.0.0.1
API_PROXY_TARGET=http://127.0.0.1:3000
WEB_ALLOWED_HOSTS=localhost,127.0.0.1

# QA Playground target port
QA_PLAYGROUND_PORT=3020

# QA Playground database path
QA_PLAYGROUND_DB_PATH=apps/qa-playground/data/qa-playground.db

| Variable | Used by | Notes |
| --- | --- | --- |
| `DATABASE_URL` | API, engine, tests | Server side only; never sent to the browser or written to reports (redacted). |
| `ALLOWED_TARGET_HOSTS` | engine, recorder, explorer, API console | Every navigation, API step and recorder request is checked against it. |
| `DEMO_USER_PASSWORD` | demo shop seed, `{{secret.DEMO_USER_PASSWORD}}` | The only allowlisted secret template. |
| `RUN_CONCURRENCY` | job manager | Max simultaneous engine runs (1–4). |
| `RECORDER_TEST_HOOKS` | recorder | `1` allows `exposeCdp` for automated recorder tests. |
| `HOSTED_LLM_*` | hosted adapter | Requires `HOSTED_LLM_ENABLED=true` **and** HTTPS base URL, model and key. |
| `FREE_LLM_*` | free adapter | Requires all three: `FREE_LLM_BASE_URL`, `FREE_LLM_MODEL`, `FREE_LLM_API_KEY`. Default model is `auto`. |

> The repository's `.env.example` predates this file and could not be updated from the editor used to build
> this version (content-exclusion rule). Treat this document as the authoritative reference; the old
> `.env.example` keys `VITE_API_BASE_URL`, `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL` are no longer used.
