const $ = id => document.getElementById(id);
let refreshing = false;

function setTag(element, good, goodText, badText) {
  element.textContent = good ? goodText : badText;
  element.className = 'tag ' + (good ? 'good' : 'bad');
}

function timeLabel(value) {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const status = await window.controlCenter.getStatus();
    const running = status.portal.running;
    const dbConnected = status.database.connected;

    $('overallStatus').textContent = running ? 'Online' : 'Offline';
    $('overallStatus').className = 'status-pill ' + (running ? 'online' : 'offline');
    setTag($('appState'), running, 'Online', 'Stopped');
    setTag($('dbState'), dbConnected, 'Connected', 'Not detected');
    setTag($('networkState'), status.network.addresses.length > 0, 'Connected', 'No LAN address');
    $('portalService').textContent = running ? 'Running' : 'Stopped';
    $('databaseService').textContent = dbConnected
      ? `PostgreSQL on port ${status.database.port} — ${status.database.patients} patients, ${status.database.visits} visits, ${status.database.documents} docs`
      : 'Not detected';
    $('localIp').textContent = status.network.addresses.join(', ') || 'No active LAN IP';
    $('portalAddress').textContent = status.portal.lanUrls[0] || status.portal.localUrl;
    if ($('mdnsUrl')) $('mdnsUrl').textContent = status.portal.mdnsUrl || 'http://obgyne-clinic.local:8780/clinic';
    if ($('mdnsState')) {
      $('mdnsState').textContent = status.mdns && status.mdns.active
        ? 'Advertising obgyne-clinic.local (UDP 5353)'
        : (status.mdns && status.mdns.lastError ? `Standby (${status.mdns.lastError})` : 'Standby');
    }
    $('clientCount').textContent = status.clients.length;
    $('footerText').textContent = running ? 'Portal running. PostgreSQL ' + (dbConnected ? 'connected.' : 'not connected.') : 'Portal stopped.';
    $('startButton').disabled = running;
    $('stopButton').disabled = !running;

    // Database stats
    if (dbConnected) {
      $('dbPatients').textContent = status.database.patients;
      $('dbVisits').textContent = status.database.visits;
      $('dbDocuments').textContent = status.database.documents;
      $('dbLastBackup').textContent = status.database.lastBackup
        ? new Date(status.database.lastBackup).toLocaleString()
        : '—';
    } else {
      $('dbPatients').textContent = '—';
      $('dbVisits').textContent = '—';
      $('dbDocuments').textContent = '—';
      $('dbLastBackup').textContent = '—';
    }

    // Database buttons
    $('dbStartButton').disabled = dbConnected;
    $('dbStopButton').disabled = !dbConnected;

    // Backup list
    const backups = await window.controlCenter.listBackups();
    $('backupList').innerHTML = backups.length
      ? backups.map(b => `<div class="backup-item"><span>${b.name}</span><small>${new Date(b.mtime).toLocaleString()}</small><button class="small" data-restore="${b.path}">Restore</button></div>`).join('')
      : '<div class="empty">No backups yet.</div>';
    document.querySelectorAll('[data-restore]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (confirm('Restore from ' + btn.dataset.restore + '? This will replace current data.')) {
          await window.controlCenter.restoreBackup(btn.dataset.restore);
          refresh();
        }
      });
    });

    // Autostart toggle
    const autostart = await window.controlCenter.getAutostart();
    $('autostartToggle').checked = autostart.openAtLogin || false;

    // Firewall status
    const firewall = await window.controlCenter.getFirewallStatus();
    if ($('firewallStatus')) {
      setTag($('firewallStatus'), firewall.configured, 'Configured', 'Not configured');
    }

    $('clientList').innerHTML = status.clients.length
      ? status.clients.map(client =>
          `<div class="client"><span><strong>${client.deviceLabel || 'Clinic Device'}</strong> <small style="color:#6c7e84">(${client.ip})</small></span><strong>Seen ${timeLabel(client.lastSeen)}</strong></div>`
        ).join('')
      : '<div class="empty">Open http://obgyne-clinic.local:8780/clinic from another device to test discovery.</div>';

    $('activityRows').innerHTML = status.activity.length
      ? status.activity.map(item => '<tr><td>' + timeLabel(item.time) + '</td><td>' + item.event + '</td><td>' + item.details + '</td></tr>').join('')
      : '<tr><td colspan="3">No activity yet.</td></tr>';
  } finally {
    refreshing = false;
  }
}

// Button handlers
$('startButton').addEventListener('click', async () => { await window.controlCenter.start(); refresh(); });
$('stopButton').addEventListener('click', async () => { await window.controlCenter.stop(); refresh(); });
$('restartButton').addEventListener('click', async () => { await window.controlCenter.restart(); refresh(); });
$('openPortalButton').addEventListener('click', () => window.controlCenter.openPortal());

