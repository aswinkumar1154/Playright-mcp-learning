import { test, expect } from "@playwright/test";

// Studio UI: navigation, Mode A design/review/approval, run initiation, real result display and evidence links.

const SECTIONS = [
  ["Overview", "Overview"],
  ["Feature-to-test designer", "Feature-to-test designer"],
  ["Record and replay", "Record and replay"],
  ["Agentic exploration", "Agentic exploration"],
  ["Test repository", "Test repository"],
  ["Execution center", "Execution center"],
  ["API testing", "API testing"],
  ["Test data & database", "Test data and database verification"],
  ["Locator intelligence", "Locator intelligence and healing"],
  ["Reports & history", "Reports and run history"],
  ["AI providers", "Local AI provider settings"],
  ["Settings", "Application and execution settings"]
] as const;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("studio.reviewer", "UI Smoke Reviewer"));
});

test("every navigation item opens a working screen without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Studio sections" });
  for (const [link, heading] of SECTIONS) {
    await nav.getByRole("link", { name: link, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
  await expect(page.getByTitle("Active AI provider")).toContainText("Mock");
  expect(errors).toEqual([]);
});

test("feature description → generated plan → edit → approve/reject → run → real results with evidence links", async ({ page }) => {
  test.setTimeout(180000);
  await page.goto("/#/designer");
  await page.getByLabel("Feature description").fill("Customers must not be able to order more units than are in stock, and unknown product ids must be rejected by the API.");
  await page.getByRole("button", { name: "Generate test plan" }).click();
  const scenarios = page.getByRole("list", { name: "Generated scenarios" });
  await expect(scenarios.getByRole("button")).not.toHaveCount(0);

  // Reject one scenario.
  await scenarios.getByRole("button", { name: /Unknown product id returns 404/ }).click();
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(scenarios.getByRole("button", { name: /Unknown product id returns 404/ })).toContainText("Rejected");

  // Edit, save (new version, back to draft), then approve another.
  await scenarios.getByRole("button", { name: /Quantity above available stock/ }).click();
  await page.getByLabel("Scenario name").fill("Quantity above available stock is rejected (reviewed)");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved as v2" })).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(scenarios.getByRole("button", { name: /\(reviewed\)/ })).toContainText("Approved");

  // Invalid edits are refused with schema issues.
  await page.getByLabel("Steps JSON (validated against the canonical schema on save)").fill('[{"type":"navigate","path":"#/products"}]');
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("explicit assertion");

  await page.getByRole("button", { name: /Run approved scenarios \(1\)/ }).click();
  await expect(page).toHaveURL(/#\/execution\/run-/);
  await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible({ timeout: 120000 });
  await expect(page.getByRole("button", { name: /Quantity above available stock is rejected \(reviewed\)/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Playwright HTML report" })).toHaveAttribute("href", /\/api\/studio\/runs\/run-.*\/report\/index\.html/);
  await expect(page.getByRole("link", { name: "JSON summary" })).toBeVisible();
});

test("a failing run shows the failure, its diagnosis and evidence links", async ({ page, request }) => {
  test.setTimeout(180000);
  const id = `ui-fail-${Date.now().toString(36)}`;
  const create = await request.post("http://127.0.0.1:3000/api/studio/specs", {
    data: {
      id,
      name: "UI shows wrong price failure",
      objective: "Deliberately wrong expectation to verify failure reporting.",
      target: { id: "demo-shop" },
      category: "negative",
      priority: "low",
      risk: "low",
      expectedOutcomes: ["Price is $1.00 (intentionally wrong)"],
      policy: { timeoutMs: 20000, retries: 0, mutatesState: false },
      cleanup: { strategy: "none" },
      steps: [
        { type: "navigate", path: "#/products" },
        { type: "assertUi", target: { locator: { strategy: "testId", value: "product-price-MOUSE-WL" } }, assertion: "textEquals", expected: "$1.00" }
      ]
    }
  });
  expect(create.status()).toBe(201);
  await page.goto(`/#/repository/${id}`);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: /Run this spec \(1\)/ }).click();
  await expect(page.getByText("Failed", { exact: true }).first()).toBeVisible({ timeout: 120000 });
  await expect(page.getByRole("heading", { name: /Diagnosis: application defect/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^screenshot/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^trace/ })).toBeVisible();
});