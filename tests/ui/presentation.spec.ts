import { test, expect } from "@playwright/test";

// Interactive presentation hosted at /presentation/ — deck mechanics, explainers, assistant and live Studio widgets.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("studio.reviewer", "Deck Tester"));
});

test("deck navigation, fragments, overview, help and live status", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/presentation/");
  await expect(page.getByRole("heading", { level: 1, name: /AI E2E Automation/ })).toBeVisible();
  await expect(page.getByRole("status").first()).toContainText("Studio ok");
  await expect(page.locator("#counter")).toHaveText("1 / 21");

  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("heading", { name: "The problem" })).toBeVisible();
  const fragments = page.locator(".slide.active .fragment.visible");
  await expect(fragments).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(fragments).toHaveCount(1);

  await page.keyboard.press("o");
  await expect(page.getByRole("dialog", { name: "Slide overview" })).toBeVisible();
  await page.getByRole("button", { name: /Live · Healing lab/ }).click();
  await expect(page.getByRole("heading", { name: /Break a button/ })).toBeVisible();
  await expect(page).toHaveURL(/#12$/);

  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeHidden();
  expect(errors).toEqual([]);
});

test("interactive explainers: glossary, architecture trace, confidence calculator, quiz", async ({ page }) => {
  await page.goto("/presentation/#4");
  const card = page.getByRole("button", { name: /^Locator: show meaning/ });
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");

  await page.goto("/presentation/#5");
  await page.reload();
  await page.getByRole("button", { name: "Trace mode B" }).click();
  await expect(page.locator(".slide.active .node.lit")).toHaveCount(7);
  await expect(page.locator(".arch-info")).toContainText("Mode B");

  await page.goto("/presentation/#11");
  await page.reload();
  await expect(page.locator(".conf-total")).toHaveText("Confidence 0.675");
  await page.getByRole("button", { name: "✓ matches" }).first().click();
  await expect(page.locator(".conf-total")).toHaveText("Confidence 0.375");
  await expect(page.locator(".conf-verdict")).toContainText("Too weak");

  await page.goto("/presentation/#13");
  await page.reload();
  await page.locator(".quiz-opt").filter({ hasText: "Failed" }).click();
  await expect(page.locator(".quiz-feedback")).toContainText("Correct");
});

test("assistant answers offline questions and performs live actions", async ({ page }) => {
  await page.goto("/presentation/");
  await page.keyboard.press("a");
  const input = page.getByRole("textbox", { name: "Ask a question" });
  await input.fill("Is my data sent to the internet?");
  await input.press("Enter");
  await expect(page.locator(".msg.bot").last()).toContainText("127.0.0.1", { timeout: 10000 });

  await input.fill("studio status");
  await input.press("Enter");
  await expect(page.locator(".msg.bot").last()).toContainText("database connected", { timeout: 10000 });

  await input.fill("generate tests for the login page");
  await input.press("Enter");
  await expect(page.locator(".msg.bot").last()).toContainText("validated draft", { timeout: 20000 });

  await input.fill("go to healing lab");
  await input.press("Enter");
  await expect(page.getByRole("heading", { name: /Break a button/ })).toBeVisible();
});

test("live Mode A slide generates, approves and runs real scenarios", async ({ page }) => {
  test.setTimeout(180000);
  await page.goto("/presentation/#7");
  await page.getByRole("button", { name: "✦ Generate test plan" }).click();
  await expect(page.locator(".scenario")).not.toHaveCount(0);
  // Keep only one fast, read-only scenario selected for this check.
  for (const cb of await page.locator(".scenario input").all()) await cb.setChecked(false);
  await page.locator(".scenario").filter({ hasText: "Out-of-stock product cannot be added to cart" }).locator("input").check();
  await page.getByRole("button", { name: "Approve & run selected" }).click();
  await expect(page.locator(".run-out .run-head .badge").first()).toHaveText("Completed", { timeout: 150000 });
  await expect(page.locator(".run-out table.results")).toContainText("Passed");
  await expect(page.getByRole("link", { name: "HTML report ↗" })).toBeVisible();
});

test("live dashboard renders persisted data", async ({ page }) => {
  await page.goto("/presentation/#16");
  await expect(page.locator(".dash .stat").first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator(".dash .stats")).toContainText("feature specs");
});

test("self-healing lab walks baseline → drift → approve → repaired → rollback", async ({ page }) => {
  test.setTimeout(300000);
  await page.goto("/presentation/#12");
  const out = page.locator(".lab-out");
  const step = (name: RegExp) => page.locator(".lab-steps button").filter({ hasText: name });
  const latest = out.locator(".lab-run").first();

  await step(/^5 · Reset/).click(); // start from a clean registry; may report "not registered yet"
  await step(/^0 · Prepare/).click();
  await expect(page.locator(".slide.active p.small.muted")).toContainText("Using spec", { timeout: 30000 });

  await step(/^1 · Baseline/).click();
  await expect(latest.locator(".run-head .badge").first()).toHaveText(/Completed/, { timeout: 120000 });

  await step(/^2 · Break/).click();
  await expect(latest.locator("table.results")).toContainText("Needs review", { timeout: 120000 });
  await expect(latest.locator(".proposal")).toContainText("getByTestId('submit-order')", { timeout: 20000 });

  await step(/^3 · Approve/).click();
  await expect(latest).toContainText("Approved by Deck Tester");

  await step(/^4 · Run again/).click();
  await expect(latest.locator("table.results")).toContainText("Passed after approved repair", { timeout: 120000 });
  await expect(latest.locator(".repair")).toContainText("getByTestId('submit-order')");

  await step(/^5 · Reset/).click();
  await expect(latest).toContainText("0 alternative(s)");
});
