const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Client, Pool } = require('pg');

const execute = promisify(execFile);
const database = 'obgyne_local_test';
const user = 'obgyne_host';
const port = 55432;

function postgresController({ binDir, dataDir, credentialStore }) {
  const connection = { host: '127.0.0.1', port, user, database };
  const binary = (name) => path.join(binDir, name + (process.platform === 'win32' ? '.exe' : ''));
  async function run(name, args) {
    try {
      return await execute(binary(name), args, { windowsHide: true, timeout: 90000 });
    } catch (error) {
      if (process.platform === 'win32' && typeof error.code === 'number' && (error.code >>> 0) === 0xc0000135) {
        throw new Error('PostgreSQL is missing a Windows runtime. Install the Microsoft Visual C++ Redistributable (x64) and reopen the Control Center.');
      }
      const detail = error.stderr?.trim();
      if (detail) error.message = name + ' failed. ' + detail;
      throw error;
    }
  }

  async function isServerRunning() {
    try {
      await run('pg_ctl', ['status', '-D', dataDir]);
      return true;
    } catch (error) {
      if (error.code === 3) return false;
      throw error;
    }
  }
  let pool;
  let ownsProcess = false;

  async function start() {
    if (pool) return pool;
    await fs.access(binary('pg_ctl')).catch(() => {
      throw new Error('The PostgreSQL runtime could not be found. Reinstall the Windows Control Center, or set OBGYNE_POSTGRES_BIN for a development run.');
    });
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    const initialized = await fs.access(path.join(dataDir, 'PG_VERSION')).then(() => true, () => false);
    let password = await credentialStore.get();
    if (initialized && !password) throw new Error('The saved PostgreSQL credential is unavailable. Open the Control Center under the Windows account that created this database.');
    if (!password) {
      password = randomBytes(32).toString('hex');
      await credentialStore.set(password);
    }

    if (!initialized) {
      const passwordDir = await fs.mkdtemp(path.join(path.dirname(dataDir), '.pg-init-'));
      try {
        const passwordFile = path.join(passwordDir, 'password.txt');
        await fs.writeFile(passwordFile, password + '\n', { mode: 0o600 });
        await run('initdb', ['-D', dataDir, '-U', user, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C', '--pwfile=' + passwordFile]);
      } finally {
        await fs.rm(passwordDir, { recursive: true, force: true });
      }
    }

    const serverRunning = await isServerRunning();
    if (!serverRunning) {
      await run('pg_ctl', ['start', '-w', '-t', '40', '-D', dataDir, '-l', path.join(dataDir, 'server.log'), '-o', '-h 127.0.0.1 -p ' + port]);
      ownsProcess = true;
    }

    const admin = new Client({ ...connection, password, database: 'postgres', connectionTimeoutMillis: 5000 });
    try {
      await admin.connect();
      const bound = await admin.query("SELECT current_setting('listen_addresses') AS listen, current_setting('port') AS port");
      if (bound.rows[0].listen !== connection.host || Number(bound.rows[0].port) !== port) {
        throw new Error('This PostgreSQL cluster must listen on the Control Center loopback address only.');
      }
      const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
      if (!existing.rowCount) await admin.query('CREATE DATABASE obgyne_local_test');
      ownsProcess = true;
    } finally {
      await admin.end();
    }
    connection.password = password;
    pool = new Pool({ ...connection, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 20000 });
    pool.on('error', (error) => console.error('PostgreSQL idle client:', error.code || error.message));
    return pool;
  }

  async function stop() {
    if (pool) {
      await pool.end();
      pool = undefined;
    }
    if (ownsProcess) {
      const serverRunning = await isServerRunning();
      if (serverRunning) await run('pg_ctl', ['stop', '-m', 'fast', '-w', '-t', '40', '-D', dataDir]);
      ownsProcess = false;
    }
  }

  return { start, stop, connection, binDir };
}

module.exports = { postgresController };
