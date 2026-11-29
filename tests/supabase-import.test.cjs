'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { parseSupabaseSql, prepareSupabaseImport } = require('../backend/supabase-import.cjs');

const timestamp = '2026-11-01T08:00:00Z';
const notesHtml = '<p>Patient\'s original notes; &amp; line two.</p>\n<p><strong>Unchanged.</strong></p>';
const tables = ['patients', 'visits', 'clinical_documents', 'appointments', 'clinic_settings'];
function literal(value) {
  if (value === null) return 'NULL';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return "'" + String(value).replaceAll("'", "''") + "'";
}
function insert(table, rows) {
  const columns = Object.keys(rows[0]);
  return 'INSERT INTO "public"."' + table + '" (' + columns.map(c => '"' + c + '"').join(', ') + ') VALUES\n' +
    rows.map(row => '(' + columns.map(column => literal(row[column])).join(', ') + ')').join(',\n') + ';\n';
}
function fixture() {
  const chart = {
    id:'FUP-1', patientId:'P-1', type:'followup', documentType:'followup', title:'Follow-up Check-up',
    data:{ notesHtml, plan:'Original plan', nextFollowUp:'2026-11-16' }, customMetadata:{ importedFrom:'legacy' },
    createdAt:timestamp, updatedAt:timestamp
  };
  return {
    patients:[{ id:'P-1', name:'Fictional Test Patient', record_date:'2026-10-10', address:'Test address',
      pmh:'[]', obgyn:'{}', ob_score:'{}', family_history:'{}', personal_social:'{}', created_at:timestamp, updated_at:timestamp, deleted_at:null, row_version:'1' }],
    visits:[{ id:'V-1', patient_id:'P-1', visit_type:'followup', visit_date:'2026-11-01',
      patient_snapshot:JSON.stringify({ __obgyneChart:chart, notesHtml:'Original outer snapshot' }), follow_up_id:'FUP-1', status:'saved', created_at:timestamp, updated_at:timestamp, deleted_at:null }],
    clinical_documents:[{ id:'D-1', patient_id:'P-1', visit_id:'V-1', follow_up_id:'FUP-1', document_type:'lab',
      title:'Lab Request', document_date:'2026-11-01', data:JSON.stringify({ notesHtml:'<p>Original request.</p>' }),
      reviewed_by:'', reviewed_at:null, created_at:timestamp, updated_at:timestamp, deleted_at:null }],
    appointments:[{ id:'A-1', patient_id:'P-1', appointment_date:'2026-11-16', appointment_time:'09:00', status:'Scheduled',
      reason:'Return visit', notes:'Original notes', created_at:timestamp, updated_at:timestamp, deleted_at:null }],
    clinic_settings:[{ key:'sync_signal', value:JSON.stringify({ revision:12 }), updated_at:timestamp }]
  };
}
function sources(data = fixture()) { return tables.map(table => ({ name:table + '_rows.sql', sql:insert(table, data[table]) })); }
function invalid(work, pattern) {
  assert.throws(work, error => error.code === 'INVALID_SUPABASE_IMPORT' && pattern.test(error.message));
}

test('preserves every source field and nested chart notes without changing input', () => {
  const input = sources(); const unchanged = JSON.stringify(input);
  const result = prepareSupabaseImport(input);
  assert.deepEqual(result.counts, { patients:1, visits:1, clinicalDocuments:1, appointments:1, settings:1, total:5 });
  assert.deepEqual(result.diagnostics, { duplicateEquivalentCharts:0, reassignedEmbeddedIds:0, deletedRecords:0, unrecognizedVisitTypes:0 });
  assert.equal(JSON.stringify(input), unchanged);
  const followup = result.records.find(r => r.record_id === 'FUP-1');
  assert.equal(followup.data.data.notesHtml, notesHtml);
  assert.deepEqual(followup.data.customMetadata, { importedFrom:'legacy' });
  assert.equal(followup.patient_id, 'P-1');
  assert.equal(followup.data.visitId, 'V-1');
  assert.equal(followup.data.data.plan, 'Original plan');
  const original = followup.data.__supabaseImport.sources[0];
  assert.equal(original.table, 'visits');
  assert.equal(original.rowNumber, 1);
  assert.equal(original.row.patient_snapshot, fixture().visits[0].patient_snapshot);
  const patient = result.records.find(r => r.record_type === 'patient');
  assert.equal(patient.data.__supabaseImport.sources[0].row.row_version, '1');
  assert.equal(patient.data.address, 'Test address');
  assert.equal(result.records.at(-1).record_id, 'supabase:sync_signal');
  assert.deepEqual(result.records.at(-1).data.value, { revision:12 });
  assert.equal(result.provenance[0].sha256, createHash('sha256').update(input[0].sql).digest('hex'));
});

