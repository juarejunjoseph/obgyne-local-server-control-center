const { createHash, randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const inventoryIds = Object.freeze({
  MedicationLibrary: 'medicineId',
  MedicineBatches: 'batchId',
  MedicineDeliveries: 'deliveryId',
  MedicineDispensing: 'dispensingId',
  PhysicalCountSessions: 'countSessionId',
  PhysicalCountItems: 'countItemId',
  MedicineAdjustments: 'adjustmentId',
  MedicineQuarantine: 'quarantineId',
  MedicineWriteOffs: 'writeOffId',
  MedicineDisposals: 'disposalId',
  MedicineLedger: 'ledgerId',
  TransactionReversals: 'reversalId',
  InventoryAuditLog: 'auditLogId'
});
const entityTypes = new Set(['patient', 'chart', 'appointment', 'inventory_record', 'clinic_setting']);
const actionTypes = new Set(['save', 'upsert', 'create', 'update', 'delete']);

function failure(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function identifier(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 180 || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw failure(400, label + ' is missing or invalid.');
  }
  return value;
}

async function transaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function initializeDatabase(pool) {
  const sql = await readFile(path.join(__dirname, '001-local-clinic.sql'), 'utf8');
  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(4100327)');
    await client.query(sql);
  });
}

function normalizeRecord(type, data, action = 'save') {
  if (typeof type !== 'string' || !isObject(data) || !actionTypes.has(action)) {
    throw failure(400, 'Provide a valid record type, action and data.');
  }
  const isDeleteAlias = type.endsWith('_delete');
  const record_type = isDeleteAlias ? type.slice(0, -7) : type;
  if (!entityTypes.has(record_type) || (isDeleteAlias && action !== 'delete')) {
    throw failure(400, 'This clinic record type is unsupported.');
  }
  const operation = action === 'delete' ? 'delete' : 'upsert';
  let record_id;
  let patient_id = null;

  if (record_type === 'inventory_record') {
    const { collection, record } = data;
    if (typeof collection !== 'string' || !Object.hasOwn(inventoryIds, collection) || !isObject(record)) {
      throw failure(400, 'Provide a valid inventory collection and record.');
    }
    record_id = `${collection}:${identifier(record[inventoryIds[collection]], 'Inventory record ID')}`;
  } else {
    record_id = identifier(data.id, 'Record ID');
  }
  if (record_type === 'chart' || record_type === 'appointment') {
    if (operation === 'upsert' || data.patientId != null) {
      patient_id = identifier(data.patientId, 'Patient ID');
    }
  }
  if (record_type === 'patient' && operation === 'upsert' && (typeof data.name !== 'string' || !data.name.trim())) {
    throw failure(400, 'A patient name is required.');
  }
  return { record_type, record_id, patient_id, data, operation };
}

