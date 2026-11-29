const control = window.host;
const byId = (id) => document.getElementById(id);
const accountForm = byId('account-form');
const passwordForm = byId('password-form');
const cloudForm = byId('cloud-form');
const updateForm = byId('update-form');
const preview = byId('download-preview');
const sqlPreview = byId('sql-preview');
const dateTime = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
let local = {};
let cloud = {};
let updates = {};
let updateSettingsLoaded = false;
let restoring;
let importing;
let working = false;
let readingStatus = false;
let knownAddresses = '';
let shownAccounts;

function message(text, error = false) {
  const notice = byId('notice');
  notice.textContent = text;
  notice.dataset.error = String(error);
  notice.hidden = !text;
}

function errorMessage(error) {
  return String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function fillList(node, values, fallback) {
  node.replaceChildren(...(values.length ? values : [element('li', fallback, 'description')]));
}

function roleName(role) {
  return role === 'administrator' ? 'Doctor / administrator' : 'Secretary / staff';
}

function formatTime(value) {
  return value ? dateTime.format(new Date(value)) : '—';
}

function addressItem({ url, name }) {
  const item = document.createElement('li');
  if (name) item.append(element('span', name, 'description'));
  const copy = element('button', 'Copy address');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      message('Clinic address copied.');
    } catch {
      message('Select the address and copy it with your keyboard.', true);
    }
  });
  item.append(element('code', url), copy);
  return item;
}

function refreshButtons() {
  const busy = working || local.busy || ['preparing', 'installing'].includes(updates.phase);
  byId('start').disabled = Boolean(busy || local.running);
  for (const name of ['stop', 'open', 'backup', 'restore', 'sql-select', 'create-account', 'update-password']) {
    byId(name).disabled = Boolean(busy || !local.running);
  }
  byId('save-settings').disabled = Boolean(busy);
  for (const name of ['cloud-check', 'upload', 'preview']) {
    byId(name).disabled = Boolean(busy || !local.running || !cloud.projectUrl || !cloud.hasKey);
  }
  byId('apply').disabled = Boolean(busy || !local.running || !restoring?.canApply);
  byId('sql-apply').disabled = Boolean(busy || !local.running || !importing?.token);
  byId('sql-cancel').disabled = Boolean(busy);
  for (const button of byId('accounts').querySelectorAll('button')) button.disabled = Boolean(busy || !local.running);
  const updaterBusy = busy || ['checking', 'downloading', 'backing-up'].includes(updates.phase);
  byId('update-save').disabled = Boolean(updaterBusy || !updateSettingsLoaded);
  byId('update-check').disabled = Boolean(updaterBusy || !updates.configured || updates.phase === 'unsupported');
  byId('update-download').disabled = Boolean(updaterBusy || !updates.configured || updates.phase !== 'available');
  byId('update-install').disabled = Boolean(updaterBusy || updates.phase !== 'downloaded');
  updateForm.elements.clearToken.disabled = Boolean(updaterBusy || !updates.hasToken);
}

function renderUpdates(state) {
  if (state) updates = state;
  byId('update-current').textContent = updates.currentVersion || '—';
  byId('update-clinic').textContent = local.clinicVersion || updates.clinicVersion || '—';
  byId('update-available').textContent = updates.availableVersion || '—';
  byId('update-last-checked').textContent = formatTime(updates.lastChecked);
  const descriptions = {
    idle: 'Ready to check for a published Windows release.',
    checking: 'Checking GitHub for a published Windows release…',
    available: 'An update is available. Download it when convenient, then install after clinic work is saved.',
    downloading: 'Downloading the installer. Clinic work can continue until you choose to install.',
    downloaded: 'The installer is downloaded. Save all clinic work before choosing Back up and install.',
    'up-to-date': 'This Control Center is up to date.',
    upToDate: 'This Control Center is up to date.',
    'backing-up': 'Saving a recovery backup before installation…',
    preparing: 'Saving a recovery backup and preparing the installer…',
    installing: 'Preparing the installer. This Control Center will close.',
    unsupported: 'Installer updates are available in the installed Windows Control Center.',
    error: 'The update could not be completed. Review the message below, then try again.'
  };
  byId('update-status').textContent = descriptions[updates.phase] || 'Save your repository settings, then check for updates.';
  const percent = updates.progress == null ? NaN : Number(typeof updates.progress === 'object' ? updates.progress.percent : updates.progress);
  const progress = byId('update-progress');
  progress.hidden = updates.phase !== 'downloading';
  if (Number.isFinite(percent)) progress.value = Math.min(100, Math.max(0, percent));
  else progress.removeAttribute('value');
  byId('update-error').textContent = updates.error || '';
  byId('update-error').hidden = !updates.error;
  updateForm.elements.token.placeholder = updates.hasToken ? 'Token saved securely — leave blank to keep it' : 'For a private release repository';
  refreshButtons();
}

