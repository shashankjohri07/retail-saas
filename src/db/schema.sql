-- Idempotent. Run by scripts/migrate.ts as the database owner.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_platform') THEN
    CREATE ROLE app_platform NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

-- The runtime connects as the database owner (Neon's default), which bypasses RLS
-- unless we drop to app_user per transaction. SET ROLE needs the current role to
-- be a member of app_user, so grant it here.
DO $$ BEGIN
  EXECUTE format('GRANT app_user TO %I', current_user);
  EXECUTE format('GRANT app_platform TO %I', current_user);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Login (Better Auth)
CREATE TABLE IF NOT EXISTS auth_user (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, email_verified boolean NOT NULL DEFAULT false,
  image text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS auth_session (
  id text PRIMARY KEY, token text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, ip_address text, user_agent text,
  user_id text NOT NULL REFERENCES auth_user ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS auth_account (
  id text PRIMARY KEY, account_id text NOT NULL, provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES auth_user ON DELETE CASCADE,
  access_token text, refresh_token text, id_token text, access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz, scope text, password text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS auth_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS auth_rate_limit (
  id text PRIMARY KEY, key text NOT NULL UNIQUE, count integer NOT NULL, last_request bigint NOT NULL);

-- Tenant data
CREATE TABLE IF NOT EXISTS businesses (
  id uuid PRIMARY KEY, name text NOT NULL, country text NOT NULL, currency text NOT NULL, timezone text NOT NULL,
  locale text NOT NULL, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  tax_id text, tax_status text NOT NULL DEFAULT 'unverified' CHECK (tax_status IN ('unverified','verified','failed')),
  legal_name text, trade_name text, address text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('store','warehouse')), archived_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, name));
CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}', is_owner boolean NOT NULL DEFAULT false,
  UNIQUE (business_id, id), UNIQUE (business_id, name));
CREATE TABLE IF NOT EXISTS memberships (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, user_id text NOT NULL REFERENCES auth_user,
  role_id uuid NOT NULL, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked','removed')),
  branch_ids uuid[] NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id), FOREIGN KEY (business_id, role_id) REFERENCES roles (business_id, id));
CREATE TABLE IF NOT EXISTS invitations (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, email text NOT NULL, role_id uuid NOT NULL,
  branch_ids uuid[] NOT NULL DEFAULT '{}', token_hash text NOT NULL UNIQUE, invited_by text NOT NULL REFERENCES auth_user,
  expires_at timestamptz NOT NULL, accepted_at timestamptz, revoked_at timestamptz,
  FOREIGN KEY (business_id, role_id) REFERENCES roles (business_id, id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, actor_user_id text NOT NULL REFERENCES auth_user,
  action text NOT NULL, entity_type text NOT NULL, entity_id text NOT NULL, before jsonb, after jsonb,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('individual','company')), phone text, email text, tax_id text, address text, notes text,
  disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, id));
CREATE INDEX IF NOT EXISTS customers_by_name ON customers (business_id, name);

-- Money is in the currency's smallest unit; tax_rate and percent discounts are in hundredths of a percent.
-- Masters that items and purchases link to.
CREATE TABLE IF NOT EXISTS brands (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, name));
CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, name));
CREATE TABLE IF NOT EXISTS units (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, name));

-- Which modules the Owner has switched on. Selling is always on.
CREATE TABLE IF NOT EXISTS business_modules (
  business_id uuid PRIMARY KEY REFERENCES businesses, stock boolean NOT NULL DEFAULT true,
  buying boolean NOT NULL DEFAULT false, accounts boolean NOT NULL DEFAULT false);
-- GST filing is off by default (most small shops file through a CA); businesses that existed before the cut-over keep it on.
ALTER TABLE business_modules ADD COLUMN IF NOT EXISTS gst boolean NOT NULL DEFAULT false;
UPDATE business_modules SET gst = true
  WHERE business_id IN (SELECT id FROM businesses WHERE created_at < timestamptz '2026-12-31 05:30:00+05:30');

CREATE TABLE IF NOT EXISTS items (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL, sku text NOT NULL, barcode text,
  brand_id uuid, category_id uuid,
  unit text NOT NULL, price bigint NOT NULL DEFAULT 0 CHECK (price >= 0), tax_rate integer NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 10000),
  disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, sku), UNIQUE (business_id, barcode),
  FOREIGN KEY (business_id, brand_id) REFERENCES brands (business_id, id),
  FOREIGN KEY (business_id, category_id) REFERENCES categories (business_id, id));

-- Every stock change lands here; current stock is the sum per branch and item.
CREATE TABLE IF NOT EXISTS stock_moves (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL, item_id uuid NOT NULL,
  qty numeric(14,3) NOT NULL CHECK (qty <> 0),
  reason text NOT NULL CHECK (reason IN ('sale','sale_cancel','receive','adjust','opening','transfer_out','transfer_in')),
  ref_type text, ref_id uuid, created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id),
  FOREIGN KEY (business_id, item_id) REFERENCES items (business_id, id));
CREATE INDEX IF NOT EXISTS stock_moves_on_hand ON stock_moves (business_id, item_id, branch_id);
CREATE INDEX IF NOT EXISTS stock_moves_by_ref ON stock_moves (business_id, ref_type, ref_id);
-- Paise per unit. Positive for inbound (receive/opening), moving-avg at the time of outbound (sale/transfer_out).
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS cost_per_unit bigint NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS invoice_counters (business_id uuid PRIMARY KEY REFERENCES businesses, last integer NOT NULL);
CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL, number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','cancelled')),
  customer_id uuid, customer_name text, currency text NOT NULL,
  discount_type text NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','amount')), discount_value bigint NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  subtotal bigint NOT NULL DEFAULT 0, line_discount bigint NOT NULL DEFAULT 0, bill_discount bigint NOT NULL DEFAULT 0,
  tax bigint NOT NULL DEFAULT 0, total bigint NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz, cancelled_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number), CHECK (status = 'draft' OR number IS NOT NULL),
  FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id),
  FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id));
