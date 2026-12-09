import type { ElementRef } from "../../specification/schema.js";

/**
 * Logical element catalogue for the local demo shop. Page objects, scenario templates,
 * the recorder, and the locator registry all reference these identities.
 */
export const SHOP_APP_ID = "demo-shop";

const ref = (page: string, key: string, locator: ElementRef["locator"], description: string): ElementRef => ({
  locator,
  element: { page, key },
  description
});

export const ShopElements = {
  loginEmail: ref("shop-login", "email", { strategy: "label", value: "Email" }, "Login email field"),
  loginPassword: ref("shop-login", "password", { strategy: "label", value: "Password" }, "Login password field"),
  loginSubmit: ref("shop-login", "sign-in", { strategy: "role", role: "button", name: "Sign in" }, "Sign in button"),
  loginError: ref("shop-login", "login-error", { strategy: "testId", value: "login-error" }, "Login error message"),
  signedInUser: ref("shop-header", "signed-in-user", { strategy: "testId", value: "signed-in-user" }, "Signed-in user badge"),
  cartLink: ref("shop-header", "cart-link", { strategy: "testId", value: "cart-link" }, "Cart link in header"),
  catalogLink: ref("shop-header", "catalog-link", { strategy: "role", role: "link", name: "Products" }, "Products link"),
  search: ref("shop-catalog", "search", { strategy: "role", role: "searchbox", name: "Search products" }, "Product search box"),
  searchButton: ref("shop-catalog", "search-button", { strategy: "role", role: "button", name: "Search" }, "Search button"),
  resultCount: ref("shop-catalog", "result-count", { strategy: "testId", value: "result-count" }, "Search result count"),
  emptyResults: ref("shop-catalog", "empty-results", { strategy: "testId", value: "empty-results" }, "Empty search results message"),
  cartError: ref("shop-catalog", "cart-error", { strategy: "testId", value: "cart-error" }, "Add-to-cart validation message"),
  productCard: (sku: string) => ref("shop-catalog", `card-${sku.toLowerCase()}`, { strategy: "testId", value: `product-card-${sku}` }, `Product card ${sku}`),
  productStock: (sku: string) => ref("shop-catalog", `stock-${sku.toLowerCase()}`, { strategy: "testId", value: `product-stock-${sku}` }, `Stock badge ${sku}`),
  quantity: (name: string, sku: string) =>
    ref("shop-catalog", `qty-${sku.toLowerCase()}`, { strategy: "label", value: `Quantity for ${name}` }, `Quantity input for ${name}`),
  addToCart: (name: string, sku: string) =>
    ref("shop-catalog", `add-${sku.toLowerCase()}`, { strategy: "role", role: "button", name: `Add ${name} to cart` }, `Add ${name} to cart button`),
  cartLine: ref("shop-cart", "cart-line", { strategy: "testId", value: "cart-line" }, "Cart line"),
  cartQuantity: ref("shop-cart", "cart-quantity", { strategy: "testId", value: "cart-quantity" }, "Cart quantity"),
  cartTotal: ref("shop-cart", "cart-total", { strategy: "testId", value: "cart-total" }, "Cart total"),
  customerName: ref("shop-cart", "customer-name", { strategy: "label", value: "Name for the order" }, "Order customer name"),
  placeOrder: ref("shop-cart", "place-order", { strategy: "role", role: "button", name: "Place order" }, "Place order button"),
  orderError: ref("shop-cart", "order-error", { strategy: "testId", value: "order-error" }, "Order error message"),
  confirmationHeading: ref("shop-confirmation", "heading", { strategy: "role", role: "heading", name: "Order confirmed" }, "Confirmation heading"),
  orderId: ref("shop-confirmation", "order-id", { strategy: "testId", value: "order-id" }, "Confirmed order id"),
  orderTotal: ref("shop-confirmation", "order-total", { strategy: "testId", value: "order-total" }, "Confirmed order total")
};

export const SHOP_PRODUCTS = [
  { id: 1, name: "Laptop Pro", sku: "LAPTOP-PRO", price: 1299.0, stock: 25 },
  { id: 2, name: "Wireless Mouse", sku: "MOUSE-WL", price: 29.99, stock: 100 },
  { id: 3, name: "USB-C Dock", sku: "DOCK-USBC", price: 89.5, stock: 40 },
  { id: 4, name: "Mechanical Keyboard", sku: "KEYB-MECH", price: 119.0, stock: 3 },
  { id: 5, name: "4K Monitor", sku: "MON-4K", price: 349.0, stock: 0 }
] as const;

export function formatMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** Human-readable catalogue given to LLM providers as reference data. */
export function describeElementCatalog(): string {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(ShopElements)) {
    if (typeof value === "function") continue;
    lines.push(`${name}: ${JSON.stringify(value.locator)} (${value.description})`);
  }
  lines.push('productCard(sku): {"strategy":"testId","value":"product-card-<SKU>"}');
  lines.push('quantity(name): {"strategy":"label","value":"Quantity for <Product Name>"}');
  lines.push('addToCart(name): {"strategy":"role","role":"button","name":"Add <Product Name> to cart"}');
  return lines.join("\n");
}
