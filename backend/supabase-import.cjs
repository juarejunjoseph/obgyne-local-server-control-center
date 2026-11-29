'use strict';

// Data-only Supabase exports are parsed, never evaluated or sent to PostgreSQL.
const { createHash } = require('node:crypto');
const path = require('node:path');
const { normalizeRecord } = require('./database.cjs');

const TABLES = Object.freeze(['patients', 'visits', 'clinical_documents', 'appointments', 'clinic_settings']);
const allowedTables = new Set(TABLES);
const jsonColumns = {
  patients: { pmh: 'array', obgyn: 'object', ob_score: 'object', family_history: 'object', personal_social: 'object' },
  visits: { patient_snapshot: 'object' },
  clinical_documents: { data: 'object' },
  appointments: {}, clinic_settings: { value: 'any' }
};
const requiredColumns = {
  patients: ['id', 'name'], visits: ['id', 'patient_id', 'visit_type', 'patient_snapshot'],
  clinical_documents: ['id', 'patient_id', 'document_type', 'data'],
  appointments: ['id', 'patient_id', 'appointment_date'], clinic_settings: ['key', 'value']
};

function fail(message) { throw Object.assign(new Error(message), { code: 'INVALID_SUPABASE_IMPORT' }); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function validId(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 180 || /[\u0000-\u001f\u007f]/u.test(value)) fail(label + ' is missing or invalid.');
  return value;
}
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (object(value)) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

function lexer(sql) {
  let pos = 0;
  const bad = () => fail('Unsupported or malformed SQL at character ' + (pos + 1) + '. Only data-only INSERT exports are accepted.');
  function next() {
    while (pos < sql.length) {
      if (/\s|\uFEFF/u.test(sql[pos])) { pos++; continue; }
      if (sql.startsWith('--', pos)) { const end = sql.indexOf('\n', pos + 2); pos = end < 0 ? sql.length : end + 1; continue; }
      if (sql.startsWith('/*', pos)) {
        pos += 2; let depth = 1;
        while (pos < sql.length && depth) {
          if (sql.startsWith('/*', pos)) { depth++; pos += 2; }
          else if (sql.startsWith('*/', pos)) { depth--; pos += 2; }
          else pos++;
        }
        if (depth) bad();
        continue;
      }
      break;
    }
    if (pos === sql.length) return { type: 'eof', value: '' };
    const ch = sql[pos];
    if (ch === "'" || ch === '"') {
      pos++; let value = '';
      while (pos < sql.length) {
        if (sql[pos] === ch) {
          if (sql[pos + 1] === ch) { value += ch; pos += 2; continue; }
          pos++; return { type: ch === "'" ? 'string' : 'identifier', value };
        }
        if (sql[pos] === '\u0000') bad();
        value += sql[pos++];
      }
      bad();
    }
    if ('().,;'.includes(ch)) { pos++; return { type: ch, value: ch }; }
    const tail = sql.slice(pos);
    const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(tail);
    if (number) {
      pos += number[0].length;
      const numeric = Number(number[0]);
      if (!Number.isFinite(numeric)) bad();
      // Keep large numeric literals lossless, rather than rounding source values.
      return { type: 'number', value: Number.isInteger(numeric) && !Number.isSafeInteger(numeric) ? number[0] : numeric };
    }
    const word = /^[A-Za-z_][A-Za-z_0-9$]*/.exec(tail);
    if (word) { pos += word[0].length; return { type: 'word', value: word[0] }; }
    bad();
  }
  return { next };
}