CREATE INDEX IF NOT EXISTS invoices_newest ON invoices (business_id, created_at DESC);
CREATE TABLE IF NOT EXISTS invoice_lines (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, invoice_id uuid NOT NULL, position integer NOT NULL, item_id uuid NOT NULL,
  name text NOT NULL, sku text NOT NULL, unit text NOT NULL, price bigint NOT NULL, tax_rate integer NOT NULL, qty numeric(12,3) NOT NULL CHECK (qty > 0),
  discount_type text NOT NULL CHECK (discount_type IN ('percent','amount')), discount_value bigint NOT NULL,
  gross bigint NOT NULL, discount bigint NOT NULL, bill_discount bigint NOT NULL, tax bigint NOT NULL, total bigint NOT NULL,
  FOREIGN KEY (business_id, invoice_id) REFERENCES invoices (business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, item_id) REFERENCES items (business_id, id));
CREATE INDEX IF NOT EXISTS invoice_lines_of ON invoice_lines (business_id, invoice_id);
CREATE INDEX IF NOT EXISTS invoice_lines_item ON invoice_lines (business_id, item_id);

-- An issued bill can only be cancelled, whatever the application code does.
CREATE OR REPLACE FUNCTION keep_issued_invoice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.status = 'draft' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'submitted' AND NEW.status = 'cancelled'
    AND to_jsonb(NEW) - 'status' - 'cancelled_at' = to_jsonb(OLD) - 'status' - 'cancelled_at' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'an issued invoice cannot be changed';
END $$;
CREATE OR REPLACE TRIGGER keep_issued BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION keep_issued_invoice();
CREATE OR REPLACE FUNCTION keep_issued_lines() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE parent uuid; BEGIN
  IF TG_OP = 'INSERT' THEN parent := NEW.invoice_id; ELSE parent := OLD.invoice_id; END IF;
  IF EXISTS (SELECT 1 FROM invoices WHERE id = parent AND status <> 'draft') THEN RAISE EXCEPTION 'an issued invoice cannot be changed'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER keep_issued BEFORE INSERT OR UPDATE OR DELETE ON invoice_lines FOR EACH ROW EXECUTE FUNCTION keep_issued_lines();

-- Permissions were once "area.view/manage"; they are now "type.read/write/create/delete".
UPDATE roles SET permissions = (
  SELECT coalesce(array_agg(DISTINCT coalesce(m.new, p)), '{}') FROM unnest(permissions) p
  LEFT JOIN (VALUES ('settings.view','settings.read'), ('settings.update','settings.write'), ('users.view','user.read'),
    ('users.invite','user.create'), ('users.update','user.write'), ('users.update','user.delete'), ('roles.view','role.read'),
    ('roles.manage','role.write'), ('roles.manage','role.create'), ('roles.manage','role.delete'), ('branches.view','branch.read'),
    ('branches.manage','branch.write'), ('branches.manage','branch.create'), ('audit.view','audit.read')) AS m(old, new) ON m.old = p)
WHERE permissions && ARRAY['settings.view','settings.update','users.view','users.invite','users.update','roles.view','roles.manage','branches.view','branches.manage','audit.view'];

-- Platform
CREATE TABLE IF NOT EXISTS platform_admins (user_id text PRIMARY KEY REFERENCES auth_user);
CREATE TABLE IF NOT EXISTS platform_audit (
  id uuid PRIMARY KEY, actor_user_id text NOT NULL, action text NOT NULL, business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE OR REPLACE FUNCTION current_business() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.business_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION current_user_id() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '') $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['businesses','branches','roles','memberships','invitations','audit_logs','customers','items','invoices','invoice_lines','invoice_counters','brands','categories','units','business_modules','stock_moves'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant ON %I', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['branches','roles','memberships','invitations','audit_logs','customers','items','invoices','invoice_lines','invoice_counters','brands','categories','units','business_modules','stock_moves'] LOOP
    EXECUTE format('CREATE POLICY tenant ON %I TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())', t);
  END LOOP;
END $$;
CREATE POLICY tenant ON businesses TO app_user USING (id = current_business()) WITH CHECK (id = current_business());
-- A user may list their own memberships and those businesses, to switch between them.
DROP POLICY IF EXISTS own ON memberships;
CREATE POLICY own ON memberships FOR SELECT TO app_user USING (user_id = current_user_id());
DROP POLICY IF EXISTS member ON businesses;
CREATE POLICY member ON businesses FOR SELECT TO app_user
  USING (EXISTS (SELECT 1 FROM memberships m WHERE m.business_id = businesses.id AND m.user_id = current_user_id() AND m.status = 'active'));
DROP POLICY IF EXISTS platform ON businesses;
CREATE POLICY platform ON businesses TO app_platform USING (true) WITH CHECK (true);

-- Finds which business an invitation belongs to before the invitee is a member.
CREATE OR REPLACE FUNCTION invitation_business(hash text) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS
  $$ SELECT business_id FROM invitations WHERE token_hash = hash $$;
REVOKE ALL ON FUNCTION invitation_business(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION invitation_business(text) TO app_user;

GRANT USAGE ON SCHEMA public TO app_user, app_platform;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_user, auth_session, auth_account, auth_verification, auth_rate_limit TO app_user;
GRANT SELECT, INSERT, UPDATE ON businesses, branches, memberships, invitations TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON roles, customers, items, invoices, invoice_lines, brands, categories, units TO app_user;
GRANT SELECT, INSERT, UPDATE ON business_modules TO app_user;
-- Stock moves are append-only in the application.
GRANT SELECT, INSERT ON stock_moves TO app_user;
GRANT SELECT, INSERT, UPDATE ON invoice_counters TO app_user;
-- Append only: the application cannot change history.
GRANT SELECT, INSERT ON audit_logs TO app_user;
GRANT SELECT (id, name, country, currency, status, tax_status, created_at), UPDATE (status) ON businesses TO app_platform;
GRANT SELECT ON platform_admins TO app_platform;
GRANT SELECT, INSERT ON platform_audit TO app_platform;

-- Columns and constraints added after the first release. These run on every setup;
-- IF NOT EXISTS and the DO blocks keep them safe against fresh databases too.
ALTER TABLE items ADD COLUMN IF NOT EXISTS brand_id uuid;
ALTER TABLE items ADD COLUMN IF NOT EXISTS category_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'items_brand_fk') THEN
    ALTER TABLE items ADD CONSTRAINT items_brand_fk FOREIGN KEY (business_id, brand_id) REFERENCES brands (business_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'items_category_fk') THEN
    ALTER TABLE items ADD CONSTRAINT items_category_fk FOREIGN KEY (business_id, category_id) REFERENCES categories (business_id, id);
  END IF;
END $$;

-- Purchase Receipts (Buying module). Goods received from a supplier.
-- Submit posts stock moves (reason = receive, positive qty); cancel reverses.
CREATE TABLE IF NOT EXISTS purchase_receipt_counters (business_id uuid PRIMARY KEY REFERENCES businesses, last integer NOT NULL);
CREATE TABLE IF NOT EXISTS purchase_receipts (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL, number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','cancelled')),
  supplier_id uuid NOT NULL, supplier_name text,
  currency text NOT NULL,
  subtotal bigint NOT NULL DEFAULT 0, tax bigint NOT NULL DEFAULT 0, total bigint NOT NULL DEFAULT 0,
  created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz, cancelled_at timestamptz,
  UNIQUE (business_id, id));
CREATE TABLE IF NOT EXISTS purchase_receipt_lines (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, receipt_id uuid NOT NULL, position integer NOT NULL,
  item_id uuid NOT NULL, name text NOT NULL, sku text NOT NULL, unit text NOT NULL,
  rate bigint NOT NULL CHECK (rate >= 0), tax_rate integer NOT NULL,
  qty numeric(14,3) NOT NULL CHECK (qty > 0),
  gross bigint NOT NULL, tax bigint NOT NULL, total bigint NOT NULL);
CREATE INDEX IF NOT EXISTS purchase_receipt_lines_receipt ON purchase_receipt_lines (business_id, receipt_id);

-- Suppliers (Buying module). Mirrors customers.
CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('individual','company')),
  phone text, email text, tax_id text, address text, notes text,
  disabled boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'suppliers' AND policyname = 'tenant') THEN
    ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
    ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON suppliers TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON suppliers TO app_user;