// Database buttons
$('dbStartButton').addEventListener('click', async () => { await window.controlCenter.startDatabase(); refresh(); });
$('dbStopButton').addEventListener('click', async () => { await window.controlCenter.stopDatabase(); refresh(); });

// Backup buttons
$('backupButton').addEventListener('click', async () => {
  const file = await window.controlCenter.createBackup();
  $('backupMessage').textContent = 'Backup created: ' + file;
  refresh();
});
$('testBackupButton').addEventListener('click', async () => {
  const file = await window.controlCenter.createTestBackup();
  $('backupMessage').textContent = 'Test backup marker created: ' + file;
  refresh();
});
$('backupFolderButton').addEventListener('click', () => window.controlCenter.showBackupFolder());

// Seed button
$('seedButton').addEventListener('click', async () => {
  const file = prompt('Enter path to backup JSON file for seeding:');
  if (file) {
    try {
      await window.controlCenter.seedDatabase(file);
      $('backupMessage').textContent = 'Database seeded successfully.';
      refresh();
    } catch (e) {
      $('backupMessage').textContent = 'Seed failed: ' + e.message;
    }
  }
});

// Autostart toggle
$('autostartToggle').addEventListener('change', async (e) => {
  await window.controlCenter.setAutostart(e.target.checked);
});

// Database Studio buttons
if ($('openStudioTopButton')) {
  $('openStudioTopButton').addEventListener('click', () => window.controlCenter.openDatabaseStudio());
}
if ($('openStudioButton')) {
  $('openStudioButton').addEventListener('click', () => window.controlCenter.openDatabaseStudio());
}

// Firewall button
$('firewallButton').addEventListener('click', async () => {
  try {
    const res = await window.controlCenter.configureFirewall();
    alert(res.ok ? 'Windows Firewall rules configured (TCP 8780 & UDP 5353).' : res.message);
    refresh();
  } catch (e) {
    alert('Firewall configuration failed: ' + e.message);
  }
});

// Safe Reset Controls
if ($('resetTestDataButton')) {
  $('resetTestDataButton').addEventListener('click', async () => {
    if (!confirm('Option A: Reset Local Test Data?\n\nA timestamped local backup will be exported first. Patients, Visits, Clinical Documents, Appointments, and sync queues will be cleared. Staff accounts, Supabase credentials, and server settings will be preserved.')) {
      return;
    }
    try {
      const res = await window.controlCenter.resetLocalTestData();
      alert(`Local test data reset complete.\nRecovery backup saved to:\n${res.backupFile}`);
      refresh();
      updateSyncStatus();
    } catch (e) {
      alert('Reset failed: ' + e.message);
    }
  });
}

if ($('factoryResetButton')) {
  $('factoryResetButton').addEventListener('click', async () => {
    const typed = prompt('Option B: FACTORY RESET THIS SERVER\n\nThis exports a local backup first, then wipes ALL local records, staff accounts, Supabase credentials, and server settings (Supabase cloud data is never deleted).\n\nType RESET to confirm:');
    if (typed === null) return;
    try {
      const res = await window.controlCenter.factoryResetServer(typed);
      alert(`Factory reset complete.\nRecovery backup saved to:\n${res.backupFile}`);
      refresh();
      updateSyncStatus();
    } catch (e) {
      alert('Factory reset cancelled or failed: ' + e.message);
    }
  });
}

// Update buttons
$('checkUpdateButton').addEventListener('click', async () => {
  const updates = await window.controlCenter.checkForUpdates();
  if (updates.available) {
    if (confirm(`Update available: v${updates.latest}. Install from ${updates.url}?`)) {
      window.open(updates.url, '_blank');
    }
  } else {
    alert('No update available.');
  }
  $('latestVersion').textContent = updates.latest || updates.current || 'Check failed';
});
$('applyUpdateButton').addEventListener('click', () => window.controlCenter.prototypeNotice('Apply update'));

// Google Drive buttons
$('configureDriveButton').addEventListener('click', () => {
  const token = prompt('Enter Google Drive OAuth token:');
  const folderId = prompt('Enter Google Drive folder ID (optional):') || null;
  if (token) {
    window.controlCenter.configureGoogleDrive(token, folderId).then(r => {
      refresh();
    }).catch(e => alert('Configure failed: ' + e.message));
  }
});
$('uploadToDriveButton').addEventListener('click', async () => {
  const file = await window.controlCenter.createBackup();
  const result = await window.controlCenter.uploadToGoogleDrive(file);
  if (result) {
    alert('Uploaded to Google Drive:\n' + result.name + '\n' + result.webViewLink);
    refresh();
  } else {
    alert('Upload failed. Check configuration.');
  }
});

