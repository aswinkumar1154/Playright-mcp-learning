import type { Locator, Page } from "@playwright/test";
import type { ElementRef, LocatorDescriptor } from "../../specification/schema.js";

/** Maps a declarative locator descriptor to a Playwright locator. Only these strategies exist. */
export function toPlaywrightLocator(page: Page, d: LocatorDescriptor): Locator {
  switch (d.strategy) {
    case "role":
      return page.getByRole(d.role, d.name ? { name: d.name, exact: d.exact ?? true } : undefined);
    case "label":
      return page.getByLabel(d.value, { exact: d.exact ?? true });
    case "testId":
      return page.getByTestId(d.value);
    case "text":
      return page.getByText(d.value, { exact: d.exact ?? false });
    case "placeholder":
      return page.getByPlaceholder(d.value, { exact: true });
    case "css":
      return page.locator(d.value);
  }
}

export function describeLocator(d: LocatorDescriptor): string {
  switch (d.strategy) {
    case "role":
      return `getByRole('${d.role}'${d.name ? `, { name: '${d.name}' }` : ""})`;
    case "label":
      return `getByLabel('${d.value}')`;
    case "testId":
      return `getByTestId('${d.value}')`;
    case "text":
      return `getByText('${d.value}')`;
    case "placeholder":
      return `getByPlaceholder('${d.value}')`;
    case "css":
      return `locator('${d.value}')`;
  }
}

export type ResolvePurpose = "interact" | "read" | "absence";

export interface ResolvedElement {
  locator: Locator;
  descriptor: LocatorDescriptor;
  repaired?: { from: LocatorDescriptor; to: LocatorDescriptor; alternativeIndex: number };
}

export interface ElementResolver {
  resolve(ref: ElementRef, purpose: ResolvePurpose): Promise<ResolvedElement>;
}

/** Resolver without registry or healing, used by hand-written tests and the recorder preview. */
export class PlainResolver implements ElementResolver {
  constructor(private readonly page: Page) {}
  async resolve(ref: ElementRef): Promise<ResolvedElement> {
    return { locator: toPlaywrightLocator(this.page, ref.locator), descriptor: ref.locator };
  }
}