-- Frappe-style item fields: inventory flags, buying price, reorder level, HSN code.
ALTER TABLE items ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE items ADD COLUMN IF NOT EXISTS hsn_code text;
ALTER TABLE items ADD COLUMN IF NOT EXISTS is_stock_item boolean NOT NULL DEFAULT true;
ALTER TABLE items ADD COLUMN IF NOT EXISTS allow_negative_stock boolean NOT NULL DEFAULT false;
ALTER TABLE items ADD COLUMN IF NOT EXISTS is_sales_item boolean NOT NULL DEFAULT true;
ALTER TABLE items ADD COLUMN IF NOT EXISTS is_purchase_item boolean NOT NULL DEFAULT false;
ALTER TABLE items ADD COLUMN IF NOT EXISTS purchase_rate bigint NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN IF NOT EXISTS reorder_level numeric(14,3);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'items_purchase_rate_check') THEN
    ALTER TABLE items ADD CONSTRAINT items_purchase_rate_check CHECK (purchase_rate >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'items_reorder_level_check') THEN
    ALTER TABLE items ADD CONSTRAINT items_reorder_level_check CHECK (reorder_level IS NULL OR reorder_level >= 0);
  END IF;
END $$;

-- Foreign keys + RLS + grants for purchase receipts (added once suppliers/items exist).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_receipts_supplier_fk') THEN
    ALTER TABLE purchase_receipts ADD CONSTRAINT purchase_receipts_supplier_fk FOREIGN KEY (business_id, supplier_id) REFERENCES suppliers (business_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_receipts_branch_fk') THEN
    ALTER TABLE purchase_receipts ADD CONSTRAINT purchase_receipts_branch_fk FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_receipt_lines_item_fk') THEN
    ALTER TABLE purchase_receipt_lines ADD CONSTRAINT purchase_receipt_lines_item_fk FOREIGN KEY (business_id, item_id) REFERENCES items (business_id, id);
  END IF;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['purchase_receipts','purchase_receipt_lines','purchase_receipt_counters'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'tenant') THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
      EXECUTE format('CREATE POLICY tenant ON %I TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())', t);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON purchase_receipts, purchase_receipt_lines TO app_user;
GRANT SELECT, INSERT, UPDATE ON purchase_receipt_counters TO app_user;

-- Email queue (Frappe-style): outbound mail is persisted here, then sent.
-- Business emails are per-tenant; auth emails (verify, reset) have business_id NULL
-- and are only reachable by the background worker, not by any tenant user.
CREATE TABLE IF NOT EXISTS email_queue (
  id uuid PRIMARY KEY,
  business_id uuid REFERENCES businesses,
  recipient text NOT NULL,
  subject text NOT NULL,
  link text,
  body_text text,
  body_html text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','delivered','bounced','complained','failed','cancelled')),
  priority smallint NOT NULL DEFAULT 5,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  last_error text,
  -- Natural key that lets a caller safely retry enqueue (e.g. "user-verify:<userId>:<nonce>")
  -- without sending twice. Nullable so one-off mails stay simple.
  idempotency_key text UNIQUE,
  -- Provider-side correlation id (Resend returns an "id" from POST /emails).
  provider_message_id text,
  -- Latest event from the provider webhook (delivered, bounced, complained, opened, clicked).
  last_event text,
  last_event_at timestamptz,
  send_after timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz);
CREATE INDEX IF NOT EXISTS email_queue_ready ON email_queue (send_after) WHERE status IN ('queued','failed');
CREATE INDEX IF NOT EXISTS email_queue_by_business ON email_queue (business_id, created_at DESC);
-- Link an email to the record it was sent for (so the record page shows its email history).
ALTER TABLE email_queue ADD COLUMN IF NOT EXISTS ref_type text;
ALTER TABLE email_queue ADD COLUMN IF NOT EXISTS ref_id uuid;
CREATE INDEX IF NOT EXISTS email_queue_by_ref ON email_queue (business_id, ref_type, ref_id) WHERE ref_id IS NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'email_queue' AND policyname = 'tenant') THEN
    ALTER TABLE email_queue ENABLE ROW LEVEL SECURITY;
    ALTER TABLE email_queue FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON email_queue TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON email_queue TO app_user;

