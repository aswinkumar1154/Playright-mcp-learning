# QA Playground Integration Guide

This guide documents the integration of the **QA Playground** target application into the AI Automation Studio framework.

## Overview

QA Playground is a demo e-commerce application designed for UI/API/SQL automation practice. It runs on port 3020 and includes intentional defects for testing practice.

## Architecture

### Project Structure

```
apps/qa-playground/
├── src/
│   ├── server.ts          # Main Express server
│   ├── db.ts              # SQLite database module
│   ├── routes/
│   │   ├── auth.ts        # Authentication routes
│   │   ├── products.ts    # Product management routes
│   │   ├── cart.ts        # Shopping cart routes
│   │   ├── checkout.ts    # Checkout and orders routes
│   │   └── admin.ts       # Admin panel routes
│   └── middleware/
│       └── auth.ts        # Authentication middleware
├── data/
│   ├── schema.sql         # Database schema
│   ├── seed.sql           # Test data
│   └── qa-playground.db   # SQLite database file
├── public/
│   └── index.html         # Frontend entry point
├── package.json           # Dependencies
└── vite.config.ts         # Vite config for frontend
```

### Database Schema

The application uses SQLite with the following tables:

- **users** - User accounts and authentication
- **products** - Product catalog
- **orders** - Order records
- **order_items** - Order line items
- **categories** - Product categories
- **addresses** - User shipping/billing addresses

### API Endpoints

| Route | Method | Description |
|-------|--------|-------------|
| `/api/auth/login` | POST | User login |
| `/api/auth/register` | POST | User registration |
| `/api/auth/logout` | POST | User logout |
| `/api/auth/me` | GET | Get current user |
| `/api/health` | GET | Health check endpoint |
| `/api/products` | GET | List all products |
| `/api/products/:id` | GET | Get product by ID |
| `/api/products/sku/:sku` | GET | Get product by SKU |
| `/api/products/categories` | GET | List categories |
| `/api/cart` | GET | Get user cart |
| `/api/cart/add` | POST | Add item to cart |
| `/api/cart/update` | PUT | Update cart item |
| `/api/cart/:productId` | DELETE | Remove item from cart |
| `/api/cart` | DELETE | Clear cart |
| `/api/checkout` | POST | Create order |
| `/api/checkout/:orderId` | GET | Get order status |
| `/api/checkout/user/orders` | GET | List user orders |
| `/api/admin/users` | GET | List all users (admin) |
| `/api/admin/orders` | GET | List all orders (admin) |
| `/api/admin/stats` | GET | Get stats (admin) |

## Known Bugs (Intentional Defects)

### API Bugs

#### API-1: Invalid Credentials Returns 200
**Location:** `/api/auth/login`
**Description:** When using invalid credentials, the API returns HTTP 200 instead of 401.
**Impact:** Security issue - allows credential enumeration

#### API-2: Order Created Returns 200
**Location:** `/api/checkout`
**Description:** Successful order creation returns HTTP 200 instead of 201.
**Impact:** Non-standard HTTP status code

#### API-3: Delete Non-existent Product Returns 200
**Location:** `/api/products/:id` (DELETE)
**Description:** When deleting a product that doesn't exist, returns HTTP 200 with success message instead of 404.
**Impact:** Client cannot distinguish between success and no-op

#### API-4: Product Price Not Updated
**Location:** `/api/products/:id` (PUT)
**Description:** Updating product 3 (SKU: PRD-003) doesn't update the price field.
**Impact:** Data inconsistency

#### API-5: String Price Instead of Number
**Location:** `/api/products` (GET)
**Description:** Product 2 (SKU: PRD-002) returns price as string "$29.99" instead of number.
**Impact:** Client must handle type coercion

#### API-6: Negative Prices Allowed
**Location:** Product creation
**Description:** Allows creating products with negative prices.
**Impact:** Financial data integrity

#### API-7: Password Hash Exposed in Admin API
**Location:** `/api/admin/users`
**Description:** Admin user listing includes `password_hash` field in response.
**Impact:** Security vulnerability - password hashes exposed to admins

### UI Bugs

#### UI-1: Cart Total Missing Shipping
**Location:** Cart page
**Description:** Total cost doesn't include calculated shipping.
**Impact:** Checkout price mismatch

#### UI-2: Order Total Shows Decimal Tax
**Location:** Order confirmation
**Description:** Tax shows $2.400 instead of $2.40
**Impact:** Display precision issue

*(Additional UI bugs defined in QA_PAGES specification)*

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3020 | Server port |
| `QA_PLAYGROUND_DB_PATH` | data/qa-playground.db | Database file path |

### Target Definition

The QA Playground target is configured in `src/config/index.ts`:

