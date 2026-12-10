-- QA Playground Seed Data
-- Includes multiple users, products, categories, and orders with intentional bugs

-- Categories
INSERT INTO categories (name, description) VALUES
('Electronics', 'Electronic devices and accessories'),
('Clothing', 'Apparel and fashion items'),
('Books', 'Books and publications'),
('Home & Kitchen', 'Home and kitchen essentials');

-- Users (including admin user)
-- Passwords are hashed with bcrypt (password = 'password123' for all users)
-- api_token column exists but not populated in seed data (intentionally omitted)
INSERT INTO users (name, email, password_hash, role) VALUES
('John User', 'user1@example.com', '$2b$10$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.K.Y.ZjJHj.4OGe', 'user'),
('Jane Customer', 'user2@example.com', '$2b$10$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.K.Y.ZjJHj.4OGe', 'user'),
('Bob Buyer', 'user3@example.com', '$2b$10$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.K.Y.ZjJHj.4OGe', 'user'),
('Admin User', 'admin@example.com', '$2b$10$eN8.K.Y.ZjJHj.4OGeXU8.K.Y.ZjJHj.4OGe', 'admin'),
('Test User', 'test1@example.com', '$2b$10$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.K.Y.ZjJHj.4OGe', 'user'),
('Test User 2', 'test2@example.com', '$2b$10$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/X4.K.Y.ZjJHj.4OGe', 'user');

-- Products (with intentional bugs: UI-2, UI-4, UI-5, UI-6, UI-8)
-- Note: category_id maps to category name, not ID
INSERT INTO products (sku, name, category_id, price, stock, description, image_emoji) VALUES
('PRD-001', 'Premium Widget', 1, 49.99, 150, 'High-quality premium widget', '🎛️'),
('PRD-002', 'Basic Widget', 1, 29.99, 200, 'Basic widget for everyday use', '🔧'),
('PRD-003', 'Deluxe Package', 1, 99.99, 50, 'Deluxe package with accessories', '📦'),
('PRD-004', 'Starter Kit', 3, 19.99, 500, 'Starter kit for beginners', '📚'),
('PRD-005', 'Pro Version', 4, 79.99, 75, 'Professional version', '🔨'),
('PRD-006', 'Economy Model', 2, 9.99, 1000, 'Economy model for budget users', '👕'),
('PRD-007', 'Heavy Duty Gear', 1, 149.99, 25, 'Heavy duty gear for professionals', '🔩'),
('PRD-008', 'Compact Unit', 4, 39.99, 150, 'Compact and efficient unit', '🏠'),
('PRD-009', 'Travel Kit', 2, 59.99, 100, 'Complete travel kit', '🎒'),
('PRD-010', 'Office Set', 3, 89.99, 60, 'Complete office set', '🖊️'),
('PRD-011', 'Home Bundle', 4, 129.99, 40, 'All-in-one home bundle', '🛋️'),
('PRD-012', 'Starter Pack', 1, 14.99, 300, 'Beginner starter pack', '🎁');

-- Order items with intentional bug: DB-2 (missing product_sku references)
-- Order 1 - John User (completed)
INSERT INTO orders (user_id, subtotal, tax, shipping, total, status) VALUES
(1, 159.98, 9.99, 9.99, 199.96, 'completed');
INSERT INTO order_items (order_id, product_id, quantity, price) VALUES
(1, 1, 2, 49.99); -- 2 Premium Widgets

-- Order 2 - Jane Customer (completed, free shipping promo)
INSERT INTO orders (user_id, subtotal, tax, shipping, total, status) VALUES
(1, 89.99, 9.99, 0.00, 99.98, 'completed'); -- Free shipping order
INSERT INTO order_items (order_id, product_id, quantity, price) VALUES
(2, 5, 1, 89.99); -- 1 Pro Version

-- Order 3 - Bob Buyer (pending)
INSERT INTO orders (user_id, subtotal, tax, shipping, total, status) VALUES
(2, 699.99, 69.99, 19.99, 789.97, 'pending');
INSERT INTO order_items (order_id, product_id, quantity, price) VALUES
(3, 7, 1, 149.99); -- 1 Heavy Duty Gear

-- Order 4 - Admin viewing test (processing)
INSERT INTO orders (user_id, subtotal, tax, shipping, total, status) VALUES
(4, 184.97, 18.49, 9.99, 213.45, 'processing');
INSERT INTO order_items (order_id, product_id, quantity, price) VALUES
(4, 3, 1, 99.99),  -- 1 Deluxe Package
(4, 11, 1, 84.98);  -- Partial refund scenario

-- Order 5 - Multiple items with quantity (shipped)
INSERT INTO orders (user_id, subtotal, tax, shipping, total, status) VALUES
(1, 209.94, 20.94, 19.98, 250.86, 'shipped');
INSERT INTO order_items (order_id, product_id, quantity, price) VALUES
(5, 4, 1, 19.99),  -- 1 Starter Kit
(5, 8, 1, 39.99);  -- 1 Compact Unit

-- Addresses
INSERT INTO addresses (user_id, name, street, city, state, zip, country, type) VALUES
(1, 'John User', '123 Main Street', 'Cityville', 'CA', '90210', 'US', 'shipping'),
(1, 'John User', '456 Office Blvd', 'Cityville', 'CA', '90210', 'US', 'billing'),
(2, 'Jane Customer', '789 Park Ave', 'Townsville', 'NY', '10001', 'US', 'shipping'),
(3, 'Bob Buyer', '321 Oak Lane', 'Village Heights', 'TX', '75001', 'US', 'shipping'),
(4, 'Admin User', '100 Admin Drive', 'Corporate Center', 'CA', '94105', 'US', 'billing');