-- Indexes for reports and list queries.
CREATE INDEX IF NOT EXISTS invoices_by_status_date ON invoices (business_id, status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS invoices_by_branch_date ON invoices (business_id, branch_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS invoice_lines_by_invoice ON invoice_lines (business_id, invoice_id, position);
CREATE INDEX IF NOT EXISTS purchase_receipts_by_status_date ON purchase_receipts (business_id, status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS purchase_receipts_by_branch_date ON purchase_receipts (business_id, branch_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS items_by_name ON items (business_id, name);
CREATE INDEX IF NOT EXISTS customers_by_name ON customers (business_id, name);
CREATE INDEX IF NOT EXISTS suppliers_by_name ON suppliers (business_id, name);
CREATE INDEX IF NOT EXISTS memberships_by_user ON memberships (user_id, status);
CREATE INDEX IF NOT EXISTS audit_logs_by_entity ON audit_logs (business_id, entity_type, entity_id, created_at DESC);
-- Timeline comments: free-form notes on any record (invoice, receipt, customer, ...).
CREATE TABLE IF NOT EXISTS comments (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  ref_type text NOT NULL, ref_id uuid NOT NULL,
  author text NOT NULL REFERENCES auth_user,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comments_by_ref ON comments (business_id, ref_type, ref_id, created_at DESC);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'comments' AND policyname = 'tenant') THEN
    ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tenant ON comments USING (business_id = current_setting('app.business_id')::uuid);
  END IF;
END $$;
GRANT SELECT, INSERT, DELETE ON comments TO app_user;

-- Payment Entry (Selling module). Records a payment received from a customer,
-- allocated across one or more invoices. Draft -> submitted (immutable) -> cancelled.
CREATE TABLE IF NOT EXISTS payment_counters (business_id uuid PRIMARY KEY REFERENCES businesses, last integer NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL, number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','cancelled')),
  party_type text NOT NULL DEFAULT 'customer' CHECK (party_type IN ('customer','supplier')),
  party_id uuid NOT NULL, party_name text,
  mode text NOT NULL CHECK (mode IN ('cash','card','upi','bank','cheque')),
  reference text, received_at date NOT NULL DEFAULT current_date,
  amount bigint NOT NULL CHECK (amount > 0),
  currency text NOT NULL, notes text,
  created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz, cancelled_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number),
  CHECK (status = 'draft' OR number IS NOT NULL),
  FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id));
CREATE INDEX IF NOT EXISTS payments_by_party ON payments (business_id, party_type, party_id, received_at DESC);
CREATE INDEX IF NOT EXISTS payments_by_status_date ON payments (business_id, status, received_at DESC);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, payment_id uuid NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('invoice','receipt')), target_id uuid NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  FOREIGN KEY (business_id, payment_id) REFERENCES payments (business_id, id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS payment_allocations_payment ON payment_allocations (business_id, payment_id);
CREATE INDEX IF NOT EXISTS payment_allocations_target ON payment_allocations (business_id, target_type, target_id);

-- Protect submitted payments: only cancellation (status + cancelled_at) may change.
CREATE OR REPLACE FUNCTION keep_submitted_payment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.status = 'draft' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'submitted' AND NEW.status = 'cancelled'
    AND to_jsonb(NEW) - 'status' - 'cancelled_at' = to_jsonb(OLD) - 'status' - 'cancelled_at' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'a submitted payment cannot be changed';
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE UPDATE OR DELETE ON payments FOR EACH ROW EXECUTE FUNCTION keep_submitted_payment();

CREATE OR REPLACE FUNCTION keep_submitted_allocations() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE parent uuid; BEGIN
  IF TG_OP = 'INSERT' THEN parent := NEW.payment_id; ELSE parent := OLD.payment_id; END IF;
  IF EXISTS (SELECT 1 FROM payments WHERE id = parent AND status <> 'draft') THEN RAISE EXCEPTION 'a submitted payment cannot be changed'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE INSERT OR UPDATE OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION keep_submitted_allocations();

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payments' AND policyname = 'tenant') THEN
    ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE payments FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON payments TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payment_allocations' AND policyname = 'tenant') THEN
    ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON payment_allocations TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payment_counters' AND policyname = 'tenant') THEN
    ALTER TABLE payment_counters ENABLE ROW LEVEL SECURITY;
    ALTER TABLE payment_counters FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON payment_counters TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON payments, payment_allocations TO app_user;
GRANT SELECT, INSERT, UPDATE ON payment_counters TO app_user;

-- Print format preference per business: thermal_58, thermal_80, or a4 (default).
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS print_format text NOT NULL DEFAULT 'a4' CHECK (print_format IN ('thermal_58','thermal_80','a4'));
-- Approval threshold: bills above this need an approver before submit (0 = disabled).
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS approval_threshold bigint NOT NULL DEFAULT 0 CHECK (approval_threshold >= 0);
-- Multi-currency: when off, every bill's currency equals the business currency.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS allow_multi_currency boolean NOT NULL DEFAULT false;
-- Print branding: logo + letter head text, terms & conditions, declaration (for GST bills).
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS print_header text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS print_footer text;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS print_declaration text;

-- Print Format DocType: users design custom print layouts from the UI.
-- Each row is one named format with a template (HTML with {{ }} placeholders),
-- optional CSS, page size and margins. Mark one as default per doctype.
CREATE TABLE IF NOT EXISTS print_formats (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  name text NOT NULL, applies_to text NOT NULL CHECK (applies_to IN ('invoice','receipt','return')),
  is_default boolean NOT NULL DEFAULT false,
  is_system boolean NOT NULL DEFAULT false,
  body_html text NOT NULL,
  custom_css text,
  page_size text NOT NULL DEFAULT 'a4' CHECK (page_size IN ('a4','thermal_80','thermal_58')),
  margin_mm smallint NOT NULL DEFAULT 15 CHECK (margin_mm >= 0 AND margin_mm <= 50),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, applies_to, name));
CREATE INDEX IF NOT EXISTS print_formats_by_doctype ON print_formats (business_id, applies_to);
-- One default per doctype at most.
CREATE UNIQUE INDEX IF NOT EXISTS print_formats_one_default ON print_formats (business_id, applies_to) WHERE is_default;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'print_formats' AND policyname = 'tenant') THEN
    ALTER TABLE print_formats ENABLE ROW LEVEL SECURITY;
    ALTER TABLE print_formats FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON print_formats TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON print_formats TO app_user;