```typescript
{
  id: "qa-playground",
  name: "QA Playground",
  baseUrl: "http://127.0.0.1:3020",
  apiBaseUrl: "http://127.0.0.1:3020/api",
  description: "Demo e-commerce app for UI/API/SQL automation practice with intentional bugs.",
  allowStateChange: true
}
```

## Running the Application

### Start the server

```bash
npm run qa-playground:dev
```

### Initialize database

```bash
npm run qa-playground:db:init
```

### Seed test data

```bash
npm run qa-playground:db:seed
```

### Health check

```bash
curl http://127.0.0.1:3020/health
```

## Test Data

### Users

| ID | Name | Email | Password | Role |
|----|------|-------|----------|------|
| 1 | Admin User | admin@qa.local | password123 | admin |
| 2 | John Smith | john@qa.local | password123 | user |
| 3 | Jane Doe | jane@qa.local | password123 | user |
| 4 | Bob Wilson | bob@qa.local | password123 | user |
| 5 | Alice Brown | alice@qa.local | password123 | user |
| 6 | Charlie Davis | charlie@qa.local | password123 | user |

### Products

| ID | SKU | Name | Price | Stock |
|----|-----|------|-------|-------|
| 1 | PRD-001 | Premium Widget | 49.99 | 150 |
| 2 | PRD-002 | Basic Widget | 29.99 | 200 |
| 3 | PRD-003 | Deluxe Package | 99.99 | 50 |
| 4 | PRD-004 | Starter Kit | 19.99 | 500 |
| 5 | PRD-005 | Pro Version | 79.99 | 75 |
| 6 | PRD-006 | Economy Model | 9.99 | 1000 |
| 7 | PRD-007 | Heavy Duty Gear | 149.99 | 25 |
| 8 | PRD-008 | Compact Unit | 39.99 | 150 |
| 9 | PRD-009 | Travel Kit | 59.99 | 100 |
| 10 | PRD-010 | Office Set | 89.99 | 60 |
| 11 | PRD-011 | Home Bundle | 129.99 | 40 |
| 12 | PRD-012 | Starter Pack | 14.99 | 300 |

### Orders

5 sample orders seeded with various statuses (pending, processing, shipped, delivered, cancelled).

## Integration with Studio

QA Playground is integrated as a multi-target project. Use the `qa-playground` target ID when:

- Creating test specifications
- Generating test plans
- Running test execution

### Example Target Definition Usage

```typescript
import { targets } from "./src/config/index.js";

const qaPlaygroundTarget = targets.find(t => t.id === "qa-playground");
```

## Element Locators

QA Playground uses semantic element locators for stable testing:

| Page | Key Elements |
|------|--------------|
| Login | #email-input, #password-input, #login-button |
| Register | #name-input, #email-input, #password-input, #confirm-password, #register-button |
| Products | .product-card[data-sku], .search-input, .filter-select |
| Product Detail | [data-product-id], #add-to-cart, #product-price |
| Cart | #cart-items, #cart-total, #checkout-button |
| Checkout | #shipping-address, #payment-method, #place-order |
| Orders | .order-card, .order-status |
| Profile | #profile-info, #change-password |
| Admin Dashboard | #admin-stats, #user-list, #product-list |
| Admin Products | #admin-product-form, #product-table |
| Admin Users | #user-form, #user-table |

For complete locator mappings, see [QA Playground Locators Seeded](../qa-playground-locators-seeded.md).

## Defect Catalog

The complete catalog of 19 intentional defects is defined in:
- [QA Known Bugs](../specification/qaPlaygroundSchema.ts#QA_KNOWN_BUGS)

### Defects by Type

| ID | Type | Title |
|----|------|-------|
| API-1 | API | Login returns 200 on invalid credentials |
| API-2 | API | Checkout returns 200 instead of 201 |
| API-3 | API | Delete non-existent product returns 200 |
| API-4 | API | Product update doesn't update price for PRD-003 |
| API-5 | API | Product 2 price as string instead of number |
| API-6 | API | Negative prices allowed in product creation |
| API-7 | API | Password hash exposed in admin user list |
| UI-1 | UI | Cart total missing shipping calculation |
| UI-2 | UI | Order total tax shows extra decimal |
| DB-1 | DB | No unique constraint on SKU column |
| DB-2 | DB | Missing NOT NULL constraint on price |
| DB-3 | DB | No foreign key constraint on category_id |
| DB-4 | DB | No index on email column for auth performance |

## Troubleshooting

### Database not found

Run: `npm run qa-playground:db:init`

### Port already in use

Change `PORT` environment variable or stop conflicting service.

### API returning 500

Check database connectivity and ensure seed data is loaded:
```bash
npm run qa-playground:db:seed
```

### Frontend not loading

Ensure `public/index.html` exists and build is complete:
```bash
npm run qa-playground:build
```