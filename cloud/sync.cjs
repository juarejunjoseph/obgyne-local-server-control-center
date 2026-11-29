'use strict';

const {clinicOperations} = require('./clinic-mapping.cjs');
const {randomUUID, createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {inventoryIds, normalizeRecord: normalizeClinicRecord} = require('../backend/database.cjs');

const schema = readFileSync(path.join(__dirname, 'local-sync.sql'), 'utf8');
const lockArgs = [274161, 290028];
const batchLimit = 100;
const maxBatchBytes = 1024 * 1024;
const pageLimit = 250;
const previewLifetimeMs = 15 * 60 * 1000;
const revisionPattern = /^(0|[1-9]\d{0,18})$/;

function cloudConfig({projectUrl, apiKey} = {}) {
  let url;
  try {
    url = new URL(String(projectUrl || '').trim());
  } catch {
    throw new Error('Enter the HTTPS URL for the Supabase project.');
  }
  if (url.protocol !== 'https:' || !/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname) ||
      url.port || url.username || url.password || url.pathname !== '/' || url.hash || url.search) {
    throw new Error('Enter the Supabase project URL, such as https://your-project-ref.supabase.co.');
  }

  const key = String(apiKey || '').trim();
  const headers = {'apikey': key, 'Content-Type': 'application/json'};
  if (!key.startsWith('sb_secret_')) {
    let role;
    try {
      const parts = key.split('.');
      if (parts.length === 3) {
        role = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role;
      }
    } catch {
      // Handles malformed legacy keys without exposing their contents.
    }
    if (role !== 'service_role') {
      throw new Error('Enter a Supabase secret key or a legacy service-role key.');
    }
    headers.Authorization = 'Bearer ' + key;
  }

  return {projectUrl: url.origin, headers};
}

async function cloudRequest(fetchImpl, config, route, body) {
  let response;
  try {
    response = await fetchImpl(config.projectUrl + '/rest/v1/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: config.headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30000)
    });
  } catch {
    throw new Error('Supabase could not be reached. Check the connection and retry.');
  }

  if (!response.ok) {
    const messages = {
      401: 'Supabase rejected the key. Check the project URL and the secret key.',
      402: 'Supabase returned HTTP 402. Review the backup project’s usage and billing.',
      403: 'Supabase denied access. Check the key and backup SQL setup.',
      404: 'The Supabase resource is unavailable. Check the project URL and SQL setup.',
      429: 'Supabase is limiting requests. Retry later.'
    };
    throw new Error(messages[response.status] || 'Supabase returned HTTP ' + response.status + '.');
  }

  try {
    return await response.json();
  } catch {
    throw new Error('Supabase returned an unreadable response.');
  }
}

function uploadEvents(rows) {
  const events = [];
  let bytes = 12;
  for (const row of rows) {
    const event = {
      event_id: row.event_id,
      record_type: row.record_type,
      record_id: row.record_id,
      operation: row.operation,
      data: row.payload,
      payload_hash: createHash('sha256').update(JSON.stringify(row.payload)).digest('hex'),
      expected_version: row.expected_version
    };
    bytes += Buffer.byteLength(JSON.stringify(event)) + 1;
    // A single large chart still gets a request of its own.
    if (bytes > maxBatchBytes && events.length) break;
    events.push(event);
  }
  return events;
}

function parseRevision(value) {
  if (typeof value !== 'string' || !revisionPattern.test(value) ||
      BigInt(value) > 9223372036854775807n) {
    throw new Error('Supabase returned an invalid backup revision.');
  }
  return BigInt(value);
}

function checkResults(results, events) {
  if (!Array.isArray(results) || results.length !== events.length) {
    throw new Error('Supabase did not acknowledge the full batch. Its records remain queued.');
  }
  const expected = new Map(events.map(event => [event.event_id, event]));
  for (const result of results) {
    if (!result || !expected.has(result.event_id) ||
        !['applied', 'conflict'].includes(result.status) ||
        (result.status === 'applied' && parseRevision(result.version) === 0n)) {
      throw new Error('Supabase returned an invalid acknowledgement. Its records remain queued.');
    }
    expected.delete(result.event_id);
  }
}

