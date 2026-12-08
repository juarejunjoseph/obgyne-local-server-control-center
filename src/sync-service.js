const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Strict parent-before-child foreign key order
const SYNC_TABLES = ['patients', 'visits', 'appointments', 'clinical_documents'];
// Foreign-key safe order for full restore / cloud pull
const CLOUD_RESTORE_TABLES = ['clinic_users', 'patients', 'visits', 'appointments', 'clinical_documents', 'medications'];

// Columns present in Supabase schema (excluding local-only columns like last_synced_at, last_visit_date, patient_name, queue_number)
const SUPABASE_TABLE_COLUMNS = {
  patients: new Set([
    'id', 'record_date', 'name', 'age', 'sex', 'civil_status', 'contact', 'patient_status',
    'referred_by', 'address', 'weight', 'bp', 'bmi', 'occupation', 'chief_complaint', 'hpi',
    'pmh', 'obgyn', 'ob_score', 'family_history', 'personal_social', 'obgyn_history',
    'family_social', 'physical_exam', 'diagnosis', 'plan', 'created_at', 'updated_at',
    'deleted_at', 'row_version'
  ]),
  visits: new Set([
    'id', 'patient_id', 'visit_type', 'visit_date', 'patient_snapshot', 'follow_up_id',
    'status', 'created_by', 'created_at', 'updated_at', 'deleted_at', 'row_version'
  ]),
  appointments: new Set([
    'id', 'patient_id', 'appointment_date', 'appointment_time', 'status', 'reason', 'notes',
    'created_by', 'created_at', 'updated_at', 'deleted_at', 'row_version',
    'requester_name', 'requester_age', 'requester_sex', 'requester_civil_status',
    'requester_phone', 'requester_email', 'requester_address', 'requester_referred_by',
    'clinic_location', 'service', 'booking_source', 'reviewed_by', 'reviewed_at'
  ]),
  clinical_documents: new Set([
    'id', 'patient_id', 'visit_id', 'follow_up_id', 'document_type', 'title',
    'document_date', 'data', 'reviewed_by', 'reviewed_at', 'created_by',
    'created_at', 'updated_at', 'deleted_at', 'row_version'
  ])
};

const DATE_ONLY_COLUMNS = new Set(['record_date', 'visit_date', 'document_date', 'appointment_date']);
const JSON_ARRAY_DEFAULTS = new Set(['pmh']);
const JSON_OBJECT_DEFAULTS = new Set(['obgyn', 'ob_score', 'family_history', 'personal_social', 'patient_snapshot', 'data']);

function formatDateColumnForSupabase(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(val);
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Manila',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(parsed);
    }
    return s.slice(0, 10);
  }
  return s.slice(0, 10);
}

function sanitizeRowForSupabase(table, row, nowFallback = new Date().toISOString()) {
  const allowed = SUPABASE_TABLE_COLUMNS[table];
  const out = {};
  for (const [k, rawVal] of Object.entries(row || {})) {
    if (allowed && !allowed.has(k)) continue;
    if (rawVal === undefined) continue;
    if (DATE_ONLY_COLUMNS.has(k)) {
      out[k] = formatDateColumnForSupabase(rawVal);
    } else if (rawVal instanceof Date) {
      out[k] = Number.isNaN(rawVal.getTime()) ? null : rawVal.toISOString();
    } else {
      out[k] = rawVal;
    }
  }
  if (!out.created_at) out.created_at = nowFallback;
  if (!out.updated_at) out.updated_at = nowFallback;
  if (table === 'patients') {
    for (const col of JSON_ARRAY_DEFAULTS) {
      if (out[col] === null || out[col] === undefined) out[col] = [];
    }
    for (const col of ['obgyn', 'ob_score', 'family_history', 'personal_social']) {
      if (out[col] === null || out[col] === undefined) out[col] = {};
    }
  } else if (table === 'visits') {
    if (out.patient_snapshot === null || out.patient_snapshot === undefined) out.patient_snapshot = {};
  } else if (table === 'clinical_documents') {
    if (out.data === null || out.data === undefined) out.data = {};
    if (out.title === null || out.title === undefined) out.title = '';
  }
  return out;
}