function canonicalJSON(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
  if (isObject(value)) {
    return '{' + Object.keys(value).sort().map(
      (key) => JSON.stringify(key) + ':' + canonicalJSON(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
}

async function nextRevision(client) {
  const { rows } = await client.query(
    'UPDATE clinic_state SET revision = revision + 1 WHERE singleton RETURNING revision'
  );
  return Number(rows[0].revision);
}

async function writeRecord(client, record, revision, enqueue) {
  const { record_type, record_id, patient_id, data, operation } = record;
  const deleted = operation === 'delete';
  await client.query(`
    INSERT INTO clinic_records (record_type, record_id, patient_id, data, revision, deleted_at)
    VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() ELSE NULL END)
    ON CONFLICT (record_type, record_id) DO UPDATE SET
      patient_id = EXCLUDED.patient_id,
      data = EXCLUDED.data,
      revision = EXCLUDED.revision,
      deleted_at = EXCLUDED.deleted_at
  `, [record_type, record_id, patient_id, data, revision, deleted]);
  if (enqueue) {
    await client.query(`
      INSERT INTO clinic_outbox (event_id, record_type, record_id, operation, payload)
      VALUES ($1, $2, $3, $4, $5)
    `, [randomUUID(), record_type, record_id, operation, data]);
  }
}

async function setRecord(client, record, enqueue) {
  if (record.operation === 'delete') {
    // Tombstones retain identity for convergence without retaining clinical content.
    const { collection, record: inventoryRecord } = record.data;
    const idKey = inventoryIds[collection];
    const data = record.record_type === 'inventory_record'
      ? { collection, record: { [idKey]: inventoryRecord[idKey] } }
      : { id: record.record_id };
    record = { ...record, data };
    if (record.patient_id) record.data.patientId = record.patient_id;
  }
  const revision = await nextRevision(client);
  await writeRecord(client, record, revision, enqueue);
  return revision;
}

async function requireActiveParent(client, record) {
  if (!record.patient_id || record.operation === 'delete') return;
  const result = await client.query(`
    SELECT 1 FROM clinic_records
    WHERE record_type = 'patient' AND record_id = $1 AND deleted_at IS NULL
  `, [record.patient_id]);
  if (!result.rowCount) throw failure(409, 'The linked patient is unavailable. Refresh the patient list.');
}

async function deletePatientChildren(client, patientId) {
  const { rows } = await client.query(`
    SELECT record_type, record_id, patient_id
    FROM clinic_records WHERE patient_id = $1 AND deleted_at IS NULL
    ORDER BY record_type, record_id
  `, [patientId]);
  for (const row of rows) {
    await setRecord(client, { ...row, data: {}, operation: 'delete' }, true);
  }
}

async function saveRecords(pool, user, items) {
  if (!Array.isArray(items) || !items.length || items.length > 150) {
    throw failure(400, 'Submit between 1 and 150 clinic records per save.');
  }
  const mutations = items.map((item) => {
    if (!isObject(item)) throw failure(400, 'Provide a valid record change.');
    const id = identifier(item.id, 'Request ID');
    const record = normalizeRecord(item.type, item.data, item.action);
    const { expectedRevision } = item;
    if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) {
      throw failure(400, 'Record revision is invalid.');
    }
    if (user.role !== 'administrator' && (
      record.record_type === 'clinic_setting' ||
      (record.record_type === 'patient' && record.operation === 'delete')
    )) throw failure(403, 'A Doctor account is required for this action.');
    const fingerprint = createHash('sha256').update(canonicalJSON(record)).digest('hex');
    return { id, record, expectedRevision, fingerprint };
  });

  return transaction(pool, async (client) => {
    // One lock serializes mutations and imports, independent of the browser.
    await client.query('SELECT revision FROM clinic_state WHERE singleton FOR UPDATE');
    const records = [];
    let changed = false;
    for (const { id, record, expectedRevision, fingerprint } of mutations) {
      const receipt = await client.query(`
        SELECT fingerprint, record_type, record_id, revision FROM clinic_mutation_receipts
        WHERE account_id = $1 AND request_id = $2
      `, [user.id, id]);
      if (receipt.rowCount) {
        const prior = receipt.rows[0];
        if (prior.fingerprint !== fingerprint) throw failure(409, 'This save identifier was already used.');
        records.push({ id, type: prior.record_type, recordId: prior.record_id, revision: Number(prior.revision) });
        continue;
      }
      const current = await client.query(`
        SELECT revision, deleted_at, patient_id FROM clinic_records WHERE record_type = $1 AND record_id = $2
      `, [record.record_type, record.record_id]);
      const existing = current.rows[0];
      if (expectedRevision !== undefined && Number(existing?.revision || 0) !== expectedRevision) {
        throw failure(409, 'Another computer updated this record. Refresh before saving.');
      }
      if (existing?.deleted_at && record.operation === 'upsert') {
        throw failure(409, 'This record was deleted. Refresh before saving.');
      }
      if (existing?.patient_id && record.patient_id && record.patient_id !== existing.patient_id) {
        throw failure(409, 'The patient linked to this record cannot be changed.');
      }
      record.patient_id ||= existing?.patient_id || null;
      await requireActiveParent(client, record);
      if (record.record_type === 'patient' && record.operation === 'delete') {
        await deletePatientChildren(client, record.record_id);
      }
      const revision = await setRecord(client, record, true);
      await client.query(`
        INSERT INTO clinic_mutation_receipts (account_id, request_id, fingerprint, record_type, record_id, revision)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [user.id, id, fingerprint, record.record_type, record.record_id, revision]);
      records.push({ id, type: record.record_type, recordId: record.record_id, revision });
      changed = true;
    }
    const { rows } = await client.query('SELECT revision FROM clinic_state WHERE singleton');
    return { revision: Number(rows[0].revision), records, changed };
  });
}

async function importRecords(poolOrClient, records, { inTransaction = false } = {}) {
  if (!Array.isArray(records)) throw failure(400, 'Import records must be a list.');
  const rows = records.map((row) => {
    if (!isObject(row)) throw failure(400, 'An import record is invalid.');
    const normalized = normalizeRecord(row.record_type, row.data, row.operation === 'delete' ? 'delete' : 'save');
    if (normalized.record_id !== row.record_id) throw failure(400, 'An import record ID does not match its data.');
    return normalized;
  });
  rows.sort((a, b) => Number(b.record_type === 'patient') - Number(a.record_type === 'patient'));

  async function run(client) {
    await client.query('SELECT revision FROM clinic_state WHERE singleton FOR UPDATE');
    if ((await client.query('SELECT 1 FROM clinic_records LIMIT 1')).rowCount) {
      throw failure(409, 'Initial cloud import requires an empty clinic database.');
    }
    const imported = new Set();
    for (const record of rows) {
      const key = JSON.stringify([record.record_type, record.record_id]);
      if (imported.has(key)) throw failure(400, 'The import contains a duplicate clinic record.');
      imported.add(key);
      await requireActiveParent(client, record);
      await setRecord(client, record, false);
    }
    const result = await client.query('SELECT revision FROM clinic_state WHERE singleton');
    return { imported: imported.size, revision: Number(result.rows[0].revision) };
  }
  return inTransaction ? run(poolOrClient) : transaction(poolOrClient, run);
}

async function snapshot(pool) {
  const { rows } = await pool.query(`
    SELECT clinic_state.revision AS state_revision, record_type, record_id, data,
           clinic_records.revision AS record_revision, deleted_at
    FROM clinic_state LEFT JOIN clinic_records ON true
    WHERE clinic_state.singleton
    ORDER BY clinic_records.revision
  `);
  const result = {
    revision: Number(rows[0].state_revision),
    patients: [], charts: [], appointments: [], settings: [],
    deletedPatients: [], deletedCharts: [], deletedAppointments: [],
    inventory: Object.fromEntries(Object.keys(inventoryIds).map((name) => [name, []])),
    recordRevisions: Object.fromEntries([...entityTypes].map((type) => [type, Object.create(null)]))
  };
  const liveLists = { patient: 'patients', chart: 'charts', appointment: 'appointments', clinic_setting: 'settings' };
  const deletedLists = { patient: 'deletedPatients', chart: 'deletedCharts', appointment: 'deletedAppointments' };
  for (const row of rows) {
    if (!row.record_type) continue;
    result.recordRevisions[row.record_type][row.record_id] = Number(row.record_revision);
    if (row.deleted_at) {
      if (deletedLists[row.record_type]) result[deletedLists[row.record_type]].push(row.data);
    } else if (row.record_type === 'inventory_record') {
      result.inventory[row.data.collection].push(row.data.record);
    } else {
      result[liveLists[row.record_type]].push(row.data);
    }
  }
  result.patientCount = result.patients.length;
  return result;
}

module.exports = { failure, initializeDatabase, normalizeRecord, inventoryIds, saveRecords, snapshot, importRecords, transaction };
