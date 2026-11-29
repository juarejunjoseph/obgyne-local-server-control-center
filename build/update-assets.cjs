'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

async function finalizeUpdateAssets(projectRoot) {
  const pkg = JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
  const dist = path.resolve(projectRoot, pkg.build.directories.output);
  const channel = pkg.build.publish.channel;
  const manifestName = channel + '.yml';
  const manifest = await fs.readFile(path.join(dist, manifestName), 'utf8');
  const version = manifest.match(/^version:\s*['"]?([^\s'"]+)['"]?\s*$/m)?.[1];
  if (version !== pkg.version) throw new Error('Update manifest does not match the package version.');
  const installer = pkg.build.win.artifactName.replace('${version}', pkg.version).replace('${ext}', 'exe');
  if (!manifest.includes(installer)) throw new Error('Update manifest does not reference the expected installer.');
  const assets = [installer, installer + '.blockmap'];
  for (const name of assets) {
    if (!(await fs.stat(path.join(dist, name))).size) throw new Error('Update asset is empty: ' + name);
  }
  // PrivateGitHubProvider reads latest.yml even for a prerelease channel.
  // Both manifests must describe exactly the same installer.
  if (manifestName !== 'latest.yml') await fs.copyFile(path.join(dist, manifestName), path.join(dist, 'latest.yml'));
  assets.push(manifestName);
  if (manifestName !== 'latest.yml') assets.push('latest.yml');
  const sqlName = 'direct-clinic-tables.sql';
  await fs.copyFile(path.join(projectRoot, 'cloud', sqlName), path.join(dist, sqlName));
  assets.push(sqlName);
  const hashes = [];
  for (const name of assets) {
    const hash = createHash('sha256').update(await fs.readFile(path.join(dist, name))).digest('hex');
    hashes.push(hash + '  ' + name);
  }
  await fs.writeFile(path.join(dist, 'SHA256SUMS.txt'), hashes.join('\n') + '\n');
  return assets;
}

module.exports = { finalizeUpdateAssets };
if (require.main === module) {
  finalizeUpdateAssets(path.resolve(__dirname, '..')).then((assets) => {
    console.log('Prepared ' + assets.length + ' update assets and SHA256SUMS.txt. Nothing was published.');
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
