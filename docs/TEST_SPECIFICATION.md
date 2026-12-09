# Canonical test specification (v1.0)

Source of truth: `src/specification/schema.ts` (Zod, strict objects — unknown fields are rejected).

## Envelope

| Field | Type | Notes |
| --- | --- | --- |
| `schemaVersion` | `"1.0"` | Literal. |
| `id` | slug `^[a-z0-9][a-z0-9-]{1,79}$` | Set by the framework (`feat-…`, `rec-…`, `agent-…`, or manual). |
| `version` | int ≥ 1 | Incremented on every edit. |
| `name`, `objective` | text | Business intent. |
| `mode` | `feature` \| `recording` \| `agent` \| `manual` | Set by the framework, never by a provider. |
| `source` | `{description?, planId?, recordingId?, explorationId?, provider?, model?, evidence?[]}` | Provenance. |
| `target.id` | slug | Must be a registered, allowlisted target. |
| `category` | `positive` \| `negative` \| `boundary` \| `regression` \| `smoke` | |
| `priority` / `risk` | `critical/high/medium/low` / `high/medium/low` | |
| `tags`, `preconditions`, `pageObjects` | string arrays | |
| `expectedOutcomes` | ≥ 1 observable outcome | Human-readable; the steps carry the machine assertions. |
| `dataProvider` | `{kind: "json"\|"csv", file}` | Plain file name in `tests/data/`. Rows become parameter sets. |
| `parameters` | array of `{name: scalar}` | All sets must share keys. |
| `policy` | `{timeoutMs 1000–300000, retries 0–2, mutatesState}` | |
| `cleanup` | `{strategy: "none"\|"run-tag", notes?}` | |
| `steps` | 1–100 actions | See below. |
| `approval` | `{state: draft\|approved\|rejected, reviewer?, reviewedAt?, comment?}` | Non-draft requires `reviewer`. |
| `createdAt`, `updatedAt` | ISO date-time | |

## Elements and locators

`target = { locator, element?: {page, key}, description? }`

| Strategy | Shape | Maps to |
| --- | --- | --- |
| `role` | `{role, name?, exact?}` (role from a fixed ARIA list) | `getByRole` |
| `label` | `{value, exact?}` | `getByLabel` |
| `testId` | `{value}` | `getByTestId` |
| `text` | `{value, exact?}` | `getByText` |
| `placeholder` | `{value}` | `getByPlaceholder` |
| `css` | `{value}` (no `>>` chains, no `xpath:`/`javascript:`/`internal:` prefixes) | `locator` |

`element` links the step to the locator registry for diagnosis and approved repairs.

## Actions

| `type` | Required fields | Semantics / errors |
| --- | --- | --- |
| `navigate` | `path` | Resolved against the target base URL; must stay on an allowlisted host (`policy_violation` otherwise). |
| `click` | `target` | Resolves through the locator registry; `locator_failure` / `ambiguous_locator` on problems. |
| `fill` | `target`, `value`, `sensitive?` | Values from secrets or sensitive fields are reported as `[REDACTED]`. |
| `select` | `target`, `value` | `selectOption`. |
| `check` | `target`, `checked` | `setChecked`. |
| `waitFor` | `target`, `state`, `timeoutMs?` | `synchronization` on timeout. |
| `assertUi` | `target`, `assertion`, `expected?` | `visible`, `hidden`, `enabled`, `disabled`, `textEquals`, `textContains`, `valueEquals`, `count`. Value assertions require `expected`. |
| `assertUrl` | `contains` | |
| `extract` | `target`, `as`, `pattern?` | Stores text (or regex group 1) in `vars.<as>`. |
| `apiRequest` | `method`, `path` (`/api…` or `/health…`), `headers?`, `body?`, `as` | Sent with `X-Test-Run-Id`; transport errors → `api_failure`. Response body stored in `vars.<as>`. |
| `apiAssert` | `response`, `status?`, `schema?`, `body[]` | `schema` ∈ `product`, `productList`, `order`, `error`, `health`. 5xx → `api_failure`; unexpected 4xx → `invalid_test_data`; else `application_defect`. |
| `dbVerify` | `query`, `params`, `expectRowCount?`, `fields[]` | Named queries only. Query errors → `database_failure`. |
| `businessAction` | `name`, `params` | `shop.login{email,password}`, `shop.search{term}` (defines `resultCount`), `shop.addToCart{productName,sku,quantity}`, `shop.checkout{customerName}` (defines `orderId`, `orderTotal`). |

Field assertions: `{path: "a.b.0.c", op, value?}`, ops `equals`, `notEquals`, `contains`, `gt`, `gte`, `lt`, `lte`,
`approx` (±0.005), `exists`, `notExists`.

## Templates

Only these tokens are accepted: `{{param.x}}`, `{{var.x[.path]}}`, `{{run.id}}`, `{{run.unique}}` (the per-test
tag), `{{secret.NAME}}` (allowlist: `DEMO_USER_PASSWORD`). A string that is exactly one token keeps the value's
type (numbers stay numbers).

## Cross-field validation rules

* At least one assertion step (`assertUi`, `assertUrl`, `apiAssert`, `dbVerify`).
* Any non-GET `apiRequest` or `shop.checkout` ⇒ `policy.mutatesState: true` and `cleanup.strategy ≠ "none"`.
* `{{var.x}}` must be defined by an earlier `extract`, `apiRequest` or business action; `apiAssert.response` must
  name an earlier `apiRequest`.
* `{{param.x}}` must exist in every parameter set unless a data provider supplies rows.
* Approved/rejected specs must include `approval.reviewer`.

## Versioning and compatibility

* `schemaVersion` is a literal; a future `1.1` must remain a superset (new optional fields or action types).
  Breaking changes require `2.0` and a migration that rewrites stored specs with new versions.
* Spec `version` increments on every content edit; approval changes do not create a new version but are recorded
  in `audit_log`. Run results store the spec version that was executed.
