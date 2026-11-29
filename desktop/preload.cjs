const { contextBridge, ipcRenderer } = require('electron');

const controls = {
  status: 'status', start: 'server:start', stop: 'server:stop', openClinic: 'open-clinic',
  accounts: 'accounts:list', createAccount: 'accounts:create', updatePassword: 'accounts:password',
  settings: 'cloud:settings', saveSettings: 'cloud:save', checkConnection: 'cloud:check',
  upload: 'cloud:upload', preview: 'cloud:preview', apply: 'cloud:apply',
  backup: 'backup:create', restore: 'backup:restore',
  previewSqlImport: 'import:preview', applySqlImport: 'import:apply',
  updateSettings: 'updates:settings', saveUpdateSettings: 'updates:save',
  checkUpdates: 'updates:check', downloadUpdate: 'updates:download', installUpdate: 'updates:install',
};
contextBridge.exposeInMainWorld('host', Object.fromEntries(Object.entries(controls).map(([name, action]) => [
  name, (payload) => ipcRenderer.invoke('control:' + action, payload),
])));
