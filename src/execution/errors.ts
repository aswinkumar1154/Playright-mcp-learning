export const FAILURE_CATEGORIES = [
  "application_defect",
  "locator_failure",
  "ambiguous_locator",
  "synchronization",
  "invalid_test_data",
  "api_failure",
  "database_failure",
  "infrastructure",
  "policy_violation",
  "unknown"
] as const;
export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

/** Error raised by trusted step handlers with an explicit failure classification. */
export class StepError extends Error {
  constructor(
    readonly category: FailureCategory,
    message: string,
    readonly details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "StepError";
  }
}

/** Classifies an arbitrary thrown error (e.g. from Playwright) into a failure category. */
export function classifyError(err: unknown): { category: FailureCategory; message: string } {
  if (err instanceof StepError) return { category: err.category, message: err.message };
  const message = err instanceof Error ? err.message : String(err);
  const m = message.toLowerCase();
  if (m.includes("strict mode violation")) return { category: "ambiguous_locator", message };
  if (/net::err_connection_refused|econnrefused|browser has been closed|target page, context or browser has been closed|executable doesn't exist|browsertype\.launch/.test(m)) {
    return { category: "infrastructure", message };
  }
  if (/expect\(.*\)\.(to|not)/.test(m) || m.includes("expected") || m.includes("received")) {
    if (m.includes("timeout") && (m.includes("element(s) not found") || m.includes("waiting for"))) {
      return { category: m.includes("not found") ? "locator_failure" : "synchronization", message };
    }
    return { category: "application_defect", message };
  }
  if (m.includes("timeout")) return { category: "synchronization", message };
  return { category: "unknown", message };
}

/** Human-readable reasoning per category, used in diagnoses. */
export const CATEGORY_GUIDANCE: Record<FailureCategory, string> = {
  application_defect: "The element/API/database was reachable but returned a different value than the approved expectation. Treat as a potential product defect; do not change the expectation without a business decision.",
  locator_failure: "The target element could not be found with the approved locator. Review the proposed alternative locators; approving one does not change any business assertion.",
  ambiguous_locator: "The locator matched more than one element. Make it more specific (role + name, or a unique test id).",
  synchronization: "The element existed but did not reach the expected state in time. Check for slow responses or missing wait conditions.",
  invalid_test_data: "Test inputs were rejected before the behaviour under test was exercised. Review parameters or data-provider rows.",
  api_failure: "The API request failed at the transport level or returned a server error (5xx).",
  database_failure: "The verification query could not be executed against PostgreSQL.",
  infrastructure: "The browser, network, or target application was unavailable. This is not a test verdict.",
  policy_violation: "The spec attempted something the execution policy forbids (unapproved spec, non-allowlisted URL, or forbidden state change).",
  unknown: "The failure could not be classified automatically. Inspect the trace and screenshot."
};
