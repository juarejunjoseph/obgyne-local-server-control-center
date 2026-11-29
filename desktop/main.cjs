const { app, BrowserWindow, dialog, ipcMain, safeStorage } = require('electron');
const { networkInterfaces, hostname } = require('node:os');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { postgresController } = require('./postgres.cjs');
const { hostSettings } = require('./settings.cjs');
const { createUpdateManager } = require('./updates.cjs');
const { NsisUpdater } = require('electron-updater');

const webPort = 8780;
const mainPage = path.join(__dirname, 'index.html');
const project = path.join(__dirname, '..');
const timeZone = 'Asia/Manila';
let window;
let pg;
let settings;
let pool;
let clinic;
let sync;
let stopSchedule;
let operation;
let sqlImportPreview;
let updates;
let clinicVersion = '';
let updateBackupPath = '';
let startupError = '';
let quitting = false;
let shuttingDown = false;

function privateAddresses() {
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) => entries
    .filter(({ internal, family, address }) => !internal && family === 'IPv4' &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address))
    .map(({ address }) => ({ name, address, url: 'http://' + address + ':' + webPort + '/clinic' })));
}

function exclusive(task) {
  if (operation) throw new Error('Another host operation is in progress. Try again when it finishes.');
  const running = Promise.resolve().then(task);
  operation = running;
  return running.finally(() => {
    if (operation === running) operation = undefined;
  });
}

async function openServices() {
  const { createClinicServer } = require('../backend/server.cjs');
  const { createCloudSync } = require('../cloud/sync.cjs');
  pool = await pg.start();
  clinic = await createClinicServer({
    pool,
    clinicRoot: path.join(project, 'clinic'),
    host: '0.0.0.0',
    port: webPort,
    privateLan: true,
  });
  sync = createCloudSync({
    pool,
    importRecords: require('../backend/database.cjs').importRecords,
    normalizeRecord: require('../backend/database.cjs').normalizeRecord,
  });
  stopSchedule = sync.startSchedule({
    timeZone,
    getSettings: () => settings.cloud({ includeCredential: true }),
  });
  startupError = '';
}

async function closeServices() {
  await stopSchedule?.();
  stopSchedule = undefined;
  sync = undefined;
  await clinic?.close();
  clinic = undefined;
}

async function stopHost() {
  sqlImportPreview = undefined;
  await closeServices();
  await pg?.stop();
  pool = undefined;
}

async function startHost() {
  if (clinic) return;
  try {
    await openServices();
  } catch (error) {
    startupError = error.message;
    await stopHost().catch((cleanupError) => console.error(cleanupError));
    throw error;
  }
}

function requireService(service) {
  if (!service) throw new Error('Start the local clinic server first.');
  return service;
}

async function status() {
  const local = await clinic?.status();
  return {
    host: hostname(),
    addresses: privateAddresses(),
    localUrl: 'http://127.0.0.1:' + webPort + '/clinic',
    running: Boolean(local?.running),
    databaseRunning: Boolean(pool),
    connectedComputers: local?.connectedComputers || [],
    accountCount: local?.accountCount || 0,
    busy: Boolean(operation),
    startupError,
    cloud: await sync?.status(),
    clinicVersion,
    updates: updates && { ...await updates.status(), backupPath: updateBackupPath },
  };
}

async function installUpdate() {
  const wasRunning = Boolean(clinic);
  const recover = async () => {
    quitting = false;
    shuttingDown = false;
    if (wasRunning) await startHost();
    else await stopHost();
  };
  return updates.install({
    backup: async () => {
      try {
        // Close clinic access before the snapshot so no new records can be saved during installation.
        await closeServices();
        pool = await pg.start();
        const recovery = path.join(app.getPath('userData'), 'recovery');
        await fs.mkdir(recovery, { recursive: true });
        const filePath = path.join(recovery, 'before-update-' + app.getVersion() + '-' + Date.now() + '.dump');
        const { createBackup } = require('../backend/backup.cjs');
        await createBackup({ binDir: pg.binDir, connection: pg.connection, filePath });
        updateBackupPath = filePath;
        return true;
      } catch (error) {
        await recover();
        throw error;
      }
    },
    stop: async () => {
      await stopHost();
      // quitAndInstall schedules app.quit; all services are already stopped here.
      quitting = true;
    },
    recover,
  });
}

