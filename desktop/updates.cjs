'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULTS = Object.freeze({
  owner: 'juarejunjoseph',
  repo: 'obgyne-local-server-control-center',
  channel: 'test',
  checkOnStartup: false
});

/** Keep credentials in the main process. The returned API is safe to expose via IPC. */
function createUpdateManager({ app, root, safeStorage, createUpdater, platform = process.platform }) {
  if (!app) throw new Error('The application is required.');
  const file = path.join(root || app.getPath('userData'), 'updates.json');
  const supported = Boolean(app.isPackaged && platform === 'win32');
  const currentVersion = app.getVersion();
  let config;
  let loading;
  let updater;
  let listeners = [];
  let busy = false;
  let disposed = false;
  let downloaded = false;
  let installRecovery;
  let recoveryPromise;
  const state = {
    phase: supported ? 'idle' : 'unsupported',
    currentVersion,
    availableVersion: null,
    progress: null,
    error: null,
    lastChecked: null,
    supported,
    reason: supported ? null : 'Updates are available in the installed Windows application.'
  };

  function validate(payload) {
    const next = { ...DEFAULTS, ...payload };
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(next.owner)) {
      throw new Error('Enter a valid GitHub owner.');
    }
    if (!/^[A-Za-z0-9_.-]{1,100}$/.test(next.repo) || next.repo === '.' || next.repo === '..') {
      throw new Error('Enter a valid GitHub repository name.');
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,39}$/.test(next.channel)) {
      throw new Error('Enter a valid update channel.');
    }
    return {
      owner: next.owner, repo: next.repo, channel: next.channel,
      checkOnStartup: Boolean(next.checkOnStartup),
      encryptedToken: typeof next.encryptedToken === 'string' ? next.encryptedToken : ''
    };
  }

  async function load() {
    if (config) return config;
    if (!loading) loading = (async () => {
      try {
        config = validate(JSON.parse(await fs.readFile(file, 'utf8')));
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error('Update settings could not be read.');
        config = validate(DEFAULTS);
      }
      return config;
    })().catch(error => { loading = null; throw error; });
    return loading;
  }

  function publicSettings(value) {
    return {
      owner: value.owner, repo: value.repo, channel: value.channel,
      checkOnStartup: value.checkOnStartup, hasToken: Boolean(value.encryptedToken),
      configured: Boolean(value.owner && value.repo)
    };
  }

  async function settings() { return publicSettings(await load()); }
  async function settle() { if (recoveryPromise) await recoveryPromise; }
  async function status() {
    const value = await settings();
    await settle();
    return { ...state, ...value, progress: state.progress && { ...state.progress } };
  }

  function detach() {
    for (const [event, listener] of listeners) updater?.removeListener(event, listener);
    listeners = [];
    updater = undefined;
  }

  async function persist(value) {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600 });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }

  async function saveSettings(payload = {}) {
    if (disposed) throw new Error('The update manager has stopped.');
    if (busy || recoveryPromise || ['downloading', 'downloaded', 'preparing', 'installing'].includes(state.phase)) {
      throw new Error('Finish or restart the current update before changing update settings.');
    }
    // Acquire the lock before awaiting to prevent a check starting with a different feed.
    busy = true;
    try {
      const previous = await load();
      const next = validate({ ...previous, ...payload, encryptedToken: previous.encryptedToken });
      if (next.owner !== previous.owner || next.repo !== previous.repo || payload.clearToken) next.encryptedToken = '';
      if (typeof payload.token === 'string' && payload.token.trim()) {
        if (!safeStorage?.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this computer.');
        try {
          next.encryptedToken = safeStorage.encryptString(payload.token.trim()).toString('base64');
        } catch { throw new Error('The GitHub credential could not be stored securely.'); }
      }
      await persist(next);
      config = next;
      detach();
      downloaded = false;
      Object.assign(state, { phase: supported ? 'idle' : 'unsupported', availableVersion: null, progress: null, error: null });
      return publicSettings(config);
    } finally { busy = false; }
  }

  function errorMessage(error) {
    // Never return raw provider errors: URLs and headers can contain credentials.
    const code = String(error?.code || '');
    if (/404|401|403/.test(code) || [401, 403, 404].includes(Number(error?.statusCode))) {
      return 'The release could not be accessed. Check the repository, release channel, and GitHub credential.';
    }
    if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ERR_INTERNET_DISCONNECTED/.test(code)) return 'Cannot reach GitHub. Check this computer’s internet connection and try again.';
    if (/NO_PUBLISHED_VERSIONS|LATEST_VERSION_NOT_FOUND|CHANNEL_FILE_NOT_FOUND/.test(code)) return 'No Windows update release was found. Publish the installer and update manifest for the selected release channel.';
    if (/CHECKSUM|SIGNATURE/.test(code)) return 'Update verification failed. Download the update again.';
    return 'The update could not be completed. Check the connection and release settings, then try again.';
  }

  async function recoverInstall() {
    if (recoveryPromise) return recoveryPromise;
    if (!installRecovery) return;
    if (!recoveryPromise) {
      const recover = installRecovery;
      installRecovery = undefined;
      recoveryPromise = Promise.resolve().then(recover).catch(() => {
        state.error = 'Installation failed and the server could not restart. Restart the application to resume clinic access.';
      }).finally(() => { recoveryPromise = undefined; });
    }
    await recoveryPromise;
  }

  async function fail(error) {
    state.phase = 'error';
    state.error = errorMessage(error);
    await recoverInstall();
  }

  async function getUpdater() {
    if (updater) return updater;
    const value = await load();
    let token;
    if (value.encryptedToken) {
      if (!safeStorage?.isEncryptionAvailable()) throw new Error('GitHub credential unavailable.');
      try { token = safeStorage.decryptString(Buffer.from(value.encryptedToken, 'base64')); }
      catch { throw new Error('GitHub credential unavailable.'); }
    }
    // electron-updater 6.x selects its private provider when token is explicit.
    // private:true also reads publisher GH_TOKEN/GITHUB_TOKEN environment values
    // before this token, so keep it false to honor only this installation's setting.
    const feed = { provider: 'github', owner: value.owner, repo: value.repo, private: false };
    if (token) feed.token = token;
    const factory = createUpdater || (options => {
      const { NsisUpdater } = require('electron-updater');
      return new NsisUpdater(options);
    });
    const instance = await factory(feed);
    instance.autoDownload = false;
    instance.autoInstallOnAppQuit = false;
    instance.autoRunAppAfterInstall = true;
    instance.allowPrerelease = value.channel !== 'latest';
    instance.channel = value.channel;
    instance.allowDowngrade = false;
    instance.logger = null;
    updater = instance;
    const on = (event, listener) => { instance.on(event, listener); listeners.push([event, listener]); };
    on('update-available', info => {
      state.availableVersion = String(info.version);
      state.phase = 'available';
      state.error = null;
    });
    on('update-not-available', () => {
      state.phase = 'up-to-date';
      state.availableVersion = null;
      state.error = null;
    });
    on('download-progress', progress => {
      if (state.phase !== 'downloading') return;
      const number = name => Number.isFinite(progress[name]) ? Math.max(0, progress[name]) : 0;
      state.progress = {
        percent: Math.min(100, number('percent')), transferred: number('transferred'),
        total: number('total'), bytesPerSecond: number('bytesPerSecond')
      };
    });
    on('update-downloaded', info => {
      downloaded = true;
      state.phase = 'downloaded';
      state.availableVersion = String(info.version);
      state.progress = { ...(state.progress || {}), percent: 100 };
      state.error = null;
    });
    on('error', error => { void fail(error); });
    return instance;
  }

  function assertSupported() {
    if (disposed) throw new Error('The update manager has stopped.');
    if (!supported) throw new Error(state.reason);
    if (busy || recoveryPromise) throw new Error('Another update operation is in progress.');
  }

  async function check() {
    assertSupported();
    if (downloaded || ['downloaded', 'installing'].includes(state.phase)) return status();
    busy = true;
    Object.assign(state, { phase: 'checking', error: null, progress: null, lastChecked: new Date().toISOString() });
    try {
      const instance = await getUpdater();
      await instance.checkForUpdates();
      if (state.phase === 'checking') state.phase = 'up-to-date';
    } catch (error) { await fail(error); }
    finally { busy = false; }
    return status();
  }

  async function download() {
    assertSupported();
    if (downloaded) return status();
    if (!state.availableVersion) throw new Error('Check for an available update before downloading.');
    busy = true;
    Object.assign(state, { phase: 'downloading', error: null, progress: null });
    try { await (await getUpdater()).downloadUpdate(); }
    catch (error) { await fail(error); }
    finally { busy = false; }
    return status();
  }

  async function install({ backup, stop, recover } = {}) {
    assertSupported();
    if (!downloaded || state.phase !== 'downloaded') throw new Error('Download and verify an update before installing.');
    if (typeof backup !== 'function' || typeof stop !== 'function' || typeof recover !== 'function') {
      throw new Error('Backup, stop, and recovery actions are required before installation.');
    }
    busy = true;
    state.phase = 'preparing';
    state.error = null;
    let backupComplete = false;
    try {
      if (await backup() === false) throw new Error('Backup failed.');
      backupComplete = true;
      installRecovery = recover;
      await stop();
      state.phase = 'installing';
      updater.quitAndInstall(false, true);
    } catch (error) {
      if (!backupComplete) {
        state.phase = 'downloaded';
        state.error = 'Backup failed. The server is still running; the update was not installed.';
      } else { await fail(error); }
    } finally { busy = false; }
    return status();
  }

  function dispose() { disposed = true; detach(); }
  return { settings, saveSettings, status, check, download, install, settle, dispose };
}

module.exports = { createUpdateManager };
