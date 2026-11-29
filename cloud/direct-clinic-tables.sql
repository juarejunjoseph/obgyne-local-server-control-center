-- Direct clinic-table synchronization. Run once in the Supabase SQL Editor.
-- No patient payload is stored in the synchronization metadata tables.
BEGIN;
CREATE TABLE IF NOT EXISTS public.obgyne_clinic_sync_state(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), revision bigint NOT NULL DEFAULT 0);
INSERT INTO public.obgyne_clinic_sync_state VALUES(true,0) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.obgyne_clinic_sync_versions(record_type text,record_id text,version bigint NOT NULL,PRIMARY KEY(record_type,record_id));
CREATE TABLE IF NOT EXISTS public.obgyne_clinic_sync_receipts(event_id uuid PRIMARY KEY,payload_hash text NOT NULL,version bigint NOT NULL);
REVOKE ALL ON public.obgyne_clinic_sync_state,public.obgyne_clinic_sync_versions,public.obgyne_clinic_sync_receipts FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.obgyne_clinic_sync_status() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('revision',revision::text,'mode','clinic_tables') FROM public.obgyne_clinic_sync_state WHERE singleton;
$$;
CREATE OR REPLACE FUNCTION public.obgyne_clinic_sync_apply(batch jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE e jsonb; o jsonb; t text; k text; r jsonb; cols text; vals text; updates text; rev bigint; previous bigint; receipt public.obgyne_clinic_sync_receipts; results jsonb := '[]'; allowed jsonb := '{"patients": ["id", "record_date", "name", "age", "sex", "civil_status", "contact", "patient_status", "referred_by", "address", "weight", "bp", "bmi", "occupation", "chief_complaint", "hpi", "pmh", "obgyn", "ob_score", "family_history", "personal_social", "obgyn_history", "family_social", "physical_exam", "diagnosis", "plan", "created_at", "updated_at", "deleted_at"], "visits": ["id", "patient_id", "visit_type", "visit_date", "patient_snapshot", "follow_up_id", "status", "created_by", "created_at", "updated_at", "deleted_at"], "clinical_documents": ["id", "patient_id", "visit_id", "follow_up_id", "document_type", "title", "document_date", "data", "reviewed_by", "reviewed_at", "created_by", "created_at", "updated_at", "deleted_at"], "appointments": ["id", "patient_id", "appointment_date", "appointment_time", "status", "reason", "notes", "created_by", "created_at", "updated_at", "deleted_at"], "clinic_settings": ["key", "value", "updated_at"], "medications": ["id", "generic_name", "brand_name", "strength", "dosage_form", "route", "category", "packaging_type", "unit", "units_per_package", "manufacturer", "default_supplier", "barcode", "description", "default_sig", "default_times", "storage_instructions", "inventory_tracking_enabled", "low_stock_threshold", "reorder_quantity", "maximum_stock", "expiry_warning_days", "status", "created_by", "created_at", "updated_at", "deleted_at", "source_rx_catalog_id", "default_frequency", "default_duration", "updated_by"], "medicine_batches": ["id", "medicine_id", "batch_number", "supplier", "invoice_number", "purchase_order_number", "delivery_date", "manufacturing_date", "expiration_date", "quantity_received", "physical_quantity", "usable_quantity", "quarantined_quantity", "pending_disposal_quantity", "written_off_quantity", "unit_cost", "total_cost", "storage_location", "status", "created_by", "created_at", "updated_at", "deleted_at", "package_quantity", "units_per_package"], "physical_count_sessions": ["id", "count_title", "count_type", "scope", "count_date", "start_time", "end_time", "storage_location", "lead_auditor", "counted_by", "verified_by", "approved_by", "reference_code", "blind_count_enabled", "status", "notes", "reconciled_at", "reconciled_by", "doctor_remarks", "correction_status", "correction_date", "correction_notes", "created_by", "created_at", "updated_at"], "physical_count_items": ["id", "count_session_id", "medicine_id", "batch_id", "system_quantity", "first_physical_count", "recount_quantity", "final_accepted_count", "difference", "classification", "recount_required", "verification_status", "boxes_counted", "loose_pieces_counted", "units_per_package", "notes", "record_json", "status", "reconciled_at", "reconciled_by", "reconciliation_remarks", "is_duplicate", "created_at", "updated_at"], "inventory_transactions": ["id", "transaction_type", "transaction_date", "medicine_id", "batch_id", "patient_id", "reference_number", "source_session_id", "quantity_in", "quantity_out", "physical_stock_effect", "usable_stock_effect", "running_physical_balance", "running_usable_balance", "responsible_user", "approved_by", "reason", "status", "metadata", "created_at"], "audit_events": ["id", "event_time", "user_id", "user_name", "action", "record_type", "record_id", "previous_value", "new_value", "reason", "device_information", "status"], "inventory_adjustments": ["id", "count_session_id", "medicine_id", "batch_id", "batch_number", "system_quantity", "physical_count", "difference", "adjustment_direction", "adjustment_quantity", "adjustment_classification", "auditor_name", "verified_by", "approved_by", "audit_reference_code", "justification", "correction_of_adjustment_id", "adjustment_date", "status", "created_by", "created_at"]}'::jsonb;
BEGIN
 IF jsonb_typeof(batch) <> 'array' OR jsonb_array_length(batch)>100 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
 PERFORM 1 FROM public.obgyne_clinic_sync_state WHERE singleton FOR UPDATE;
 FOR e IN SELECT value FROM jsonb_array_elements(batch) LOOP
   SELECT * INTO receipt FROM public.obgyne_clinic_sync_receipts WHERE event_id=(e->>'event_id')::uuid;
   IF FOUND THEN
     IF receipt.payload_hash <> md5((e - 'operations')::text) THEN RAISE EXCEPTION 'Event identity mismatch'; END IF;
     results := results || jsonb_build_array(jsonb_build_object('event_id',e->>'event_id','status','applied','version',receipt.version::text)); CONTINUE;
   END IF;
   SELECT version INTO previous FROM public.obgyne_clinic_sync_versions WHERE record_type=e->>'record_type' AND record_id=e->>'record_id';
   IF coalesce(previous,0) <> (e->>'expected_version')::bigint THEN
     results := results || jsonb_build_array(jsonb_build_object('event_id',e->>'event_id','status','conflict','version',coalesce(previous,0)::text)); CONTINUE;
   END IF;
   IF jsonb_typeof(e->'operations') <> 'array' OR jsonb_array_length(e->'operations')=0 THEN RAISE EXCEPTION 'Missing clinic operations'; END IF;
   FOR o IN SELECT value FROM jsonb_array_elements(e->'operations') LOOP
     t:=o->>'table'; k:=o->>'key'; r:=o->'row';
     IF NOT allowed ? t OR k <> (CASE WHEN t='clinic_settings' THEN 'key' ELSE 'id' END) OR coalesce(r->>k,'')='' THEN RAISE EXCEPTION 'Invalid clinic target'; END IF;
     IF EXISTS(SELECT 1 FROM jsonb_object_keys(r) c WHERE NOT (allowed->t ? c)) THEN RAISE EXCEPTION 'Invalid clinic column'; END IF;
     IF o->>'mode'='delete' THEN
       EXECUTE format('DELETE FROM public.%I WHERE %I=$1',t,k) USING r->>k;
     ELSE
       IF o->>'mode' NOT IN ('upsert','insert_only') THEN RAISE EXCEPTION 'Invalid operation'; END IF;
       SELECT string_agg(format('%I',c),','),string_agg(format('x.%I',c),','),string_agg(format('%I=EXCLUDED.%I',c,c),',') FILTER(WHERE c<>k)
       INTO cols,vals,updates FROM jsonb_object_keys(r) c;
       EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I,$1) x ON CONFLICT (%I) %s',t,cols,vals,t,k,CASE WHEN o->>'mode'='insert_only' OR updates IS NULL THEN 'DO NOTHING' ELSE 'DO UPDATE SET '||updates END) USING r;
     END IF;
   END LOOP;
   UPDATE public.obgyne_clinic_sync_state SET revision=revision+1 WHERE singleton RETURNING revision INTO rev;
   INSERT INTO public.obgyne_clinic_sync_versions VALUES(e->>'record_type',e->>'record_id',rev) ON CONFLICT(record_type,record_id) DO UPDATE SET version=EXCLUDED.version;
   INSERT INTO public.obgyne_clinic_sync_receipts VALUES((e->>'event_id')::uuid,md5((e - 'operations')::text),rev);
   INSERT INTO public.clinic_settings(key,value) VALUES('sync_revision',jsonb_build_object('revision',rev::text,'changedAt',now(),'type',e->>'record_type','action',e->>'operation','recordId',e->>'record_id')) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value;
   results := results || jsonb_build_array(jsonb_build_object('event_id',e->>'event_id','status','applied','version',rev::text));
 END LOOP;
 RETURN results;
END;$fn$;
REVOKE ALL ON FUNCTION public.obgyne_clinic_sync_status(),public.obgyne_clinic_sync_apply(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.obgyne_clinic_sync_status(),public.obgyne_clinic_sync_apply(jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