function parseSupabaseSql(sql, expectedTable) {
  if (typeof sql !== 'string' || !sql.trim() || Buffer.byteLength(sql) > 128 * 1024 * 1024) fail('Provide a nonempty SQL export smaller than 128 MB.');
  const tokens = lexer(sql); let token = tokens.next();
  const rows = []; const tables = new Set(); let transaction = false; let statements = 0;
  const advance = () => { const old = token; token = tokens.next(); return old; };
  function expect(type, value) {
    if (token.type !== type || (value && token.value.toUpperCase() !== value)) fail('Unsupported or malformed SQL. Expected ' + (value || type) + '.');
    return advance().value;
  }
  function identifier() {
    if (!['identifier', 'word'].includes(token.type)) fail('The SQL export has an invalid identifier.');
    return advance().value;
  }
  function literal() {
    if (['string', 'number'].includes(token.type)) return advance().value;
    if (token.type === 'word') {
      const word = advance().value.toUpperCase();
      if (word === 'NULL') return null;
      if (word === 'TRUE') return true;
      if (word === 'FALSE') return false;
    }
    fail('SQL values must be literal strings, numbers, booleans or NULL.');
  }
  while (token.type !== 'eof') {
    const kind = expect('word').toUpperCase();
    if (kind === 'BEGIN') {
      if (transaction || statements) fail('The SQL transaction wrapper is invalid.');
      transaction = true; expect(';'); continue;
    }
    if (kind === 'COMMIT') {
      if (!transaction) fail('The SQL transaction wrapper is invalid.');
      transaction = false; expect(';');
      if (token.type !== 'eof') fail('Unexpected SQL after COMMIT.');
      continue;
    }
    if (kind !== 'INSERT') fail('Only INSERT statements and an optional BEGIN/COMMIT wrapper are accepted.');
    expect('word', 'INTO');
    let table = identifier();
    if (token.type === '.') { advance(); if (table !== 'public') fail('Only public-schema exports are accepted.'); table = identifier(); }
    if (!allowedTables.has(table) || (expectedTable && expectedTable !== table)) fail('The SQL export contains an unexpected table.');
    tables.add(table); expect('(');
    const columns = [];
    do {
      if (columns.length) expect(',');
      const column = identifier();
      if (columns.includes(column) || ['__proto__', 'prototype', 'constructor'].includes(column)) fail('The SQL export has a duplicate or invalid column.');
      columns.push(column);
    } while (token.type === ',');
    expect(')'); expect('word', 'VALUES');
    for (const column of requiredColumns[table]) if (!columns.includes(column)) fail('The ' + table + ' export is missing required column ' + column + '.');
    do {
      expect('('); const values = [];
      do { if (values.length) expect(','); values.push(literal()); } while (token.type === ',');
      expect(')');
      if (values.length !== columns.length) fail('The ' + table + ' export has a row with the wrong number of values.');
      rows.push({ table, row: Object.fromEntries(columns.map((column, i) => [column, values[i]])) });
      if (token.type !== ',') break;
      advance();
    } while (true);
    expect(';'); statements++;
  }
  if (transaction) fail('The SQL transaction is missing COMMIT.');
  if (!statements) fail('No supported table data was found.');
  return { rows, tables: [...tables], statements };
}

function decodedRow(entry) {
  const row = clone(entry.row);
  for (const [column, shape] of Object.entries(jsonColumns[entry.table])) {
    if (row[column] == null) continue;
    if (typeof row[column] === 'string') {
      try { row[column] = JSON.parse(row[column]); }
      catch { fail('Invalid JSON in ' + entry.table + ' row ' + entry.rowNumber + ', column ' + column + '.'); }
    }
    if ((shape === 'object' && !object(row[column])) || (shape === 'array' && !Array.isArray(row[column]))) fail('Unexpected JSON shape in ' + entry.table + ' row ' + entry.rowNumber + ', column ' + column + '.');
  }
  return row;
}

function patientData(r) {
  return {
    id:r.id, recordDate:r.record_date || '', name:r.name || '', age:r.age ?? '', sex:r.sex || '',
    civilStatus:r.civil_status || '', contact:r.contact || '', patientStatus:r.patient_status || '',
    referredBy:r.referred_by || '', address:r.address || '', weight:r.weight ?? '', bp:r.bp || '', bmi:r.bmi || '',
    occupation:r.occupation || '', chiefComplaint:r.chief_complaint || '', hpi:r.hpi || '', pmh:r.pmh || [],
    obgyn:r.obgyn || {}, obScore:r.ob_score || {}, familyHistory:r.family_history || {}, personalSocial:r.personal_social || {},
    obgynHistory:r.obgyn_history || '', familySocial:r.family_social || '', physicalExam:r.physical_exam || '',
    diagnosis:r.diagnosis || '', plan:r.plan || '', createdAt:r.created_at, updatedAt:r.updated_at,
    syncedAt:r.updated_at, syncStatus:'synced'
  };
}

