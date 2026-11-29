'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createUpdateManager } = require('../desktop/updates.cjs');

const desktop = path.join(__dirname, '..', 'desktop');

// Run the actual Electron entry point without starting Electron or a database.
// Only external process, network, and UI boundaries are replaced; lifecycle and
// update-manager logic execute unchanged.
async function fixture(t, { running = true, backupError, installError, backupWait, recoveryWait } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'obgyne-update-integration-'));
  const events = [];
  const handlers = new Map();
  let databaseRunning = running;
  let preventedQuit = false;
  let harness;
  const app = {
    isPackaged: true,
    getPath: () => root,
    getVersion: () => '0.3.0-test',
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}),
    on: (name, handler) => handlers.set(name, handler),
    quit() {
      events.push('app:quit');
      handlers.get('before-quit')?.({ preventDefault() { preventedQuit = true; } });
    },
  };
  const pool = {};
  const pg = {
    binDir: '/mock/postgres/bin',
    connection: { host: '127.0.0.1', database: 'clinic' },
    async start() { events.push('database:start'); databaseRunning = true; return pool; },
    async stop() { events.push('database:stop'); databaseRunning = false; },
  };
  const clinic = () => ({
    close: async () => { events.push('clinic:close'); },
    status: async () => ({ running: true, accountCount: 2, connectedComputers: [] }),
  });
  const schedule = () => async () => { events.push('schedule:stop'); };
  const cloud = () => ({
    startSchedule() { events.push('schedule:start'); return schedule(); },
    status: async () => ({}),
  });
  class FakeUpdater extends EventEmitter {
    async checkForUpdates() { this.emit('update-available', { version: '0.3.1-test' }); }
    async downloadUpdate() { this.emit('update-downloaded', { version: '0.3.1-test' }); }
    quitAndInstall(silent, runAfter) {
      events.push('installer:start');
      assert.equal(silent, false);
      assert.equal(runAfter, true);
      assert.equal(databaseRunning, false, 'PostgreSQL must stop before the installer starts');
      assert.equal(harness.state().running, false, 'clinic access must remain closed during installation');
      if (installError) throw installError;
      app.quit();
    }
  }
  const updater = new FakeUpdater();
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value),
    decryptString: value => value.toString(),
  };
  const manager = createUpdateManager({
    app, root, safeStorage, platform: 'win32', createUpdater: () => updater,
  });
  const dependencies = {
    electron: { app, BrowserWindow: class {}, dialog: {}, ipcMain: {}, safeStorage },
    'electron-updater': { NsisUpdater: FakeUpdater },
    './postgres.cjs': { postgresController: () => pg },
    './settings.cjs': { hostSettings: () => ({}) },
    './updates.cjs': { createUpdateManager },
    '../backend/server.cjs': {
      async createClinicServer() {
        events.push('clinic:open');
        if (recoveryWait) await recoveryWait;
        return clinic();
      },
    },
    '../cloud/sync.cjs': { createCloudSync: cloud },
    '../backend/database.cjs': { importRecords() {}, normalizeRecord() {} },
    '../backend/backup.cjs': {
      async createBackup(options) {
        events.push('backup:create');
        assert.equal(harness.state().running, false, 'pause clinic writes before taking a backup');
        assert.equal(databaseRunning, true, 'backup needs a running PostgreSQL database');
        assert.equal(options.binDir, pg.binDir);
        assert.equal(options.connection, pg.connection);
        assert.equal(path.dirname(options.filePath), path.join(root, 'recovery'));
        if (backupWait) await backupWait;
        if (backupError) throw backupError;
      },
    },
  };
  const context = {
    __dirname: desktop,
    process,
    console,
    require(name) {
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      if (name.startsWith('node:')) return require(name);
      throw new Error('Unexpected entry-point dependency: ' + name);
    },
  };
  const source = await fs.readFile(path.join(desktop, 'main.cjs'), 'utf8');
  vm.runInNewContext(source + `\n;globalThis.integrationHarness = {
    actions,
    initialize(value) {
      pg = value.pg; pool = value.pool; clinic = value.clinic;
      sync = value.sync; stopSchedule = value.stopSchedule; updates = value.updates;
      settings = { cloud: () => ({}) };
    },
    state() { return { running: Boolean(clinic), databaseRunning: Boolean(pool),
      quitting, shuttingDown, busy: Boolean(operation), updateBackupPath }; }
  };`, context, { filename: path.join(desktop, 'main.cjs') });
  harness = context.integrationHarness;
  harness.initialize({
    pg, pool: running ? pool : undefined, clinic: running ? clinic() : undefined,
    sync: running ? cloud() : undefined, stopSchedule: running ? schedule() : undefined,
    updates: manager,
  });
  await manager.check();
  await manager.download();
  t.after(async () => { manager.dispose(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, events, app, updater, manager, harness, preventedQuit: () => preventedQuit,
    databaseRunning: () => databaseRunning };
}

test('installation pauses clinic access, saves a backup, stops PostgreSQL, then quits for installation', async t => {
  const f = await fixture(t);
  const result = await f.harness.actions['updates:install']();
  assert.equal(result.phase, 'installing');
  assert.deepEqual(f.events, [
    'schedule:stop', 'clinic:close', 'database:start', 'backup:create',
    'database:stop', 'installer:start', 'app:quit',
  ]);
  assert.equal(f.preventedQuit(), false, 'before-quit must allow the updater to exit without waiting on itself');
  assert.equal(f.harness.state().quitting, true);
  assert.match(f.harness.state().updateBackupPath, /before-update-0\.3\.0-test-\d+\.dump$/);
});

test('a failed backup restores a running clinic and never stops for or starts the installer', async t => {
  const f = await fixture(t, { backupError: new Error('disk full') });
  const result = await f.harness.actions['updates:install']();
  assert.equal(result.phase, 'downloaded');
  assert.match(result.error, /Backup failed/);
  assert.deepEqual(f.events, [
    'schedule:stop', 'clinic:close', 'database:start', 'backup:create',
    'database:start', 'clinic:open', 'schedule:start',
  ]);
  assert.equal(f.harness.state().running, true);
  assert.equal(f.harness.state().quitting, false);
  assert.equal(f.harness.state().busy, false);
  assert.equal(f.harness.state().updateBackupPath, '');
});

test('a failed backup returns an initially stopped host to its stopped state', async t => {
  const f = await fixture(t, { running: false, backupError: new Error('disk full') });
  await f.harness.actions['updates:install']();
  assert.deepEqual(f.events, ['database:start', 'backup:create', 'database:stop']);
  assert.equal(f.harness.state().running, false);
  assert.equal(f.harness.state().databaseRunning, false);
  assert.equal(f.databaseRunning(), false);
  assert.equal(f.harness.state().quitting, false);
});

test('synchronous installer failure restarts a previously running clinic', async t => {
  const f = await fixture(t, { installError: new Error('installer could not launch') });
  const result = await f.harness.actions['updates:install']();
  assert.equal(result.phase, 'error');
  assert.deepEqual(f.events, [
    'schedule:stop', 'clinic:close', 'database:start', 'backup:create',
    'database:stop', 'installer:start', 'database:start', 'clinic:open', 'schedule:start',
  ]);
  assert.equal(f.harness.state().running, true);
  assert.equal(f.databaseRunning(), true);
  assert.equal(f.harness.state().quitting, false);
});

test('asynchronous updater failure preserves a previously stopped host', async t => {
  const f = await fixture(t, { running: false });
  // An updater can report a launch error after quitAndInstall has returned.
  f.updater.quitAndInstall = () => { f.events.push('installer:start'); };
  await f.harness.actions['updates:install']();
  assert.equal(f.harness.state().quitting, true);
  f.updater.emit('error', new Error('installer could not launch'));
  for (let tries = 0; tries < 20 && f.harness.state().quitting; tries++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal((await f.manager.status()).phase, 'error');
  assert.equal(f.harness.state().running, false);
  assert.equal(f.harness.state().databaseRunning, false);
  assert.equal(f.databaseRunning(), false);
  assert.equal(f.harness.state().quitting, false);
  assert.ok(!f.events.includes('clinic:open'));
});

test('quitting during asynchronous installer recovery waits, then closes the recovered clinic', async t => {
  let release;
  const recoveryWait = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { recoveryWait });
  f.updater.quitAndInstall = () => { f.events.push('installer:start'); };
  await f.harness.actions['updates:install']();
  f.updater.emit('error', new Error('installer could not launch'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.harness.state().quitting, false);
  assert.equal(f.harness.state().running, false, 'recovery is still opening clinic access');
  assert.equal(f.databaseRunning(), true);
  try {
    f.app.quit();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.preventedQuit(), true);
    assert.equal(f.databaseRunning(), true, 'shutdown waits for pending recovery to finish');
  } finally {
    release();
  }
  await f.manager.settle();
  for (let tries = 0; tries < 20 && !f.harness.state().quitting; tries++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(f.events.slice(-6), [
    'app:quit', 'schedule:start', 'schedule:stop', 'clinic:close', 'database:stop', 'app:quit',
  ]);
  assert.equal(f.harness.state().quitting, true);
  assert.equal(f.harness.state().running, false);
  assert.equal(f.harness.state().databaseRunning, false);
  assert.equal(f.databaseRunning(), false);
});

test('installation excludes competing host operations while the backup is pending', async t => {
  let release;
  const backupWait = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { backupWait });
  const installation = f.harness.actions['updates:install']();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.harness.state().busy, true);
  assert.throws(() => f.harness.actions['server:start'](), /Another host operation/);
  assert.throws(() => f.harness.actions['server:stop'](), /Another host operation/);
  release();
  await installation;
  assert.equal(f.harness.state().busy, false);
});