function backupPage(fetchImpl, config, snapshotVersion = null, afterVersion = '0', pageSize = pageLimit) {
  return cloudRequest(fetchImpl, config, 'rpc/obgyne_backup_page', {
    after_version: afterVersion,
    snapshot_version: snapshotVersion,
    page_limit: pageSize
  });
}

function verifyPage(page) {
  if (page?.changed) throw new Error('The backup changed during download. Preview it again.');
  if (!page || !Array.isArray(page.rows)) throw new Error('Supabase returned an invalid backup page.');
  return parseRevision(page.revision);
}

function deletedRecordData(recordType, recordId) {
  if (recordType !== 'inventory_record') return {id: recordId};
  const separator = recordId.indexOf(':');
  const collection = recordId.slice(0, separator);
  if (separator < 1 || !Object.hasOwn(inventoryIds, collection)) {
    throw new Error('The backup contains an invalid inventory deletion.');
  }
  return {collection, record: {[inventoryIds[collection]]: recordId.slice(separator + 1)}};
}

function clinicClock(now, timeZone) {
  const fields = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const parts = Object.fromEntries(fields.map(({type, value}) => [type, value]));
  return {date: [parts.year, parts.month, parts.day].join('-'), time: parts.hour + ':' + parts.minute};
}

function createCloudSync({pool, importRecords, normalizeRecord = normalizeClinicRecord, fetchImpl = globalThis.fetch}) {
  let schemaReady;
  let preview;
  let previewRequest;

  function ensureSchema() {
    schemaReady ??= pool.query(schema).catch(error => {
      schemaReady = null;
      throw error;
    });
    return schemaReady;
  }

  async function status(client = pool) {
    await ensureSchema();
    const {rows: [row]} = await client.query(`
      SELECT count(*) FILTER (WHERE uploaded_at IS NULL)::int AS pending,
             count(*) FILTER (WHERE uploaded_at IS NULL AND cloud_error IS NOT NULL)::int AS conflicts,
             count(*) FILTER (WHERE uploaded_at IS NOT NULL)::int AS uploaded,
             (SELECT project_url FROM clinic_cloud_state WHERE singleton) AS "projectUrl",
             (SELECT last_upload_at FROM clinic_cloud_state WHERE singleton) AS "lastUploadAt",
             (SELECT last_download_at FROM clinic_cloud_state WHERE singleton) AS "lastDownloadAt",
             (SELECT last_error FROM clinic_cloud_state WHERE singleton) AS "lastError",
             (SELECT last_scheduled_date::text FROM clinic_cloud_state WHERE singleton) AS "lastScheduledDate"
      FROM clinic_outbox
    `);
    return row;
  }

  async function withLock(operation, {skipBusy = false} = {}) {
    await ensureSchema();
    const client = await pool.connect();
    let acquired = false;
    let unlockError;
    try {
      const result = await client.query('SELECT pg_try_advisory_lock($1, $2) AS acquired', lockArgs);
      acquired = result.rows[0].acquired;
      if (!acquired) {
        if (skipBusy) return {skipped: 'busy'};
        throw new Error('Another cloud operation is already in progress.');
      }
      return await operation(client);
    } finally {
      if (acquired) {
        try {
          await client.query('SELECT pg_advisory_unlock($1, $2)', lockArgs);
        } catch (error) {
          unlockError = error;
        }
      }
      client.release(unlockError);
    }
  }

  async function clinicStatus(config) {
    const result = await cloudRequest(fetchImpl, config, 'rpc/obgyne_clinic_sync_status', {});
    if (result?.mode !== 'clinic_tables') throw new Error('Install direct-clinic-tables.sql in this Supabase project before uploading.');
    parseRevision(result.revision);
    return result;
  }
  async function checkConnection(settings) {
    const result = await clinicStatus(cloudConfig(settings));
    return {ok:true,empty:result.revision === '0',revision:result.revision,mode:result.mode};
  }
  async function confirmBackupTarget(client, config, state) {
    if (state.projectUrl && state.projectUrl !== config.projectUrl) throw new Error('This local database is linked to a different Supabase project.');
    await clinicStatus(config);
    await client.query('UPDATE clinic_cloud_state SET project_url = $1 WHERE singleton', [config.projectUrl]);
    await client.query('BEGIN');
    try {
      const seeded = await client.query('SELECT direct_tables_seeded FROM clinic_cloud_state WHERE singleton FOR UPDATE');
      if (!seeded.rows[0]?.direct_tables_seeded) {
        await client.query('LOCK TABLE clinic_records, clinic_outbox IN SHARE ROW EXCLUSIVE MODE');
        const orphan = await client.query(`SELECT 1 FROM clinic_outbox o WHERE uploaded_at IS NULL AND NOT EXISTS (SELECT 1 FROM clinic_records r WHERE r.record_type=o.record_type AND r.record_id=o.record_id) LIMIT 1`);
        if (orphan.rows.length) throw new Error('A pending record has no local source. Review it before migrating the upload queue.');
        await client.query('DELETE FROM clinic_outbox WHERE uploaded_at IS NULL');
        await client.query(`INSERT INTO clinic_outbox(event_id,record_type,record_id,operation,payload)
          SELECT gen_random_uuid(),record_type,record_id,CASE WHEN deleted_at IS NULL THEN 'upsert' ELSE 'delete' END,data FROM clinic_records ORDER BY CASE WHEN record_type='patient' THEN 0 WHEN record_type='chart' THEN 1 WHEN record_type='inventory_record' THEN CASE split_part(record_id,':',1) WHEN 'MedicationLibrary' THEN 2 WHEN 'MedicineBatches' THEN 3 WHEN 'PhysicalCountSessions' THEN 4 WHEN 'PhysicalCountItems' THEN 5 WHEN 'MedicineAdjustments' THEN 6 WHEN 'MedicineLedger' THEN 7 ELSE 8 END ELSE 9 END,record_id`);
        await client.query('DELETE FROM clinic_cloud_versions');
        await client.query('UPDATE clinic_cloud_state SET direct_tables_seeded=true WHERE singleton');
      }
      await client.query('COMMIT');
    } catch(error) {await client.query('ROLLBACK');throw error;}
  }

  async function recordResults(client, events, results) {
    const eventByID = new Map(events.map(event => [event.event_id, event]));
    await client.query('BEGIN');
    try {
      for (const result of results) {
        const event = eventByID.get(result.event_id);
        if (result.status === 'conflict') {
          await client.query(`
            UPDATE clinic_outbox SET cloud_error = 'version_conflict'
            WHERE event_id = $1 AND uploaded_at IS NULL
          `, [event.event_id]);
          continue;
        }
        await client.query(`
          INSERT INTO clinic_cloud_versions (record_type, record_id, version)
          VALUES ($1, $2, $3)
          ON CONFLICT (record_type, record_id) DO UPDATE SET version = EXCLUDED.version
        `, [event.record_type, event.record_id, result.version]);
        await client.query(`
          UPDATE clinic_outbox SET uploaded_at = now(), payload = '{}'::jsonb, cloud_error = NULL
          WHERE event_id = $1
        `, [event.event_id]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
  }

  async function uploadWithLock(client, config) {
    let uploaded = 0;
    let errorMessage = null;
    try {
      const state = await status(client);
      await confirmBackupTarget(client, config, state);
      const latest = await client.query('SELECT max(sequence)::text AS sequence FROM clinic_outbox');
      const highWater = latest.rows[0].sequence;
      while (true) {
        const {rows} = await client.query(`
          WITH first_pending AS (
            SELECT DISTINCT ON (record_type, record_id)
                   sequence, event_id, record_type, record_id, operation, payload, cloud_error
            FROM clinic_outbox
            WHERE uploaded_at IS NULL AND sequence <= $1
            ORDER BY record_type, record_id, sequence
          )
          SELECT first_pending.*, coalesce(clinic_cloud_versions.version, 0)::text AS expected_version
          FROM first_pending
          LEFT JOIN clinic_cloud_versions USING (record_type, record_id)
          WHERE cloud_error IS NULL
          ORDER BY sequence LIMIT $2
        `, [highWater, batchLimit]);
        if (!rows.length) break;
        const events = uploadEvents(rows);
        for (const event of events) {
          event.operations = await clinicOperations(event, client);
          delete event.data;
        }
        if (Buffer.byteLength(JSON.stringify(events)) > maxBatchBytes * 3) throw new Error('Clinic upload batch is too large. Changes remain pending.');
        const results = await cloudRequest(fetchImpl, config, 'rpc/obgyne_clinic_sync_apply', {batch: events});
        checkResults(results, events);
        const applied = results.filter(result => result.status === 'applied');
        if (applied.length) {
          // Read the committed cloud revision before acknowledging the local queue.
          // Failed confirmation is safe to retry because apply is idempotent by event ID.
          const page = await clinicStatus(config);
          const revision = parseRevision(page.revision);
          if (applied.some(result => parseRevision(result.version) > revision)) {
            throw new Error('Supabase did not confirm the uploaded clinic revision. Changes remain queued. Retry the upload.');
          }
        }
        await recordResults(client, events, results);
        uploaded += results.filter(result => result.status === 'applied').length;
      }
    } catch (error) {
      // Never surface a database or remote response body, which can contain patient data.
      errorMessage = error.code ? 'The local backup queue could not be updated. Retry from the control center.' : error.message;
    }

    const remaining = await status(client);
    if (!errorMessage && remaining.conflicts) {
      errorMessage = 'Some records have different versions in the backup project. The local changes are still queued for review.';
    }
    await client.query(`
      UPDATE clinic_cloud_state
      SET last_error = $1,
          last_upload_at = CASE WHEN $2::boolean THEN now() ELSE last_upload_at END
      WHERE singleton
    `, [errorMessage, uploaded > 0 || !errorMessage]);
    return {
      ok: !errorMessage, pending: remaining.pending, conflicts: remaining.conflicts, uploaded,
      ...(errorMessage && {error: errorMessage})
    };
  }

  async function upload(settings) {
    const config = cloudConfig(settings);
    return withLock(client => uploadWithLock(client, config));
  }

  async function previewDownload({projectUrl, apiKey, source = 'backup'} = {}) {
    throw new Error('Cloud restore is disabled for direct clinic-table uploads. Use a verified PostgreSQL backup to restore.');
    if (source !== 'backup') throw new Error('Choose the clinic backup as the download source.');
    const config = cloudConfig({projectUrl, apiKey});
    const request = Symbol();
    previewRequest = request;
    preview = null;
    await ensureSchema();
    const {rows: [local]} = await pool.query(`
      SELECT EXISTS (SELECT 1 FROM clinic_records) OR EXISTS (SELECT 1 FROM clinic_cloud_versions) AS existing
    `);
    if (local.existing) {
      throw new Error('Restore requires an empty local clinic database.');
    }
    const records = [];
    const versions = [];
    const counts = {};
    let total = 0;
    let revision = null;
    let afterVersion = '0';
    while (true) {
      const page = await backupPage(fetchImpl, config, revision, afterVersion);
      const revisionNumber = verifyPage(page);
      revision = page.revision;
      for (const row of page.rows) {
        const {record_type, record_id, version, deleted, data} = row;
        const rowVersion = parseRevision(version);
        if (rowVersion > revisionNumber || rowVersion <= BigInt(afterVersion) ||
            !/^[a-z_]{1,40}$/.test(record_type) || typeof record_id !== 'string' ||
            typeof deleted !== 'boolean') {
          throw new Error('Supabase returned an invalid backup record.');
        }
        afterVersion = version;
        versions.push({record_type, record_id, version});
        const recordData = deleted ? deletedRecordData(record_type, record_id) : data;
        if (!recordData || typeof recordData !== 'object' || Array.isArray(recordData)) {
          throw new Error('The backup contains a record with an invalid format.');
        }
        const action = deleted ? 'delete' : 'save';
        if (normalizeRecord(record_type, recordData, action).record_id !== record_id) {
          throw new Error('The backup contains a record whose identifier does not match its data.');
        }
        records.push({record_type, record_id, data: recordData, operation: deleted ? 'delete' : 'upsert'});
        if (!deleted) {
          counts[record_type] = (counts[record_type] || 0) + 1;
          total++;
        }
      }
      if (page.rows.length < pageLimit) break;
    }

    if (previewRequest !== request) throw new Error('A newer download preview has already started.');
    const canApply = versions.length > 0;
    const token = randomUUID();
    if (canApply) {
      preview = {token, total, projectUrl: config.projectUrl, records, versions, expires: Date.now() + previewLifetimeMs};
    }
    return {token: canApply ? token : null, counts, total, canApply, source};
  }

  async function applyDownload(token) {
    if (!preview || !token || preview.token !== token || preview.expires <= Date.now()) {
      throw new Error('Preview the download again before restoring it into an empty local database.');
    }
    const selected = preview;
    preview = null;
    return withLock(async client => {
      await client.query('BEGIN');
      try {
        const {rows: [state]} = await client.query('SELECT project_url FROM clinic_cloud_state WHERE singleton FOR UPDATE');
        if (state.project_url && state.project_url !== selected.projectUrl) {
          throw new Error('This local database is linked to a different Supabase backup project.');
        }
        const {rows: [local]} = await client.query('SELECT EXISTS (SELECT 1 FROM clinic_cloud_versions) AS existing');
        if (local.existing) throw new Error('Restore requires an empty local clinic database.');
        await importRecords(client, selected.records, {inTransaction: true});
        if (selected.versions.length) {
          await client.query(`
            INSERT INTO clinic_cloud_versions (record_type, record_id, version)
            SELECT record_type, record_id, version::bigint
            FROM jsonb_to_recordset($1::jsonb) AS versions(record_type text, record_id text, version text)
          `, [JSON.stringify(selected.versions)]);
        }
        await client.query(`
          UPDATE clinic_cloud_state SET last_download_at = now(), project_url = $1, last_error = NULL
          WHERE singleton
        `, [selected.projectUrl]);
        await client.query('COMMIT');
        return {ok: true, imported: selected.total, queued: 0};
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      }
    });
  }

  async function runScheduled(settings, {now = new Date(), timeZone = 'Asia/Manila'} = {}) {
    if (!settings?.scheduleEnabled || !/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.scheduleTime)) {
      return {skipped: 'disabled'};
    }
    const clock = clinicClock(now, timeZone);
    if (clock.time < settings.scheduleTime) return {skipped: 'before_close'};
    return withLock(async client => {
      const config = cloudConfig(settings);
      const updated = await client.query(`
        UPDATE clinic_cloud_state SET last_scheduled_date = $1::date
        WHERE singleton AND (last_scheduled_date IS NULL OR last_scheduled_date < $1::date)
        RETURNING last_scheduled_date
      `, [clock.date]);
      if (!updated.rowCount) return {skipped: 'already_run'};
      return uploadWithLock(client, config);
    }, {skipBusy: true});
  }

  function startSchedule({getSettings, timeZone = 'Asia/Manila'} = {}) {
    let stopped = false;
    let active;
    const tick = () => {
      if (stopped || active) return;
      active = Promise.resolve().then(getSettings).then(settings => {
        if (!stopped) return runScheduled(settings, {timeZone});
      }).catch(() => {
        // The clinic and manual backup remain available if scheduling cannot run.
      }).finally(() => {
        active = null;
      });
    };
    const timer = setInterval(tick, 60 * 1000);
    timer.unref?.();
    void tick();
    return async () => {
      stopped = true;
      clearInterval(timer);
      await active;
    };
  }

  return {status, upload, previewDownload, applyDownload, checkConnection, runScheduled, startSchedule};
}

module.exports = {createCloudSync};
