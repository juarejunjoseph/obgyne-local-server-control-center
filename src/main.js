const { app, BrowserWindow, ipcMain, shell, dialog, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { ServerManager } = require('./server-manager');

let mainWindow;
let studioWindow = null;
let manager;
let tray = null;
let isQuitting = false;

function openDatabaseStudioWindow() {
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.show();
    studioWindow.focus();
    return studioWindow;
  }

  studioWindow = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'Database Studio — OB-Gyne Local Server',
    backgroundColor: '#f3f6f7',
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    show: false
  });

  studioWindow.loadFile(path.join(__dirname, 'studio.html'));
  studioWindow.once('ready-to-show', () => studioWindow.show());
  studioWindow.on('closed', () => {
    studioWindow = null;
  });
  return studioWindow;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: 'OB-Gyne Server Control Center',
    backgroundColor: '#f4f7f8',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    show: false
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', async (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      updateTrayMenu();
    }
  });
}

function createTray() {
  // Create a simple tray icon
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  let icon;
  if (fs.existsSync(iconPath)) {
    icon = nativeImage.createFromPath(iconPath);
  } else {
    // Create a simple fallback icon
    icon = nativeImage.createEmpty();
  }

  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('OB-Gyne Server Control Center');
  updateTrayMenu();

  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
    }
  });
}

function updateTrayMenu() {
  if (!tray || !manager) return;

  const status = manager.statusSync ? manager.statusSync() : {
    portal: { running: false },
    database: { connected: false }
  };

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Dashboard',
      click: () => {
        if (mainWindow) mainWindow.show();
      }
    },
    { type: 'separator' },
    {
      label: status.portal.running ? 'Stop Portal' : 'Start Portal',
      click: async () => {
        if (status.portal.running) {
          await manager.stopPortal();
        } else {
          await manager.startPostgreSQL();
          await manager.startPortal();
        }
        updateTrayMenu();
      }
    },
    {
      label: status.database.connected ? 'Stop Database' : 'Start Database',
      click: async () => {
        if (status.database.connected) {
          await manager.stopPostgreSQL();
        } else {
          await manager.startPostgreSQL();
        }
        updateTrayMenu();
      }
    },
    { type: 'separator' },
    {
      label: 'Open Portal',
      click: () => {
        shell.openExternal(`http://${manager.mdnsHostname}:${manager.portalPort}/clinic`);
      }
    },
    {
      label: 'Open Database Studio',
      click: () => {
        openDatabaseStudioWindow();
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
}

app.whenReady().then(async () => {
  manager = new ServerManager({
    portalPort: 8780,
    databasePort: 5432,
    dataDirectory: app.getPath('userData'),
    mdnsHostname: 'obgyne-clinic.local'
  });

  createWindow();
  createTray();

  // Start PostgreSQL first, then portal
  try {
    await manager.startPostgreSQL();
    await manager.startPortal();
    updateTrayMenu();
  } catch (error) {
    manager.log('Error', error.message);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  // Don't quit - keep running in background
  // Only stop the portal, keep PostgreSQL running
  if (manager) await manager.stopPortal();
  // Don't call app.quit() - keep the tray running
});

app.on('before-quit', async () => {
  isQuitting = true;
  if (manager) {
    await manager.stopPortal();
    await manager.stopPostgreSQL();
  }
});

// IPC handlers
ipcMain.handle('server:status', () => manager.status());
ipcMain.handle('server:start', async () => {
  await manager.startPostgreSQL();
  const result = await manager.startPortal();
  updateTrayMenu();
  return result;
});
ipcMain.handle('server:stop', async () => {
  const result = await manager.stopPortal();
  updateTrayMenu();
  return result;
});
ipcMain.handle('server:restart', async () => {
  await manager.stopPortal();
  const result = await manager.startPortal();
  updateTrayMenu();
  return result;
});
ipcMain.handle('server:openPortal', async () => {
  await shell.openExternal(`http://127.0.0.1:${manager.portalPort}/clinic`);
  return true;
});

// Database Studio window & IPC
ipcMain.handle('studio:open', () => {
  openDatabaseStudioWindow();
  return true;
});
ipcMain.handle('studio:listTables', () => manager.studio.listTables());
ipcMain.handle('studio:queryTable', (_event, opts) => manager.studio.queryTable(opts));
ipcMain.handle('studio:updateCell', (_event, opts) => manager.studio.updateCell(opts));
ipcMain.handle('studio:insertRow', (_event, opts) => manager.studio.insertRow(opts));
ipcMain.handle('studio:deleteRows', (_event, opts) => manager.studio.deleteRows(opts));
ipcMain.handle('studio:runSql', (_event, opts) => manager.studio.runSql(opts));

// PostgreSQL controls
ipcMain.handle('database:start', async () => {
  const result = await manager.startPostgreSQL();
  updateTrayMenu();
  return result;
});
ipcMain.handle('database:stop', async () => {
  const result = await manager.stopPostgreSQL();
  updateTrayMenu();
  return result;
});
ipcMain.handle('database:stats', () => manager.getDatabaseStats());
ipcMain.handle('database:configure', (_event, opts) => manager.configurePostgreSQLCredentials(opts));

// Clinic Portal User Configuration
ipcMain.handle('users:list', () => manager.listPortalUsers());
ipcMain.handle('users:save', (_event, opts) => manager.savePortalUser(opts));
ipcMain.handle('users:delete', (_event, id) => manager.deletePortalUser(id));

// Backup/Restore
ipcMain.handle('backup:create', () => manager.createBackup());
ipcMain.handle('backup:createTest', () => manager.createTestBackup());
ipcMain.handle('backup:showFolder', async () => {
  const folder = path.join(app.getPath('userData'), 'backups');
  await shell.openPath(folder);
  return folder;
});
ipcMain.handle('backup:restore', async (_event, backupFile) => {
  return manager.restoreBackup(backupFile);
});
ipcMain.handle('backup:exportSql', async () => {
  const created = await manager.createBackup();
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export SQL Backup',
    defaultPath: path.basename(created),
    filters: [{ name: 'SQL Files', extensions: ['sql'] }]
  });
  if (!canceled && filePath) {
    fs.copyFileSync(created, filePath);
    return filePath;
  }
  return created;
});
ipcMain.handle('backup:importSql', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import SQL or PostgreSQL Dump',
    properties: ['openFile'],
    filters: [
      { name: 'Database Backups (*.dump, *.sql)', extensions: ['dump', 'sql', 'backup'] },
      { name: 'PostgreSQL Dump (*.dump)', extensions: ['dump', 'backup'] },
      { name: 'SQL Files (*.sql)', extensions: ['sql'] }
    ]
  });
  if (canceled || !filePaths.length) return { canceled: true };
  await manager.restoreBackup(filePaths[0]);
  return { ok: true, file: filePaths[0] };
});
ipcMain.handle('backup:pickAndPreview', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Select SQL or PostgreSQL Dump to Preview',
    properties: ['openFile'],
    filters: [
      { name: 'Database Backups (*.dump, *.sql)', extensions: ['dump', 'sql', 'backup'] },
      { name: 'PostgreSQL Dump (*.dump)', extensions: ['dump', 'backup'] },
      { name: 'SQL Files (*.sql)', extensions: ['sql'] }
    ]
  });
  if (canceled || !filePaths.length) return { canceled: true };
  const preview = await manager.previewDumpOrSqlDiff(filePaths[0]);
  return { canceled: false, preview };
});
ipcMain.handle('backup:importLegacy', (_event, filePath) => manager.importLegacyClinicBackup(filePath));
ipcMain.handle('backup:list', async () => {
  const folder = path.join(app.getPath('userData'), 'backups');
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder)
    .filter(f => f.endsWith('.sql') || f.endsWith('.dump') || f.endsWith('.backup') || f.endsWith('.json'))
    .map(f => ({ name: f, path: path.join(folder, f), mtime: fs.statSync(path.join(folder, f)).mtime }))
    .sort((a, b) => b.mtime - a.mtime);
});