-- Per-invoice FX rate to base currency. Defaults to 1 so existing bills (and
-- same-currency bills) need no migration.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS exchange_rate numeric(18,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0);
-- Draft flag so pending-approval bills don't look like regular drafts in queries.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS awaiting_approval boolean NOT NULL DEFAULT false;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS approved_by text REFERENCES auth_user;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS approved_at timestamptz;
CREATE INDEX IF NOT EXISTS invoices_awaiting_approval ON invoices (business_id, awaiting_approval) WHERE awaiting_approval = true;

-- Accounts (General Ledger). Double-entry bookkeeping lives here.
-- Chart of Accounts: a hierarchy of groups (summarizers) and leaves (postable).
CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  code text NOT NULL, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  parent_id uuid,
  is_group boolean NOT NULL DEFAULT false,
  is_system boolean NOT NULL DEFAULT false,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, code),
  FOREIGN KEY (business_id, parent_id) REFERENCES accounts (business_id, id));
CREATE INDEX IF NOT EXISTS accounts_by_parent ON accounts (business_id, parent_id);

-- Journal entries: one per transaction, debit total = credit total (enforced in app).
CREATE TABLE IF NOT EXISTS journal_entry_counters (business_id uuid PRIMARY KEY REFERENCES businesses, last integer NOT NULL);
CREATE TABLE IF NOT EXISTS journal_entries (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','cancelled')),
  posting_date date NOT NULL DEFAULT current_date,
  narration text,
  -- Idempotency: one submitted entry per (ref_type, ref_id). A cancelled one lets a fresh one post.
  ref_type text, ref_id uuid,
  total_debit bigint NOT NULL DEFAULT 0 CHECK (total_debit >= 0),
  total_credit bigint NOT NULL DEFAULT 0 CHECK (total_credit >= 0),
  created_by text NOT NULL REFERENCES auth_user,
  created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number),
  CHECK (total_debit = total_credit));
CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_one_per_ref ON journal_entries (business_id, ref_type, ref_id) WHERE status = 'submitted' AND ref_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS journal_entries_by_date ON journal_entries (business_id, posting_date DESC);

CREATE TABLE IF NOT EXISTS journal_lines (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, journal_entry_id uuid NOT NULL,
  account_id uuid NOT NULL,
  debit bigint NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit bigint NOT NULL DEFAULT 0 CHECK (credit >= 0),
  party_type text CHECK (party_type IS NULL OR party_type IN ('customer','supplier')), party_id uuid,
  narration text,
  CHECK ((debit = 0) <> (credit = 0)),
  FOREIGN KEY (business_id, journal_entry_id) REFERENCES journal_entries (business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, account_id) REFERENCES accounts (business_id, id));
CREATE INDEX IF NOT EXISTS journal_lines_of ON journal_lines (business_id, journal_entry_id);
CREATE INDEX IF NOT EXISTS journal_lines_by_account ON journal_lines (business_id, account_id);
CREATE INDEX IF NOT EXISTS journal_lines_by_party ON journal_lines (business_id, party_type, party_id) WHERE party_id IS NOT NULL;

-- Submitted entries are immutable except cancellation.
CREATE OR REPLACE FUNCTION keep_submitted_journal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'submitted' AND NEW.status = 'cancelled'
    AND to_jsonb(NEW) - 'status' - 'cancelled_at' = to_jsonb(OLD) - 'status' - 'cancelled_at' THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' AND OLD.status = 'cancelled' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'a submitted journal entry cannot be changed';
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION keep_submitted_journal();
CREATE OR REPLACE FUNCTION keep_submitted_journal_lines() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE parent uuid; BEGIN
  IF TG_OP = 'INSERT' THEN parent := NEW.journal_entry_id; ELSE parent := OLD.journal_entry_id; END IF;
  IF EXISTS (SELECT 1 FROM journal_entries WHERE id = parent AND status = 'cancelled') THEN RAISE EXCEPTION 'a cancelled journal cannot be changed'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE INSERT OR UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION keep_submitted_journal_lines();

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'accounts' AND policyname = 'tenant') THEN
    ALTER TABLE accounts ENABLE ROW LEVEL SECURITY; ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON accounts TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'journal_entries' AND policyname = 'tenant') THEN
    ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY; ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON journal_entries TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'journal_lines' AND policyname = 'tenant') THEN
    ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY; ALTER TABLE journal_lines FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON journal_lines TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'journal_entry_counters' AND policyname = 'tenant') THEN
    ALTER TABLE journal_entry_counters ENABLE ROW LEVEL SECURITY; ALTER TABLE journal_entry_counters FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON journal_entry_counters TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON accounts, journal_entries, journal_lines TO app_user;
