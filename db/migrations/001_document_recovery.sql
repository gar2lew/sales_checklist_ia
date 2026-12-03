BEGIN;

CREATE TABLE IF NOT EXISTS staff_accounts (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  normalized_name text NOT NULL UNIQUE,
  pin_salt bytea,
  pin_hash bytea,
  pin_set_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_pin_pair CHECK ((pin_salt IS NULL) = (pin_hash IS NULL))
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash bytea PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('staff', 'admin')),
  staff_id uuid REFERENCES staff_accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_has_no_staff CHECK ((role = 'admin') = (staff_id IS NULL))
);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_throttles (
  throttle_key bytea PRIMARY KEY,
  failed_attempts integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);

CREATE TABLE IF NOT EXISTS document_packages (
  id uuid PRIMARY KEY,
  owner_staff_id uuid NOT NULL REFERENCES staff_accounts(id),
  client_label text NOT NULL DEFAULT '',
  property_label text NOT NULL DEFAULT '',
  appointment_date text NOT NULL DEFAULT '',
  pdf_path text NOT NULL,
  zip_path text NOT NULL,
  pdf_bytes bigint NOT NULL CHECK (pdf_bytes >= 0),
  zip_bytes bigint NOT NULL CHECK (zip_bytes >= 0),
  pdf_name text NOT NULL,
  zip_name text NOT NULL,
  email_status text NOT NULL DEFAULT 'stored' CHECK (email_status IN ('stored','sending','sent','failed')),
  email_error_code text,
  gmail_message_id text,
  recipients jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS document_packages_owner_date_idx ON document_packages(owner_staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS document_packages_expiry_idx ON document_packages(expires_at);

CREATE TABLE IF NOT EXISTS pending_packages (
  id uuid PRIMARY KEY,
  owner_staff_id uuid NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  client_label text NOT NULL DEFAULT '',
  property_label text NOT NULL DEFAULT '',
  appointment_date text NOT NULL DEFAULT '',
  pdf_path text NOT NULL UNIQUE,
  zip_path text NOT NULL UNIQUE,
  pdf_name text NOT NULL,
  zip_name text NOT NULL,
  pdf_url text,
  zip_url text,
  pdf_bytes bigint,
  zip_bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '2 hours'
);
CREATE INDEX IF NOT EXISTS pending_packages_expiry_idx ON pending_packages(expires_at);

CREATE TABLE IF NOT EXISTS package_recipients (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gmail_credentials (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  email text NOT NULL,
  refresh_token_ciphertext bytea NOT NULL,
  refresh_token_iv bytea NOT NULL,
  refresh_token_tag bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash bytea PRIMARY KEY,
  admin_session_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id bigserial PRIMARY KEY,
  actor_role text NOT NULL CHECK (actor_role IN ('staff','admin','system')),
  actor_staff_id uuid REFERENCES staff_accounts(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events(created_at DESC);

INSERT INTO package_recipients(id, email, active)
VALUES ('80db4f6b-0c2a-4de2-b50c-b2247851b523', 'receptionwa@amplifysolutionsgroup.com.au', true)
ON CONFLICT (email) DO NOTHING;

COMMIT;
