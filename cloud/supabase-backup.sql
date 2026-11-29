-- Install on the dedicated Supabase backup project using the SQL Editor.
-- The local clinic app can continue operating when this project is unavailable.
BEGIN;

CREATE TABLE IF NOT EXISTS public.obgyne_backup_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
INSERT INTO public.obgyne_backup_state (singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.obgyne_backup_records (
    record_type text NOT NULL,
    record_id text NOT NULL,
    data jsonb,
    deleted boolean NOT NULL,
    version bigint NOT NULL UNIQUE CHECK (version > 0),
    PRIMARY KEY (record_type, record_id),
    CHECK ((deleted AND data IS NULL) OR
           (NOT deleted AND data IS NOT NULL AND jsonb_typeof(data) = 'object'))
);

CREATE TABLE IF NOT EXISTS public.obgyne_backup_events (
    event_id uuid PRIMARY KEY,
    request_hash bytea NOT NULL,
    version bigint NOT NULL CHECK (version > 0),
    received_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.obgyne_backup_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.obgyne_backup_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.obgyne_backup_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.obgyne_backup_state, public.obgyne_backup_records,
    public.obgyne_backup_events FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.obgyne_backup_apply(batch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    item jsonb;
    results jsonb := '[]'::jsonb;
    event_key uuid;
    entity_type text;
    entity_id text;
    action text;
    record_data jsonb;
    request_hash bytea;
    prior_event public.obgyne_backup_events%ROWTYPE;
    current_version bigint;
    expected_version bigint;
    next_version bigint;
BEGIN
    IF jsonb_typeof(batch) IS DISTINCT FROM 'array' OR jsonb_array_length(batch) > 100 THEN
        RAISE EXCEPTION 'Invalid backup batch';
    END IF;

    -- Keep a single commit-ordered revision counter for the paged download.
    SELECT revision INTO STRICT next_version FROM public.obgyne_backup_state
    WHERE singleton FOR UPDATE;

    FOR item IN SELECT value FROM jsonb_array_elements(batch) LOOP
        event_key := (item ->> 'event_id')::uuid;
        entity_type := item ->> 'record_type';
        entity_id := item ->> 'record_id';
        action := item ->> 'operation';
        expected_version := (item ->> 'expected_version')::bigint;
        record_data := CASE WHEN action = 'upsert' THEN item -> 'data' ELSE NULL END;

        IF event_key IS NULL OR entity_type IS NULL
            OR entity_type NOT IN ('patient', 'chart', 'appointment', 'inventory_record', 'clinic_setting')
            OR entity_id IS NULL OR length(entity_id) NOT BETWEEN 1 AND 360
            OR action IS NULL OR action NOT IN ('upsert', 'delete')
            OR expected_version IS NULL OR expected_version < 0
            OR (action = 'upsert' AND jsonb_typeof(record_data) IS DISTINCT FROM 'object')
        THEN
            RAISE EXCEPTION 'Invalid backup event';
        END IF;

        request_hash := sha256(convert_to(item::text, 'UTF8'));
        SELECT * INTO prior_event FROM public.obgyne_backup_events WHERE event_id = event_key;
        IF FOUND THEN
            IF prior_event.request_hash IS DISTINCT FROM request_hash THEN
                RAISE EXCEPTION 'Backup event identity reused with different content';
            END IF;
            results := results || jsonb_build_array(jsonb_build_object(
                'event_id', event_key, 'status', 'applied', 'version', prior_event.version::text
            ));
            CONTINUE;
        END IF;

        SELECT version INTO current_version FROM public.obgyne_backup_records
        WHERE record_type = entity_type AND record_id = entity_id;
        IF coalesce(current_version, 0) <> expected_version THEN
            results := results || jsonb_build_array(jsonb_build_object(
                'event_id', event_key, 'status', 'conflict', 'version', coalesce(current_version, 0)::text
            ));
            CONTINUE;
        END IF;

        next_version := next_version + 1;
        INSERT INTO public.obgyne_backup_records (record_type, record_id, data, deleted, version)
        VALUES (entity_type, entity_id, record_data, action = 'delete', next_version)
        ON CONFLICT (record_type, record_id) DO UPDATE
            SET data = EXCLUDED.data, deleted = EXCLUDED.deleted, version = EXCLUDED.version;
        INSERT INTO public.obgyne_backup_events (event_id, request_hash, version)
        VALUES (event_key, request_hash, next_version);
        results := results || jsonb_build_array(jsonb_build_object(
            'event_id', event_key, 'status', 'applied', 'version', next_version::text
        ));
    END LOOP;

    UPDATE public.obgyne_backup_state SET revision = next_version
    WHERE singleton AND revision <> next_version;
    RETURN results;
END;
$$;

CREATE OR REPLACE FUNCTION public.obgyne_backup_page(
    after_version text DEFAULT '0',
    snapshot_version text DEFAULT NULL,
    page_limit integer DEFAULT 250
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
    current_revision bigint;
    cursor_version bigint := after_version::bigint;
    matched_rows jsonb;
BEGIN
    IF cursor_version IS NULL OR cursor_version < 0 OR page_limit IS NULL OR page_limit NOT BETWEEN 0 AND 500 THEN
        RAISE EXCEPTION 'Invalid backup download page';
    END IF;

    SELECT revision INTO STRICT current_revision FROM public.obgyne_backup_state
    WHERE singleton FOR SHARE;
    IF snapshot_version IS NOT NULL AND current_revision <> snapshot_version::bigint THEN
        RETURN jsonb_build_object('changed', true);
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'record_type', page.record_type, 'record_id', page.record_id,
        'data', page.data, 'deleted', page.deleted, 'version', page.version::text
    ) ORDER BY page.version), '[]'::jsonb) INTO matched_rows
    FROM (
        SELECT record_type, record_id, data, deleted, version
        FROM public.obgyne_backup_records WHERE version > cursor_version
        ORDER BY version LIMIT page_limit
    ) AS page;

    RETURN jsonb_build_object('revision', current_revision::text, 'rows', matched_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.obgyne_backup_apply(jsonb), public.obgyne_backup_page(text, text, integer)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.obgyne_backup_apply(jsonb), public.obgyne_backup_page(text, text, integer)
    TO service_role;

COMMIT;
