import { closePool, getPool } from "../src/framework/db/pool.js";
import { LocatorRegistry } from "../src/framework/locators/registry.js";
import { QA_PAGES } from "../src/specification/qaPlaygroundSchema.js";
import type { LocatorDescriptor } from "../src/specification/schema.js";

const QA_APP_ID = "qa-playground";

/**
 * QA Playground Element Locator Mappings
 * These are the logical element identities used by the locator registry.
 * Each entry maps a (pageId, elementKey) to a primary LocatorDescriptor.
 */
const QA_LOCATORS: Array<{
  pageId: string;
  elementKey: string;
  primary: LocatorDescriptor;
  description?: string;
}> = [
  // Home page
  { pageId: "home", elementKey: "welcome", primary: { strategy: "text", value: "Welcome to QA Playground" }, description: "Welcome message on home page" },
  { pageId: "home", elementKey: "loginLink", primary: { strategy: "role", role: "link", name: "Login" }, description: "Link to login page" },
  { pageId: "home", elementKey: "registerLink", primary: { strategy: "role", role: "link", name: "Register" }, description: "Link to register page" },
  { pageId: "home", elementKey: "productsLink", primary: { strategy: "role", role: "link", name: "Products" }, description: "Link to products page" },

  // Login page
  { pageId: "login", elementKey: "email", primary: { strategy: "label", value: "Email" }, description: "Email input field" },
  { pageId: "login", elementKey: "password", primary: { strategy: "label", value: "Password" }, description: "Password input field" },
  { pageId: "login", elementKey: "submit", primary: { strategy: "role", role: "button", name: "Login" }, description: "Login submit button" },
  { pageId: "login", elementKey: "registerLink", primary: { strategy: "role", role: "link", name: "Register" }, description: "Link to register page" },
  { pageId: "login", elementKey: "error", primary: { strategy: "css", value: ".alert-danger, .error-message, [role=alert]" }, description: "Login error message" },

  // Register page
  { pageId: "register", elementKey: "email", primary: { strategy: "label", value: "Email" }, description: "Email input field" },
  { pageId: "register", elementKey: "password", primary: { strategy: "label", value: "Password" }, description: "Password input field" },
  { pageId: "register", elementKey: "confirmPassword", primary: { strategy: "label", value: "Confirm Password" }, description: "Confirm password input field" },
  { pageId: "register", elementKey: "displayName", primary: { strategy: "label", value: "Display Name" }, description: "Display name input field" },
  { pageId: "register", elementKey: "submit", primary: { strategy: "role", role: "button", name: "Register" }, description: "Register submit button" },
  { pageId: "register", elementKey: "loginLink", primary: { strategy: "role", role: "link", name: "Login" }, description: "Link to login page" },
  { pageId: "register", elementKey: "error", primary: { strategy: "css", value: ".alert-danger, .error-message, [role=alert]" }, description: "Registration error message" },

  // Products page
  { pageId: "products", elementKey: "search", primary: { strategy: "placeholder", value: "Search products..." }, description: "Product search input" },
  { pageId: "products", elementKey: "categoryFilter", primary: { strategy: "label", value: "Category" }, description: "Category filter dropdown" },
  { pageId: "products", elementKey: "searchButton", primary: { strategy: "role", role: "button", name: "Search" }, description: "Search button" },
  { pageId: "products", elementKey: "results", primary: { strategy: "css", value: ".product-card, .product-list .item, [data-testid=product-card]" }, description: "Product results container" },
  { pageId: "products", elementKey: "productCard", primary: { strategy: "css", value: ".product-card, [data-testid=product-card]" }, description: "Individual product card" },
  { pageId: "products", elementKey: "productName", primary: { strategy: "css", value: ".product-name, [data-testid=product-name]" }, description: "Product name on card" },
  { pageId: "products", elementKey: "productPrice", primary: { strategy: "css", value: ".product-price, [data-testid=product-price]" }, description: "Product price on card" },
  { pageId: "products", elementKey: "productCategory", primary: { strategy: "css", value: ".product-category, [data-testid=product-category]" }, description: "Product category on card" },
  { pageId: "products", elementKey: "viewDetails", primary: { strategy: "role", role: "button", name: "View Details" }, description: "View details button on product card" },
  { pageId: "products", elementKey: "sortSelect", primary: { strategy: "label", value: "Sort by" }, description: "Sort dropdown" },
  { pageId: "products", elementKey: "noResults", primary: { strategy: "text", value: "No products found" }, description: "No results message" },

  // Product Detail page
  { pageId: "productDetail", elementKey: "name", primary: { strategy: "css", value: "[data-testid=product-name], .product-detail h1, .product-title" }, description: "Product name" },
  { pageId: "productDetail", elementKey: "price", primary: { strategy: "css", value: "[data-testid=product-price], .product-price, .price" }, description: "Product price" },
  { pageId: "productDetail", elementKey: "category", primary: { strategy: "css", value: "[data-testid=product-category], .product-category" }, description: "Product category" },
  { pageId: "productDetail", elementKey: "stock", primary: { strategy: "css", value: "[data-testid=product-stock], .product-stock, .stock" }, description: "Product stock" },
  { pageId: "productDetail", elementKey: "description", primary: { strategy: "css", value: "[data-testid=product-description], .product-description" }, description: "Product description" },
  { pageId: "productDetail", elementKey: "quantity", primary: { strategy: "label", value: "Quantity" }, description: "Quantity input" },
  { pageId: "productDetail", elementKey: "addToCart", primary: { strategy: "role", role: "button", name: "Add to Cart" }, description: "Add to cart button" },
  { pageId: "productDetail", elementKey: "backToProducts", primary: { strategy: "role", role: "link", name: "Back to Products" }, description: "Back to products link" },

  // Cart page
  { pageId: "cart", elementKey: "item", primary: { strategy: "css", value: ".cart-item, [data-testid=cart-item]" }, description: "Cart item row" },
  { pageId: "cart", elementKey: "itemName", primary: { strategy: "css", value: ".cart-item-name, [data-testid=cart-item-name]" }, description: "Cart item name" },
  { pageId: "cart", elementKey: "itemPrice", primary: { strategy: "css", value: ".cart-item-price, [data-testid=cart-item-price]" }, description: "Cart item price" },
  { pageId: "cart", elementKey: "itemQuantity", primary: { strategy: "css", value: ".cart-item-quantity, [data-testid=cart-item-quantity]" }, description: "Cart item quantity" },
  { pageId: "cart", elementKey: "itemTotal", primary: { strategy: "css", value: ".cart-item-total, [data-testid=cart-item-total]" }, description: "Cart item total" },
  { pageId: "cart", elementKey: "removeItem", primary: { strategy: "role", role: "button", name: "Remove" }, description: "Remove item button" },
  { pageId: "cart", elementKey: "updateQuantity", primary: { strategy: "label", value: "Quantity" }, description: "Update quantity input" },
  { pageId: "cart", elementKey: "subtotal", primary: { strategy: "css", value: ".cart-subtotal, [data-testid=cart-subtotal]" }, description: "Cart subtotal" },
  { pageId: "cart", elementKey: "shipping", primary: { strategy: "css", value: ".cart-shipping, [data-testid=cart-shipping]" }, description: "Shipping fee" },
  { pageId: "cart", elementKey: "total", primary: { strategy: "css", value: ".cart-total, [data-testid=cart-total]" }, description: "Cart total" },
  { pageId: "cart", elementKey: "checkoutButton", primary: { strategy: "role", role: "button", name: "Checkout" }, description: "Checkout button" },
  { pageId: "cart", elementKey: "continueShopping", primary: { strategy: "role", role: "link", name: "Continue Shopping" }, description: "Continue shopping link" },
  { pageId: "cart", elementKey: "toast", primary: { strategy: "css", value: ".toast, .notification, [role=alert], .alert-success" }, description: "Toast notification" },
  { pageId: "cart", elementKey: "emptyMessage", primary: { strategy: "text", value: "Your cart is empty" }, description: "Empty cart message" },

  // Checkout page
  { pageId: "checkout", elementKey: "shippingAddress", primary: { strategy: "label", value: "Shipping Address" }, description: "Shipping address textarea" },
  { pageId: "checkout", elementKey: "placeOrder", primary: { strategy: "role", role: "button", name: "Place Order" }, description: "Place order button" },
  { pageId: "checkout", elementKey: "orderSummary", primary: { strategy: "css", value: ".order-summary, [data-testid=order-summary]" }, description: "Order summary section" },
  { pageId: "checkout", elementKey: "backToCart", primary: { strategy: "role", role: "link", name: "Back to Cart" }, description: "Back to cart link" },

  // Orders page
  { pageId: "orders", elementKey: "confirmation", primary: { strategy: "css", value: ".order-confirmation, [data-testid=order-confirmation], .alert-success" }, description: "Order confirmation message" },
  { pageId: "orders", elementKey: "orderList", primary: { strategy: "css", value: ".order-list, [data-testid=order-list]" }, description: "Order list container" },
  { pageId: "orders", elementKey: "orderRow", primary: { strategy: "css", value: ".order-row, [data-testid=order-row]" }, description: "Individual order row" },
  { pageId: "orders", elementKey: "orderId", primary: { strategy: "css", value: ".order-id, [data-testid=order-id]" }, description: "Order ID" },
  { pageId: "orders", elementKey: "orderDate", primary: { strategy: "css", value: ".order-date, [data-testid=order-date]" }, description: "Order date" },
  { pageId: "orders", elementKey: "orderTotal", primary: { strategy: "css", value: ".order-total, [data-testid=order-total]" }, description: "Order total" },
  { pageId: "orders", elementKey: "orderStatus", primary: { strategy: "css", value: ".order-status, [data-testid=order-status]" }, description: "Order status" },
  { pageId: "orders", elementKey: "viewOrder", primary: { strategy: "role", role: "button", name: "View Order" }, description: "View order button" },
  { pageId: "orders", elementKey: "emptyMessage", primary: { strategy: "text", value: "No orders found" }, description: "No orders message" },

  // Profile page
  { pageId: "profile", elementKey: "welcome", primary: { strategy: "css", value: ".welcome, [data-testid=welcome], h1" }, description: "Welcome message" },
  { pageId: "profile", elementKey: "displayName", primary: { strategy: "label", value: "Display Name" }, description: "Display name field" },
  { pageId: "profile", elementKey: "email", primary: { strategy: "label", value: "Email" }, description: "Email field" },
  { pageId: "profile", elementKey: "role", primary: { strategy: "label", value: "Role" }, description: "User role" },
  { pageId: "profile", elementKey: "updateProfile", primary: { strategy: "role", role: "button", name: "Update Profile" }, description: "Update profile button" },
  { pageId: "profile", elementKey: "logout", primary: { strategy: "role", role: "button", name: "Logout" }, description: "Logout button" },

  // Admin Dashboard
  { pageId: "adminDashboard", elementKey: "stats", primary: { strategy: "css", value: ".admin-stats, [data-testid=admin-stats]" }, description: "Admin stats overview" },
  { pageId: "adminDashboard", elementKey: "manageProducts", primary: { strategy: "role", role: "link", name: "Manage Products" }, description: "Link to manage products" },
  { pageId: "adminDashboard", elementKey: "manageUsers", primary: { strategy: "role", role: "link", name: "Manage Users" }, description: "Link to manage users" },

  // Admin Products
  { pageId: "adminProducts", elementKey: "productList", primary: { strategy: "css", value: ".admin-product-list, [data-testid=admin-product-list]" }, description: "Admin product list" },
  { pageId: "adminProducts", elementKey: "addProduct", primary: { strategy: "role", role: "button", name: "Add Product" }, description: "Add product button" },
  { pageId: "adminProducts", elementKey: "editProduct", primary: { strategy: "role", role: "button", name: "Edit" }, description: "Edit product button" },
  { pageId: "adminProducts", elementKey: "deleteProduct", primary: { strategy: "role", role: "button", name: "Delete" }, description: "Delete product button" },
  { pageId: "adminProducts", elementKey: "confirmDelete", primary: { strategy: "role", role: "button", name: "Confirm" }, description: "Confirm delete button" },
  { pageId: "adminProducts", elementKey: "cancelDelete", primary: { strategy: "role", role: "button", name: "Cancel" }, description: "Cancel delete button" },
  { pageId: "adminProducts", elementKey: "productForm", primary: { strategy: "css", value: ".product-form, [data-testid=product-form]" }, description: "Product form" },
  { pageId: "adminProducts", elementKey: "nameInput", primary: { strategy: "label", value: "Name" }, description: "Product name input" },
  { pageId: "adminProducts", elementKey: "priceInput", primary: { strategy: "label", value: "Price" }, description: "Product price input" },
  { pageId: "adminProducts", elementKey: "stockInput", primary: { strategy: "label", value: "Stock" }, description: "Product stock input" },
  { pageId: "adminProducts", elementKey: "categoryInput", primary: { strategy: "label", value: "Category" }, description: "Product category input" },
  { pageId: "adminProducts", elementKey: "skuInput", primary: { strategy: "label", value: "SKU" }, description: "Product SKU input" },
  { pageId: "adminProducts", elementKey: "saveProduct", primary: { strategy: "role", role: "button", name: "Save" }, description: "Save product button" },

  // Admin Users
  { pageId: "adminUsers", elementKey: "userList", primary: { strategy: "css", value: ".admin-user-list, [data-testid=admin-user-list]" }, description: "Admin user list" },
  { pageId: "adminUsers", elementKey: "userRow", primary: { strategy: "css", value: ".user-row, [data-testid=user-row]" }, description: "User row" },
  { pageId: "adminUsers", elementKey: "userEmail", primary: { strategy: "css", value: ".user-email, [data-testid=user-email]" }, description: "User email" },
  { pageId: "adminUsers", elementKey: "userRole", primary: { strategy: "css", value: ".user-role, [data-testid=user-role]" }, description: "User role" },
  { pageId: "adminUsers", elementKey: "editUser", primary: { strategy: "role", role: "button", name: "Edit" }, description: "Edit user button" },
  { pageId: "adminUsers", elementKey: "deleteUser", primary: { strategy: "role", role: "button", name: "Delete" }, description: "Delete user button" },
];