test('the renderer update controls are exposed by preload and route to real main actions', async t => {
  const f = await fixture(t);
  let exposed;
  const calls = [];
  const preload = await fs.readFile(path.join(desktop, 'preload.cjs'), 'utf8');
  vm.runInNewContext(preload, {
    require: () => ({
      contextBridge: { exposeInMainWorld: (name, api) => { assert.equal(name, 'host'); exposed = api; } },
      ipcRenderer: { invoke: (channel, payload) => { calls.push([channel, payload]); } },
    }),
  });
  const renderer = await fs.readFile(path.join(desktop, 'renderer.js'), 'utf8');
  const used = new Set([...renderer.matchAll(/\bcontrol\.([A-Za-z]\w*)\s*\(/g)].map(match => match[1]));
  for (const name of used) assert.equal(typeof exposed[name], 'function', `renderer control ${name} is exposed`);
  const updateControls = {
    updateSettings: 'updates:settings', saveUpdateSettings: 'updates:save',
    checkUpdates: 'updates:check', downloadUpdate: 'updates:download', installUpdate: 'updates:install',
  };
  for (const [method, action] of Object.entries(updateControls)) {
    assert.ok(used.has(method), `renderer uses ${method}`);
    assert.equal(typeof f.harness.actions[action], 'function', `${action} exists in the main process`);
    const payload = { test: method };
    exposed[method](payload);
    assert.deepEqual(calls.at(-1), ['control:' + action, payload]);
  }
});
