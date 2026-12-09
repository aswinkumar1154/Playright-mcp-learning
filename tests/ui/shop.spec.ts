import { test, expect } from "../../src/framework/fixtures/index.js";
import { runNamedQuery } from "../../src/framework/db/queries.js";
import { loadConfig } from "../../src/config/index.js";

// Demo shop through the shared page objects: UI → API → PostgreSQL.

test("customer signs in, orders two laptops, and the order is persisted with the correct total", async ({ page, shop, db, testTag }) => {
  await page.context().route("**/api/orders", (route) => route.continue({ headers: { ...route.request().headers(), "x-test-run-id": testTag } }));
  try {
    await shop.login("customer@demo.local", loadConfig().DEMO_USER_PASSWORD);
    await shop.addToCart("Laptop Pro", "LAPTOP-PRO", 2);
    await page.getByTestId("cart-link").click();
    await expect(page.getByTestId("cart-total")).toHaveText("$2598.00");
    const { orderId, orderTotal } = await shop.checkout(`UI ${testTag}`);
    expect(orderTotal).toBe(2598);
    const rows = await runNamedQuery(db, "orderById", { orderId });
    expect(rows[0]).toMatchObject({ quantity: 2, total: 2598, run_tag: testTag });
  } finally {
    await db.query("DELETE FROM orders WHERE run_tag=$1", [testTag]);
  }
});

test("invalid credentials show an error and keep the user signed out", async ({ page, target }) => {
  await page.goto(`${target.baseUrl}#/login`);
  await page.getByLabel("Email", { exact: true }).fill("customer@demo.local");
  await page.getByLabel("Password", { exact: true }).fill("definitely-wrong");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("login-error")).toHaveText("Invalid email or password");
  await expect(page.getByTestId("signed-in-user")).toBeHidden();
});

test("quantity validation and availability in the catalogue", async ({ page, target }) => {
  await page.goto(`${target.baseUrl}#/products`);
  await page.getByLabel("Quantity for Mechanical Keyboard", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Add Mechanical Keyboard to cart" }).click();
  await expect(page.getByTestId("cart-error")).toHaveText("Only 3 unit(s) available");
  await page.getByLabel("Quantity for Wireless Mouse", { exact: true }).fill("11");
  await page.getByRole("button", { name: "Add Wireless Mouse to cart" }).click();
  await expect(page.getByTestId("cart-error")).toHaveText("Quantity must be between 1 and 10");
  await expect(page.getByRole("button", { name: "Add 4K Monitor to cart" })).toBeDisabled();
  await expect(page.getByTestId("cart-link")).toHaveText("Cart (0)");
});

test("search narrows results and shows an empty state", async ({ shop, page }) => {
  expect(await shop.search("dock")).toBe(1);
  await expect(page.getByTestId("product-card-DOCK-USBC")).toBeVisible();
  expect(await shop.search("nothing-matches-this")).toBe(0);
  await expect(page.getByTestId("empty-results")).toContainText("No products match");
});
