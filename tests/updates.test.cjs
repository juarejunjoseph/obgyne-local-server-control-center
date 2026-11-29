'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createUpdateManager } = require('../desktop/updates.cjs');

class FakeUpdater extends EventEmitter {
  calls = [];
  set channel(value) { this.channelValue = value; this.allowDowngrade = true; }
  async checkForUpdates() {
    this.calls.push('check');
    this.emit('update-available', { version: '0.3.1-test' });
  }
  async downloadUpdate() {
    this.calls.push('download');
    this.emit('download-progress', { percent: 30, transferred: 30, total: 100, bytesPerSecond: 10 });
    this.emit('update-downloaded', { version: '0.3.1-test' });
    return ['/verified/update.exe'];
  }
  quitAndInstall(...args) { this.calls.push(['install', ...args]); }
}

const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from(`encrypted:${value}`),
  decryptString: value => value.toString().replace(/^encrypted:/, '')
};

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'obgyne-update-test-'));
  const updater = new FakeUpdater();
  const feeds = [];
  const manager = createUpdateManager({
    app: { isPackaged: true, getVersion: () => '0.3.0-test', getPath: () => root },
    root, safeStorage, platform: 'win32',
    createUpdater: feed => { feeds.push(feed); return updater; },
    ...options
  });
  t.after(async () => { manager.dispose(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, updater, feeds, manager };
}

test('checking never downloads or installs; explicit download is required', async t => {
  const { manager, updater, feeds } = await fixture(t);
  const initial = await manager.status();
  assert.equal(initial.phase, 'idle');
  assert.equal(initial.repo, 'obgyne-local-server-control-center');
  assert.deepEqual(updater.calls, []);
  const checked = await manager.check();
  assert.equal(checked.phase, 'available');
  assert.equal(checked.availableVersion, '0.3.1-test');
  assert.ok(checked.lastChecked);
  assert.deepEqual(updater.calls, ['check']);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.autoRunAppAfterInstall, true);
  assert.equal(updater.allowDowngrade, false, 'channel setter must not re-enable downgrades');
  assert.equal(updater.allowPrerelease, true);
  assert.equal(updater.channelValue, 'test');
  assert.equal(updater.logger, null);
  assert.deepEqual(feeds[0], {
    provider: 'github', owner: 'juarejunjoseph', repo: 'obgyne-local-server-control-center', private: false
  });
  const downloaded = await manager.download();
  assert.equal(downloaded.phase, 'downloaded');
  assert.equal(downloaded.progress.percent, 100);
  assert.deepEqual(updater.calls, ['check', 'download']);
});

test('install requires a verified download and performs backup, stop, then installation', async t => {
  const { manager, updater } = await fixture(t);
  await assert.rejects(manager.install(), /Download and verify/);
  await manager.check();
  await manager.download();
  const calls = [];
  updater.quitAndInstall = (...args) => calls.push(['install', ...args]);
  const result = await manager.install({
    backup: async () => calls.push('backup'), stop: async () => calls.push('stop'),
    recover: async () => calls.push('recover')
  });
  assert.equal(result.phase, 'installing');
  assert.deepEqual(calls, ['backup', 'stop', ['install', false, true]]);
});

test('failed backup leaves the server running and allows a later install attempt', async t => {
  const { manager, updater } = await fixture(t);
  await manager.check();
  await manager.download();
  const calls = [];
  const result = await manager.install({
    backup: async () => { calls.push('backup'); throw new Error('secret details'); },
    stop: async () => calls.push('stop'), recover: async () => calls.push('recover')
  });
  assert.equal(result.phase, 'downloaded');
  assert.match(result.error, /Backup failed/);
  assert.deepEqual(calls, ['backup']);
  assert.deepEqual(updater.calls, ['check', 'download']);
});

test('failed install restarts the stopped server and redacts provider errors', async t => {
  const { manager, updater } = await fixture(t);
  await manager.check();
  await manager.download();
  const calls = [];
  updater.quitAndInstall = () => { calls.push('install'); throw new Error('token ghp_PRIVATE'); };
  const result = await manager.install({
    backup: async () => calls.push('backup'), stop: async () => calls.push('stop'),
    recover: async () => calls.push('recover')
  });
  assert.equal(result.phase, 'error');
  assert.doesNotMatch(JSON.stringify(result), /ghp_PRIVATE|token /);
  assert.deepEqual(calls, ['backup', 'stop', 'install', 'recover']);
});

test('asynchronous installer errors trigger recovery and an error status', async t => {
  const { manager, updater } = await fixture(t);
  await manager.check();
  await manager.download();
  const calls = [];
  await manager.install({ backup: async () => {}, stop: async () => {}, recover: async () => calls.push('recover') });
  updater.emit('error', new Error('private credentials'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await manager.status()).phase, 'error');
  assert.deepEqual(calls, ['recover']);
});

test('credentials are encrypted on disk and never returned through settings or status', async t => {
  const { manager, root, feeds } = await fixture(t);
  const token = 'github_pat_private_secret';
  const saved = await manager.saveSettings({ token, checkOnStartup: true });
  assert.equal(saved.hasToken, true);
  assert.equal(saved.checkOnStartup, true);
  assert.doesNotMatch(JSON.stringify(saved), new RegExp(token));
  const disk = await fs.readFile(path.join(root, 'updates.json'), 'utf8');
  assert.doesNotMatch(disk, new RegExp(token));
  assert.ok(JSON.parse(disk).encryptedToken);
  assert.doesNotMatch(JSON.stringify(await manager.status()), /encryptedToken|github_pat/);
  await manager.check();
  assert.equal(feeds[0].private, false, 'ignore publisher tokens inherited through the environment');
  assert.equal(feeds[0].token, token);
  await manager.saveSettings({ repo: 'another-repository' });
  assert.equal((await manager.settings()).hasToken, false, 'do not forward a saved credential to a new repository');
});