test('accepts one combined transaction with comments and produces the same records', () => {
  const individual = sources();
  const sql = '\uFEFF-- Source export\nBEGIN;\n/* outer /* nested */ comment */\n' + individual.map(s => s.sql).join('\n') + 'COMMIT; -- end\n';
  const result = prepareSupabaseImport([{ name:'/private/backups/combined.sql', sql }]);
  assert.equal(result.counts.total, 5);
  assert.equal(result.provenance[0].name, 'combined.sql');
  assert.equal(result.records[1].data.data.notesHtml, notesHtml);
  assert.equal(result.records[1].data.__supabaseImport.sources[0].file, 'combined.sql');
});

test('literal SQL parser handles apostrophes, semicolons, Unicode, nulls and lossless large integers', () => {
  const parsed = parseSupabaseSql(`INSERT INTO patients (id,name,note,amount,optional,enabled) VALUES ('P-1','Test O''Brien','ñ; -- data /* */',9007199254740993,NULL,TRUE);`);
  assert.deepEqual(parsed.rows[0].row, { id:'P-1', name:"Test O'Brien", note:'ñ; -- data /* */', amount:'9007199254740993', optional:null, enabled:true });
  assert.equal(parsed.statements, 1);
});

test('requires all five populated table exports and rejects repeated source IDs', () => {
  invalid(() => prepareSupabaseImport(sources().slice(0, 4)), /Missing required table exports/);
  const data = fixture(); data.patients.push({ ...data.patients[0] });
  invalid(() => prepareSupabaseImport(sources(data)), /Duplicate IDs/);
});

test('rejects invalid identifiers, malformed source JSON and missing parent patients', () => {
  const invalidId = fixture(); invalidId.patients[0].id = '';
  invalid(() => prepareSupabaseImport(sources(invalidId)), /ID.*invalid/);
  const json = fixture(); json.visits[0].patient_snapshot = '{invalid';
  invalid(() => prepareSupabaseImport(sources(json)), /Invalid JSON/);
  const shape = fixture(); shape.clinical_documents[0].data = '[]';
  invalid(() => prepareSupabaseImport(sources(shape)), /Unexpected JSON shape/);
  const missing = fixture(); missing.appointments[0].patient_id = 'MISSING';
  invalid(() => prepareSupabaseImport(sources(missing)), /missing or deleted parent patient/);
  const mismatch = fixture(); const snapshot = JSON.parse(mismatch.visits[0].patient_snapshot);
  snapshot.__obgyneChart.patientId = 'OTHER'; mismatch.visits[0].patient_snapshot = JSON.stringify(snapshot);
  invalid(() => prepareSupabaseImport(sources(mismatch)), /patient does not match/);
});

test('rejects active children of deleted parents and preserves source tombstones', () => {
  const data = fixture(); data.patients[0].deleted_at = timestamp;
  invalid(() => prepareSupabaseImport(sources(data)), /missing or deleted parent/);
  for (const table of ['visits', 'clinical_documents', 'appointments']) data[table][0].deleted_at = timestamp;
  const result = prepareSupabaseImport(sources(data));
  assert.equal(result.diagnostics.deletedRecords, 4);
  assert.equal(result.records.filter(r => r.operation === 'delete').length, 4);
  assert.equal(result.records[0].data.__supabaseImport.sources[0].row.deleted_at, timestamp);
});