// Portal updates (https://github.com/juarejunjoseph/obgyne-supabase.git)
ipcMain.handle('update:info', () => manager.getPortalVersionInfo());
ipcMain.handle('update:check', () => manager.checkPortalUpdates());
ipcMain.handle('update:apply', () => manager.applyPortalUpdate());

// Incremental Supabase Sync & Conflict Resolution
ipcMain.handle('sync:status', () => manager.getSyncStatus());
ipcMain.handle('sync:configure', async (_event, endpoint, token, scheduleEnabled, scheduleTime) => {
  return manager.configureSync(endpoint, token, scheduleEnabled, scheduleTime);
});
ipcMain.handle('sync:now', () => manager.syncAppointments());
ipcMain.handle('sync:pending', () => manager.getPendingAppointments());
ipcMain.handle('sync:restoreOrMerge', async (_event, opts) => {
  return manager.restoreOrMergeCloud(opts);
});
ipcMain.handle('sync:pullFromCloud', async (_event, opts) => {
  return manager.pullFromSupabase(opts);
});
ipcMain.handle('sync:previewMerge', () => manager.syncService.previewCloudMerge());
ipcMain.handle('sync:conflicts', () => manager.listSyncConflicts());
ipcMain.handle('sync:resolveConflict', async (_event, conflictId, resolution) => {
  return manager.resolveSyncConflict(conflictId, resolution);
});

// Safe Database Offload & Reset Controls
ipcMain.handle('database:resetTestData', () => manager.resetLocalTestData());
ipcMain.handle('database:factoryReset', (_event, confirmationText) => manager.factoryResetServer(confirmationText));

// Website Announcement, Doctor Presence & Online Bookings Monitor
ipcMain.handle('website:getSummary', () => manager.getWebsiteBookingsSummary());
ipcMain.handle('website:saveSettings', (_event, opts) => manager.saveWebsiteSettings(opts));
ipcMain.handle('website:syncBookings', () => manager.syncWebsiteBookingsNow());
ipcMain.handle('website:upsertAnnouncement', (_event, item) => manager.upsertWebsiteAnnouncement(item));
ipcMain.handle('website:deleteAnnouncement', (_event, id) => manager.deleteWebsiteAnnouncement(id));
ipcMain.handle('website:clearCache', () => manager.clearWebsiteMonitorCache());

// Seed data from JSON backup
ipcMain.handle('database:seed', async (_event, backupFile) => {
  let targetFile = backupFile;
  if (!targetFile) {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Backup JSON File',
      properties: ['openFile'],
      filters: [{ name: 'JSON Files', extensions: ['json'] }]
    });
    if (canceled || !filePaths.length) return { canceled: true };
    targetFile = filePaths[0];
  }
  return manager.seedFromJsonFile(targetFile);
});

// Auto-start settings
ipcMain.handle('autostart:get', () => {
  return app.getLoginItemSettings();
});

ipcMain.handle('autostart:set', async (_event, enabled) => {
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: ['--hidden']
  });
  return app.getLoginItemSettings();
});

// Firewall status & setup
ipcMain.handle('firewall:status', () => manager.getFirewallStatus());
ipcMain.handle('firewall:configure', () => manager.configureWindowsFirewall());