function visitData(r, patientName) {
  const snapshot = r.patient_snapshot || {};
  const saved = snapshot.__obgyneChart;
  if (saved != null && !object(saved)) fail('A visit contains invalid saved chart metadata.');
  if (saved?.data != null && !object(saved.data)) fail('A visit contains invalid saved chart data.');
  if (saved?.patientId && saved.patientId !== r.patient_id) fail('A visit chart patient does not match its source row.');
  const initial = r.visit_type === 'initial';
  return {
    ...(saved || {}), id:saved?.id || r.id, patientId:r.patient_id, patientName:saved?.patientName || patientName,
    type:saved?.type || (initial ? 'initialVisit' : 'followup'),
    documentType:saved?.documentType || (initial ? 'initialVisit' : 'followup'),
    title:saved?.title || (initial ? 'Initial Visit' : 'Follow-up Check-up'), data:saved?.data || snapshot,
    followUpId:saved?.followUpId || r.follow_up_id || '', visitId:saved?.visitId || r.id,
    visitType:saved?.visitType || r.visit_type || '', visitDate:saved?.visitDate || r.visit_date || '',
    createdAt:saved?.createdAt || r.created_at, updatedAt:saved?.updatedAt || r.updated_at,
    syncedAt:r.updated_at, syncStatus:'synced'
  };
}

function documentData(r, patientName) {
  const data = r.data || {};
  return {
    id:r.id, patientId:r.patient_id, patientName, type:r.document_type || 'document',
    documentType:r.document_type || 'document', title:r.title || '', data,
    followUpId:r.follow_up_id || '', visitId:r.visit_id || data.visitId || '', visitType:data.visitType || '',
    visitDate:r.document_date || data.visitDate || '', createdAt:r.created_at, updatedAt:r.updated_at,
    presetId:data.selectedPreset || data.presetId || '', presetName:data.presetName || '',
    presetVersion:data.presetVersion || '', manuallyModified:!!data.manuallyModified,
    reviewedBy:r.reviewed_by || data.reviewedBy || '', reviewedAt:r.reviewed_at || data.reviewedAt || '',
    syncedAt:r.updated_at, syncStatus:'synced'
  };
}

function appointmentData(r, patientName) {
  return {
    id:r.id, patientId:r.patient_id, patientName, appointmentDate:r.appointment_date || '',
    appointmentTime:r.appointment_time || '', type:'Follow-up Check-up', reason:r.reason || '',
    status:r.status || 'Scheduled', remarks:r.notes || '', createdAt:r.created_at, updatedAt:r.updated_at,
    syncedAt:r.updated_at, syncStatus:'synced'
  };
}