function setUpdateSettings(state) {
  updates = state || {};
  updateForm.elements.owner.value = updates.owner || 'juarejunjoseph';
  updateForm.elements.repo.value = updates.repo || 'obgyne-local-server-control-center';
  updateForm.elements.token.value = '';
  updateForm.elements.clearToken.checked = false;
  updateForm.elements.checkOnStartup.checked = updates.checkOnStartup !== false;
  updateSettingsLoaded = true;
  renderUpdates(updates);
}

async function refreshAccounts() {
  const accounts = local.running ? await control.accounts() : [];
  const key = JSON.stringify(accounts);
  if (key === shownAccounts) return;
  shownAccounts = key;
  const rows = accounts.map(({ name, username, role }) => {
    const row = document.createElement('li');
    const reset = element('button', 'Change password');
    reset.setAttribute('aria-label', 'Change password for ' + username);
    reset.addEventListener('click', () => {
      passwordForm.reset();
      passwordForm.elements.username.value = username;
      passwordForm.hidden = false;
      passwordForm.elements.password.focus();
    });
    row.append(element('strong', name), element('span', username + ' · ' + roleName(role), 'description'), reset);
    return row;
  });
  fillList(byId('accounts'), rows, local.running ? 'Create the first clinic account.' : 'Start the local server to view accounts.');
}

async function refreshStatus() {
  if (readingStatus) return;
  readingStatus = true;
  try {
    const previous = local;
    local = await control.status();
    renderUpdates(local.updates);
    const badge = byId('server-badge');
    badge.textContent = local.running ? 'Server online' : (local.busy ? 'Working…' : 'Server stopped');
    badge.dataset.state = local.running ? 'online' : 'offline';
    byId('host-name').textContent = local.host;
    byId('database-status').textContent = local.databaseRunning ? 'PostgreSQL running on this computer' : 'PostgreSQL stopped';
    const startupError = byId('startup-error');
    startupError.textContent = local.startupError;
    startupError.hidden = !local.startupError;
    const addresses = JSON.stringify([local.localUrl, local.addresses]);
    if (knownAddresses !== addresses) {
      knownAddresses = addresses;
      fillList(byId('local-address'), [addressItem({ url: local.localUrl })]);
      fillList(byId('network-addresses'), local.addresses.map(addressItem), 'No private network address was detected.');
    }
    const devices = local.connectedComputers.map(({ name, role, address, lastSeen }) => {
      const item = document.createElement('li');
      item.append(element('strong', name), element('span', [roleName(role), address, formatTime(lastSeen)].join(' · '), 'description'));
      return item;
    });
    fillList(byId('devices'), devices, 'No active clinic sessions.');
    const state = local.cloud;
    byId('pending').textContent = state?.pending ?? '—';
    byId('conflicts').textContent = state?.conflicts ?? '—';
    byId('last-upload').textContent = formatTime(state?.lastUploadAt);
    byId('last-download').textContent = formatTime(state?.lastDownloadAt);
    byId('cloud-error').textContent = state?.lastError || '';
    byId('cloud-error').hidden = !state?.lastError;
    if (previous.running !== local.running || previous.accountCount !== local.accountCount) await refreshAccounts();
  } finally {
    readingStatus = false;
    refreshButtons();
  }
}

async function perform(task) {
  if (working) return;
  working = true;
  refreshButtons();
  message('Working…');
  try {
    message((await task()) || '');
    await refreshStatus();
  } catch (error) {
    message(errorMessage(error), true);
  } finally {
    working = false;
    refreshButtons();
  }
}

function click(id, task) {
  byId(id).addEventListener('click', () => void perform(task));
}

function submit(form, task) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    form.elements.password && (form.elements.password.value = '');
    form.elements.apiKey && (form.elements.apiKey.value = '');
    void perform(() => task(data));
  });
}

function setSettings(settings) {
  cloud = settings;
  cloudForm.elements.projectUrl.value = settings.projectUrl;
  cloudForm.elements.mode.value = settings.scheduleEnabled ? 'schedule' : 'manual';
  cloudForm.elements.scheduleTime.value = settings.scheduleTime;
  cloudForm.elements.apiKey.placeholder = settings.hasKey ? 'Credential saved' : '';
  cloudForm.elements.clearKey.checked = false;
  cloudForm.elements.clearKey.disabled = !settings.hasKey;
  refreshButtons();
}

function dismissPreview() {
  restoring = undefined;
  preview.hidden = true;
  refreshButtons();
}

function dismissSqlPreview() {
  importing = undefined;
  sqlPreview.hidden = true;
  refreshButtons();
}

