const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { ServerManager } = require('../src/server-manager');
const { encodeDnsName, decodeDnsName, buildAResponse, parseDnsQueries } = require('../src/mdns-service');
const { encodeWsFrame } = require('../src/ws-broadcaster');
const { detectDestructiveSql, validateAndCoerceValue, isSystemTable } = require('../src/db-studio-service');

function makeTempManager() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obgyne-cc-test-'));
  const manager = new ServerManager({ portalPort: 0, dataDirectory: dir });
  manager.mockMode = true;
  manager.mockRunning = true;
  return { manager, dir };
}

test('mDNS encodes, builds A response, and parses DNS queries', () => {
  const encoded = encodeDnsName('obgyne-clinic.local');
  const decoded = decodeDnsName(encoded, 0);
  assert.equal(decoded.name, 'obgyne-clinic.local');

  const resp = buildAResponse('obgyne-clinic.local', '192.168.1.50');
  assert.ok(Buffer.isBuffer(resp));
  assert.ok(resp.length > 20);

  // Build a minimal query packet for obgyne-clinic.local
  const hdr = Buffer.alloc(12);
  hdr.writeUInt16BE(1, 4); // QDCOUNT = 1
  const qMeta = Buffer.from([0x00, 0x01, 0x00, 0x01]); // QTYPE A, QCLASS IN
  const queryPacket = Buffer.concat([hdr, encoded, qMeta]);
  const queries = parseDnsQueries(queryPacket);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].name, 'obgyne-clinic.local');
  assert.equal(queries[0].qtype, 1);
});

test('WebSocket frame encoder encodes text payloads', () => {
  const frame = encodeWsFrame('{"type":"db:change"}');
  assert.equal(frame[0], 0x81);
  assert.equal(frame.slice(2).toString('utf8'), '{"type":"db:change"}');
});