const actions = {
  status,
  'server:start': () => exclusive(startHost),
  'server:stop': () => exclusive(stopHost),
  'updates:settings': () => updates.settings(),
  'updates:save': (payload) => exclusive(() => updates.saveSettings(payload)),
  'updates:check': () => exclusive(() => updates.check()),
  'updates:download': () => exclusive(() => updates.download()),
  'updates:install': () => exclusive(installUpdate),
  'accounts:list': () => requireService(clinic).listAccounts(),
  'accounts:create': (payload) => exclusive(() => requireService(clinic).createAccount(payload)),
  'accounts:password': (payload) => exclusive(() => requireService(clinic).updateAccountPassword(payload)),
  'cloud:settings': () => settings.cloud(),
  'cloud:save': (payload) => exclusive(() => settings.saveCloud(payload)),
  'cloud:check': () => exclusive(async () => requireService(sync).checkConnection(await settings.cloud({ includeCredential: true }))),
  'cloud:upload': () => exclusive(async () => requireService(sync).upload(await settings.cloud({ includeCredential: true }))),
  'cloud:preview': () => exclusive(async () => requireService(sync).previewDownload(await settings.cloud({ includeCredential: true }))),
  'cloud:apply': (token) => exclusive(async () => {
    const result = await requireService(sync).applyDownload(token);
    await requireService(clinic).notifyChange();
    return result;
  }),
  'backup:create': () => exclusive(async () => {
    requireService(clinic);
    const date = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const choice = await dialog.showSaveDialog(window, {
      title: 'Save local PostgreSQL backup',
      defaultPath: 'OB-Gyne-' + date + '.dump',
      filters: [{ name: 'PostgreSQL backup', extensions: ['dump'] }],
    });
    if (choice.canceled) return null;
    const { createBackup } = require('../backend/backup.cjs');
    const filePath = path.extname(choice.filePath) ? choice.filePath : choice.filePath + '.dump';
    await createBackup({ binDir: pg.binDir, connection: pg.connection, filePath });
    return filePath;
  }),
  'backup:restore': () => exclusive(async () => {
    requireService(clinic);
    const choice = await dialog.showOpenDialog(window, {
      title: 'Open a trusted Control Center PostgreSQL backup',
      properties: ['openFile'],
      filters: [{ name: 'PostgreSQL backup', extensions: ['dump'] }],
    });
    if (choice.canceled) return null;
    const confirmed = await dialog.showMessageBox(window, {
      type: 'warning',
      title: 'Restore the local database',
      message: 'Restore the database from this backup?',
      detail: 'This replaces current local records, accounts and the upload queue. A recovery copy will be saved first. Staff sessions will be signed out. Use a backup created by this Control Center.',
      buttons: ['Cancel', 'Restore database'],
      defaultId: 0,
      cancelId: 0,
    });
    if (confirmed.response !== 1) return null;
    sqlImportPreview = undefined;
    const { createBackup, restoreBackup } = require('../backend/backup.cjs');
    const recoveryDir = path.join(app.getPath('userData'), 'recovery');
    await fs.mkdir(recoveryDir, { recursive: true });
    const filePath = choice.filePaths[0];
    const recoveryCopy = path.join(recoveryDir, 'before-restore-' + Date.now() + '.dump');
    const backupOptions = { binDir: pg.binDir, connection: pg.connection };
    await closeServices();
    try {
      await createBackup({ ...backupOptions, filePath: recoveryCopy });
      await restoreBackup({ ...backupOptions, filePath });
    } finally {
      await startHost();
    }
    return { filePath, recoveryCopy };
  }),
  'import:preview': () => exclusive(async () => {
    requireService(clinic);
    sqlImportPreview = undefined;
    if ((await pool.query('SELECT 1 FROM clinic_records LIMIT 1')).rowCount) {
      throw new Error('SQL import requires an empty local clinic database. Existing records will not be replaced.');
    }
    const choice = await dialog.showOpenDialog(window, {
      title: 'Select the five Supabase SQL exports or one combined export',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Supabase SQL exports', extensions: ['sql'] }],
    });
    if (choice.canceled) return null;
    if (!choice.filePaths.length || choice.filePaths.length > 5) throw new Error('Select up to five SQL export files.');
    const sources = [];
    let totalBytes = 0;
    for (const filePath of choice.filePaths) {
      const stat = await fs.stat(filePath);
      totalBytes += stat.size;
      if (!stat.isFile() || totalBytes > 50 * 1024 * 1024) throw new Error('SQL exports must be files totaling no more than 50 MB.');
      sources.push({ name: path.basename(filePath), sql: await fs.readFile(filePath, 'utf8') });
    }
    const prepared = require('../backend/supabase-import.cjs').prepareSupabaseImport(sources);
    const token = randomUUID();
    sqlImportPreview = { ...prepared, token, expiresAt: Date.now() + 10 * 60 * 1000 };
    return { token, counts: prepared.counts, diagnostics: prepared.diagnostics, total: prepared.records.length };
  }),
  'import:apply': (token) => exclusive(async () => {
    requireService(clinic);
    const prepared = sqlImportPreview;
    if (!prepared || prepared.token !== token || prepared.expiresAt < Date.now()) {
      throw new Error('Select and preview the SQL exports again before importing.');
    }
    sqlImportPreview = undefined;
    const recoveryDir = path.join(app.getPath('userData'), 'recovery');
    await fs.mkdir(recoveryDir, { recursive: true });
    const recoveryCopy = path.join(recoveryDir, 'before-sql-import-' + Date.now() + '.dump');
    const { createBackup } = require('../backend/backup.cjs');
    await closeServices();
    let imported;
    let importError;
    try {
      await createBackup({ binDir: pg.binDir, connection: pg.connection, filePath: recoveryCopy });
      const result = await require('../backend/database.cjs').importRecords(pool, prepared.records);
      imported = { ...result, recoveryCopy, counts: prepared.counts };
    } catch (error) {
      importError = error;
    }
    let restartError;
    try {
      await startHost();
    } catch (error) {
      restartError = error.message;
    }
    if (importError) {
      if (restartError) throw new Error(`${importError.message} The server could not restart: ${restartError}`);
      throw importError;
    }
    return { ...imported, restartError };
  }),
};