click('start', async () => { await control.start(); return 'Local server started.'; });
click('stop', async () => { await control.stop(); dismissPreview(); dismissSqlPreview(); return 'Local server stopped.'; });
click('open', () => control.openClinic());
click('backup', async () => {
  const file = await control.backup();
  if (file) return 'Backup saved to ' + file;
});
click('restore', async () => {
  const result = await control.restore();
  if (result) {
    dismissPreview();
    dismissSqlPreview();
    await refreshAccounts();
    return 'Local backup restored. Recovery copy saved to ' + result.recoveryCopy;
  }
});
click('sql-select', async () => {
  dismissSqlPreview();
  dismissPreview();
  const result = await control.previewSqlImport();
  if (!result) return;
  importing = result;
  const labels = { patients: 'Patients', visits: 'Visits', clinicalDocuments: 'Clinical documents', appointments: 'Appointments', settings: 'Clinic settings', total: 'Local records to import' };
  fillList(byId('sql-counts'), Object.entries(result.counts).map(([type, count]) => element('li', `${labels[type] || type} · ${count}`)), 'No records found.');
  const details = result.diagnostics || {};
  const notes = [];
  if (details.duplicateEquivalentCharts) notes.push(`${details.duplicateEquivalentCharts} equivalent chart entries combined; source copies retained.`);
  if (details.reassignedEmbeddedIds) notes.push(`${details.reassignedEmbeddedIds} conflicting chart IDs separated; original IDs and content retained.`);
  if (details.deletedRecords) notes.push(`${details.deletedRecords} deleted records imported as deletion markers. Keep the original SQL exports for their source content.`);
  if (details.unrecognizedVisitTypes) notes.push(`${details.unrecognizedVisitTypes} other visit types preserved.`);
  byId('sql-diagnostics').textContent = notes.join(' ');
  sqlPreview.hidden = false;
  return 'SQL backup checked. Review the counts, then import.';
});
byId('sql-cancel').addEventListener('click', dismissSqlPreview);
click('sql-apply', async () => {
  try {
    const result = await control.applySqlImport(importing.token);
    dismissPreview();
    const restartNote = result.restartError ? ` Import completed, but the server could not restart: ${result.restartError}. Use Start server after resolving the error.` : '';
    return `${result.imported} records imported. Recovery backup saved to ${result.recoveryCopy}.${restartNote}`;
  } finally {
    dismissSqlPreview();
  }
});
submit(accountForm, async (data) => {
  await control.createAccount(data);
  accountForm.reset();
  await refreshAccounts();
  return 'Clinic account created.';
});
submit(passwordForm, async (data) => {
  await control.updatePassword(data);
  passwordForm.hidden = true;
  return 'Password updated. The account must sign in again.';
});
byId('cancel-password').addEventListener('click', () => { passwordForm.reset(); passwordForm.hidden = true; });
submit(cloudForm, async (data) => {
  setSettings(await control.saveSettings({ ...data, scheduleEnabled: data.mode === 'schedule', clearKey: Boolean(data.clearKey) }));
  dismissPreview();
  return 'Backup settings saved.';
});
click('cloud-check', async () => {
  const result = await control.checkConnection();
  return `Supabase backup is reachable. Cloud revision: ${result.revision}. Destination: public.obgyne_backup_records (data column). ${result.empty ? 'The backup is empty.' : 'The backup contains changes.'}`;
});
click('upload', async () => {
  const result = await control.upload();
  if (!result.ok) throw new Error(result.error || `${result.pending} pending and ${result.conflicts} in conflict.`);
  return result.uploaded ? `${result.uploaded} changes confirmed in public.obgyne_backup_records. Open its data column to inspect the records.` : 'There are no changes to upload.';
});
click('preview', async () => {
  dismissPreview();
  restoring = await control.preview();
  fillList(byId('preview-counts'), Object.entries(restoring.counts).map(([type, count]) => element('li', `${type.replaceAll('_', ' ')} · ${count}`)), 'The cloud backup is empty.');
  preview.hidden = false;
  return `${restoring.total} records available in this backup.`;
});
byId('cancel-preview').addEventListener('click', dismissPreview);
click('apply', async () => {
  const result = await control.apply(restoring.token);
  dismissPreview();
  dismissSqlPreview();
  return `${result.imported} records restored to the local database.`;
});

control.settings().then(setSettings).catch((error) => message(errorMessage(error), true));
control.updateSettings().then(setUpdateSettings).catch((error) => message(errorMessage(error), true));
submit(updateForm, async (data) => {
  updateForm.elements.token.value = '';
  setUpdateSettings(await control.saveUpdateSettings({
    owner: data.owner.trim(), repo: data.repo.trim(), token: data.token,
    clearToken: Boolean(data.clearToken), checkOnStartup: Boolean(data.checkOnStartup)
  }));
  return 'Software update settings saved.';
});
click('update-check', async () => {
  renderUpdates(await control.checkUpdates());
  return 'Update check finished.';
});
click('update-download', async () => {
  renderUpdates(await control.downloadUpdate());
  return 'Installer downloaded. Install after everyone has saved and closed the clinic.';
});
click('update-install', async () => {
  if (updates.phase !== 'downloaded') return;
  if (!window.confirm('Install the downloaded update now?\n\nConfirm that the doctor and every staff member have saved all work and closed the clinic in every browser.\n\nA recovery database backup will be saved first. This Control Center will then close and open the Windows installer.')) return;
  const state = await control.installUpdate();
  if (state) renderUpdates(state);
  return 'Preparing the backup and installer…';
});
const poll = () => refreshStatus().catch((error) => message(errorMessage(error), true));
void poll();
setInterval(poll, 3000);
