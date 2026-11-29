'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { finalizeUpdateAssets } = require('../build/update-assets.cjs');

async function fixture(t, version = '0.3.0-test') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'obgyne-update-assets-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'dist'));
  await fs.mkdir(path.join(root, 'cloud'));
  await fs.writeFile(path.join(root, 'cloud/direct-clinic-tables.sql'), '-- setup SQL');
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({
    version: '0.3.0-test', build: { directories: { output: 'dist' }, publish: { channel: 'test' },
      win: { artifactName: 'Control-${version}.${ext}' } }
  }));
  await fs.writeFile(path.join(root, 'dist/test.yml'), 'version: ' + version + '\npath: Control-0.3.0-test.exe\n');
  await fs.writeFile(path.join(root, 'dist/Control-0.3.0-test.exe'), 'installer bytes');
  await fs.writeFile(path.join(root, 'dist/Control-0.3.0-test.exe.blockmap'), 'blockmap bytes');
  return root;
}

test('release assets include identical public/private manifests and verifiable checksums', async (t) => {
  const root = await fixture(t);
  const assets = await finalizeUpdateAssets(root);
  assert.equal(assets.length, 5);
  assert.equal(await fs.readFile(path.join(root, 'dist/direct-clinic-tables.sql'), 'utf8'), '-- setup SQL');
  assert.deepEqual(await fs.readFile(path.join(root, 'dist/test.yml')), await fs.readFile(path.join(root, 'dist/latest.yml')));
  const hashes = await fs.readFile(path.join(root, 'dist/SHA256SUMS.txt'), 'utf8');
  for (const name of assets) {
    const hash = createHash('sha256').update(await fs.readFile(path.join(root, 'dist', name))).digest('hex');
    assert.ok(hashes.includes(hash + '  ' + name + '\n'));
  }
});

test('stale release manifests cannot be packaged as the current version', async (t) => {
  const root = await fixture(t, '0.2.1-test');
  await assert.rejects(finalizeUpdateAssets(root), /does not match/);
  await assert.rejects(fs.stat(path.join(root, 'dist/latest.yml')), { code: 'ENOENT' });
});

test('missing installers cannot produce release checksums', async (t) => {
  const root = await fixture(t);
  await fs.unlink(path.join(root, 'dist/Control-0.3.0-test.exe'));
  await assert.rejects(finalizeUpdateAssets(root), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(root, 'dist/SHA256SUMS.txt')), { code: 'ENOENT' });
});
