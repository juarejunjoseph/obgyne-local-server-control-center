CREATE TABLE IF NOT EXISTS clinic_cloud_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    project_url text,
    last_upload_at timestamptz,
    last_download_at timestamptz,
    last_error text,
    last_scheduled_date date
);
INSERT INTO clinic_cloud_state (singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS clinic_cloud_versions (
    record_type text NOT NULL,
    record_id text NOT NULL,
    version bigint NOT NULL CHECK (version > 0),
    PRIMARY KEY (record_type, record_id)
);

CREATE INDEX IF NOT EXISTS clinic_outbox_pending_record
    ON clinic_outbox (record_type, record_id, sequence) WHERE uploaded_at IS NULL;

ALTER TABLE clinic_cloud_state ADD COLUMN IF NOT EXISTS direct_tables_seeded boolean NOT NULL DEFAULT false;
