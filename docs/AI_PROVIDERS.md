# AI providers

The Studio works fully offline with the deterministic mock. Every provider returns **untrusted** scenario objects;
the planner overwrites framework-owned fields (`id`, `mode`, `source`, `target`, `approval`, timestamps, version)
and validates each scenario against the canonical schema. Invalid scenarios are listed as rejected and never stored.
Model output is never executed as code. There is **no fallback**: if the selected provider fails, the request fails
with a clear error (`409 disabled` or `502 unavailable/timeout/invalid_output`).

Selection order: the provider chosen in *AI providers* (stored in `studio_settings`) → otherwise `AI_PROVIDER`
(default `mock`). The designer can also pick a provider per request.

## Mock provider (default)

* `src/ai/mockProvider.ts` + `src/ai/shopScenarios.ts`.
* Keyword topics (login, search, cart, quantity, availability, order, API, persistence, smoke) select from 14
  reviewed templates for the demo shop, covering positive, negative, boundary and regression cases with UI, API
  and database assertions.
* Same input → byte-identical output. No network, credentials or model weights.
* Labelled "Mock (deterministic, offline)" in the UI; plans record `provider: mock`, `model: deterministic-shop-templates-v1`.

## Local LLM (optional, Ollama-compatible)

```dotenv
AI_PROVIDER=local            # or select it in the UI
LOCAL_LLM_BASE_URL=http://127.0.0.1:11434
LOCAL_LLM_MODEL=llama3.1:8b  # must already be installed: `ollama pull <model>` is your decision
LOCAL_LLM_TIMEOUT_MS=120000
```

* Endpoint must be loopback (`127.0.0.1`, `localhost`, `::1`).
* Status check calls `GET /api/tags` and reports whether the model is installed. Models are never downloaded.
* Generation calls `POST /api/chat` with `format: "json"`, `temperature: 0`, a bounded timeout and one retry for
  transient failures; responses over 512 KB are rejected.
* Data flow: feature text + product list + element catalogue stay on this machine.

## Hosted LLM (optional, disabled by default)

```dotenv
HOSTED_LLM_ENABLED=true
HOSTED_LLM_BASE_URL=https://<provider>/v1   # HTTPS required
HOSTED_LLM_MODEL=<model>
HOSTED_LLM_API_KEY=<key>                     # server environment only
```

* OpenAI-compatible `POST /chat/completions` with `response_format: json_object`.
* **Privacy:** enabling this sends the feature description, the seeded product list and the element catalogue to the
  configured provider. Source code, traces, screenshots, recordings, cookies, tokens and database contents are never
  sent. The UI marks the provider "sends data externally".
* The key is read from the environment, never returned by any endpoint (settings only show `hostedKeyConfigured`).
* Selecting `hosted` in the UI is refused unless `HOSTED_LLM_ENABLED=true`.

## FreeLLMAPI (optional, OpenAI-compatible)

```dotenv
AI_PROVIDER=free               # or select it in the UI
FREE_LLM_BASE_URL=http://127.0.0.1:31415/v1
FREE_LLM_MODEL=auto            # "auto" requests the gateway's default model
FREE_LLM_API_KEY=<key>         # server environment only
```

* OpenAI-compatible `GET /v1/models` (health check) and `POST /v1/chat/completions` with `response_format: json_object`.
* **Privacy:** enabling this sends the feature description, the seeded product list and the element catalogue to the
  configured endpoint. Source code, traces, screenshots, recordings, cookies, tokens and database contents are never
  sent. The UI marks the provider "sends data externally".
* Default model is `"auto"` when `FREE_LLM_MODEL` is unset; the gateway selects the model.
* The API key is read from the environment, never returned by any endpoint (settings only show `freeKeyConfigured`).
* Selecting `free` in the UI is refused unless `FREE_LLM_BASE_URL`, `FREE_LLM_MODEL`, and `FREE_LLM_API_KEY` are set.
* Health check verifies the configured model exists in the `/models` list; otherwise the provider is reported as unavailable.

## Prompt-injection posture

The system prompt states that `<feature>` and `<reference_data>` are data. Regardless, the output passes the same
strict validation as any other source: unknown action types, SQL, shell commands, non-allowlisted URLs or extra
fields are rejected, and every generated spec starts as a draft that a human must approve.

## Verification status

* Mock: covered by unit and integration tests.
* Local and hosted adapters: unit-tested with mocked `fetch` (timeouts, unreachable endpoints, model missing,
  invalid JSON, non-loopback endpoint, disabled by default, HTTPS requirement). **No live request has been made**
  in this environment (no Ollama endpoint, no hosted credentials), so live integration is unverified.
* FreeLLMAPI: unit-tested with mocked `fetch` (default model, status states, connection refused, 401, prompt construction,
  plan generation, factory). **No live request has been made** in this environment (no FreeLLMAPI gateway running),
  so live integration is unverified.
