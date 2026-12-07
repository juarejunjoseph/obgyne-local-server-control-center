const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('controlCenter', {
  getStatus: () => ipcRenderer.invoke('server:status'),
  start: () => ipcRenderer.invoke('server:start'),
  stop: () => ipcRenderer.invoke('server:stop'),
  restart: () => ipcRenderer.invoke('server:restart'),
  openPortal: () => ipcRenderer.invoke('server:openPortal'),
  // Database controls
  startDatabase: () => ipcRenderer.invoke('database:start'),
  stopDatabase: () => ipcRenderer.invoke('database:stop'),
  getDatabaseStats: () => ipcRenderer.invoke('database:stats'),
  configureDatabase: (opts) => ipcRenderer.invoke('database:configure', opts),
  // Clinic Portal Users
  listPortalUsers: () => ipcRenderer.invoke('users:list'),
  savePortalUser: (opts) => ipcRenderer.invoke('users:save', opts),
  deletePortalUser: (id) => ipcRenderer.invoke('users:delete', id),
  resetLocalTestData: () => ipcRenderer.invoke('database:resetTestData'),
  factoryResetServer: (confirmationText) => ipcRenderer.invoke('database:factoryReset', confirmationText),
  // Database Studio
  openDatabaseStudio: () => ipcRenderer.invoke('studio:open'),
  studioListTables: () => ipcRenderer.invoke('studio:listTables'),
  studioQueryTable: (opts) => ipcRenderer.invoke('studio:queryTable', opts),
  studioUpdateCell: (opts) => ipcRenderer.invoke('studio:updateCell', opts),
  studioInsertRow: (opts) => ipcRenderer.invoke('studio:insertRow', opts),
  studioDeleteRows: (opts) => ipcRenderer.invoke('studio:deleteRows', opts),
  studioRunSql: (opts) => ipcRenderer.invoke('studio:runSql', opts),
  // Backup/Restore
  createBackup: () => ipcRenderer.invoke('backup:create'),
  exportSql: () => ipcRenderer.invoke('backup:exportSql'),
  importSql: () => ipcRenderer.invoke('backup:importSql'),
  pickAndPreviewImport: () => ipcRenderer.invoke('backup:pickAndPreview'),
  importLegacyBackup: (filePath) => ipcRenderer.invoke('backup:importLegacy', filePath),
  showBackupFolder: () => ipcRenderer.invoke('backup:showFolder'),
  restoreBackup: (file) => ipcRenderer.invoke('backup:restore', file),
  listBackups: () => ipcRenderer.invoke('backup:list'),
  // Seed
  seedDatabase: (backupFile) => ipcRenderer.invoke('database:seed', backupFile),
  // Auto-start
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (enabled) => ipcRenderer.invoke('autostart:set', enabled),
  // Portal Updates (obgyne-supabase)
  getPortalVersionInfo: () => ipcRenderer.invoke('update:info'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  applyUpdate: () => ipcRenderer.invoke('update:apply'),
  // Firewall
  getFirewallStatus: () => ipcRenderer.invoke('firewall:status'),
  configureFirewall: () => ipcRenderer.invoke('firewall:configure'),
  // Incremental Supabase Sync & Conflict Resolution
  getSyncStatus: () => ipcRenderer.invoke('sync:status'),
  configureSync: (endpoint, token, scheduleEnabled, scheduleTime) =>
    ipcRenderer.invoke('sync:configure', endpoint, token, scheduleEnabled, scheduleTime),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  getPendingAppointments: () => ipcRenderer.invoke('sync:pending'),
  restoreOrMergeCloud: (opts) => ipcRenderer.invoke('sync:restoreOrMerge', opts),
  pullFromSupabase: (opts) => ipcRenderer.invoke('sync:pullFromCloud', opts),
  previewCloudMerge: () => ipcRenderer.invoke('sync:previewMerge'),
  listSyncConflicts: () => ipcRenderer.invoke('sync:conflicts'),
  resolveSyncConflict: (conflictId, resolution) => ipcRenderer.invoke('sync:resolveConflict', conflictId, resolution),
  // Website Announcement, Doctor Presence & Online Bookings Monitor
  getWebsiteSummary: () => ipcRenderer.invoke('website:getSummary'),
  saveWebsiteSettings: (opts) => ipcRenderer.invoke('website:saveSettings', opts),
  syncWebsiteBookings: () => ipcRenderer.invoke('website:syncBookings'),
  upsertWebsiteAnnouncement: (item) => ipcRenderer.invoke('website:upsertAnnouncement', item),
  deleteWebsiteAnnouncement: (id) => ipcRenderer.invoke('website:deleteAnnouncement', id),
  clearWebsiteCache: () => ipcRenderer.invoke('website:clearCache')
});
