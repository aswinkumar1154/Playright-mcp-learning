-- Idempotent schema + deterministic seed. Applied by Docker on first start and by the API on every start.

-- ---------------------------------------------------------------------------
-- Demo application (system under test)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  sku TEXT NOT NULL UNIQUE
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0);
ALTER TABLE products ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general';
ALTER TABLE products ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  customer_name TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  total NUMERIC(10,2) NOT NULL CHECK (total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS unit_price NUMERIC(10,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS run_tag TEXT;
CREATE INDEX IF NOT EXISTS orders_run_tag_idx ON orders(run_tag);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders(customer_name);

CREATE TABLE IF NOT EXISTS demo_users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL
);

INSERT INTO products(name, price, sku, stock, category, description) VALUES
 ('Laptop Pro', 1299.00, 'LAPTOP-PRO', 25, 'computers', '14-inch professional laptop'),
 ('Wireless Mouse', 29.99, 'MOUSE-WL', 100, 'accessories', 'Ergonomic wireless mouse'),
 ('USB-C Dock', 89.50, 'DOCK-USBC', 40, 'accessories', '8-port USB-C docking station'),
 ('Mechanical Keyboard', 119.00, 'KEYB-MECH', 3, 'accessories', 'Limited stock mechanical keyboard'),
 ('4K Monitor', 349.00, 'MON-4K', 0, 'displays', '27-inch 4K monitor (currently unavailable)')
ON CONFLICT (sku) DO UPDATE SET
  name = EXCLUDED.name, price = EXCLUDED.price, stock = EXCLUDED.stock,
  category = EXCLUDED.category, description = EXCLUDED.description;

-- ---------------------------------------------------------------------------
-- Automation Studio platform data
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studio_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_plans (
  id TEXT PRIMARY KEY,
  feature_text TEXT NOT NULL,
  target_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT,
  status TEXT NOT NULL,
  validation_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  spec_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS test_specs (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  approval_state TEXT NOT NULL,
  spec JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS test_specs_mode_idx ON test_specs(mode);

CREATE TABLE IF NOT EXISTS test_spec_versions (
  spec_id TEXT NOT NULL REFERENCES test_specs(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  spec JSONB NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (spec_id, version)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_entity_idx ON audit_log(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS test_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  spec_ids JSONB NOT NULL,
  options JSONB NOT NULL DEFAULT '{}'::jsonb,
  environment JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB,
  error TEXT,
  exit_code INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS test_run_results (
  id BIGSERIAL PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  spec_id TEXT NOT NULL,
  spec_version INTEGER NOT NULL,
  mode TEXT NOT NULL,
  title TEXT NOT NULL,
  parameter_index INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL,
  playwright_status TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  diagnosis JSONB,
  artifacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS run_results_run_idx ON test_run_results(run_id);

CREATE TABLE IF NOT EXISTS locators (
  id SERIAL PRIMARY KEY,
  app_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  element_key TEXT NOT NULL,
  primary_locator JSONB NOT NULL,
  alternatives JSONB NOT NULL DEFAULT '[]'::jsonb,
  context JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_success_at TIMESTAMPTZ,
  last_failure_at TIMESTAMPTZ,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  confidence NUMERIC(4,3) NOT NULL DEFAULT 1.0,
  approval_status TEXT NOT NULL DEFAULT 'approved',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (app_id, page_id, element_key)
);

CREATE TABLE IF NOT EXISTS locator_versions (
  locator_id INTEGER NOT NULL REFERENCES locators(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (locator_id, version)
);

CREATE TABLE IF NOT EXISTS locator_proposals (
  id SERIAL PRIMARY KEY,
  locator_id INTEGER NOT NULL REFERENCES locators(id) ON DELETE CASCADE,
  run_id TEXT,
  spec_id TEXT,
  failed_locator JSONB NOT NULL,
  candidate JSONB NOT NULL,
  confidence NUMERIC(4,3) NOT NULL,
  rationale JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  target_id TEXT NOT NULL,
  start_path TEXT NOT NULL,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  spec_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS explorations (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  target_id TEXT NOT NULL,
  config JSONB NOT NULL,
  observations JSONB NOT NULL DEFAULT '[]'::jsonb,
  proposals JSONB NOT NULL DEFAULT '[]'::jsonb,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
