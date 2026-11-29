# Optional Supabase backup

1. Open the SQL Editor for a dedicated Supabase test or backup project and run [supabase-backup.sql](supabase-backup.sql). The SQL creates tables and RPC functions with the `obgyne_backup_` prefix. The functions require a server-side key.
2. In the Windows Control Center, enter the project's `https://<project-ref>.supabase.co` URL and its secret key. A legacy `service_role` key also works. Use **Test connection** to check access. The check reads the backup revision without downloading clinic records.
3. Use **Upload now** to send pending records, or enable the daily schedule and choose the closing time. The schedule uses Philippine time and runs once per clinic date when the Control Center and local server are running at or after that time. Records saved after the upload starts remain queued for the next upload. An empty queue sends no clinic records to Supabase.
4. For a fresh local installation, set the same backup project in the Control Center and use **Preview download**. Review the record counts and confirm the restore. The restore requires an empty local clinic database and sets the versions used by later uploads.

The local PostgreSQL database is the clinic's working copy. If the connection fails, staff can keep working and retry the upload when it returns. If Supabase already has a different version of a record, the Control Center reports a conflict and keeps that record's local changes queued for review. Other records can still upload.

The backup contains supported clinic records and deletion markers. User accounts and application setup are part of local PostgreSQL backups and should be backed up separately. The Supabase backup tables serve this Control Center. Importing an existing online application database and updating the existing patient portal require a separate migration.