GRANT SELECT, INSERT, UPDATE ON journal_entry_counters TO app_user;

-- Extend stock move reasons for purchase receipt cancellation and sales returns.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_moves_reason_check')
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_moves_reason_check' AND pg_get_constraintdef(oid) LIKE '%sale_return%') THEN
    ALTER TABLE stock_moves DROP CONSTRAINT stock_moves_reason_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_moves_reason_check') THEN
    ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_reason_check
      CHECK (reason IN ('sale','sale_cancel','sale_return','sale_return_cancel','receive','receive_cancel','adjust','opening','transfer_out','transfer_in'));
  END IF;
END $$;

-- Sales Returns (Credit Notes). Always submitted (no draft), may be cancelled.
-- Posts positive stock moves back to the branch; reduces customer outstanding.
CREATE TABLE IF NOT EXISTS return_counters (business_id uuid PRIMARY KEY REFERENCES businesses, last integer NOT NULL);
CREATE TABLE IF NOT EXISTS sales_returns (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','cancelled')),
  invoice_id uuid NOT NULL, customer_id uuid, customer_name text,
  currency text NOT NULL,
  subtotal bigint NOT NULL DEFAULT 0, tax bigint NOT NULL DEFAULT 0, total bigint NOT NULL DEFAULT 0 CHECK (total >= 0),
  reason text, created_by text NOT NULL REFERENCES auth_user,
  created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number),
  FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id),
  FOREIGN KEY (business_id, invoice_id) REFERENCES invoices (business_id, id),
  FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id));
CREATE INDEX IF NOT EXISTS sales_returns_by_invoice ON sales_returns (business_id, invoice_id);
CREATE INDEX IF NOT EXISTS sales_returns_newest ON sales_returns (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sales_returns_by_customer ON sales_returns (business_id, customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sales_return_lines (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, return_id uuid NOT NULL, position integer NOT NULL,
  invoice_line_id uuid, item_id uuid NOT NULL,
  name text NOT NULL, sku text NOT NULL, unit text NOT NULL,
  price bigint NOT NULL CHECK (price >= 0), tax_rate integer NOT NULL,
  qty numeric(12,3) NOT NULL CHECK (qty > 0),
  gross bigint NOT NULL, tax bigint NOT NULL, total bigint NOT NULL,
  FOREIGN KEY (business_id, return_id) REFERENCES sales_returns (business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, item_id) REFERENCES items (business_id, id));
CREATE INDEX IF NOT EXISTS sales_return_lines_of ON sales_return_lines (business_id, return_id);
CREATE INDEX IF NOT EXISTS sales_return_lines_item ON sales_return_lines (business_id, item_id);

-- Submitted returns are immutable (only cancellation may change them).
CREATE OR REPLACE FUNCTION keep_submitted_return() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'submitted' AND NEW.status = 'cancelled'
    AND to_jsonb(NEW) - 'status' - 'cancelled_at' = to_jsonb(OLD) - 'status' - 'cancelled_at' THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' AND OLD.status = 'cancelled' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'a submitted return cannot be changed';
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE UPDATE OR DELETE ON sales_returns FOR EACH ROW EXECUTE FUNCTION keep_submitted_return();
CREATE OR REPLACE FUNCTION keep_submitted_return_lines() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE parent uuid; BEGIN
  IF TG_OP = 'INSERT' THEN parent := NEW.return_id; ELSE parent := OLD.return_id; END IF;
  IF EXISTS (SELECT 1 FROM sales_returns WHERE id = parent AND status = 'cancelled') THEN RAISE EXCEPTION 'a cancelled return cannot be changed'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE INSERT OR UPDATE OR DELETE ON sales_return_lines FOR EACH ROW EXECUTE FUNCTION keep_submitted_return_lines();

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'sales_returns' AND policyname = 'tenant') THEN
    ALTER TABLE sales_returns ENABLE ROW LEVEL SECURITY;
    ALTER TABLE sales_returns FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON sales_returns TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'sales_return_lines' AND policyname = 'tenant') THEN
    ALTER TABLE sales_return_lines ENABLE ROW LEVEL SECURITY;
    ALTER TABLE sales_return_lines FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON sales_return_lines TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'return_counters' AND policyname = 'tenant') THEN
    ALTER TABLE return_counters ENABLE ROW LEVEL SECURITY;
    ALTER TABLE return_counters FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON return_counters TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON sales_returns, sales_return_lines TO app_user;
GRANT SELECT, INSERT, UPDATE ON return_counters TO app_user;

-- File DocType: attachments on any doctype (invoice, receipt, return, payment, customer, supplier, item).
-- Content is bytea (<= 2 MB); larger files should go to object storage (not yet implemented).
-- Dedup by SHA256 across the same (business, doctype): re-uploading an identical file keeps one row.
CREATE TABLE IF NOT EXISTS files (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  ref_type text NOT NULL CHECK (ref_type IN ('invoice','receipt','return','payment','customer','supplier','item')),
  ref_id uuid NOT NULL,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 2097152),
  sha256 text NOT NULL,
  content bytea NOT NULL,
  is_private boolean NOT NULL DEFAULT false,
  uploaded_by text NOT NULL REFERENCES auth_user,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, ref_type, ref_id, filename));
CREATE INDEX IF NOT EXISTS files_on_ref ON files (business_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS files_by_hash ON files (business_id, sha256);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'files' AND policyname = 'tenant') THEN
    ALTER TABLE files ENABLE ROW LEVEL SECURITY;
    ALTER TABLE files FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON files TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON files TO app_user;


-- Assignments: Frappe-style "assign this doc to a teammate" on any record.
CREATE TABLE IF NOT EXISTS assignments (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses,
  ref_type text NOT NULL, ref_id uuid NOT NULL,
  assigner text NOT NULL REFERENCES auth_user,
  assignee text NOT NULL REFERENCES auth_user,
  description text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz);
