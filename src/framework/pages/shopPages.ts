import { expect, type Page } from "@playwright/test";
import type { ElementRef } from "../../specification/schema.js";
import type { ElementResolver } from "../locators/resolve.js";
import { StepError } from "../../execution/errors.js";
import { ShopElements as E } from "./shopElements.js";

/**
 * Page objects for the demo shop. Every element goes through an ElementResolver so the same
 * business actions benefit from the locator registry when run by the execution engine.
 */
export class ShopApp {
  constructor(
    readonly page: Page,
    private readonly resolver: ElementResolver,
    private readonly navigate: (path: string) => Promise<void>
  ) {}

  async el(ref: ElementRef) {
    return (await this.resolver.resolve(ref, "interact")).locator;
  }

  async login(email: string, password: string): Promise<void> {
    await this.navigate("#/login");
    await (await this.el(E.loginEmail)).fill(email);
    await (await this.el(E.loginPassword)).fill(password);
    await (await this.el(E.loginSubmit)).click();
    await this.waitForOutcome("signed-in-user", "login-error", "Login rejected");
  }

  /** Waits for either the success marker or the error marker so business rejections are not mistaken for locator failures. */
  private async waitForOutcome(successTestId: string, errorTestId: string, label: string): Promise<void> {
    const success = this.page.getByTestId(successTestId);
    const error = this.page.getByTestId(errorTestId);
    await expect(success.or(error).first()).toBeVisible({ timeout: 10000 });
    if (await error.isVisible()) {
      throw new StepError("application_defect", `${label}: ${(await error.innerText()).trim()}`);
    }
  }

  async search(term: string): Promise<number> {
    await this.navigate("#/products");
    await (await this.el(E.search)).fill(term);
    await (await this.el(E.searchButton)).click();
    const countText = (await (await this.el(E.resultCount)).innerText()).trim();
    const match = countText.match(/^(\d+) products?$/);
    return match ? Number(match[1]) : 0;
  }

  async addToCart(productName: string, sku: string, quantity: number): Promise<void> {
    await this.navigate("#/products");
    await (await this.el(E.quantity(productName, sku))).fill(String(quantity));
    await (await this.el(E.addToCart(productName, sku))).click();
    await expect(await this.el(E.cartLink)).toContainText(`Cart (${quantity})`);
  }

  async checkout(customerName: string): Promise<{ orderId: number; orderTotal: number }> {
    await (await this.el(E.cartLink)).click();
    await (await this.el(E.customerName)).fill(customerName);
    await (await this.el(E.placeOrder)).click();
    await this.waitForOutcome("order-id", "order-error", "Order rejected");
    const idText = await (await this.el(E.orderId)).innerText();
    const totalText = await (await this.el(E.orderTotal)).innerText();
    const orderId = Number(idText.match(/(\d+)/)?.[1]);
    const orderTotal = Number(totalText.replace(/[^0-9.]/g, ""));
    if (!Number.isInteger(orderId)) throw new Error(`Could not read order id from '${idText}'`);
    return { orderId, orderTotal };
  }
}
