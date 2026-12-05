const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const DEFAULT_REPO_OWNER = 'juarejunjoseph';
const DEFAULT_REPO_NAME = 'obgyne-supabase';
const DEFAULT_REPO_URL = `https://github.com/${DEFAULT_REPO_OWNER}/${DEFAULT_REPO_NAME}.git`;

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, opts, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error((stderr || stdout || err.message).trim()));
      }
      resolve({ stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

class PortalUpdater {
  constructor({ dataDirectory, repoOwner = DEFAULT_REPO_OWNER, repoName = DEFAULT_REPO_NAME, branch = 'main', onLog } = {}) {
    this.dataDirectory = dataDirectory || process.cwd();
    this.repoOwner = repoOwner;
    this.repoName = repoName;
    this.branch = branch;
    this.repoUrl = `https://github.com/${this.repoOwner}/${this.repoName}.git`;
    this.onLog = onLog || (() => {});
  }

  portalDir() {
    return path.join(this.dataDirectory, 'portal');
  }

  fallbackDevPortalDir() {
    return path.join(__dirname, '..', '..', this.repoName);
  }

  resolveActivePortalDir() {
    const managed = this.portalDir();
    if (fs.existsSync(path.join(managed, 'index.html'))) {
      return managed;
    }
    const devDir = this.fallbackDevPortalDir();
    if (fs.existsSync(path.join(devDir, 'index.html'))) {
      return devDir;
    }
    return managed;
  }

  versionFilePath() {
    return path.join(this.dataDirectory, 'portal-version.json');
  }

  getLocalVersionInfo() {
    const p = this.versionFilePath();
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch {}
    }
    const activeDir = this.resolveActivePortalDir();
    const installed = fs.existsSync(path.join(activeDir, 'index.html'));
    return {
      installed,
      commitSha: null,
      shortSha: installed ? 'local' : 'not-installed',
      updatedAt: null,
      source: this.repoUrl
    };
  }

  saveLocalVersionInfo(info) {
    fs.mkdirSync(this.dataDirectory, { recursive: true });
    fs.writeFileSync(this.versionFilePath(), JSON.stringify(info, null, 2));
  }

  async checkForUpdates() {
    const local = this.getLocalVersionInfo();
    const apiUrl = `https://api.github.com/repos/${this.repoOwner}/${this.repoName}/commits/${this.branch}`;

    const res = await fetch(apiUrl, {
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'OB-Gyne-Server-Control-Center'
      }
    });

    if (!res.ok) {
      throw new Error(`GitHub check failed (${res.status} ${res.statusText})`);
    }

    const commit = await res.json();
    const latestSha = commit.sha;
    const shortLatest = latestSha ? latestSha.slice(0, 7) : 'unknown';
    const commitMessage = (commit.commit && commit.commit.message ? commit.commit.message.split('\n')[0] : '').trim();
    const publishedAt = commit.commit?.committer?.date || commit.commit?.author?.date || null;

    const available = !local.installed || (Boolean(latestSha) && local.commitSha !== latestSha);

    this.onLog('Portal Update', available
      ? `Update available from ${this.repoName}: ${shortLatest}`
      : `Portal is up to date (${shortLatest})`);

    return {
      ok: true,
      available,
      repoUrl: this.repoUrl,
      branch: this.branch,
      currentSha: local.commitSha,
      currentVersion: local.shortSha || 'not-installed',
      latestSha,
      latestVersion: shortLatest,
      commitMessage,
      publishedAt
    };
  }

  async applyUpdate() {
    const check = await this.checkForUpdates();
    const targetDir = this.portalDir();
    const tempZip = path.join(this.dataDirectory, 'portal-update.zip');
    const extractDir = path.join(this.dataDirectory, 'portal-extract-tmp');

    fs.mkdirSync(this.dataDirectory, { recursive: true });
    if (fs.existsSync(extractDir)) fs.rmSync(extractDir, { recursive: true, force: true });
    if (fs.existsSync(tempZip)) fs.rmSync(tempZip, { force: true });

    const zipUrl = `https://github.com/${this.repoOwner}/${this.repoName}/archive/refs/heads/${this.branch}.zip`;
    this.onLog('Portal Update', `Downloading ${this.repoName} (${check.latestVersion})…`);

    const res = await fetch(zipUrl, {
      headers: { 'User-Agent': 'OB-Gyne-Server-Control-Center' }
    });
    if (!res.ok) {
      throw new Error(`Failed to download portal archive (${res.status} ${res.statusText})`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(tempZip, buf);
    fs.mkdirSync(extractDir, { recursive: true });

    if (process.platform === 'win32') {
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-Command',
        `Expand-Archive -Path '${tempZip.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
      ]);
    } else {
      await execFileAsync('unzip', ['-q', '-o', tempZip, '-d', extractDir]);
    }

    const entries = fs.readdirSync(extractDir).filter(e => fs.statSync(path.join(extractDir, e)).isDirectory());
    if (!entries.length) {
      throw new Error('Extracted portal archive is empty');
    }

    const extractedRoot = path.join(extractDir, entries[0]);
    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
    fs.cpSync(extractedRoot, targetDir, { recursive: true });

    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.rmSync(tempZip, { force: true });

    const versionInfo = {
      installed: true,
      commitSha: check.latestSha,
      shortSha: check.latestVersion,
      commitMessage: check.commitMessage,
      updatedAt: new Date().toISOString(),
      source: this.repoUrl
    };
    this.saveLocalVersionInfo(versionInfo);
    this.onLog('Portal Update', `Portal updated to ${check.latestVersion} (${check.commitMessage})`);

    return {
      ok: true,
      ...versionInfo,
      portalDir: targetDir
    };
  }
}

module.exports = { PortalUpdater, DEFAULT_REPO_URL };
