'use strict';

function unescapePgCopyField(val) {
  if (val == null || val === '\\N') return null;
  return String(val).replace(/\\([\\ntrbfv])/g, (_, ch) => {
    switch (ch) {
      case '\\': return '\\';
      case 'n': return '\n';
      case 't': return '\t';
      case 'r': return '\r';
      case 'b': return '\b';
      case 'f': return '\f';
      case 'v': return '\v';
      default: return ch;
    }
  });
}

function safeJsonParse(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toDateOnly(value) {
  const s = value == null ? '' : String(value).trim();
  const m = s.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

/**
 * Parse PostgreSQL COPY ... FROM stdin blocks into arrays of column-mapped objects.
 */
function parseCopyBlocks(sqlText) {
  const blocks = new Map();
  const lines = String(sqlText || '').split(/\r?\n/);
  let current = null;

  for (const line of lines) {
    if (current) {
      if (line === '\\.') {
        current = null;
        continue;
      }
      const parts = line.split('\t');
      const row = {};
      for (let i = 0; i < current.cols.length; i += 1) {
        row[current.cols[i]] = unescapePgCopyField(parts[i]);
      }
      current.rows.push(row);
      continue;
    }

    const match = line.match(/^COPY\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*\(([^)]+)\)\s+FROM\s+stdin;/i);
    if (match) {
      const table = match[1].toLowerCase();
      const cols = match[2].split(',').map(c => c.trim().replace(/^"|"$/g, '').toLowerCase());
      if (!blocks.has(table)) blocks.set(table, []);
      current = { table, cols, rows: blocks.get(table) };
    }
  }

  return blocks;
}

/**
 * Extract legacy 0.3.2-test / obgyne_backup_records JSON rows into Control Center relational buckets.
 * Returns null when sqlText does not contain legacy clinic_records / clinic_outbox / obgyne_backup_records data.
 */
function extractLegacyClinicDataFromSql(sqlText) {
  const blocks = parseCopyBlocks(sqlText);
  const clinicRecords = blocks.get('clinic_records') || [];
  const clinicOutbox = blocks.get('clinic_outbox') || [];
  const backupRecords = blocks.get('obgyne_backup_records') || [];
  const clinicAccounts = blocks.get('clinic_accounts') || [];

  const hasLegacyTables =
    blocks.has('clinic_records') ||
    blocks.has('obgyne_backup_records') ||
    clinicOutbox.length > 0;

  if (!hasLegacyTables) return null;

  const mergedEntries = new Map(); // key: `${record_type}:${record_id}` -> { recordType, recordId, patientId, data }

  for (const row of clinicRecords) {
    if (row.deleted_at) continue;
    const data = safeJsonParse(row.data);
    if (!row.record_type || !row.record_id || !data) continue;
    mergedEntries.set(`${row.record_type}:${row.record_id}`, {
      recordType: row.record_type,
      recordId: row.record_id,
      patientId: row.patient_id || data.patientId || null,
      data
    });
  }

  for (const row of backupRecords) {
    const isDeleted = row.deleted === 't' || row.deleted === 'true' || row.deleted === true;
    if (isDeleted) continue;
    const data = safeJsonParse(row.data);
    if (!row.record_type || !row.record_id || !data) continue;
    const key = `${row.record_type}:${row.record_id}`;
    if (!mergedEntries.has(key)) {
      mergedEntries.set(key, {
        recordType: row.record_type,
        recordId: row.record_id,
        patientId: data.patientId || null,
        data
      });
    }
  }

  for (const row of clinicOutbox) {
    if (row.operation === 'delete') continue;
    const payload = safeJsonParse(row.payload);
    if (!row.record_type || !row.record_id || !payload) continue;
    const key = `${row.record_type}:${row.record_id}`;
    // Outbox upserts override/fill if uploaded_at is null or missing from clinic_records
    if (!mergedEntries.has(key) || !row.uploaded_at) {
      mergedEntries.set(key, {
        recordType: row.record_type,
        recordId: row.record_id,
        patientId: payload.patientId || null,
        data: payload
      });
    }
  }

  const patients = new Map();
  const visits = new Map();
  const clinical_documents = new Map();
  const appointments = new Map();
  const inventory_records = new Map();
  const clinic_users = new Map();

  for (const item of mergedEntries.values()) {
    const { recordType, recordId, data } = item;
    if (recordType === 'patient') {
      patients.set(recordId, { ...data, id: recordId });
    } else if (recordType === 'chart') {
      const chart = { ...data, id: recordId };
      chart.patientId = chart.patientId || item.patientId || null;
      clinical_documents.set(recordId, chart);

      const inner = chart.data && typeof chart.data === 'object' ? chart.data : {};
      const visitId = chart.visitId || inner.visitId || (
        chart.type === 'initialVisit' || chart.type === 'followup' ? recordId : null
      );
      if (visitId && chart.patientId && !visits.has(visitId)) {
        const rawType = chart.visitType || inner.visitType || '';
        const visitType = rawType === 'initial' || chart.type === 'initialVisit'
          ? 'initial'
          : rawType === 'followup' || chart.type === 'followup'
            ? 'followup'
            : 'visit';
        visits.set(visitId, {
          id: visitId,
          patient_id: chart.patientId,
          visit_type: visitType,
          visit_date: toDateOnly(chart.visitDate || inner.visitDate || inner.checkupDate || chart.documentDate || chart.createdAt) || new Date().toISOString().slice(0, 10),
          patient_snapshot: inner.patientSnapshot || inner || {},
          follow_up_id: chart.followUpId || inner.followUpId || null,
          created_at: chart.createdAt || new Date().toISOString(),
          updated_at: chart.updatedAt || new Date().toISOString()
        });
      }
    } else if (recordType === 'appointment') {
      appointments.set(recordId, {
        ...data,
        id: recordId,
        patientId: data.patientId || item.patientId || null
      });
    } else if (recordType === 'inventory_record') {
      const collection = data.collection || recordId.split(':')[0];
      const record = data.record || data;
      if (collection && record && typeof record === 'object') {
        inventory_records.set(recordId, { collection, record });
      }
    }
  }

  for (const acct of clinicAccounts) {
    if (!acct.id || !acct.username) continue;
    clinic_users.set(acct.id, {
      id: acct.id,
      username: acct.username,
      fullName: acct.name || acct.username,
      role: acct.role === 'administrator' ? 'administrator' : 'staff',
      status: 'Active',
      permissions: acct.role === 'administrator' ? ['*'] : ['patients', 'charts', 'appointments', 'print']
    });
  }

  const parsedMap = {};
  const toPreviewBucket = (map, nameGetter) => {
    const ids = new Set();
    const sampleNames = new Map();
    for (const [id, val] of map.entries()) {
      ids.add(String(id));
      const label = nameGetter ? nameGetter(val) : '';
      if (label && sampleNames.size < 250) sampleNames.set(String(id), label);
    }
    return { count: map.size, ids, sampleNames };
  };

  parsedMap.patients = toPreviewBucket(patients, p => p.name);
  parsedMap.visits = toPreviewBucket(visits);
  parsedMap.clinical_documents = toPreviewBucket(clinical_documents, c => c.title || c.patientName);
  parsedMap.appointments = toPreviewBucket(appointments, a => a.patientName);
  parsedMap.clinic_users = toPreviewBucket(clinic_users, u => u.username);

  const sourceTables = ['clinic_records', 'obgyne_backup_records', 'clinic_outbox', 'clinic_accounts']
    .filter(t => blocks.has(t));

  return {
    sourceTables,
    patients,
    visits,
    clinical_documents,
    appointments,
    inventory_records,
    clinic_users,
    parsedMap
  };
}

module.exports = {
  unescapePgCopyField,
  parseCopyBlocks,
  extractLegacyClinicDataFromSql
};