async function createWindow() {
  window = new BrowserWindow({
    width: 1120,
    height: 860,
    minWidth: 650,
    minHeight: 560,
    title: 'OB-Gyne Server Control Center',
    backgroundColor: '#f2f6f6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  await window.loadFile(mainPage);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window?.isDestroyed()) {
      window?.restore();
      window?.focus();
    }
  });

  app.whenReady().then(async () => {
    settings = hostSettings(app.getPath('userData'), safeStorage);
    const clinicSource = await fs.readFile(path.join(project, 'clinic', 'app.js'), 'utf8');
    clinicVersion = clinicSource.match(/\bAPP_VERSION\s*=\s*['"]([^'"]+)['"]/)?.[1] || 'Unknown';
    updates = createUpdateManager({ app, safeStorage, createUpdater: (feed) => new NsisUpdater(feed) });
    const bundledRoot = app.isPackaged ? process.resourcesPath : path.join(project, 'runtime');
    pg = postgresController({
      binDir: process.env.OBGYNE_POSTGRES_BIN || path.join(bundledRoot, 'postgres', 'bin'),
      dataDir: path.join(app.getPath('userData'), 'postgres-data'),
      credentialStore: settings.postgres,
    });

    for (const [name, action] of Object.entries(actions)) {
      ipcMain.handle('control:' + name, (event, payload) => {
        if (event.sender !== window?.webContents ||
            event.senderFrame?.url !== pathToFileURL(mainPage).href) {
          throw new Error('This operation is only available in the Control Center.');
        }
        return action(payload);
      });
    }
    const { shell } = require('electron');
    ipcMain.handle('control:open-clinic', (event) => {
      if (event.sender !== window?.webContents || event.senderFrame?.url !== pathToFileURL(mainPage).href) return;
      requireService(clinic);
      return shell.openExternal('http://127.0.0.1:' + webPort + '/clinic');
    });
    const startup = exclusive(startHost).catch((error) => console.error('Local server startup:', error.message));
    await createWindow();
    await startup;
    if ((await updates.settings()).checkOnStartup) {
      void exclusive(() => updates.check()).catch(() => {});
    }
  }).catch((error) => {
    dialog.showErrorBox('Control Center startup', error.message);
    app.quit();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (shuttingDown) return;
    shuttingDown = true;
    void (async () => {
      await operation?.catch(() => {});
      await updates?.settle();
      await stopHost();
    })().catch((error) => console.error('Local server shutdown:', error.message)).finally(() => {
      quitting = true;
      app.quit();
    });
  });
}