class SyncService {
  constructor({ dataDirectory, getPgPool, getMockState, createBackupFn, onDbChange, onLog } = {}) {
    this.dataDirectory = dataDirectory || process.cwd();
    this.getPgPool = getPgPool || (() => null);
    this.getMockState = getMockState || (() => ({ mockMode: false, mockData: {} }));
    this.createBackupFn = createBackupFn || (async () => null);
    this.onDbChange = onDbChange || (() => {});
    this.onLog = onLog || (() => {});
    this.scheduleTimer = null;
    this.lastScheduledRunDate = null;
  }

  configPath() {
    return path.join(this.dataDirectory, 'sync-config.json');
  }

  readConfig() {
    const p = this.configPath();
    if (!fs.existsSync(p)) {
      return {
        configured: false,
        enabled: false,
        endpoint: '',
        token: '',
        scheduleEnabled: false,
        scheduleTime: '18:00',
        lastSync: null
      };
    }
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return { configured: false, enabled: false, endpoint: '', token: '', scheduleEnabled: false, scheduleTime: '18:00', lastSync: null };
    }
  }

  writeConfig(config) {
    fs.mkdirSync(this.dataDirectory, { recursive: true });
    fs.writeFileSync(this.configPath(), JSON.stringify(config, null, 2));
  }

  isMock() {
    const s = this.getMockState();
    return Boolean(s && s.mockMode);
  }

  getMockData() {
    const s = this.getMockState();
    return (s && s.mockData) || {};
  }

  async configure({ endpoint, token, scheduleEnabled = false, scheduleTime = '18:00' } = {}) {
    const prev = this.readConfig();
    const next = {
      ...prev,
      configured: Boolean(endpoint),
      enabled: Boolean(endpoint),
      endpoint: String(endpoint || '').replace(/\/+$/, ''),
      token: token ? String(token) : (prev.token || ''),
      scheduleEnabled: Boolean(scheduleEnabled),
      scheduleTime: scheduleTime || '18:00',
      updatedAt: new Date().toISOString()
    };
    this.writeConfig(next);
    this.startScheduler();
    this.onLog('Sync', `Supabase incremental sync configured (${next.scheduleEnabled ? `daily at ${next.scheduleTime}` : 'manual'})`);
    return { ok: true, ...this.sanitizeConfig(next) };
  }

  sanitizeConfig(cfg) {
    return {
      configured: Boolean(cfg.configured || cfg.endpoint),
      enabled: Boolean(cfg.enabled),
      endpoint: cfg.endpoint || '',
      hasToken: Boolean(cfg.token),
      scheduleEnabled: Boolean(cfg.scheduleEnabled),
      scheduleTime: cfg.scheduleTime || '18:00',
      lastSync: cfg.lastSync || null
    };
  }

  async getPendingSummary() {
    const byTable = {};
    let totalPending = 0;
    let totalConflicts = 0;

    if (this.isMock()) {
      const data = this.getMockData();
      for (const table of SYNC_TABLES) {
      const rows = data[table] || [];
      const pending = rows.filter(r =>
        (!r.deleted_at || (r.last_synced_at && r.updated_at && Date.parse(r.updated_at) > Date.parse(r.last_synced_at))) &&
        (!r.last_synced_at || (r.updated_at && Date.parse(r.updated_at) > Date.parse(r.last_synced_at)))
      ).length;
      byTable[table] = pending;
        totalPending += pending;
      }
      totalConflicts = (data.sync_conflicts || []).filter(c => !c.resolved).length;
      return { totalPending, totalConflicts, byTable };
    }

    const pool = this.getPgPool();
    if (!pool) return { totalPending: 0, totalConflicts: 0, byTable };

    for (const table of SYNC_TABLES) {
      try {
      const res = await pool.query(`
          SELECT count(*)::int AS count
          FROM public."${table}"
          WHERE (
            (deleted_at IS NULL AND (last_synced_at IS NULL OR updated_at > last_synced_at))
            OR (deleted_at IS NOT NULL AND last_synced_at IS NOT NULL AND updated_at > last_synced_at)
          )
        `);
        const count = res.rows[0]?.count || 0;
        byTable[table] = count;
        totalPending += count;
      } catch {
        byTable[table] = 0;
      }
    }

    try {
      const cRes = await pool.query(`SELECT count(*)::int AS count FROM public.sync_conflicts WHERE resolved = false`);
      totalConflicts = cRes.rows[0]?.count || 0;
    } catch {
      totalConflicts = 0;
    }

    return { totalPending, totalConflicts, byTable };
  }

  async getStatus() {
    const cfg = this.readConfig();
    const summary = await this.getPendingSummary();
    return {
      ...this.sanitizeConfig(cfg),
      status: cfg.enabled ? 'Ready (Local-first)' : 'Offline-only',
      pending: summary.totalPending,
      conflicts: summary.totalConflicts,
      pendingByTable: summary.byTable
    };
  }

  async fetchModifiedLocalRows(table, excludeIds = new Set()) {
    if (this.isMock()) {
      const rows = this.getMockData()[table] || [];
      return rows
        .filter(r =>
          !excludeIds.has(String(r.id)) &&
          (
            (!r.deleted_at && (!r.last_synced_at || (r.updated_at && Date.parse(r.updated_at) > Date.parse(r.last_synced_at)))) ||
            (r.deleted_at && r.last_synced_at && r.updated_at && Date.parse(r.updated_at) > Date.parse(r.last_synced_at))
          )
        )
        .slice(0, 200);
    }
    const pool = this.getPgPool();
    if (!pool) return [];
    const excluded = [...excludeIds].map(String);
    const res = await pool.query(`
      SELECT *
      FROM public."${table}"
      WHERE (
        (deleted_at IS NULL AND (last_synced_at IS NULL OR updated_at > last_synced_at))
        OR (deleted_at IS NOT NULL AND last_synced_at IS NOT NULL AND updated_at > last_synced_at)
      )
        AND NOT (id::text = ANY($1::text[]))
      ORDER BY updated_at ASC NULLS FIRST, id ASC
      LIMIT 200
    `, [excluded]);
    return res.rows;
  }

  async markRowsSynced(table, ids, syncedAt) {
    if (!ids.length) return;
    if (this.isMock()) {
      const idSet = new Set(ids.map(String));
      for (const row of this.getMockData()[table] || []) {
        if (idSet.has(String(row.id))) {
          row.last_synced_at = syncedAt;
          if ('synced' in row) row.synced = true;
          if ('synced_at' in row) row.synced_at = syncedAt;
        }
      }
      return;
    }
    const pool = this.getPgPool();
    if (!pool) return;
    await pool.query(
      `UPDATE public."${table}" SET last_synced_at = $1 WHERE id = ANY($2::text[])`,
      [syncedAt, ids.map(String)]
    ).catch(async () => {
      // Fallback if id column is uuid
      await pool.query(
        `UPDATE public."${table}" SET last_synced_at = $1 WHERE id::text = ANY($2::text[])`,
        [syncedAt, ids.map(String)]
      );
    });
  }

  async uploadBatchToSupabase(cfg, table, rows) {
    if (!cfg.endpoint || !rows.length) return { uploaded: rows.length, skippedHttp: true };
    const url = `${cfg.endpoint}/rest/v1/${table}`;
    const headers = {
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates'
    };
    if (cfg.token) {
      headers.apikey = cfg.token;
      headers.Authorization = `Bearer ${cfg.token}`;
    }

    let payloadRows = rows.map(r => sanitizeRowForSupabase(table, r));
    const stripped = [];

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payloadRows)
      });
      if (res.ok) {
        return { uploaded: payloadRows.length, skippedHttp: false, strippedColumns: stripped };
      }

      const txt = await res.text().catch(() => res.statusText);
      // If Supabase lacks an optional column (e.g. unmigrated 003 column), strip it and retry safely
      const missingColMatch = res.status === 400 && txt.includes('PGRST204')
        ? txt.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column/)
        : null;
      if (missingColMatch) {
        const missingCol = missingColMatch[1];
        stripped.push(missingCol);
        payloadRows = payloadRows.map(r => {
          const copy = { ...r };
          delete copy[missingCol];
          return copy;
        });
        continue;
      }

      throw new Error(`Supabase upload failed for ${table} (${res.status}): ${txt}`);
    }

    throw new Error(`Supabase upload failed for ${table}: exceeded schema retry attempts (${stripped.join(', ')})`);
  }

  async syncIncremental({ dryRun = false } = {}) {
    const cfg = this.readConfig();
    if (!cfg.configured && !dryRun) {
      throw new Error('Supabase sync is not configured');
    }

    const now = new Date().toISOString();
    let synced = 0;
    const perTable = {};

    for (const table of SYNC_TABLES) {
      perTable[table] = 0;
      const seenIds = new Set();
      let batches = 0;

      while (batches < 500) {
        batches += 1;
        let rows = [];
        try {
          rows = await this.fetchModifiedLocalRows(table, seenIds);
        } catch {
          rows = [];
        }
        if (!rows.length) break;

        rows.forEach(r => seenIds.add(String(r.id)));
        const shouldUpload = !dryRun && cfg.endpoint && !cfg.endpoint.includes('.example.com');
        if (shouldUpload) {
          await this.uploadBatchToSupabase(cfg, table, rows);
        }
        if (!dryRun) {
          await this.markRowsSynced(table, rows.map(r => r.id), now);
        }
        perTable[table] += rows.length;
        synced += rows.length;

        if (rows.length < 200) break;
      }
    }

    if (!dryRun) {
      cfg.lastSync = now;
      this.writeConfig(cfg);
    }
    this.onLog('Sync', `Incremental sync uploaded ${synced} modified record(s)`);
    return { ok: true, synced, perTable, lastSync: now };
  }

  async fetchWebsiteSettingsFromSupabase(cfg) {
    const res = await fetch(`${cfg.endpoint}/rest/v1/clinic_settings?key=eq.website_booking_settings&select=value`, {
      method: 'GET',
      headers: {
        'apikey': cfg.token,
        'Authorization': `Bearer ${cfg.token}`,
        'Accept': 'application/json'
      }
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0]?.value ? rows[0].value : null;
  }

  async publishWebsiteSettingsToSupabase(settingsValue) {
    const cfg = this.readConfig();
    if (!cfg.configured || !cfg.endpoint || cfg.endpoint.includes('.example.com')) {
      return { ok: true, localOnly: true };
    }

    const url = `${cfg.endpoint}/rest/v1/clinic_settings`;
    const headers = {
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates',
      'apikey': cfg.token,
      'Authorization': `Bearer ${cfg.token}`
    };

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify([{
        key: 'website_booking_settings',
        value: settingsValue,
        updated_at: new Date().toISOString()
      }])
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`Failed to publish website settings (${res.status}): ${txt}`);
    }

    this.onLog('Website', `Published clinic status (${settingsValue.doctorOnline ? 'Doctor In' : 'Doctor Out'}) & announcement to Supabase`);
    return { ok: true, localOnly: false };
  }

  async pullWebsiteBookings() {
    const cfg = this.readConfig();
    if (!cfg.configured || !cfg.endpoint || cfg.endpoint.includes('.example.com')) {
      return { ok: false, skipped: true, reason: 'Supabase not configured' };
    }

    const headers = {
      'apikey': cfg.token,
      'Authorization': `Bearer ${cfg.token}`,
      'Accept': 'application/json'
    };

    let apptsRes = await fetch(
      `${cfg.endpoint}/rest/v1/appointments?deleted_at=is.null&or=(booking_source.eq.website,created_by.eq.website)&select=*&order=appointment_date.desc,appointment_time.asc`,
      { method: 'GET', headers }
    );
    if (apptsRes.status === 400) {
      apptsRes = await fetch(
        `${cfg.endpoint}/rest/v1/appointments?deleted_at=is.null&created_by=eq.website&select=*&order=appointment_date.desc,appointment_time.asc`,
        { method: 'GET', headers }
      );
    }
    if (!apptsRes.ok) {
      const txt = await apptsRes.text().catch(() => apptsRes.statusText);
      throw new Error(`Website bookings fetch failed (${apptsRes.status}): ${txt}`);
    }
    const bookings = await apptsRes.json();
    const patientIds = [...new Set((bookings || []).map(b => b.patient_id).filter(Boolean))];
    let patients = [];
    if (patientIds.length) {
      const idList = patientIds.map(id => `"${String(id).replace(/"/g, '')}"`).join(',');
      const pRes = await fetch(
        `${cfg.endpoint}/rest/v1/patients?id=in.(${encodeURIComponent(idList)})&select=*`,
        { method: 'GET', headers }
      );
      if (pRes.ok) {
        patients = await pRes.json();
      }
    }

    const now = new Date().toISOString();
    let newBookings = 0;

    if (this.isMock()) {
      const pList = this.getMockData().patients || (this.getMockData().patients = []);
      for (const p of patients) {
        if (!pList.some(x => x.id === p.id)) {
          pList.unshift({ ...p, last_synced_at: now });
        }
      }
      const aList = this.getMockData().appointments || (this.getMockData().appointments = []);
      for (const b of bookings) {
        const idx = aList.findIndex(x => x.id === b.id);
        if (idx < 0) {
          aList.unshift({ ...b, last_synced_at: now });
          newBookings += 1;
        } else {
          aList[idx] = { ...aList[idx], ...b, last_synced_at: now };
        }
      }
    } else if (this.getPgPool()) {
      const pool = this.getPgPool();
      for (const p of patients) {
        await this.upsertPgRow(pool, 'patients', { ...p, last_synced_at: now });
      }
      for (const b of bookings) {
        const existing = await pool.query(`SELECT id FROM public.appointments WHERE id = $1 LIMIT 1`, [b.id]);
        if (!existing.rows.length) newBookings += 1;
        await this.upsertPgRow(pool, 'appointments', { ...b, last_synced_at: now });
      }
    }

    if (newBookings > 0) {
      this.onLog('Website Booking', `Synced ${newBookings} new online booking(s) from Supabase into local database`);
      this.onDbChange({ table: 'appointments', action: 'website_sync', count: newBookings, timestamp: now });
    }

    return { ok: true, count: bookings.length, newBookings, bookings };
  }

  async fetchTableFromSupabase(cfg, table) {
    const pageSize = 1000;
    let offset = 0;
    const allRows = [];

    while (true) {
      const url = `${cfg.endpoint}/rest/v1/${table}?select=*`;
      const headers = {
        'Accept': 'application/json',
        'Range-Unit': 'items',
        'Range': `${offset}-${offset + pageSize - 1}`
      };
      if (cfg.token) {
        headers.apikey = cfg.token;
        headers.Authorization = `Bearer ${cfg.token}`;
      }

      const res = await fetch(url, { method: 'GET', headers });
      if (res.status === 404) {
        // Optional table not present in remote schema
        return [];
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(`Supabase download failed for ${table} (${res.status}): ${txt}`);
      }

      const batch = await res.json();
      if (!Array.isArray(batch) || batch.length === 0) break;
      allRows.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }

    return allRows;
  }

  async pullFromSupabase({ mode = 'auto', confirmOverwrite = false } = {}) {
    const cfg = this.readConfig();
    if (!cfg.configured || !cfg.endpoint) {
      throw new Error('Please configure your Supabase Project URL and API Key first.');
    }

    const cloudSnapshot = {};
    for (const table of CLOUD_RESTORE_TABLES) {
      cloudSnapshot[table] = await this.fetchTableFromSupabase(cfg, table);
    }

    // Save a local JSON seed snapshot before writing to local PostgreSQL
    try {
      const backupDir = path.join(this.dataDirectory, 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const snapshotPath = path.join(backupDir, `supabase-seed-${stamp}.json`);
      fs.writeFileSync(snapshotPath, JSON.stringify({
        exportedAt: new Date().toISOString(),
        source: cfg.endpoint,
        ...cloudSnapshot
      }, null, 2));
      this.onLog('Backup', `Saved Supabase JSON snapshot: ${path.basename(snapshotPath)}`);
    } catch {}

    const res = await this.restoreOrMerge({ mode, cloudSnapshot, confirmOverwrite });
    if (res.ok) {
      cfg.lastSync = new Date().toISOString();
      this.writeConfig(cfg);
    }
    return res;
  }

  async previewCloudMerge() {
    const cfg = this.readConfig();
    if (!cfg.configured || !cfg.endpoint) {
      throw new Error('Please configure your Supabase Project URL and API Key first.');
    }

    const tablesSummary = [];
    const sampleNewPatients = [];
    let totalToInsert = 0;
    let totalToUpdate = 0;
    let totalConflicts = 0;

    for (const table of CLOUD_RESTORE_TABLES) {
      const cloudRows = await this.fetchTableFromSupabase(cfg, table);
      let localCount = 0;
      let toInsert = 0;
      let toUpdate = 0;
      let conflicts = 0;

      if (this.isMock()) {
        localCount = (this.getMockData()[table] || []).length;
      } else if (this.getPgPool()) {
        try {
          const cRes = await this.getPgPool().query(`SELECT count(*)::int AS count FROM public."${table}"`);
          localCount = cRes.rows[0]?.count || 0;
        } catch {}
      }

      for (const cloudRow of cloudRows) {
        const localRow = await this.findLocalRow(table, cloudRow.id);
        if (!localRow) {
          toInsert += 1;
          if (table === 'patients' && sampleNewPatients.length < 5 && cloudRow.name) {
            sampleNewPatients.push(cloudRow.name);
          }
          continue;
        }
        const localModified = !localRow.last_synced_at || (localRow.updated_at && Date.parse(localRow.updated_at) > Date.parse(localRow.last_synced_at));
        const cloudUpdatedAt = cloudRow.updated_at ? Date.parse(cloudRow.updated_at) : 0;
        const lastSyncedAt = localRow.last_synced_at ? Date.parse(localRow.last_synced_at) : 0;
        const cloudNewer = cloudUpdatedAt > lastSyncedAt;

        if (localModified && cloudNewer && JSON.stringify(localRow) !== JSON.stringify(cloudRow)) {
          conflicts += 1;
        } else if (!localModified && cloudNewer) {
          toUpdate += 1;
        }
      }

      totalToInsert += toInsert;
      totalToUpdate += toUpdate;
      totalConflicts += conflicts;
      tablesSummary.push({
        table,
        localCount,
        incomingCount: cloudRows.length,
        newCount: toInsert,
        updateCount: toUpdate,
        conflictCount: conflicts,
        existingCount: Math.max(0, cloudRows.length - toInsert)
      });
    }

    return {
      ok: true,
      sourceLabel: cfg.endpoint,
      tables: tablesSummary,
      totalToInsert,
      totalToUpdate,
      totalConflicts,
      sampleNewPatients
    };
  }

  async countLocalRecords() {
    if (this.isMock()) {
      const data = this.getMockData();
      let total = 0;
      for (const t of SYNC_TABLES) total += (data[t] || []).length;
      return total;
    }
    const pool = this.getPgPool();
    if (!pool) return 0;
    let total = 0;
    for (const t of SYNC_TABLES) {
      try {
        const res = await pool.query(`SELECT count(*)::int AS count FROM public."${t}"`);
        total += res.rows[0]?.count || 0;
      } catch {}
    }
    return total;
  }

  /**
   * Fixes the "Restore requires an empty local clinic database" error by supporting:
   * 1. Automatic full restore if local DB is empty
   * 2. Explicit operator-confirmed full overwrite (after automatic local backup)
   * 3. Merge mode ("Use local records and merge cloud changes") that flags conflicts instead of wiping local data
   */
  async restoreOrMerge({ mode = 'auto', cloudSnapshot = {}, confirmOverwrite = false } = {}) {
    const localCount = await this.countLocalRecords();
    const effectiveMode = mode === 'auto' ? (localCount === 0 ? 'full' : 'merge') : mode;

    if (effectiveMode === 'full' && localCount > 0 && !confirmOverwrite) {
      return {
        ok: false,
        requiresDecision: true,
        localCount,
        message: 'Local clinic database already contains records. Choose "Use local records and merge cloud changes" or confirm a full overwrite after backup.'
      };
    }

    let backupPath = null;
    if (localCount > 0) {
      backupPath = await this.createBackupFn();
    }

    const now = new Date().toISOString();
    let inserted = 0;
    let updated = 0;
    let conflicts = 0;

    if (effectiveMode === 'full') {
      if (this.isMock()) {
        const data = this.getMockData();
        for (const table of CLOUD_RESTORE_TABLES) {
          if (!Array.isArray(cloudSnapshot[table])) continue;
          const rows = cloudSnapshot[table];
          data[table] = rows.map(r => ({ ...r, last_synced_at: now }));
          inserted += rows.length;
        }
      } else {
        const pool = this.getPgPool();
        if (!pool) throw new Error('Database not connected');
        for (const table of [...CLOUD_RESTORE_TABLES].reverse()) {
          if (!Array.isArray(cloudSnapshot[table])) continue;
          await pool.query(`TRUNCATE TABLE public."${table}" CASCADE`).catch(() => {});
        }
        for (const table of CLOUD_RESTORE_TABLES) {
          const rows = Array.isArray(cloudSnapshot[table]) ? cloudSnapshot[table] : [];
          for (const row of rows) {
            await this.upsertPgRow(pool, table, { ...row, last_synced_at: now });
            inserted += 1;
          }
        }
      }
      this.onLog('Restore', `Full restore from Supabase completed (${inserted} record(s), backup: ${backupPath || 'none'})`);
      this.onDbChange({ table: 'all', action: 'restore', timestamp: now });
      return { ok: true, mode: 'full', inserted, updated, conflicts, backupPath };
    }

    // Merge mode: pull new/updated cloud records without wiping local data; flag conflicting edits
    for (const table of CLOUD_RESTORE_TABLES) {
      const cloudRows = Array.isArray(cloudSnapshot[table]) ? cloudSnapshot[table] : [];
      for (const cloudRow of cloudRows) {
        const localRow = await this.findLocalRow(table, cloudRow.id);
        if (!localRow) {
          await this.insertOrUpdateLocalRow(table, { ...cloudRow, last_synced_at: now });
          inserted += 1;
          continue;
        }

        const localModified = !localRow.last_synced_at || (localRow.updated_at && Date.parse(localRow.updated_at) > Date.parse(localRow.last_synced_at));
        const cloudUpdatedAt = cloudRow.updated_at ? Date.parse(cloudRow.updated_at) : 0;
        const lastSyncedAt = localRow.last_synced_at ? Date.parse(localRow.last_synced_at) : 0;
        const cloudNewerThanSync = cloudUpdatedAt > lastSyncedAt;

        if (localModified && cloudNewerThanSync && JSON.stringify(localRow) !== JSON.stringify(cloudRow)) {
          await this.recordConflict({
            table,
            recordId: cloudRow.id,
            localRecord: localRow,
            cloudRecord: cloudRow
          });
          conflicts += 1;
        } else if (!localModified && cloudNewerThanSync) {
          await this.insertOrUpdateLocalRow(table, { ...cloudRow, last_synced_at: now });
          updated += 1;
        }
      }
    }

    this.onLog('Merge', `Cloud merge completed: ${inserted} inserted, ${updated} updated, ${conflicts} conflict(s) flagged`);
    this.onDbChange({ table: 'all', action: 'merge', timestamp: now });
    return { ok: true, mode: 'merge', inserted, updated, conflicts, backupPath };
  }

  async findLocalRow(table, id) {
    if (this.isMock()) {
      return (this.getMockData()[table] || []).find(r => String(r.id) === String(id)) || null;
    }
    const pool = this.getPgPool();
    if (!pool) return null;
    const res = await pool.query(`SELECT * FROM public."${table}" WHERE id::text = $1 LIMIT 1`, [String(id)]);
    return res.rows[0] || null;
  }

  async insertOrUpdateLocalRow(table, row) {
    if (this.isMock()) {
      const list = this.getMockData()[table] || (this.getMockData()[table] = []);
      const idx = list.findIndex(r => String(r.id) === String(row.id));
      if (idx >= 0) list[idx] = { ...row };
      else list.push({ ...row });
      return;
    }
    const pool = this.getPgPool();
    if (!pool) return;
    await this.upsertPgRow(pool, table, row);
  }

  async upsertPgRow(pool, table, row) {
    // Filter keys to columns that actually exist in the local table so remote schema extensions don't break inserts
    const colRes = await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [table]
    );
    const colMap = new Map(colRes.rows.map(r => [r.column_name, r.data_type]));
    const keys = Object.keys(row).filter(k => colMap.has(k) && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k));
    if (!keys.length) return;
    const cols = keys.map(k => `"${k}"`).join(', ');
    const vals = keys.map((_, i) => `$${i + 1}`).join(', ');
    const updates = keys.filter(k => k !== 'id').map(k => `"${k}" = EXCLUDED."${k}"`).join(', ');
    const params = keys.map(k => {
      const dt = String(colMap.get(k) || '').toLowerCase();
      const val = row[k];
      if (val === '' && (dt.includes('int') || dt === 'numeric' || dt === 'decimal' || dt === 'real' || dt === 'double precision' || dt.includes('date') || dt.includes('time') || dt === 'uuid' || dt === 'jsonb' || dt === 'json')) {
        return null;
      }
      if ((dt === 'jsonb' || dt === 'json') && val !== null && val !== undefined) {
        if (typeof val === 'string') {
          try { JSON.parse(val); return val; } catch { return JSON.stringify(val); }
        }
        return JSON.stringify(val);
      }
      return val;
    });
    const conflictClause = updates ? `ON CONFLICT ("id") DO UPDATE SET ${updates}` : `ON CONFLICT ("id") DO NOTHING`;
    await pool.query(`INSERT INTO public."${table}" (${cols}) VALUES (${vals}) ${conflictClause}`, params);
  }

  async recordConflict({ table, recordId, localRecord, cloudRecord }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    if (this.isMock()) {
      const list = this.getMockData().sync_conflicts || (this.getMockData().sync_conflicts = []);
      list.push({
        id,
        table_name: table,
        record_id: String(recordId),
        local_record: localRecord,
        cloud_record: cloudRecord,
        resolved: false,
        created_at: now
      });
      return id;
    }
    const pool = this.getPgPool();
    if (!pool) return null;
    await pool.query(
      `INSERT INTO public.sync_conflicts (id, table_name, record_id, local_record, cloud_record, resolved, created_at)
       VALUES ($1, $2, $3, $4, $5, false, NOW())`,
      [id, table, String(recordId), JSON.stringify(localRecord), JSON.stringify(cloudRecord)]
    );
    return id;
  }

  async listConflicts() {
    if (this.isMock()) {
      return (this.getMockData().sync_conflicts || []).filter(c => !c.resolved);
    }
    const pool = this.getPgPool();
    if (!pool) return [];
    try {
      const res = await pool.query(`SELECT * FROM public.sync_conflicts WHERE resolved = false ORDER BY created_at DESC`);
      return res.rows;
    } catch {
      return [];
    }
  }

  async resolveConflict({ conflictId, resolution = 'keep_local' } = {}) {
    const now = new Date().toISOString();
    if (this.isMock()) {
      const list = this.getMockData().sync_conflicts || [];
      const conflict = list.find(c => c.id === conflictId);
      if (!conflict) throw new Error('Conflict not found');
      if (resolution === 'accept_cloud' && conflict.cloud_record) {
        await this.insertOrUpdateLocalRow(conflict.table_name, { ...conflict.cloud_record, last_synced_at: now });
      }
      conflict.resolved = true;
      conflict.resolution = resolution;
      conflict.resolved_at = now;
      return { ok: true, conflictId, resolution };
    }

    const pool = this.getPgPool();
    if (!pool) throw new Error('Database not connected');
    const res = await pool.query(`SELECT * FROM public.sync_conflicts WHERE id = $1`, [conflictId]);
    const conflict = res.rows[0];
    if (!conflict) throw new Error('Conflict not found');

    if (resolution === 'accept_cloud' && conflict.cloud_record) {
      await this.upsertPgRow(pool, conflict.table_name, { ...conflict.cloud_record, last_synced_at: now });
    }
    await pool.query(
      `UPDATE public.sync_conflicts SET resolved = true, resolution = $1, resolved_at = NOW() WHERE id = $2`,
      [resolution, conflictId]
    );
    return { ok: true, conflictId, resolution };
  }

  startScheduler() {
    this.stopScheduler();
    const cfg = this.readConfig();
    if (!cfg.scheduleEnabled || !cfg.scheduleTime) return;

    this.scheduleTimer = setInterval(async () => {
      const current = this.readConfig();
      if (!current.scheduleEnabled || !current.enabled) return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const today = now.toISOString().slice(0, 10);
      if (hhmm === current.scheduleTime && this.lastScheduledRunDate !== today) {
        this.lastScheduledRunDate = today;
        try {
          await this.syncIncremental();
        } catch (err) {
          this.onLog('Sync', `Scheduled sync error: ${err.message}`);
        }
      }
    }, 30000);
    if (this.scheduleTimer.unref) this.scheduleTimer.unref();
  }

  stopScheduler() {
    if (this.scheduleTimer) {
      clearInterval(this.scheduleTimer);
      this.scheduleTimer = null;
    }
  }
}

module.exports = { SyncService, SYNC_TABLES };