CREATE INDEX IF NOT EXISTS assignments_by_ref ON assignments (business_id, ref_type, ref_id);
CREATE INDEX IF NOT EXISTS assignments_my_open ON assignments (business_id, assignee, status) WHERE status = 'open';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'assignments' AND policyname = 'tenant') THEN
    ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE assignments FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON assignments TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON assignments TO app_user;

-- Notifications: per-user inbox (bell). Tenant-scoped; the module filters by user_id.
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses,
  user_id text NOT NULL REFERENCES auth_user,
  kind text NOT NULL,
  ref_type text, ref_id uuid,
  message text NOT NULL,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications (user_id, business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread ON notifications (user_id, business_id) WHERE read_at IS NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'notifications' AND policyname = 'tenant') THEN
    ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
    ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
    EXECUTE 'CREATE POLICY tenant ON notifications TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())';
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON notifications TO app_user;

-- CRM: leads, and the two pre-invoice documents (quotation and sales order share one table).
ALTER TABLE business_modules ADD COLUMN IF NOT EXISTS crm boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS leads (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  name text NOT NULL, company text, phone text, email text, address text, notes text,
  source text NOT NULL DEFAULT 'walk_in' CHECK (source IN ('walk_in','phone','whatsapp','referral','website','other')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','qualified','converted','lost')),
  customer_id uuid,
  created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id));
CREATE INDEX IF NOT EXISTS leads_newest ON leads (business_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sales_doc_counters (business_id uuid NOT NULL REFERENCES businesses, kind text NOT NULL, last integer NOT NULL, PRIMARY KEY (business_id, kind));
CREATE TABLE IF NOT EXISTS sales_docs (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('quotation','order')), number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','cancelled')),
  lead_id uuid, customer_id uuid, party_name text, source_id uuid, valid_till text, currency text NOT NULL,
  discount_type text NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','amount')), discount_value bigint NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  subtotal bigint NOT NULL DEFAULT 0, line_discount bigint NOT NULL DEFAULT 0, bill_discount bigint NOT NULL DEFAULT 0,
  tax bigint NOT NULL DEFAULT 0, total bigint NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number),
  CHECK (lead_id IS NOT NULL OR customer_id IS NOT NULL), CHECK (kind = 'quotation' OR customer_id IS NOT NULL),
  FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id),
  FOREIGN KEY (business_id, lead_id) REFERENCES leads (business_id, id),
  FOREIGN KEY (business_id, customer_id) REFERENCES customers (business_id, id),
  FOREIGN KEY (business_id, source_id) REFERENCES sales_docs (business_id, id));
CREATE INDEX IF NOT EXISTS sales_docs_newest ON sales_docs (business_id, kind, created_at DESC);
CREATE TABLE IF NOT EXISTS sales_doc_lines (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, doc_id uuid NOT NULL, position integer NOT NULL, item_id uuid NOT NULL,
  name text NOT NULL, sku text NOT NULL, unit text NOT NULL, price bigint NOT NULL, tax_rate integer NOT NULL, qty numeric(12,3) NOT NULL CHECK (qty > 0),
  discount_type text NOT NULL CHECK (discount_type IN ('percent','amount')), discount_value bigint NOT NULL,
  gross bigint NOT NULL, discount bigint NOT NULL, bill_discount bigint NOT NULL, tax bigint NOT NULL, total bigint NOT NULL,
  FOREIGN KEY (business_id, doc_id) REFERENCES sales_docs (business_id, id) ON DELETE CASCADE,
  FOREIGN KEY (business_id, item_id) REFERENCES items (business_id, id));
CREATE INDEX IF NOT EXISTS sales_doc_lines_doc ON sales_doc_lines (business_id, doc_id);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS source_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_source_fk') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_source_fk FOREIGN KEY (business_id, source_id) REFERENCES sales_docs (business_id, id);
  END IF;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['leads','sales_docs','sales_doc_lines','sales_doc_counters'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'tenant') THEN
      EXECUTE format('CREATE POLICY tenant ON %I TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())', t);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON leads, sales_docs, sales_doc_lines TO app_user;
GRANT SELECT, INSERT, UPDATE ON sales_doc_counters TO app_user;

-- One-time data fixes, so a later run never undoes what an Owner changed afterwards.
CREATE TABLE IF NOT EXISTS schema_backfills (name text PRIMARY KEY, done_at timestamptz NOT NULL DEFAULT now());
DO $$
DECLARE
  sell text[] := ARRAY['lead.read','lead.write','lead.create','quotation.read','quotation.write','quotation.create','quotation.submit',
                      'sales_order.read','sales_order.write','sales_order.create','sales_order.submit'];
  manage text[] := ARRAY['lead.delete','quotation.delete','quotation.cancel','sales_order.delete','sales_order.cancel'];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_backfills WHERE name = 'crm_role_permissions') THEN
    -- Roles made before CRM existed: whoever could make a bill can work leads; whoever could cancel one can also delete and cancel.
    UPDATE roles SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || sell || CASE WHEN 'invoice.cancel' = ANY(permissions) THEN manage ELSE ARRAY[]::text[] END))
      WHERE NOT is_owner AND 'invoice.create' = ANY(permissions);
    INSERT INTO schema_backfills (name) VALUES ('crm_role_permissions');
  END IF;
END $$;

-- Approval rules: from an amount upwards, a person of the named role must pass the document, step by step.
CREATE TABLE IF NOT EXISTS approval_rules (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses,
  doc_type text NOT NULL CHECK (doc_type IN ('invoice','quotation','sales_order')),
  min_total bigint NOT NULL CHECK (min_total >= 0), step smallint NOT NULL CHECK (step BETWEEN 1 AND 9),
  role_id uuid NOT NULL REFERENCES roles, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, doc_type, step));