// Recent activity display
function updateRecentActivity() {
  const activity = $('activityRows').querySelectorAll('tbody tr')[0] ?
    Array.from($('activityRows').querySelectorAll('tbody tr')) : [];
  const recent = activity.slice(0, 5);
  $('recentActivity').innerHTML = recent.length
    ? recent.map(r => r.outerHTML).join('')
    : '<div class="empty">No recent activity.</div>';
}

document.querySelectorAll('[data-restore]').forEach(button => {
  button.addEventListener('click', async () => {
    if (confirm('Restore from ' + button.dataset.restore + '? This will replace current data.')) {
      await window.controlCenter.restoreBackup(button.dataset.restore);
      refresh();
    }
  });
});

// Google Drive config status
async function updateDriveStatus() {
  const config = await window.controlCenter.getGoogleDriveConfig();
  $('driveConfigured').textContent = config.configured ? 'Yes' : 'No';
  $('driveConfigured').className = 'tag ' + (config.configured ? 'good' : 'neutral');
  const backups = await window.controlCenter.listBackups();
  $('driveUploadCount').textContent = backups.length > 0 ? backups.length : '—';
}

// Sync status
async function updateSyncStatus() {
  const status = await window.controlCenter.getSyncStatus();
  if ($('statusSync')) {
    const tag = status.configured ? 'good' : 'neutral';
    $('statusSync').textContent = status.status || 'Offline-only';
    $('statusSync').className = 'tag ' + tag;
  }
  if ($('lastSync')) {
    $('lastSync').textContent = status.lastSync ? new Date(status.lastSync).toLocaleString() : 'Never';
  }
  if ($('pendingSync')) {
    $('pendingSync').textContent = status.pending || 0;
  }
  if ($('conflictCount')) {
    const conflicts = status.conflicts || 0;
    $('conflictCount').textContent = conflicts;
    $('conflictCount').className = 'tag ' + (conflicts > 0 ? 'bad' : 'good');
  }
  if ($('syncSchedule')) {
    $('syncSchedule').textContent = status.scheduleEnabled ? `Daily at ${status.scheduleTime}` : 'Manual only';
  }
}

// Sync buttons
$('configureSyncButton').addEventListener('click', () => {
  const endpoint = prompt('Enter Supabase project URL (e.g. https://xyz.supabase.co):');
  if (!endpoint) return;
  const token = prompt('Enter Supabase API key / service token:') || '';
  const scheduleTime = prompt('Optional daily auto-sync closing time (HH:MM, 24h) or leave blank for manual only:', '18:00');
  const scheduleEnabled = Boolean(scheduleTime && /^\d{2}:\d{2}$/.test(scheduleTime.trim()));
  window.controlCenter.configureSync(endpoint, token, scheduleEnabled, scheduleTime ? scheduleTime.trim() : '18:00')
    .then(updateSyncStatus)
    .catch(e => alert('Configure failed: ' + e.message));
});

$('syncNowButton').addEventListener('click', async () => {
  try {
    const result = await window.controlCenter.syncNow();
    alert(`Incremental sync complete: ${result.synced} modified record(s) uploaded.`);
    updateSyncStatus();
  } catch (e) {
    alert('Sync failed: ' + e.message);
  }
});

if ($('mergeCloudButton')) {
  $('mergeCloudButton').addEventListener('click', async () => {
    try {
      const res = await window.controlCenter.restoreOrMergeCloud({ mode: 'merge', cloudSnapshot: {} });
      alert(`Merge complete: ${res.inserted} inserted, ${res.updated} updated, ${res.conflicts} conflict(s) flagged.`);
      updateSyncStatus();
      refresh();
    } catch (e) {
      alert('Merge failed: ' + e.message);
    }
  });
}

if ($('resolveConflictsButton')) {
  $('resolveConflictsButton').addEventListener('click', async () => {
    const conflicts = await window.controlCenter.listSyncConflicts();
    if (!conflicts.length) {
      alert('No unresolved sync conflicts.');
      return;
    }
    const first = conflicts[0];
    const acceptCloud = confirm(
      `Conflict in ${first.table_name} (ID: ${first.record_id})\n\n` +
      `OK = Accept Cloud Record\nCancel = Keep Local Record`
    );
    await window.controlCenter.resolveSyncConflict(first.id, acceptCloud ? 'accept_cloud' : 'keep_local');
    updateSyncStatus();
    refresh();
  });
}

refresh();
updateDriveStatus();
updateSyncStatus();
setInterval(refresh, 2500);
setInterval(updateSyncStatus, 10000);