test('a saved credential survives reload and can be cleared explicitly', async t => {
  const { manager, root } = await fixture(t);
  await manager.saveSettings({ token: 'a-private-token' });
  const second = createUpdateManager({
    app: { isPackaged: false, getVersion: () => '0.3.0-test', getPath: () => root }, safeStorage
  });
  t.after(() => second.dispose());
  assert.equal((await second.settings()).hasToken, true);
  assert.equal((await second.saveSettings({ clearToken: true })).hasToken, false);
});

test('unavailable encryption refuses a token without saving plaintext', async t => {
  const { manager, root } = await fixture(t, { safeStorage: { isEncryptionAvailable: () => false } });
  await assert.rejects(manager.saveSettings({ token: 'secret-token' }), /Secure credential storage/);
  await assert.rejects(fs.readFile(path.join(root, 'updates.json')), { code: 'ENOENT' });
});

test('feed cannot change while downloading or after an update is downloaded', async t => {
  const { manager, updater } = await fixture(t);
  await manager.check();
  let finish;
  updater.downloadUpdate = () => new Promise(resolve => { finish = resolve; });
  const downloading = manager.download();
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(manager.saveSettings({ repo: 'other' }), /current update/);
  await assert.rejects(manager.check(), /operation is in progress/);
  updater.emit('update-downloaded', { version: '0.3.1-test' });
  finish();
  await downloading;
  await assert.rejects(manager.saveSettings({ repo: 'other' }), /current update/);
});

test('source builds and non-Windows platforms do not construct an updater', async t => {
  for (const options of [
    { platform: 'darwin' },
    { app: { isPackaged: false, getVersion: () => '0.3.0-test' } }
  ]) {
    const { manager, feeds } = await fixture(t, options);
    assert.equal((await manager.status()).phase, 'unsupported');
    await assert.rejects(manager.check(), /installed Windows/);
    assert.deepEqual(feeds, []);
  }
});

test('network failures expose a safe error message with no raw secrets', async t => {
  const { manager, updater } = await fixture(t);
  updater.checkForUpdates = async () => {
    throw Object.assign(new Error('https://secret-token@github.com'), { statusCode: 401 });
  };
  const result = await manager.check();
  assert.equal(result.phase, 'error');
  assert.match(result.error, /credential/);
  assert.doesNotMatch(JSON.stringify(result), /secret-token/);
});

test('recovery blocks overlapping updates and shutdown can await recovery', async t => {
  const { manager, updater } = await fixture(t);
  await manager.check();
  await manager.download();
  let finishRecovery;
  let recoveries = 0;
  await manager.install({
    backup: async () => {}, stop: async () => {},
    recover: () => { recoveries++; return new Promise(resolve => { finishRecovery = resolve; }); }
  });
  updater.emit('error', new Error('first installer failure'));
  updater.emit('error', new Error('duplicate installer failure'));
  await new Promise(resolve => setImmediate(resolve));
  let settled = false;
  const settling = manager.settle().then(() => { settled = true; });
  const snapshot = manager.status();
  await assert.rejects(manager.check(), /operation is in progress/);
  await assert.rejects(manager.download(), /operation is in progress/);
  await assert.rejects(manager.saveSettings({ repo: 'other' }), /current update/);
  assert.equal(settled, false);
  assert.equal(recoveries, 1);
  finishRecovery();
  await settling;
  assert.equal((await snapshot).phase, 'error');
});

test('the installed provider honors the explicit credential instead of inherited publisher tokens', async t => {
  const { manager, feeds } = await fixture(t);
  await manager.saveSettings({ token: 'saved-reader-token' });
  await manager.check();
  const script = `
    const { createClient } = require('electron-updater/out/providerFactory');
    const provider = createClient(JSON.parse(process.argv[1]), {}, { platform: 'win32', executor: {} });
    process.stdout.write(JSON.stringify({ name: provider.constructor.name, auth: provider.configureHeaders('application/json').authorization }));
  `;
  const { stdout } = await promisify(execFile)(process.execPath, ['-e', script, JSON.stringify(feeds[0])], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, GH_TOKEN: 'inherited-publisher-token', GITHUB_TOKEN: 'other-publisher-token' }
  });
  assert.deepEqual(JSON.parse(stdout), { name: 'PrivateGitHubProvider', auth: 'token saved-reader-token' });
});

test('private test releases need the latest.yml compatibility alias for electron-updater 6.x', async () => {
  const { PrivateGitHubProvider } = require('electron-updater/out/providers/PrivateGitHubProvider');
  const provider = new PrivateGitHubProvider(
    { provider: 'github', owner: 'example', repo: 'control-server' },
    { allowPrerelease: true, channel: 'test' }, 'reader-token', { platform: 'win32', executor: {} }
  );
  const assets = [{ name: 'test.yml', url: 'https://api.github.com/repos/example/control-server/releases/assets/1' }];
  provider.getLatestVersionInfo = async () => ({ assets });
  await assert.rejects(provider.getLatestVersion(), { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' });
  assets.push({ name: 'latest.yml', url: 'https://api.github.com/repos/example/control-server/releases/assets/2' });
  let requested;
  provider.httpRequest = async url => {
    requested = String(url);
    return JSON.stringify({ version: '0.3.1-test', files: [] });
  };
  assert.equal((await provider.getLatestVersion()).version, '0.3.1-test');
  assert.match(requested, /\/assets\/2$/);
});