test('preserves distinct charts with conflicting saved IDs and records deterministic ID provenance', () => {
  const data = fixture(); data.clinical_documents[0].id = 'FUP-1';
  const result = prepareSupabaseImport(sources(data));
  assert.equal(result.counts.total, 5);
  assert.equal(result.diagnostics.reassignedEmbeddedIds, 1);
  const charts = result.records.filter(record => record.record_type === 'chart');
  assert.equal(charts.length, 2);
  assert.equal(charts[0].record_id, 'FUP-1');
  assert.match(charts[1].record_id, /^supabase:clinical_documents:FUP-1:/);
  assert.equal(charts[1].data.data.notesHtml, '<p>Original request.</p>');
  assert.equal(charts[1].data.__supabaseImport.sources[0].row.id, 'FUP-1');
  assert.deepEqual(charts[1].data.__supabaseImport.idMapping, {
    originalRecordId:'FUP-1', importedRecordId:charts[1].record_id, sourceRecordId:'FUP-1', reason:'conflicting-chart-id'
  });
  assert.equal(prepareSupabaseImport(sources(data)).records[2].record_id, charts[1].record_id);
});

test('falls back to the source visit ID for conflicting embedded chart IDs without changing clinical content', () => {
  const data = fixture();
  const other = { ...data.visits[0], id:'V-2' };
  const snapshot = JSON.parse(other.patient_snapshot);
  snapshot.__obgyneChart.data.notesHtml = '<p>Separate visit.</p>';
  other.patient_snapshot = JSON.stringify(snapshot);
  data.visits.push(other);
  const result = prepareSupabaseImport(sources(data));
  assert.equal(result.counts.total, 6);
  const second = result.records.find(record => record.record_id === 'V-2');
  assert.equal(second.data.data.notesHtml, '<p>Separate visit.</p>');
  assert.equal(second.data.__supabaseImport.idMapping.originalRecordId, 'FUP-1');
  assert.equal(JSON.parse(second.data.__supabaseImport.sources[0].row.patient_snapshot).__obgyneChart.id, 'FUP-1');
  assert.equal(result.diagnostics.reassignedEmbeddedIds, 1);
});

test('deduplicates only exactly equivalent mapped charts and retains both raw sources', () => {
  const data = fixture();
  const document = data.clinical_documents[0];
  document.id = 'FUP-1'; document.document_type = 'followup'; document.title = 'Follow-up Check-up';
  document.data = JSON.stringify({ notesHtml, plan:'Original plan', nextFollowUp:'2026-11-16' });
  const snapshot = JSON.parse(data.visits[0].patient_snapshot);
  const chart = snapshot.__obgyneChart;
  delete chart.customMetadata;
  Object.assign(chart, { visitId:'V-1', visitType:'', visitDate:'2026-11-01', presetId:'', presetName:'', presetVersion:'', manuallyModified:false, reviewedBy:'', reviewedAt:'' });
  data.visits[0].patient_snapshot = JSON.stringify(snapshot);
  data.visits[0].visit_type = '';
  const result = prepareSupabaseImport(sources(data));
  assert.equal(result.counts.total, 4);
  assert.equal(result.diagnostics.duplicateEquivalentCharts, 1);
  assert.equal(result.records.find(r => r.record_id === 'FUP-1').data.__supabaseImport.sources.length, 2);
});

test('rejects SQL commands, expressions, unexpected tables and malformed transactions', () => {
  const attempts = [
    'DROP TABLE patients;',
    'BEGIN; CREATE TABLE test (id text); COMMIT;',
    "INSERT INTO users (id) VALUES ('a');",
    "INSERT INTO private.patients (id,name) VALUES ('a','test');",
    "INSERT INTO patients (id,name) VALUES ('a',current_user);",
    "INSERT INTO patients (id,name) VALUES ('a','test') ON CONFLICT DO NOTHING;",
    "INSERT INTO patients (id,name) VALUES ('a','test'); DELETE FROM patients;",
    "INSERT INTO patients (id,name) VALUES ('a','test'::text);",
    "INSERT INTO patients (id,name) VALUES ('a');",
    "INSERT INTO patients (id,name) VALUES ('a','unterminated);",
    "INSERT INTO patients (id,name) VALUES ('a','test'); /* unclosed",
    "BEGIN; INSERT INTO patients (id,name) VALUES ('a','test');",
    "COMMIT;",
    "BEGIN; INSERT INTO patients (id,name) VALUES ('a','test'); COMMIT; SELECT 1;",
    "INSERT INTO patients (id,id,name) VALUES ('a','a','test');",
    "INSERT INTO patients (id,name,__proto__) VALUES ('a','test','x');"
  ];
  for (const sql of attempts) invalid(() => parseSupabaseSql(sql), /SQL|export|values|transaction|column|table|number|INSERT/i);
});