CREATE TABLE IF NOT EXISTS approvals (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, doc_type text NOT NULL, doc_id uuid NOT NULL,
  step smallint NOT NULL, fingerprint text NOT NULL, decision text NOT NULL CHECK (decision IN ('approved','rejected')),
  decided_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS approvals_by_doc ON approvals (business_id, doc_type, doc_id);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS approval_fingerprint text;
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS approval_fingerprint text;
ALTER TABLE sales_docs ADD COLUMN IF NOT EXISTS awaiting_approval boolean NOT NULL DEFAULT false;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['approval_rules','approvals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'tenant') THEN
      EXECUTE format('CREATE POLICY tenant ON %I TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())', t);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON approval_rules TO app_user;
GRANT SELECT, INSERT, DELETE ON approvals TO app_user;

-- The single threshold in settings becomes a bill rule, and the "approve" permission is retired.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_backfills WHERE name = 'approval_rules_from_threshold') THEN
    INSERT INTO approval_rules (id, business_id, doc_type, min_total, step, role_id)
    SELECT gen_random_uuid(), b.id, 'invoice', b.approval_threshold, 1,
      (SELECT r.id FROM roles r WHERE r.business_id = b.id AND (r.is_owner OR 'invoice.approve' = ANY(r.permissions))
        ORDER BY r.is_owner, r.name <> 'Manager', r.name LIMIT 1)
    FROM businesses b WHERE b.approval_threshold > 0
    ON CONFLICT DO NOTHING;
    UPDATE roles SET permissions = array_remove(permissions, 'invoice.approve');
    INSERT INTO schema_backfills (name) VALUES ('approval_rules_from_threshold');
  END IF;
END $$;

-- The paper size chosen in Settings had no effect; make the default bill layout match it, once.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_backfills WHERE name = 'print_default_follows_paper_size') THEN
    UPDATE print_formats f SET is_default = false FROM businesses b
      WHERE f.business_id = b.id AND f.applies_to = 'invoice' AND f.is_default AND f.is_system AND f.page_size <> b.print_format
        AND EXISTS (SELECT 1 FROM print_formats x WHERE x.business_id = b.id AND x.applies_to = 'invoice' AND x.page_size = b.print_format);
    UPDATE print_formats f SET is_default = true FROM businesses b
      WHERE f.business_id = b.id AND f.applies_to = 'invoice' AND f.is_system AND f.page_size = b.print_format
        AND NOT EXISTS (SELECT 1 FROM print_formats d WHERE d.business_id = b.id AND d.applies_to = 'invoice' AND d.is_default);
    INSERT INTO schema_backfills (name) VALUES ('print_default_follows_paper_size');
  END IF;
END $$;

-- Expenses: money spent on running the shop. Posted when saved; only cancelling is allowed afterwards.
CREATE TABLE IF NOT EXISTS expense_counters (business_id uuid PRIMARY KEY REFERENCES businesses, last integer NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses, branch_id uuid NOT NULL, account_id uuid NOT NULL,
  number text NOT NULL, status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','cancelled')),
  amount bigint NOT NULL CHECK (amount > 0), currency text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('cash','card','upi','bank','cheque')),
  spent_on date NOT NULL, paid_to text, reference text, notes text,
  created_by text NOT NULL REFERENCES auth_user, created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number),
  FOREIGN KEY (business_id, branch_id) REFERENCES branches (business_id, id),
  FOREIGN KEY (business_id, account_id) REFERENCES accounts (business_id, id));
CREATE INDEX IF NOT EXISTS expenses_by_date ON expenses (business_id, spent_on DESC);
CREATE OR REPLACE FUNCTION keep_expense() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'submitted' AND NEW.status = 'cancelled'
     AND to_jsonb(NEW) - 'status' - 'cancelled_at' = to_jsonb(OLD) - 'status' - 'cancelled_at' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'a saved expense cannot be changed';
END $$;
CREATE OR REPLACE TRIGGER keep_submitted BEFORE UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION keep_expense();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['expenses','expense_counters'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'tenant') THEN
      EXECUTE format('CREATE POLICY tenant ON %I TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business())', t);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON expenses, expense_counters TO app_user;

-- Attachments were refused on leads, quotations and sales orders; allow those and expenses.
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_ref_type_check;
ALTER TABLE files ADD CONSTRAINT files_ref_type_check CHECK (ref_type IN ('invoice','receipt','return','payment','customer','supplier','item','lead','quotation','sales_order','expense'));

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_backfills WHERE name = 'expense_role_permissions') THEN
    -- Whoever could keep the accounts can record and cancel expenses.
    UPDATE roles SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || ARRAY['expense.read','expense.create','expense.cancel']))
      WHERE NOT is_owner AND 'account.write' = ANY(permissions);
    INSERT INTO schema_backfills (name) VALUES ('expense_role_permissions');
  END IF;
END $$;

-- Money taken at the counter for a walk-in bill has no customer.
ALTER TABLE payments ALTER COLUMN party_id DROP NOT NULL;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_party_check;
ALTER TABLE payments ADD CONSTRAINT payments_party_check CHECK (party_type = 'customer' OR party_id IS NOT NULL);

-- One payment taken in more than one mode, e.g. part cash and part UPI. No rows means payments.mode for the whole amount.
CREATE TABLE IF NOT EXISTS payment_parts (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, payment_id uuid NOT NULL, position integer NOT NULL,
  mode text NOT NULL CHECK (mode IN ('cash','card','upi','bank','cheque')), amount bigint NOT NULL CHECK (amount > 0),
  FOREIGN KEY (business_id, payment_id) REFERENCES payments (business_id, id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS payment_parts_payment ON payment_parts (business_id, payment_id);
CREATE OR REPLACE TRIGGER keep_submitted BEFORE INSERT OR UPDATE OR DELETE ON payment_parts FOR EACH ROW EXECUTE FUNCTION keep_submitted_allocations();
ALTER TABLE payment_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_parts FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payment_parts' AND policyname = 'tenant') THEN
    CREATE POLICY tenant ON payment_parts TO app_user USING (business_id = current_business()) WITH CHECK (business_id = current_business());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON payment_parts TO app_user;
