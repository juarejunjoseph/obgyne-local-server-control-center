const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

async function readFile(file) {
  return fs.readFile(file, 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
}

async function replaceFile(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temp, value, { mode: 0o600, flag: 'wx' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

function hostSettings(root, safeStorage) {
  const configFile = path.join(root, 'cloud-settings.json');
  const pgCredentialFile = path.join(root, 'database.credential');
  const defaults = { projectUrl: '', scheduleEnabled: false, scheduleTime: '17:00' };

  function seal(secret) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('The OS credential store is unavailable. Sign in to your Windows account and reopen the Control Center.');
    }
    return safeStorage.encryptString(secret).toString('base64');
  }

  function unseal(value) {
    return value ? safeStorage.decryptString(Buffer.from(value, 'base64')) : '';
  }

  async function rawSettings() {
    const raw = await readFile(configFile);
    return { ...defaults, ...JSON.parse(raw || '{}') };
  }

  async function cloud({ includeCredential = false } = {}) {
    const { projectUrl, scheduleEnabled, scheduleTime, encryptedKey } = await rawSettings();
    const settings = { projectUrl, scheduleEnabled, scheduleTime, hasKey: Boolean(encryptedKey) };
    if (includeCredential) settings.apiKey = unseal(encryptedKey);
    return settings;
  }

  async function saveCloud(payload) {
    const current = await rawSettings();
    const projectUrl = String(payload.projectUrl || '').trim().replace(/\/$/, '');
    const newKey = String(payload.apiKey || '').trim();
    const scheduleEnabled = payload.scheduleEnabled === true;
    const scheduleTime = String(payload.scheduleTime || '');
    if (projectUrl && !/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(projectUrl)) {
      throw new Error('Enter the project URL in the form https://yourproject.supabase.co.');
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduleTime)) throw new Error('Choose a valid daily backup time.');
    const keepKey = projectUrl && current.projectUrl === projectUrl && payload.clearKey !== true;
    if (newKey && !projectUrl) throw new Error('Set the project URL before saving a credential.');
    const encryptedKey = newKey ? seal(newKey) : (keepKey ? current.encryptedKey : '');
    if (scheduleEnabled && (!projectUrl || !encryptedKey)) throw new Error('A project URL and credential are required for scheduled upload.');
    await replaceFile(configFile, JSON.stringify({ projectUrl, encryptedKey, scheduleEnabled, scheduleTime }, null, 2) + '\n');
    return cloud();
  }

  return {
    cloud,
    saveCloud,
    postgres: {
      get: async () => unseal(await readFile(pgCredentialFile)),
      set: (password) => replaceFile(pgCredentialFile, seal(password)),
    },
  };
}

module.exports = { hostSettings };