function prepareSupabaseImport(sources) {
  if (!Array.isArray(sources) || !sources.length || sources.length > 20) fail('Choose the combined SQL backup or all five table export files.');
  const grouped = Object.fromEntries(TABLES.map(table => [table, []]));
  const present = new Set(); const provenance = [];
  for (const source of sources) {
    if (!object(source) || typeof source.name !== 'string' || !source.name.trim()) fail('Each SQL export needs a filename.');
    const sql = source.sql ?? source.text;
    const parsed = parseSupabaseSql(sql);
    const file = { name:path.basename(source.name), bytes:Buffer.byteLength(sql), sha256:createHash('sha256').update(sql).digest('hex') };
    provenance.push(file);
    parsed.tables.forEach(table => present.add(table));
    for (const entry of parsed.rows) {
      const rowNumber = grouped[entry.table].length + 1;
      grouped[entry.table].push({ ...entry, rowNumber, file });
    }
  }
  const missing = TABLES.filter(table => !present.has(table));
  if (missing.length) fail('Missing required table exports: ' + missing.join(', ') + '.');
  const patients = new Map(); const sourceIds = new Set(); const records = []; const outputIds = new Map();
  const diagnostics = { duplicateEquivalentCharts:0, reassignedEmbeddedIds:0, deletedRecords:0, unrecognizedVisitTypes:0 };
  function add(entry, type, data, row) {
    const action = row.deleted_at ? 'delete' : 'upsert';
    let normalized;
    try { normalized = normalizeRecord(type, data, action); }
    catch { fail('Invalid local record in ' + entry.table + ' row ' + entry.rowNumber + '.'); }
    let key = type + ':' + normalized.record_id;
    const raw = { table:entry.table, rowNumber:entry.rowNumber, file:entry.file.name, sha256:entry.file.sha256, row:clone(entry.row) };
    const existing = outputIds.get(key);
    let idMapping;
    if (existing) {
      const oldData = clone(existing.data); delete oldData.__supabaseImport;
      // Only exactly equal mapped charts can share an ID across visits/documents.
      if (type !== 'chart') fail('Duplicate local record IDs were found.');
      if (existing.operation === normalized.operation && canonical(oldData) === canonical(clone(data))) {
        existing.data.__supabaseImport.sources.push(raw); diagnostics.duplicateEquivalentCharts++; return;
      }
      // Legacy snapshots sometimes reused another chart's saved ID. Keep both
      // clinical records; never let an embedded legacy ID overwrite a SQL row.
      const originalRecordId = normalized.record_id;
      let importedRecordId = row.id;
      if (outputIds.has(type + ':' + importedRecordId)) {
        const prefix = 'supabase:' + entry.table + ':';
        const digest = createHash('sha256').update(entry.table + ':' + row.id).digest('hex').slice(0, 16);
        importedRecordId = prefix + row.id.slice(0, 180 - prefix.length - digest.length - 1) + ':' + digest;
      }
      if (outputIds.has(type + ':' + importedRecordId)) fail('Conflicting source record IDs cannot be safely separated.');
      idMapping = { originalRecordId, importedRecordId, sourceRecordId:row.id, reason:'conflicting-chart-id' };
      data.id = importedRecordId;
      normalized = normalizeRecord(type, data, action);
      key = type + ':' + normalized.record_id;
      diagnostics.reassignedEmbeddedIds++;
    }
    normalized.data.__supabaseImport = { version:1, sources:[raw], ...(idMapping ? { idMapping } : {}) };
    records.push(normalized); outputIds.set(key, normalized);
    if (action === 'delete') diagnostics.deletedRecords++;
  }
  for (const table of TABLES) {
    for (const entry of grouped[table]) {
      const row = decodedRow(entry);
      const id = validId(table === 'clinic_settings' ? row.key : row.id, table + ' row ' + entry.rowNumber + ' ID');
      const sourceKey = table + ':' + id;
      if (sourceIds.has(sourceKey)) fail('Duplicate IDs were found in ' + table + '.');
      sourceIds.add(sourceKey);
      if (table === 'patients') {
        patients.set(id, row); add(entry, 'patient', patientData(row), row); continue;
      }
      if (table === 'clinic_settings') {
        // Source cloud sync signals are retained without overriding local server settings.
        add(entry, 'clinic_setting', { id:'supabase:' + id, sourceKey:id, value:row.value, updatedAt:row.updated_at }, row); continue;
      }
      validId(row.patient_id, table + ' row ' + entry.rowNumber + ' patient ID');
      const parent = patients.get(row.patient_id);
      if (!parent || (!row.deleted_at && parent.deleted_at)) fail('A ' + table + ' row has a missing or deleted parent patient.');
      if (table === 'visits') {
        if (!['initial', 'followup'].includes(row.visit_type)) diagnostics.unrecognizedVisitTypes++;
        add(entry, 'chart', visitData(row, parent.name), row);
      } else if (table === 'clinical_documents') add(entry, 'chart', documentData(row, parent.name), row);
      else add(entry, 'appointment', appointmentData(row, parent.name), row);
    }
  }
  const counts = { patients:grouped.patients.length, visits:grouped.visits.length, clinicalDocuments:grouped.clinical_documents.length,
    appointments:grouped.appointments.length, settings:grouped.clinic_settings.length, total:records.length };
  return { records, counts, diagnostics, provenance };
}

module.exports = { prepareSupabaseImport, parseSupabaseSql };
