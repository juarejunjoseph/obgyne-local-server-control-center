# Backup uploads and patient deletion

The Supabase destination is `public.obgyne_backup_records`. Each row has a record type, ID, JSON data, deletion flag and version. The original `patients`, `visits` and `clinical_documents` tables are not the destination of this backup mechanism.

Use Supabase SQL Editor to inspect counts without disclosing clinical content:

```sql
select record_type, count(*)
from public.obgyne_backup_records
where not deleted
group by record_type;
```

Check that the Control Center project URL matches the project open in Supabase. Test connection reports the cloud revision. A zero pending count means the local upload queue has no pending changes; it is not a full reconciliation of all records.

Uploads now read the committed cloud revision before acknowledging applied events. A failed confirmation leaves the events queued. Retrying uses the same event IDs. Existing acknowledged events are not automatically resent.

Patient deletion requires a doctor/administrator account. A confirmation dialog precedes the request. The browser removes the patient only after the server confirms the queued deletion. Failed requests display an error and allow retry. Related records are deleted by the existing server transaction.

Validation: 44 automated tests passed, including failed upload confirmation, failed deletion, permission feedback and retry deduplication. Windows installation and live Supabase record reconciliation require verification on the installed host.
