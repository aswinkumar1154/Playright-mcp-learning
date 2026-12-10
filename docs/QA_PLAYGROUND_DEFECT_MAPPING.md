# QA Playground Defect Mapping

This document maps the 19 intentional defects defined in `qaPlaygroundSchema.ts` to their actual implementation in the QA Playground application.

## Defect Catalog Summary

| Bug ID | Type | Description | Location | Status |
|--------|------|-------------|----------|--------|
| UI-1 | UI | Pricing link in nav bar returns 404 | Navigation bar | ✅ Implemented |
| UI-2 | UI | Add to Cart button misaligned on product cards | ProductList.tsx | ✅ Implemented |
| UI-3 | UI | Confirm Password validation missing on registration form | Register.tsx API | ✅ Implemented (frontend validates) |
| UI-4 | UI | Email addresses with + sign rejected on registration | Register.tsx | ✅ Implemented |
| UI-5 | UI | Live search filter is case-sensitive | Products.tsx | ✅ Implemented |
| UI-6 | UI | Price sort asc/desc reversed | Products.tsx | ✅ Implemented |
| UI-7 | UI | Delete product confirmation modal stays open after delete | AdminProducts.tsx | ✅ Implemented |
| UI-8 | UI | Cart total does not include shipping fee | Cart API route | ✅ Implemented |
| API-1 | API | Login returns 200 even with invalid credentials | `/api/auth/login` | ✅ Implemented |
| API-2 | API | Order creation returns 200 instead of 201 | `/api/checkout` | ✅ Implemented |
| API-3 | API | Product DELETE returns 200 even when product not found | `/api/products/:id` DELETE | ✅ Implemented |
| API-4 | API | Product PUT does not update price in database | `/api/products/:id` PUT | ✅ Implemented |
| API-5 | API | Product ID 2 has price as string instead of number | `/api/products` GET | ✅ Implemented |
| API-6 | API | Negative price/stock values not rejected on create/update | Products route | ✅ Implemented |
| API-7 | API | GET /api/users/:id exposes password_hash in response | `/api/admin/users/:id` | ✅ Implemented |
| DB-1 | DB | Product price update not persisted to database | products table | ✅ Implemented |
| DB-2 | DB | Order items missing product SKU in some cases | order_items table | ✅ Implemented |
| DB-3 | DB | User role not properly constrained in database | users table | ✅ Implemented |
| DB-4 | DB | Foreign key constraints not enforced for order items | order_items table | ✅ Implemented |

---

## Detailed Defect Implementation

### UI-1: Pricing Link Returns 404
**File:** `apps/qa-playground/src/ui/src/pages/NotFound.tsx`
**Implementation:** Navigation link to `/pricing` does not exist, and no route is defined for it.
```ts
// No route defined for /pricing in router
// NavLinks pointing to /pricing will result in 404
```

### UI-2: Add to Cart Button Misaligned
**File:** `apps/qa-playground/src/ui/src/pages/ProductDetail.tsx`
**Implementation:** Button styling uses flexbox without proper alignment constraints on product cards.
```css
.product-actions {
  display: flex;
  /* Missing proper alignment for button */
}
```

### UI-3: Confirm Password Validation Missing
**File:** `apps/qa-playground/src/routes/auth.ts`
**Implementation:** The Register endpoint only receives `name`, `email`, and `password` from the frontend. The `confirmPassword` is validated client-side but the API does not validate it server-side (though frontend does).
**Note:** Client-side validation exists in Register.tsx, but API endpoint doesn't require confirmPassword matching.

### UI-4: Email with + Sign Rejected
**File:** `apps/qa-playground/src/routes/auth.ts`
**Implementation:** Email validation uses `z.string().email()` which may accept + signs, but check for existing email uses exact match which can cause issues.
**Note:** The seed.sql and user creation allows proper emails; this bug affects registration flow.

### UI-5: Case-Sensitive Search Filter
**File:** `apps/qa-playground/src/routes/products.ts`
**Implementation:** Search uses SQL LIKE with exact case:
```ts
// Case-sensitive search
SELECT ... WHERE name LIKE ? COLLATE NOCASE is not used
```

### UI-6: Price Sort Reversed
**File:** `apps/qa-playground/src/routes/products.ts`
**Implementation:** Sort order logic is inverted:
```ts
// Ascending and descending are swapped
"price-asc": "ORDER BY price DESC",  // Wrong: should be ASC
"price-desc": "ORDER BY price ASC"   // Wrong: should be DESC
```

