const { spawn } = require('node:child_process');
const { mkdtemp, rename, rm, stat } = require('node:fs/promises');
const path = require('node:path');

function program(binDir, name) {
  const extension = process.platform === 'win32' ? '.exe' : '';
  return path.join(binDir, name + extension);
}

function connectionArgs({ host, port, database, user }) {
  return ['--host', host, '--port', String(port), '--username', user, '--dbname', database, '--no-password'];
}

function run(binDir, name, args, password, { capture = false, redactErrors = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program(binDir, name), args, {
      windowsHide: true,
      env: { ...process.env, PGPASSWORD: password, PGAPPNAME: 'OB-Gyne Local Backup', PGCONNECT_TIMEOUT: '10' },
      stdio: ['ignore', capture ? 'pipe' : 'ignore', 'pipe']
    });
    let output = '';
    let errorOutput = '';
    child.stdout?.on('data', (chunk) => { if (output.length < 100_000) output += chunk; });
    child.stderr.on('data', (chunk) => { if (!redactErrors && errorOutput.length < 4_096) errorOutput += chunk; });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) return resolve(output);
      reject(new Error(`${name} failed${code == null ? '' : ` (${code})`}. ${errorOutput.trim()}`.trim()));
    });
  });
}

async function createBackup({ binDir, connection, filePath }) {
  const outputFile = path.resolve(filePath);
  const scratch = await mkdtemp(path.join(path.dirname(outputFile), '.obg-backup-'));
  const temporary = path.join(scratch, 'clinic.dump');
  try {
    await run(binDir, 'pg_dump', [
      ...connectionArgs(connection), '--format=custom', '--no-owner', '--no-privileges', '--file', temporary
    ], connection.password, { redactErrors: true });
    const { size } = await stat(temporary);
    if (!size) throw new Error('PostgreSQL returned an empty backup.');
    await rename(temporary, outputFile);
    return { filePath: outputFile, bytes: size };
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}

async function restoreBackup({ binDir, connection, filePath }) {
  const inputFile = path.resolve(filePath);
  const file = await stat(inputFile);
  if (!file.isFile() || !file.size) throw new Error('Select a valid OB-Gyne PostgreSQL backup.');
  const entries = await run(binDir, 'pg_restore', ['--list', inputFile], connection.password, { capture: true });
  const expected = ['clinic_accounts', 'clinic_records', 'clinic_state', 'clinic_outbox', 'clinic_mutation_receipts'];
  if (!expected.every((table) => new RegExp(`\\bTABLE public ${table} `).test(entries))) {
    throw new Error('The selected backup is missing OB-Gyne local clinic tables.');
  }
  await run(binDir, 'pg_restore', [
    ...connectionArgs(connection), '--clean', '--if-exists', '--single-transaction', '--exit-on-error',
    '--no-owner', '--no-privileges', inputFile
  ], connection.password, { redactErrors: true });
  return { filePath: inputFile };
}

module.exports = { createBackup, restoreBackup };