async function seedQALocators(): Promise<void> {
  console.log("[seed-qa-locators] Starting QA Playground locator seeding...");

  const pool = getPool();
  const registry = new LocatorRegistry(pool);

  let successCount = 0;
  let errorCount = 0;

  for (const locator of QA_LOCATORS) {
    try {
      const entry = await registry.ensure(QA_APP_ID, locator.pageId, locator.elementKey, locator.primary);
      console.log(`  ✓ ${locator.pageId}.${locator.elementKey} (id: ${entry.id})`);
      successCount++;
    } catch (error) {
      console.error(`  ✗ ${locator.pageId}.${locator.elementKey}: ${(error as Error).message}`);
      errorCount++;
    }
  }

  console.log(`\n[seed-qa-locators] Completed: ${successCount} succeeded, ${errorCount} failed`);

  // Verify all pages from QA_PAGES have at least some locators
  const entries = await registry.list();
  const qaEntries = entries.filter((e) => e.appId === QA_APP_ID);
  const pagesWithLocators = new Set(qaEntries.map((e) => e.pageId));

  console.log(`\n[seed-qa-locators] Pages with locators (${pagesWithLocators.size}/${QA_PAGES.length}):`);
  for (const page of QA_PAGES) {
    const count = qaEntries.filter((e) => e.pageId === page).length;
    const status = count > 0 ? "✓" : "✗";
    console.log(`  ${status} ${page}: ${count} elements`);
  }

  await closePool();
}

seedQALocators().catch((err) => {
  console.error("[seed-qa-locators] Fatal error:", err);
  process.exit(1);
});