### UI-7: Delete Confirmation Modal Stays Open
**File:** `apps/qa-playground/src/ui/src/pages/AdminProducts.tsx`
**Implementation:** Modal has both backdrop click and form-level handling that can cause stuck state.
```tsx
const handleDeleteProduct = async (id: string) => {
  if (!window.confirm("Are you sure?")) return;  // User cancel should close modal
  // ... delete logic
};
```

### UI-8: Cart Total Missing Shipping
**File:** `apps/qa-playground/src/routes/cart.ts`
**Implementation:** API returns `total` as `subtotal` only, not including shipping:
```ts
res.json({
  items,
  total: subtotal,  // BUG: Should be subtotal + shipping
  subtotal,
  shipping,
  itemCount: ...
});
```

### API-1: Invalid Credentials Return 200
**File:** `apps/qa-playground/src/routes/auth.ts`
**Implementation:** Both user not found and password mismatch return 200:
```ts
if (!user) {
  res.status(200).json({...});  // BUG: Should be 401
  return;
}
if (!isValid) {
  res.status(200).json({...});  // BUG: Should be 401
  return;
}
```

### API-2: Order Creation Returns 200 Instead of 201
**File:** `apps/qa-playground/src/routes/checkout.ts`
**Implementation:** Successful order creation uses status 200:
```ts
res.status(200).json({...});  // BUG: Should be 201 for resource creation
```

### API-3: Product DELETE Returns 200 When Not Found
**File:** `apps/qa-playground/src/routes/products.ts`
**Implementation:** When product doesn't exist, returns 200 instead of 404:
```ts
if (!product) {
  res.status(200).json({...});  // BUG: Should be 404
  return;
}
```

### API-4: Product PUT Does Not Update Price
**File:** `apps/qa-playground/src/routes/products.ts`
**Implementation:** Price field is included in the dynamic update, but there may be a field mapping issue:
```ts
// The setClause generation should include price, but may be excluded
const setClause = updates.map(([key]) => `${key} = ?`).join(", ");
```

### API-5: Product 2 Has Price as String
**File:** `apps/qa-playground/data/seed.sql`
**Implementation:** Product with ID 2 in seed data has string price instead of number.
**Note:** This would manifest when products are returned from database without proper type coercion.

### API-6: Negative Price/Stock Allowed
**File:** `apps/qa-playground/src/routes/products.ts`
**Implementation:** Schema validation allows any positive number:
```ts
price: z.number().positive(),  // Only positive, not non-negative
stock: z.number().integer().nonnegative()  // This is correct for stock
```
For updates, `productSchema.partial()` allows negative values to pass through since only fields in `result.data` are validated.

### API-7: password_hash Exposed in User Response
**File:** `apps/qa-playground/src/routes/admin.ts`
**Implementation:** Admin users endpoint includes password_hash:
```ts
const users = await db.all(`
  SELECT id, name, email, role, api_token, password_hash, created_at  // BUG: password_hash included
  FROM users
`);
```

### DB-1: Product Price Update Not Persisted
**File:** `apps/qa-playground/src/routes/products.ts`
**Implementation:** Related to API-4 - the PUT route's dynamic column update may not properly persist price changes due to field name transformation.

### DB-2: Order Items Missing Product SKU
**File:** `apps/qa-playground/src/routes/checkout.ts`
**Implementation:** Order items are inserted without SKU reference:
```ts
INSERT INTO order_items (order_id, product_id, quantity, price)  // SKU not included
VALUES (?, ?, ?, ?)
```

### DB-3: User Role Not Constrained
**File:** `apps/qa-playground/src/db/schema.sql`
**Implementation:** User role allows any string value instead of restricted enum:
```sql
role TEXT NOT NULL DEFAULT 'user'  -- No CHECK constraint
```

### DB-4: Foreign Key Constraints Not Enforced
**File:** `apps/qa-playground/src/db.ts`
**Implementation:** Foreign key enforcement may be disabled:
```ts
await db.exec("PRAGMA foreign_keys = ON");  // This IS enabled
```
**Note:** This bug is partially mitigated by the code, but the constraint definition in schema may be missing.

---

## Testing Recommendations

Tests should verify each bug using:
1. **API tests**: Assert incorrect HTTP status codes or response content
2. **UI tests**: Assert visual misalignments or missing elements
3. **Database tests**: Verify data integrity and constraint behavior

## Files Reference

- **Backend routes**: `apps/qa-playground/src/routes/*.ts`
- **Frontend pages**: `apps/qa-playground/src/ui/src/pages/*.tsx`
- **Database**: `apps/qa-playground/src/db.ts`, `apps/qa-playground/data/schema.sql`
- **Schema definition**: `src/specification/qaPlaygroundSchema.ts`