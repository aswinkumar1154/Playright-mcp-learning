import { chromium, expect, test } from "@playwright/test";
import { loadConfig } from "../../src/config/index.js";
import { approve, json, REVIEWER, runAndWait, STUDIO, type SpecLike } from "./helpers.js";

interface Timeline {
  include: boolean;
  kind: string;
  url: string;
  locator?: Record<string, unknown>;
  value?: string;
  sensitive?: boolean;
  assertion?: string;
  expected?: string;
}

test.describe("Mode B · real browser recording → timeline → canonical spec → replay", () => {
  test.setTimeout(240000);

  test("a recorded workflow with toolbar checkpoints converts and replays through the shared engine", async ({ request }) => {
    const start = await request.post(`${STUDIO}/recordings`, { data: { targetId: "demo-shop", startPath: "#/login", headless: true, exposeCdp: true } });
    test.skip(start.status() === 409 && (await start.text()).includes("RECORDER_TEST_HOOKS"), "API was started without RECORDER_TEST_HOOKS=1");
    const rec = await json<{ id: string; cdpEndpoint: string }>(start);
    expect(rec.cdpEndpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // Act as the human tester inside the recorder's own browser.
    const browser = await chromium.connectOverCDP(rec.cdpEndpoint);
    try {
      const page = browser.contexts()[0].pages().find((p) => p.url().includes("/shop/"))!;
      expect(page).toBeTruthy();
      const toolbar = (name: string) => page.locator("[data-studio-recorder]").getByRole("button", { name });
      await page.getByLabel("Email", { exact: true }).fill("customer@demo.local");
      await page.getByLabel("Password", { exact: true }).fill(loadConfig().DEMO_USER_PASSWORD);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByTestId("signed-in-user")).toBeVisible();
      await toolbar("Assert text").click();
      await page.getByTestId("signed-in-user").click();
      await page.getByLabel("Quantity for Wireless Mouse", { exact: true }).fill("2");
      await page.getByRole("button", { name: "Add Wireless Mouse to cart" }).click();
      await page.getByTestId("cart-link").click();
      await expect(page.getByTestId("cart-total")).toHaveText("$59.98");
      await toolbar("Assert text").click();
      await page.getByTestId("cart-total").click();

      await expect
        .poll(async () => (await json<{ events: unknown[] }>(await request.get(`${STUDIO}/recordings/${rec.id}`))).events.length, { timeout: 10000 })
        .toBeGreaterThanOrEqual(8);
    } finally {
      // Stopping the recording closes its browser; the CDP connection ends with it.
    }

    const stopped = await json<{ events: { kind: string; value?: string; sensitive?: boolean }[]; timeline: Timeline[] }>(await request.post(`${STUDIO}/recordings/${rec.id}/stop`, { data: {} }));
    await browser.close().catch(() => undefined);

    // The password was never captured.
    const pw = stopped.events.find((e) => e.sensitive);
    expect(pw).toBeTruthy();
    expect(pw!.value).toBeUndefined();
    expect(JSON.stringify(stopped)).not.toContain(loadConfig().DEMO_USER_PASSWORD);
    const asserts = stopped.timeline.filter((t) => t.kind === "assert");
    expect(asserts.map((a) => a.expected)).toEqual(["Demo Customer", "$59.98"]);
    expect(stopped.timeline.every((t) => !("x" in t) && !("y" in t))).toBe(true);

    const conversion = await json<{ spec: SpecLike; notes: string[] }>(
      await request.post(`${STUDIO}/recordings/${rec.id}/convert`, {
        data: {
          name: "Recorded mouse cart total",
          objective: "A signed-in customer adds two Wireless Mice and the cart shows the correct total.",
          expectedOutcomes: ["Header shows Demo Customer", "Cart total is $59.98"],
          priority: "high",
          category: "positive",
          timeline: stopped.timeline
        }
      })
    );
    const spec = conversion.spec;
    expect(spec.mode).toBe("recording");
    expect(spec.approval.state).toBe("draft");
    expect(conversion.notes.join(" ")).toContain("Sensitive value");

    await approve(request, spec.id);
    const run = await runAndWait(request, [spec.id]);
    expect(run.status, JSON.stringify(run.results.map((r) => [r.outcome, r.error]))).toBe("completed");
    expect(run.results[0].mode).toBe("recording");
    expect(run.results[0].outcome).toBe("passed");
    expect(run.results[0].steps.filter((s) => s.type === "assertUi")).toHaveLength(2);
    void REVIEWER;
  });
});
