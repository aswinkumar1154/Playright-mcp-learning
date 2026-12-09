# Demo script (10–15 minutes)

Everything below runs locally with the deterministic mock AI. Expected outcomes are what the verified test suite
produces; if your result differs, use the recovery notes rather than skipping the step.

## Before the audience arrives (5 min)

```powershell
npm run db:local          # terminal 1 (or: docker compose up -d db)
npm run start:api         # terminal 2
npm run dev:web           # terminal 3
```

1. Open http://127.0.0.1:5173 (Studio) and http://127.0.0.1:5173/shop/ (Demo Shop) in two tabs.
2. Enter your name in **Reviewer** (top right).
3. Warm-up for the locator demo (needs a prior successful observation): in **Designer** generate the default
   feature, approve *"Order placed in UI is persisted with correct total"*, run it once, confirm **Passed**.
4. Optional: `npm run test:unit` to show 54 green framework tests.

## 0:00 – 1:30 · Framing (Overview)

* Three cards = three creation modes. Below: outcomes and recent runs computed from PostgreSQL — nothing hard-coded.
* Top bar: "AI: Mock (deterministic, offline)". No data leaves the machine.

## 1:30 – 5:00 · Mode A — Describe a feature

1. **Feature-to-test designer** → keep the example text → **Generate test plan**.
   *Expected:* ~14 scenarios (positive, negative, boundary, regression), plan labelled Mock AI, 0 rejected.
2. Open *"Quantity above available stock is rejected"*: show preconditions, the `dbVerify productBySku stock = 3`,
   the API 409 assertion and the "no row persisted" check.
3. Edit the name, **Save changes** → v2, back to draft. Show that removing all assertions from the Steps JSON is
   refused ("A test must contain at least one explicit assertion").
4. **Reject** *"Missing required order fields return 400"* (to show rejection), **Approve** four or five others,
   including the UI order scenario.
5. **Run approved scenarios**. *Expected:* run page polls, then **Completed**; each result shows step-level
   evidence. Expand the UI order test: login → cart → order #N → API `GET /api/orders/N` → `dbVerify orderById`
   with the actual row (tagged with the test id) → cleanup removed 1 row.
6. Click **Playwright HTML report** and **JSON summary**.

## 5:00 – 7:30 · Locator intelligence

1. **Execution center** → select the UI order spec → Fault injection **locator-drift** → **Run selected**.
   *Expected:* **Needs review**, diagnosis "locator failure": `getByRole('button', { name: 'Place order' })` not
   found, 1 proposal (`getByTestId('submit-order')`, confidence ≈ 0.68). Later steps are **Skipped**, not passed.
2. **Locator intelligence** → show the signal table (role ✓, container ✓, type ✓, name ✗) → **Approve as
   alternative**.
3. Re-run with **locator-drift**. *Expected:* **Passed after approved repair**, the step shows
   "Locator repaired (approved): … → getByTestId('submit-order')". The spec version is unchanged.
4. Run without drift → **Passed** (primary locator revalidated). Show **History** → roll back to v1.

## 7:30 – 10:30 · Mode B — Record and replay

1. **Record and replay** → start page *Sign in* → **Start recording** (a Chromium window opens).
2. In that window: sign in as `customer@demo.local` (password from `DEMO_USER_PASSWORD`, default
   `demo-password-123`), click **Assert text** in the floating toolbar then click the name badge; set Wireless Mouse
   quantity 2 → **Add to cart** → **Cart (2)** → **Assert text** → click the total `$59.98`.
3. **Stop recording**. *Expected:* timeline with semantic locators, password row marked "sensitive · not recorded",
   observed navigations unchecked, two checkpoints.
4. Fill expected outcomes → **Convert and validate**. *Expected:* note that the sensitive value was mapped to
   `{{secret.DEMO_USER_PASSWORD}}`. Approve → **Replay through shared engine** → **Passed**, mode "B · Recording".

## 10:30 – 13:00 · Mode C — Agentic exploration

1. **Agentic exploration** → defaults → **Start exploration**. *Expected (≈10 s):* 3–6 pages, blocked actions
   ("Add … to cart" — read-only), probe results ("0 products · No products match …"), screenshots.
2. Point out that proposals are evidence-based and say "Confirm … before approving".
3. **Add to repository** for *"'Add 4K Monitor to cart' stays disabled"* and *"Search 'zz-no-such-item' shows the
   empty state"* → open each → **Approve** → **Run this spec**. *Expected:* **Passed**, mode "C · Agent".

## 13:00 – 15:00 · Shared engine and trustworthy results

* **Reports & history**: outcomes by mode — all three modes in one matrix from one result table.
* **Test repository**: filter by mode; every spec has versions and an approval audit; export an approved draft to
  `tests/generated/` and show it uses the same fixtures.
* Show a failure: run a spec with a wrong expectation (the UI test suite creates "UI shows wrong price failure").
  *Expected:* **Failed**, "application defect", screenshot + trace links — failures stay failures.

## Recovery

| Symptom | Fix |
| --- | --- |
| Studio shows "Request failed (500/502)" everywhere | API not running or DB down: check terminal 2; `npm run db:local` must print "PostgreSQL ready". |
| Run ends **Infrastructure error**, "No tests started" | Open **Engine log**. Usually Chromium missing → `npx playwright install chromium`. |
| Drift run shows **Failed** without proposals | No prior successful observation; run once without drift first. |
| Drift run already **Passed after approved repair** | An earlier approval exists; roll back the `shop-cart/place-order` locator to v1. |
| Run refused with 409 | The same spec is already running; wait for it to finish. |
| Recorder window does not open | Use **Headless** and demo with the automated Mode B test instead (`npx playwright test tests/integration/mode-b.spec.ts` with the API started with `RECORDER_TEST_HOOKS=1`). |
| Port 5432 in use | Another PostgreSQL is running; stop it or set `LOCAL_PG_PORT` and `DATABASE_URL`. |

## Implemented vs. planned (say this explicitly)

* Implemented and verified locally: everything above.
* Implemented, not verified live: local LLM (Ollama) and hosted LLM adapters (unit-tested with mocked HTTP only);
  Docker Compose stack (config validated, not run — Docker daemon unavailable on the build machine).
* Not implemented: multi-user authentication, external practice-site adapters, multi-line carts.