test('Database Studio validates types, guards system tables, and detects destructive SQL', async () => {
  assert.equal(isSystemTable('schema_migrations'), true);
  assert.equal(isSystemTable('patients'), false);

  assert.equal(validateAndCoerceValue('true', 'boolean'), true);
  assert.equal(validateAndCoerceValue('42', 'integer'), 42);
  assert.deepEqual(validateAndCoerceValue('{"a":1}', 'jsonb'), { a: 1 });
  assert.throws(() => validateAndCoerceValue('not-an-int', 'integer'));
  assert.throws(() => validateAndCoerceValue('{bad json', 'jsonb'));

  assert.equal(detectDestructiveSql('SELECT * FROM patients').destructive, false);
  assert.equal(detectDestructiveSql('DELETE FROM patients WHERE id = $1').destructive, false);
  assert.equal(detectDestructiveSql('DELETE FROM patients').destructive, true);
  assert.equal(detectDestructiveSql('DROP TABLE patients').destructive, true);
  assert.equal(detectDestructiveSql('TRUNCATE TABLE patients').destructive, true);

  const { manager, dir } = makeTempManager();
  try {
    let broadcasted = null;
    manager.broadcastDbChange = payload => { broadcasted = payload; };

    const inserted = await manager.studio.insertRow({
      table: 'patients',
      row: { name: 'Maria Delgado', age: 29 }
    });
    assert.equal(inserted.ok, true);
    assert.ok(inserted.row.id);
    assert.ok(inserted.row.updated_at);
    assert.equal(broadcasted.action, 'insert');

    const updated = await manager.studio.updateCell({
      table: 'patients',
      pkColumn: 'id',
      pkValue: inserted.row.id,
      column: 'age',
      value: '30'
    });
    assert.equal(updated.row.age, 30);
    assert.equal(broadcasted.action, 'update');

    await assert.rejects(() =>
      manager.studio.insertRow({ table: 'sync_conflicts', row: { id: 'c1' }, unlockSystem: false })
    );

    const sqlGuard = await manager.studio.runSql({ sql: 'DROP TABLE patients', allowDestructive: false });
    assert.equal(sqlGuard.requiresConfirmation, true);

    const deleted = await manager.studio.deleteRows({
      table: 'patients',
      pkColumn: 'id',
      pkValues: [inserted.row.id]
    });
    assert.equal(deleted.deleted, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Incremental sync and restore/merge handle local records and conflicts safely', async () => {
  const { manager, dir } = makeTempManager();
  try {
    await manager.configureSync('https://mock-clinic.example.com', 'test-token', true, '18:00');

    // Seed one local patient (modified locally, never synced)
    manager.mockData.patients.push({
      id: 'pat-1',
      name: 'Local Edited Name',
      updated_at: '2026-12-05T08:00:00.000Z',
      last_synced_at: '2026-12-04T18:00:00.000Z'
    });

    // Attempting full restore on non-empty DB should prompt for decision instead of failing blindly
    const decision = await manager.restoreOrMergeCloud({
      mode: 'full',
      cloudSnapshot: { patients: [{ id: 'pat-2', name: 'Cloud Only' }] },
      confirmOverwrite: false
    });
    assert.equal(decision.requiresDecision, true);

    // Merge mode should insert pat-2 and flag pat-1 as conflict
    const mergeRes = await manager.restoreOrMergeCloud({
      mode: 'merge',
      cloudSnapshot: {
        patients: [
          { id: 'pat-1', name: 'Cloud Edited Name', updated_at: '2026-12-05T09:00:00.000Z' },
          { id: 'pat-2', name: 'Cloud Only', updated_at: '2026-12-05T07:00:00.000Z' }
        ]
      }
    });
    assert.equal(mergeRes.ok, true);
    assert.equal(mergeRes.inserted, 1);
    assert.equal(mergeRes.conflicts, 1);
    assert.equal(manager.mockData.patients.length, 2);

    const conflicts = await manager.listSyncConflicts();
    assert.equal(conflicts.length, 1);
    await manager.resolveSyncConflict(conflicts[0].id, 'accept_cloud');
    const resolvedPat = manager.mockData.patients.find(p => p.id === 'pat-1');
    assert.equal(resolvedPat.name, 'Cloud Edited Name');

    // Incremental sync uploads only modified records
    const syncRes = await manager.syncAppointments({ dryRun: true });
    assert.equal(syncRes.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Safe reset controls export recovery backup and respect staff/config boundaries', async () => {
  const { manager, dir } = makeTempManager();
  try {
    await manager.configureSync('https://mock-clinic.example.com', 'secret', false, '18:00');
    manager.mockData.patients.push({ id: 'p1', name: 'Test Patient' });
    manager.mockData.appointments.push({ id: 'a1', patient_id: 'p1', appointment_date: '2026-12-05' });

    // Option A: Reset Local Test Data
    const resetA = await manager.resetLocalTestData();
    assert.equal(resetA.ok, true);
    assert.ok(fs.existsSync(resetA.backupFile));
    assert.equal(manager.mockData.patients.length, 0);
    assert.equal(manager.mockData.appointments.length, 0);
    // Staff & sync config preserved
    assert.equal(manager.mockData.clinic_users.length, 2);
    assert.ok(fs.existsSync(path.join(dir, 'sync-config.json')));

    // Option B: Factory Reset requires typing RESET
    await assert.rejects(() => manager.factoryResetServer('WRONG'));
    const resetB = await manager.factoryResetServer('RESET');
    assert.equal(resetB.ok, true);
    assert.ok(fs.existsSync(resetB.backupFile));
    assert.equal(manager.mockData.clinic_users.length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'sync-config.json')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Today patients/appointments return lean payloads and patient chart lazy-loads details', async () => {
  const { manager, dir } = makeTempManager();
  try {
    const today = new Date().toISOString().slice(0, 10);
    manager.mockData.patients.push({
      id: 'p-today',
      name: 'Elena Cruz',
      age: 30,
      patient_status: 'Prenatal',
      last_visit_date: today,
      hpi: 'Very long clinical note that should be lazy-loaded'
    });
    manager.mockData.appointments.push({
      id: 'a-today',
      patient_id: 'p-today',
      patient_name: 'Elena Cruz',
      age: 30,
      queue_number: 1,
      status: 'Waiting',
      appointment_date: today,
      appointment_time: '09:00'
    });
    manager.mockData.appointments.push({
      id: 'a-other',
      patient_id: 'p-other',
      patient_name: 'Past Patient',
      appointment_date: '2025-01-01',
      status: 'Completed'
    });

    const todayAppts = await manager.getTodayAppointments(today);
    assert.equal(todayAppts.length, 1);
    assert.equal(todayAppts[0].name, 'Elena Cruz');
    assert.equal(todayAppts[0].hpi, undefined);

    const todayPatients = await manager.getTodayPatients(today);
    assert.equal(todayPatients.length, 1);
    assert.equal(todayPatients[0].queue_number, 1);
    assert.equal(todayPatients[0].hpi, undefined);

    const chart = await manager.getPatientChartById('p-today');
    assert.equal(chart.patient.hpi, 'Very long clinical note that should be lazy-loaded');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('PortalUpdater resolves active portal directory and seeds from JSON backup', async () => {
  const { manager, dir } = makeTempManager();
  try {
    const info = manager.getPortalVersionInfo();
    assert.equal(info.source, 'https://github.com/juarejunjoseph/obgyne-supabase.git');

    const seedPath = path.join(dir, 'seed.json');
    fs.writeFileSync(seedPath, JSON.stringify({
      patients: [{ id: 'pat-seed-1', name: 'Seeded Patient', age: 27 }]
    }));
    const res = await manager.seedFromJsonFile(seedPath);
    assert.equal(res.ok, true);
    assert.equal(res.inserted, 1);
    assert.equal(manager.mockData.patients.length, 1);

    const dumpPath = path.join(dir, 'clinic.dump');
    fs.writeFileSync(dumpPath, 'PGDMP');
    assert.equal(manager.isPgCustomDump(dumpPath), true);
    const sqlPath = path.join(dir, 'clinic.sql');
    fs.writeFileSync(sqlPath, '-- SQL');
    assert.equal(manager.isPgCustomDump(sqlPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pullFromSupabase initializes an empty local database from Supabase REST tables', async () => {
  const { manager, dir } = makeTempManager();
  const originalFetch = global.fetch;
  try {
    await manager.configureSync('https://demo.supabase.co', 'test-key', false, '18:00');
    global.fetch = async (url) => {
      if (String(url).includes('/rest/v1/patients')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 'supa-p1', name: 'Supabase Patient', age: 31, updated_at: '2026-12-05T08:00:00.000Z' }]
        };
      }
      if (String(url).includes('/rest/v1/clinic_users')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 'doc-1', username: 'dr_santos', full_name: 'Dr. Santos', role: 'doctor' }]
        };
      }
      return { ok: true, status: 200, json: async () => [] };
    };

    const res = await manager.pullFromSupabase({ mode: 'auto' });
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'full');
    assert.equal(res.inserted, 2);
    assert.equal(manager.mockData.patients.length, 1);
    assert.equal(manager.mockData.patients[0].name, 'Supabase Patient');
    assert.equal(manager.mockData.clinic_users[0].username, 'dr_santos');
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Portal user configuration creates, authenticates, and deletes admin/staff logins', async () => {
  const { manager, dir } = makeTempManager();
  try {
    await manager.savePortalUser({ username: 'admin', fullName: 'Clinic Admin', role: 'admin', password: 'AdminPass123!' });
    await manager.savePortalUser({ username: 'staff1', fullName: 'Front Desk', role: 'staff', password: 'StaffPass123!' });

    const users = await manager.listPortalUsers();
    assert.ok(users.some(u => u.username === 'admin' && u.role === 'admin' && u.hasPassword));
    assert.ok(users.some(u => u.username === 'staff1' && u.role === 'staff' && u.hasPassword));

    const authedAdmin = await manager.authenticatePortalUser('admin', 'AdminPass123!');
    assert.equal(authedAdmin.role, 'admin');
    const badLogin = await manager.authenticatePortalUser('admin', 'wrong');
    assert.equal(badLogin, null);

    await manager.deletePortalUser('staff1');
    const afterDelete = await manager.listPortalUsers();
    assert.equal(afterDelete.some(u => u.username === 'staff1'), false);

    // Local Netlify function shim responds to ping & snapshot without cloud egress
    const snapshot = await manager.buildLocalPortalSnapshot();
    assert.ok(Array.isArray(snapshot.patients));
    assert.ok(Array.isArray(snapshot.users));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Portal sync-record handler persists patient and updates snapshot revision for other browsers', async () => {
  const { manager, dir } = makeTempManager();
  try {
    const { Readable } = require('node:stream');
    const makeRes = () => {
      let body = '';
      return {
        statusCode: 200,
        headers: {},
        setHeader(k, v) { this.headers[k] = v; },
        writeHead(code) { this.statusCode = code; },
        end(chunk) { if (chunk) body += chunk; },
        json() { return JSON.parse(body); }
      };
    };

    const postReq = Readable.from([JSON.stringify({
      type: 'patient',
      action: 'save',
      data: { id: 'pat-lan-1', name: 'MacBook Created Patient', age: '' }
    })]);
    postReq.method = 'POST';
    const postRes = makeRes();
    await manager.handleApiRequest(postReq, postRes, new URL('http://localhost/.netlify/functions/sync-record'));
    assert.equal(postRes.json().ok, true);
    assert.equal(postRes.json().cloudSynced, true);

    const getReq = { method: 'GET' };
    const getRes = makeRes();
    await manager.handleApiRequest(getReq, getRes, new URL('http://localhost/.netlify/functions/sync-snapshot?mode=clinical'));
    const snapJson = getRes.json();
    assert.equal(snapJson.ok, true);
    assert.equal(snapJson.patients.length, 1);
    assert.equal(snapJson.patients[0].name, 'MacBook Created Patient');

    // Inventory, Physical Count, and Dispensing sync via inventory_record
    const invReq = Readable.from([JSON.stringify({
      type: 'inventory_record',
      action: 'save',
      data: {
        collection: 'MedicationLibrary',
        record: { medicineId: 'MED-001', genericName: 'Ferrous Sulfate', status: 'Active' }
      }
    })]);
    invReq.method = 'POST';
    const invRes = makeRes();
    await manager.handleApiRequest(invReq, invRes, new URL('http://localhost/.netlify/functions/sync-record'));
    assert.equal(invRes.json().ok, true);

    // Chart and patient deletions propagate via deletedCharts & deletedPatients
    const delPatReq = Readable.from([JSON.stringify({
      type: 'patient_delete',
      action: 'delete',
      data: { id: 'pat-lan-1' }
    })]);
    delPatReq.method = 'POST';
    const delPatRes = makeRes();
    await manager.handleApiRequest(delPatReq, delPatRes, new URL('http://localhost/.netlify/functions/sync-record'));
    assert.equal(delPatRes.json().ok, true);

    const afterSnapReq = { method: 'GET' };
    const afterSnapRes = makeRes();
    await manager.handleApiRequest(afterSnapReq, afterSnapRes, new URL('http://localhost/.netlify/functions/sync-snapshot?mode=clinical'));
    const afterSnap = afterSnapRes.json();
    assert.equal(afterSnap.patients.length, 0);
    assert.equal(afterSnap.deletedPatients.length, 1);
    assert.equal(afterSnap.deletedPatients[0].id, 'pat-lan-1');
    assert.equal(afterSnap.inventory.MedicationLibrary.length, 1);
    assert.equal(afterSnap.inventory.MedicationLibrary[0].genericName, 'Ferrous Sulfate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pre-import and pre-merge diff previews calculate new vs existing rows accurately', async () => {
  const { manager, dir } = makeTempManager();
  const originalFetch = global.fetch;
  try {
    manager.mockData.patients.push({ id: 'p-1', name: 'Existing Patient', updated_at: '2026-12-05T08:00:00.000Z', last_synced_at: '2026-12-05T08:00:00.000Z' });

    const sqlFile = path.join(dir, 'sample.sql');
    fs.writeFileSync(sqlFile, [
      'COPY public.patients (id, name) FROM stdin;',
      'p-1\tExisting Patient',
      'p-2\tNew Dump Patient',
      '\\.'
    ].join('\n'));

    const importPreview = await manager.previewDumpOrSqlDiff(sqlFile);
    const patRow = importPreview.tables.find(t => t.table === 'patients');
    assert.equal(patRow.localCount, 1);
    assert.equal(patRow.incomingCount, 2);
    assert.equal(patRow.newCount, 1);
    assert.equal(patRow.existingCount, 1);
    assert.deepEqual(importPreview.sampleNewPatients, ['New Dump Patient']);

    await manager.configureSync('https://demo.supabase.co', 'key', false, '18:00');
    global.fetch = async (url) => {
      if (String(url).includes('/rest/v1/patients')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 'p-1', name: 'Existing Patient', updated_at: '2026-12-05T08:00:00.000Z' },
            { id: 'p-3', name: 'Cloud Patient', updated_at: '2026-12-05T09:00:00.000Z' }
          ]
        };
      }
      return { ok: true, status: 200, json: async () => [] };
    };
    const mergePreview = await manager.syncService.previewCloudMerge();
    assert.equal(mergePreview.totalToInsert, 1);
    assert.deepEqual(mergePreview.sampleNewPatients, ['Cloud Patient']);
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Website Monitor publishes doctor availability and syncs Online Booked appointments', async () => {
  const { manager, dir } = makeTempManager();
  const originalFetch = global.fetch;
  const publishedPayloads = [];
  const today = new Date().toISOString().slice(0, 10);

  try {
    await manager.configureSync('https://demo.supabase.co', 'test-service-key', false, '18:00');
    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      if (urlStr.includes('/rest/v1/clinic_settings') && options.method === 'POST') {
        publishedPayloads.push(JSON.parse(options.body));
        return { ok: true, status: 201, json: async () => [] };
      }
      if (urlStr.includes('/rest/v1/appointments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ([
            {
              id: 'appt-web-1',
              patient_id: 'pat-web-1',
              requester_name: 'Synthetic Test Patient',
              appointment_date: today,
              appointment_time: '09:30',
              clinic_location: 'Capiz Doctors Hospital',
              service: 'Prenatal Check-up',
              status: 'Online Booked',
              booking_source: 'website',
              created_by: 'website'
            }
          ])
        };
      }
      if (urlStr.includes('/rest/v1/patients')) {
        return {
          ok: true,
          status: 200,
          json: async () => ([
            {
              id: 'pat-web-1',
              name: 'Synthetic Test Patient',
              contact: '09170000001'
            }
          ])
        };
      }
      return { ok: true, status: 200, json: async () => [] };
    };

    const saveRes = await manager.saveWebsiteSettings({
      doctorOnline: true,
      announcement: 'Clinic open 9 AM to 3 PM today.'
    });
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.supabaseSynced, true);
    assert.equal(publishedPayloads.length, 1);
    assert.equal(publishedPayloads[0][0].key, 'website_booking_settings');
    assert.equal(publishedPayloads[0][0].value.doctorOnline, true);

    const syncRes = await manager.syncWebsiteBookingsNow();
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.totalCount, 1);
    assert.equal(syncRes.todayCount, 1);
    assert.equal(syncRes.summary.bookings[0].patientName, 'Synthetic Test Patient');
    assert.equal(syncRes.summary.bookings[0].status, 'Online Booked');
    assert.equal(manager.mockData.patients.some(p => p.id === 'pat-web-1'), true);
    assert.equal(manager.activity.some(a => a.event === 'Website Booking'), true);

    // Scheduled announcements queue, date blocking closures, auto-expiry, and maxSlots
    const upsertRes = await manager.upsertWebsiteAnnouncement({
      category: 'holiday',
      startDate: '2026-12-25',
      endDate: '2026-12-26',
      message: 'Christmas Holiday Closure'
    });
    assert.equal(upsertRes.settings.scheduledAnnouncements.length, 1);
    assert.equal(upsertRes.settings.closures.some(c => c.startDate === '2026-12-25' && c.endDate === '2026-12-26'), true);

    // Auto-clear expired past announcements
    await manager.upsertWebsiteAnnouncement({
      category: 'vacation',
      startDate: '2020-01-01',
      endDate: '2020-01-02',
      message: 'Expired Notice'
    });
    const refreshedSettings = manager.getWebsiteSettings();
    assert.equal(refreshedSettings.scheduledAnnouncements.some(a => a.message === 'Expired Notice'), false);

    // Update & delete queued announcement
    const annId = refreshedSettings.scheduledAnnouncements[0].id;
    const edited = await manager.upsertWebsiteAnnouncement({
      id: annId,
      category: 'clinic_closed',
      startDate: '2026-12-25',
      endDate: '2026-12-27',
      message: 'Extended Closure'
    });
    assert.equal(edited.settings.scheduledAnnouncements[0].endDate, '2026-12-27');
    const deletedRes = await manager.deleteWebsiteAnnouncement(annId);
    assert.equal(deletedRes.settings.scheduledAnnouncements.length, 0);

    // MaxSlots + daily monitor cache clear for past dates
    const slotSave = await manager.saveWebsiteSettings({ maxSlots: 10 });
    assert.equal(slotSave.settings.maxSlots, 10);
    manager.mockData.appointments.push({
      id: 'appt-past-web',
      patient_id: 'pat-web-1',
      appointment_date: '2020-01-01',
      status: 'Online Booked',
      booking_source: 'website',
      created_by: 'website'
    });
    const summaryBeforeClear = await manager.getWebsiteBookingsSummary();
    assert.equal(summaryBeforeClear.bookings.some(b => b.id === 'appt-past-web'), false);
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Legacy 0.3.2-test clinic_records / obgyne_backup_records dump preview and additive import preserve existing patients', async () => {
  const { manager, dir } = makeTempManager();
  try {
    manager.mockData.patients.push({ id: 'PAT-EXIST-1', name: 'Existing Local Patient' });

    const sqlFile = path.join(dir, 'legacy-032.sql');
    fs.writeFileSync(sqlFile, [
      'COPY public.clinic_records (record_type, record_id, patient_id, data, revision, deleted_at) FROM stdin;',
      'patient\tPAT-EXIST-1\tPAT-EXIST-1\t{"id":"PAT-EXIST-1","name":"Existing Local Patient"}\t1\t\\N',
      'patient\tPAT-TEST-1\tPAT-TEST-1\t{"id":"PAT-TEST-1","name":"Test Patient One","age":28,"contact":"09170000001","recordDate":"2026-12-07"}\t2\t\\N',
      'patient\tPAT-TEST-2\tPAT-TEST-2\t{"id":"PAT-TEST-2","name":"Test Patient Two","age":30,"contact":"09170000002","recordDate":"2026-12-07"}\t3\t\\N',
      'patient\tPAT-TEST-3\tPAT-TEST-3\t{"id":"PAT-TEST-3","name":"Test Patient Three","age":32,"contact":"09170000003","recordDate":"2026-12-07"}\t4\t\\N',
      'chart\tCHT-TEST-1\tPAT-TEST-1\t{"id":"CHT-TEST-1","patientId":"PAT-TEST-1","visitId":"VST-TEST-1","type":"initialVisit","visitDate":"2026-12-07","data":{"complaint":"Checkup\\\\nLine2"}}\t5\t\\N',
      'appointment\tAPT-TEST-1\tPAT-TEST-1\t{"id":"APT-TEST-1","patientId":"PAT-TEST-1","appointmentDate":"2026-12-08","status":"Scheduled"}\t6\t\\N',
      'patient\tPAT-DEL-1\tPAT-DEL-1\t{"id":"PAT-DEL-1","name":"Deleted Old Patient"}\t7\t2026-12-01 00:00:00+00',
      '\\.'
    ].join('\n'));

    const preview = await manager.previewDumpOrSqlDiff(sqlFile);
    assert.equal(preview.isLegacyClinicRecords, true);
    const patRow = preview.tables.find(t => t.table === 'patients');
    assert.equal(patRow.localCount, 1);
    assert.equal(patRow.incomingCount, 4);
    assert.equal(patRow.newCount, 3);
    assert.equal(patRow.existingCount, 1);
    assert.deepEqual(preview.sampleNewPatients, ['Test Patient One', 'Test Patient Two', 'Test Patient Three']);

    const imported = await manager.importLegacyClinicBackup(sqlFile);
    assert.equal(imported.ok, true);
    assert.equal(imported.insertedPatients, 3);
    assert.equal(imported.insertedVisits, 1);
    assert.equal(imported.insertedCharts, 1);
    assert.equal(imported.insertedAppointments, 1);
    assert.equal(manager.mockData.patients.length, 4);
    assert.equal(manager.mockData.clinical_documents[0].data.complaint, 'Checkup\nLine2');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('syncIncremental strips local-only columns, formats Manila dates, recovers from PGRST204, and loops batches >200', async () => {
  const { manager, dir } = makeTempManager();
  const originalFetch = global.fetch;
  const uploads = [];

  try {
    await manager.configureSync('https://demo.supabase.co', 'secret-token', false, '14:00');

    // Populate 220 patients + 210 clinical_documents with local-only fields and pg-style Date object
    for (let i = 1; i <= 220; i += 1) {
      manager.mockData.patients.push({
        id: `p-${i}`,
        name: `Synthetic Patient ${i}`,
        record_date: new Date('2026-12-07T16:00:00.000Z'), // 2026-12-08 in Manila UTC+8
        last_visit_date: '2026-12-08',
        last_synced_at: null,
        updated_at: '2026-12-08T05:00:00.000Z'
      });
    }
    manager.mockData.appointments.push({
      id: 'apt-1',
      patient_id: 'p-1',
      patient_name: 'Synthetic Patient 1',
      queue_number: 1,
      appointment_date: '2026-12-08',
      booking_source: 'clinic',
      last_synced_at: null,
      updated_at: '2026-12-08T05:00:00.000Z'
    });
    for (let i = 1; i <= 210; i += 1) {
      manager.mockData.clinical_documents.push({
        id: `doc-${i}`,
        patient_id: `p-${(i % 220) + 1}`,
        document_type: 'Prescription',
        last_synced_at: null,
        updated_at: '2026-12-08T05:00:00.000Z'
      });
    }

    let simulatedApptMissingCol = false;
    global.fetch = async (url, options = {}) => {
      const urlStr = String(url);
      const body = JSON.parse(options.body || '[]');
      if (urlStr.includes('/rest/v1/appointments') && !simulatedApptMissingCol && body[0] && 'booking_source' in body[0]) {
        simulatedApptMissingCol = true;
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ code: 'PGRST204', message: "Could not find the 'booking_source' column of 'appointments' in the schema cache" })
        };
      }
      uploads.push({ table: urlStr.split('/rest/v1/')[1], count: body.length, sample: body[0] });
      return { ok: true, status: 201, text: async () => '' };
    };

    const res = await manager.syncAppointments();
    assert.equal(res.ok, true);
    assert.equal(res.synced, 431);
    assert.equal(res.perTable.patients, 220);
    assert.equal(res.perTable.appointments, 1);
    assert.equal(res.perTable.clinical_documents, 210);

    // Verify all 220 patients uploaded BEFORE clinical_documents, across 2 batches (200 + 20)
    assert.equal(uploads[0].table, 'patients');
    assert.equal(uploads[0].count, 200);
    assert.equal(uploads[1].table, 'patients');
    assert.equal(uploads[1].count, 20);
    assert.equal('last_synced_at' in uploads[0].sample, false);
    assert.equal('last_visit_date' in uploads[0].sample, false);
    assert.equal(uploads[0].sample.record_date, '2026-12-08');

    // Appointments stripped local-only fields and recovered from PGRST204 on booking_source
    const apptUpload = uploads.find(u => u.table === 'appointments');
    assert.ok(apptUpload);
    assert.equal('patient_name' in apptUpload.sample, false);
    assert.equal('queue_number' in apptUpload.sample, false);
    assert.equal('booking_source' in apptUpload.sample, false);

    // Every pending record is now marked synced locally
    const statusAfter = await manager.syncService.getStatus();
    assert.equal(statusAfter.pending, 0);
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
