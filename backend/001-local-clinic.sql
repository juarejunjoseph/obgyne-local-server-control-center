CREATE TABLE IF NOT EXISTS clinic_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
INSERT INTO clinic_state (singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS clinic_accounts (
    id uuid PRIMARY KEY,
    username text NOT NULL UNIQUE,
    name text NOT NULL,
    role text NOT NULL CHECK (role IN ('administrator', 'staff')),
    password_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    password_changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clinic_records (
    record_type text NOT NULL,
    record_id text NOT NULL,
    patient_id text,
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    revision bigint NOT NULL CHECK (revision > 0),
    deleted_at timestamptz,
    PRIMARY KEY (record_type, record_id)
);
CREATE INDEX IF NOT EXISTS clinic_records_active_patient
    ON clinic_records (patient_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS clinic_outbox (
    sequence bigserial PRIMARY KEY,
    event_id uuid UNIQUE NOT NULL,
    record_type text NOT NULL,
    record_id text NOT NULL,
    operation text NOT NULL CHECK (operation IN ('upsert', 'delete')),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    uploaded_at timestamptz,
    cloud_error text
);

CREATE TABLE IF NOT EXISTS clinic_mutation_receipts (
    account_id uuid NOT NULL REFERENCES clinic_accounts(id),
    request_id text NOT NULL,
    fingerprint text NOT NULL,
    record_type text NOT NULL,
    record_id text NOT NULL,
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, request_id)
);
