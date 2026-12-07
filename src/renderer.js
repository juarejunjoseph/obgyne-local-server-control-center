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
    if ($('currentPortalVersion') && status.portal.version) {
      $('currentPortalVersion').textContent = status.portal.version.shortSha || 'local';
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
      if ($('pgAuthRow')) {
        $('pgAuthRow').classList.toggle('hidden', !status.database.authRequired);
      }
      if ($('pgAuthMessage')) {
        $('pgAuthMessage').textContent = status.database.authRequired
          ? 'PostgreSQL password required — enter your postgres password above and click Connect.'
          : (status.database.error || '');
      }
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

    const recent = status.activity.slice(0, 5);
    $('recentActivity').innerHTML = recent.length
      ? recent.map(item => `<div class="client"><span><strong>${item.event}</strong> — ${item.details}</span><small style="color:#6c7e84">${timeLabel(item.time)}</small></div>`).join('')
      : '<div class="empty">No recent activity.</div>';

    updateWebsiteMonitorUI(status.website);
  } finally {
    refreshing = false;
  }
}

// Sidebar navigation
document.querySelectorAll('.sidebar .nav').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.sidebar .nav').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const target = $(btn.dataset.target);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

// Portal & Database buttons
$('startButton').addEventListener('click', async () => { await window.controlCenter.start(); refresh(); });
$('stopButton').addEventListener('click', async () => { await window.controlCenter.stop(); refresh(); });
$('restartButton').addEventListener('click', async () => { await window.controlCenter.restart(); refresh(); });
$('openPortalButton').addEventListener('click', () => window.controlCenter.openPortal());

$('dbStartButton').addEventListener('click', async () => { await window.controlCenter.startDatabase(); refresh(); });
$('dbStopButton').addEventListener('click', async () => { await window.controlCenter.stopDatabase(); refresh(); });
if ($('pgConnectButton')) {
  $('pgConnectButton').addEventListener('click', async () => {
    const user = $('pgUserInput').value.trim() || 'postgres';
    const password = $('pgPasswordInput').value;
    try {
      await window.controlCenter.configureDatabase({ user, password, database: 'obgyne' });
      $('pgAuthMessage').textContent = 'Connected to local PostgreSQL.';
      refresh();
    } catch (e) {
      $('pgAuthMessage').textContent = 'Connection failed: ' + e.message;
    }
  });
}

// Database Studio buttons
if ($('openStudioTopButton')) {
  $('openStudioTopButton').addEventListener('click', () => window.controlCenter.openDatabaseStudio());
}
if ($('openStudioButton')) {
  $('openStudioButton').addEventListener('click', () => window.controlCenter.openDatabaseStudio());
}

// Backup, Export, Import & Seed buttons
$('backupButton').addEventListener('click', async () => {
  try {
    const file = await window.controlCenter.createBackup();
    $('backupMessage').textContent = 'Backup created: ' + file;
    refresh();
  } catch (e) {
    $('backupMessage').textContent = 'Backup failed: ' + e.message;
  }
});

$('backupFolderButton').addEventListener('click', () => window.controlCenter.showBackupFolder());

$('exportSqlButton').addEventListener('click', async () => {
  try {
    const file = await window.controlCenter.exportSql();
    $('backupMessage').textContent = 'SQL exported to: ' + file;
    refresh();
  } catch (e) {
    $('backupMessage').textContent = 'Export SQL failed: ' + e.message;
  }
});

let pendingDiffConfirm = null;

function showDiffPreviewModal({ title, subtitle, confirmLabel, preview, onConfirm }) {
  $('diffPreviewTitle').textContent = title;
  $('diffPreviewSubtitle').textContent = subtitle;
  $('confirmDiffModalBtn').textContent = confirmLabel;
  $('diffPreviewRows').innerHTML = (preview.tables || []).map(row => `
    <tr>
      <td><strong>${row.table}</strong></td>
      <td>${row.localCount}</td>
      <td>${row.incomingCount}</td>
      <td><strong style="color:#1b9b55">+${row.newCount}</strong></td>
      <td>${row.existingCount}</td>
    </tr>
  `).join('');

  const samples = preview.sampleNewPatients || [];
  const conflictsNote = preview.totalConflicts ? `<div style="color:#c43c3c;margin-top:6px"><strong>Conflicts detected:</strong> ${preview.totalConflicts} (will be flagged for review without overwriting local edits)</div>` : '';
  $('diffSampleWrap').innerHTML = (samples.length
    ? `<strong>Sample new patients to add:</strong> ${samples.join(', ')}`
    : '<strong>No new patient IDs detected</strong> (all incoming patient IDs already exist locally, or incoming file has 0 new patients).') + conflictsNote;

  pendingDiffConfirm = onConfirm;
  $('diffPreviewModal').classList.remove('hidden');
}

$('closeDiffModalBtn').addEventListener('click', () => { $('diffPreviewModal').classList.add('hidden'); pendingDiffConfirm = null; });
$('cancelDiffModalBtn').addEventListener('click', () => { $('diffPreviewModal').classList.add('hidden'); pendingDiffConfirm = null; });
$('confirmDiffModalBtn').addEventListener('click', async () => {
  const fn = pendingDiffConfirm;
  $('diffPreviewModal').classList.add('hidden');
  pendingDiffConfirm = null;
  if (fn) await fn();
});

$('importSqlButton').addEventListener('click', async () => {
  try {
    const picked = await window.controlCenter.pickAndPreviewImport();
    if (!picked || picked.canceled) return;
    const p = picked.preview;
    const subtitle = p.isLegacyClinicRecords
      ? `Detected 0.3.2-test backup format (${(p.legacySourceTables || ['clinic_records']).join(', ')}). Confirm Import will safely ADD only new/missing records while keeping your existing local patients.`
      : `Comparing ${p.fileName} against your current local PostgreSQL database before restoring.`;
    showDiffPreviewModal({
      title: `Preview Import: ${p.fileName}`,
      subtitle,
      confirmLabel: `Confirm Import (+${p.totalToInsert} new)`,
      preview: p,
      onConfirm: async () => {
        if (p.isLegacyClinicRecords) {
          const res = await window.controlCenter.importLegacyBackup(p.filePath);
          $('backupMessage').textContent = `Imported 0.3.2-test backup "${p.fileName}": +${res.insertedPatients} patients, +${res.insertedCharts} charts, +${res.insertedAppointments} appointments.`;
        } else {
          await window.controlCenter.restoreBackup(p.filePath);
          $('backupMessage').textContent = `Imported ${p.fileName} (+${p.totalToInsert} new record(s)).`;
        }
        refresh();
      }
    });
  } catch (e) {
    $('backupMessage').textContent = 'Import SQL/Dump failed: ' + e.message;
  }
});

$('seedButton').addEventListener('click', async () => {
  try {
    const res = await window.controlCenter.seedDatabase();
    if (res && !res.canceled) {
      $('backupMessage').textContent = `JSON seeded: ${res.inserted} inserted, ${res.updated} updated.`;
      refresh();
    }
  } catch (e) {
    $('backupMessage').textContent = 'Seed failed: ' + e.message;
  }
});

$('checkSyncQuickButton').addEventListener('click', async () => {
  await updateSyncStatus();
  const status = await window.controlCenter.getSyncStatus();
  alert(`Supabase Sync Status: ${status.status}\nPending uploads: ${status.pending}\nConflicts: ${status.conflicts}\nLast sync: ${status.lastSync ? new Date(status.lastSync).toLocaleString() : 'Never'}`);
});

// Autostart toggle
$('autostartToggle').addEventListener('change', async (e) => {
  await window.controlCenter.setAutostart(e.target.checked);
});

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

// Portal Update buttons (https://github.com/juarejunjoseph/obgyne-supabase.git)
$('checkUpdateButton').addEventListener('click', async () => {
  $('latestVersion').textContent = 'Checking…';
  try {
    const updates = await window.controlCenter.checkForUpdates();
    $('currentPortalVersion').textContent = updates.currentVersion || 'local';
    $('latestVersion').textContent = updates.latestVersion || 'Unknown';
    $('latestCommitMsg').textContent = updates.commitMessage || '—';
    if (updates.available) {
      if (confirm(`Portal update available (${updates.latestVersion}):\n"${updates.commitMessage}"\n\nDownload and apply update now?`)) {
        $('applyUpdateButton').click();
      }
    } else {
      alert(`Portal is up to date (${updates.latestVersion}).`);
    }
  } catch (e) {
    $('latestVersion').textContent = 'Check failed';
    alert('Update check failed: ' + e.message);
  }
});

$('applyUpdateButton').addEventListener('click', async () => {
  $('applyUpdateButton').disabled = true;
  $('applyUpdateButton').textContent = 'Updating…';
  try {
    const res = await window.controlCenter.applyUpdate();
    $('currentPortalVersion').textContent = res.shortSha;
    $('latestVersion').textContent = res.shortSha;
    $('latestCommitMsg').textContent = res.commitMessage || 'Updated';
    alert(`Portal updated to ${res.shortSha} and restarted.`);
    refresh();
  } catch (e) {
    alert('Portal update failed: ' + e.message);
  } finally {
    $('applyUpdateButton').disabled = false;
    $('applyUpdateButton').textContent = 'Apply portal update';
  }
});

// Safe Reset Controls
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

$('factoryResetButton').addEventListener('click', () => {
  $('factoryResetInput').value = '';
  $('factoryResetModal').classList.remove('hidden');
  $('factoryResetInput').focus();
});

$('closeFactoryModalBtn').addEventListener('click', () => $('factoryResetModal').classList.add('hidden'));
$('cancelFactoryModalBtn').addEventListener('click', () => $('factoryResetModal').classList.add('hidden'));
$('confirmFactoryModalBtn').addEventListener('click', async () => {
  const typed = $('factoryResetInput').value;
  try {
    const res = await window.controlCenter.factoryResetServer(typed);
    $('factoryResetModal').classList.add('hidden');
    alert(`Factory reset complete.\nRecovery backup saved to:\n${res.backupFile}`);
    refresh();
    updateSyncStatus();
  } catch (e) {
    alert('Factory reset cancelled or failed: ' + e.message);
  }
});

// Sync status & inline configuration panel
let syncConfigInitialized = false;

async function updateSyncStatus() {
  const status = await window.controlCenter.getSyncStatus();
  if ($('statusSync')) {
    const tag = status.configured ? 'good' : 'neutral';
    $('statusSync').textContent = status.status || 'Offline-only';
    $('statusSync').className = 'tag ' + tag;
  }
  if ($('supabaseSystemState')) {
    $('supabaseSystemState').textContent = status.configured ? 'Configured' : 'Local-first';
    $('supabaseSystemState').className = 'tag ' + (status.configured ? 'good' : 'neutral');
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
  if (!syncConfigInitialized) {
    if ($('syncEndpointInput')) $('syncEndpointInput').value = status.endpoint || '';
    if ($('syncScheduleEnabled')) $('syncScheduleEnabled').checked = Boolean(status.scheduleEnabled);
    if ($('syncScheduleInput')) $('syncScheduleInput').value = status.scheduleTime || '18:00';
    syncConfigInitialized = true;
  }
}

$('saveSyncConfigButton').addEventListener('click', async () => {
  const endpoint = $('syncEndpointInput').value.trim();
  if (!endpoint) {
    $('syncConfigMessage').textContent = 'Enter a Supabase Project URL.';
    return;
  }
  const token = $('syncTokenInput').value.trim();
  const scheduleEnabled = $('syncScheduleEnabled').checked;
  const scheduleTime = $('syncScheduleInput').value.trim() || '18:00';
  try {
    await window.controlCenter.configureSync(endpoint, token, scheduleEnabled, scheduleTime);
    $('syncConfigMessage').textContent = 'Saved configuration.';
    $('syncTokenInput').value = '';
    await updateSyncStatus();
  } catch (e) {
    $('syncConfigMessage').textContent = 'Save failed: ' + e.message;
  }
});

$('pullFromSupabaseButton').addEventListener('click', async () => {
  const btn = $('pullFromSupabaseButton');
  btn.disabled = true;
  btn.textContent = 'Downloading…';
  try {
    let res = await window.controlCenter.pullFromSupabase({ mode: 'auto', confirmOverwrite: false });
    if (res.requiresDecision) {
      const overwrite = confirm(
        `Local database already has ${res.localCount} record(s).\n\n` +
        `Click OK to export a local backup first and replace local data with Supabase cloud data.\n` +
        `Click Cancel to keep local records (use "Use local records & merge cloud" instead).`
      );
      if (!overwrite) return;
      res = await window.controlCenter.pullFromSupabase({ mode: 'full', confirmOverwrite: true });
    }
    alert(
      res.mode === 'full'
        ? `Downloaded ${res.inserted} record(s) from Supabase into local PostgreSQL.`
        : `Merged Supabase changes: ${res.inserted} inserted, ${res.updated} updated, ${res.conflicts} conflict(s) flagged.`
    );
    updateSyncStatus();
    refresh();
  } catch (e) {
    alert('Download from Supabase failed: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Download from Supabase (Initial Setup)';
  }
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

$('mergeCloudButton').addEventListener('click', async () => {
  try {
    const preview = await window.controlCenter.previewCloudMerge();
    showDiffPreviewModal({
      title: 'Preview Cloud Merge (Supabase → Local)',
      subtitle: `New/updated records from Supabase will be merged without wiping local edits.`,
      confirmLabel: `Confirm Merge (+${preview.totalToInsert} new, ${preview.totalToUpdate} updates)`,
      preview,
      onConfirm: async () => {
        const res = await window.controlCenter.pullFromSupabase({ mode: 'merge' });
        alert(`Merge complete: ${res.inserted} inserted, ${res.updated} updated, ${res.conflicts} conflict(s) flagged.`);
        updateSyncStatus();
        refresh();
      }
    });
  } catch (e) {
    alert('Merge preview failed: ' + e.message);
  }
});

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

// Portal Users management
async function refreshPortalUsers() {
  if (!$('portalUserList')) return;
  try {
    const users = await window.controlCenter.listPortalUsers();
    $('portalUserList').innerHTML = users.length
      ? users.map(u => `
          <div class="backup-item">
            <span><strong>${u.username}</strong> (${u.role}) — ${u.full_name || 'No name'}</span>
            <small>${u.hasPassword ? 'Password set' : 'No password'}</small>
            <button class="small" data-delete-user="${u.id}">Delete</button>
          </div>
        `).join('')
      : '<div class="empty">No portal users yet. Create an Admin and Staff account on the left.</div>';

    document.querySelectorAll('[data-delete-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (confirm(`Delete portal user "${btn.dataset.deleteUser}"?`)) {
          await window.controlCenter.deletePortalUser(btn.dataset.deleteUser);
          refreshPortalUsers();
        }
      });
    });
  } catch {}
}

if ($('savePortalUserButton')) {
  $('savePortalUserButton').addEventListener('click', async () => {
    const username = $('portalUsernameInput').value.trim();
    const fullName = $('portalFullNameInput').value.trim();
    const role = $('portalRoleSelect').value;
    const password = $('portalUserPasswordInput').value;
    if (!username) {
      $('portalUserMessage').textContent = 'Username is required.';
      return;
    }
    try {
      await window.controlCenter.savePortalUser({ username, fullName, role, password });
      $('portalUserMessage').textContent = `Saved user "${username}".`;
      $('portalUserPasswordInput').value = '';
      refreshPortalUsers();
    } catch (e) {
      $('portalUserMessage').textContent = 'Save failed: ' + e.message;
    }
  });
}

let websiteAnnouncementDirty = false;
let editingAnnouncementId = null;
let latestScheduledAnnouncements = [];

const CATEGORY_LABELS = {
  notice: 'Clinic Notice',
  holiday: 'Holiday',
  vacation: 'Vacation',
  clinic_closed: 'Clinic Closed',
  doctor_out: 'Doctor Out of Clinic'
};

function escapeHtmlText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resetAnnouncementEditor() {
  editingAnnouncementId = null;
  if ($('annCategorySelect')) $('annCategorySelect').value = 'notice';
  if ($('annStartDateInput')) $('annStartDateInput').value = '';
  if ($('annEndDateInput')) $('annEndDateInput').value = '';
  if ($('annBlockBookingToggle')) $('annBlockBookingToggle').checked = false;
  if ($('websiteAnnouncementInput')) $('websiteAnnouncementInput').value = '';
  if ($('saveAnnouncementButton')) $('saveAnnouncementButton').textContent = 'Add to Announcement Queue';
  if ($('cancelAnnouncementEditButton')) $('cancelAnnouncementEditButton').style.display = 'none';
  websiteAnnouncementDirty = false;
}

function renderScheduledAnnouncements(list) {
  const container = $('scheduledAnnouncementsList');
  if (!container) return;
  latestScheduledAnnouncements = Array.isArray(list) ? list : [];
  if (!latestScheduledAnnouncements.length) {
    container.innerHTML = '<div class="empty">No scheduled announcements queued.</div>';
    return;
  }
  container.innerHTML = latestScheduledAnnouncements.map(item => {
    const label = CATEGORY_LABELS[item.category] || 'Clinic Notice';
    const range = item.startDate
      ? (item.endDate && item.endDate !== item.startDate ? `${item.startDate} to ${item.endDate}` : item.startDate)
      : 'Always shown';
    const blockBadge = item.blockBooking
      ? '<span class="tag bad" style="font-size:10px;padding:1px 6px">Dates Blocked</span>'
      : '<span class="tag good" style="font-size:10px;padding:1px 6px">Open</span>';
    return `
      <div class="backup-item" style="align-items:flex-start;gap:8px">
        <div style="flex:1;min-width:0">
          <div><strong>${escapeHtmlText(label)}</strong> · <small>${escapeHtmlText(range)}</small> ${blockBadge}</div>
          <div style="font-size:12px;color:#3c4f56;margin-top:2px;word-break:break-word">${escapeHtmlText(item.message || 'Online booking closed for these dates.')}</div>
        </div>
        <div style="display:flex;gap:4px">
          <button class="small" data-edit-ann="${escapeHtmlText(item.id)}">Edit</button>
          <button class="small" data-delete-ann="${escapeHtmlText(item.id)}">Delete</button>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-edit-ann]').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = latestScheduledAnnouncements.find(x => x.id === btn.dataset.editAnn);
      if (!item) return;
      editingAnnouncementId = item.id;
      if ($('annCategorySelect')) $('annCategorySelect').value = item.category || 'notice';
      if ($('annStartDateInput')) $('annStartDateInput').value = item.startDate || '';
      if ($('annEndDateInput')) $('annEndDateInput').value = item.endDate || item.startDate || '';
      if ($('annBlockBookingToggle')) $('annBlockBookingToggle').checked = Boolean(item.blockBooking);
      if ($('websiteAnnouncementInput')) $('websiteAnnouncementInput').value = item.message || '';
      if ($('saveAnnouncementButton')) $('saveAnnouncementButton').textContent = 'Update Announcement';
      if ($('cancelAnnouncementEditButton')) $('cancelAnnouncementEditButton').style.display = 'inline-block';
      websiteAnnouncementDirty = true;
    });
  });

  container.querySelectorAll('[data-delete-ann]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await window.controlCenter.deleteWebsiteAnnouncement(btn.dataset.deleteAnn);
        if (editingAnnouncementId === btn.dataset.deleteAnn) resetAnnouncementEditor();
        if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Removed scheduled announcement.';
        await refresh();
      } catch (e) {
        if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Delete failed: ' + e.message;
      }
    });
  });
}

function updateWebsiteMonitorUI(website) {
  if (!website) return;
  const settings = website.settings || {};
  const toggle = $('websiteDoctorOnlineToggle');
  const statusTag = $('websiteDoctorStatusTag');
  const maxSlotsInput = $('websiteMaxSlotsInput');
  const totalEl = $('websiteBookingsTotal');
  const todayEl = $('websiteBookingsToday');
  const syncTag = $('websiteBookingsSyncTag');
  const rowsEl = $('websiteBookingsRows');

  if (toggle) toggle.checked = Boolean(settings.doctorOnline);
  if (statusTag) {
    setTag(
      statusTag,
      Boolean(settings.doctorOnline),
      'Doctor is In the Clinic Today',
      'Doctor is Out of the Clinic'
    );
  }
  if (maxSlotsInput && document.activeElement !== maxSlotsInput) {
    maxSlotsInput.value = String(settings.maxSlots || 6);
  }
  renderScheduledAnnouncements(settings.scheduledAnnouncements || []);

  if (totalEl) totalEl.textContent = String(website.totalCount || 0);
  if (todayEl) todayEl.textContent = String(website.todayCount || 0);
  if (syncTag) {
    setTag(
      syncTag,
      Boolean(website.supabaseConfigured),
      website.lastSyncedAt ? `Synced ${timeLabel(website.lastSyncedAt)}` : 'Supabase Connected',
      'Local DB Only'
    );
  }
  if (rowsEl) {
    const list = Array.isArray(website.bookings) ? website.bookings : [];
    rowsEl.innerHTML = list.length
      ? list.map(item => `
          <tr>
            <td>${escapeHtmlText(item.date || '—')}</td>
            <td>${escapeHtmlText(item.time || '—')}</td>
            <td><strong>${escapeHtmlText(item.patientName || 'Patient')}</strong></td>
            <td>${escapeHtmlText(item.clinicLocation || '—')} / ${escapeHtmlText(item.service || '—')}</td>
            <td><span class="tag good">${escapeHtmlText(item.status || 'Online Booked')}</span></td>
            <td>${item.syncedSupabase ? 'Supabase' : 'Local'}${item.syncedLocal ? ' + Local DB' : ''}</td>
          </tr>
        `).join('')
      : '<tr><td colspan="6">No website bookings for today or upcoming dates.</td></tr>';
  }
}

if ($('annCategorySelect')) {
  $('annCategorySelect').addEventListener('change', () => {
    const val = $('annCategorySelect').value;
    if ($('annBlockBookingToggle')) {
      $('annBlockBookingToggle').checked = ['holiday', 'vacation', 'clinic_closed', 'doctor_out'].includes(val);
    }
  });
}

if ($('annStartDateInput')) {
  $('annStartDateInput').addEventListener('change', () => {
    if ($('annEndDateInput') && (!$('annEndDateInput').value || $('annEndDateInput').value < $('annStartDateInput').value)) {
      $('annEndDateInput').value = $('annStartDateInput').value;
    }
  });
}

if ($('websiteAnnouncementInput')) {
  $('websiteAnnouncementInput').addEventListener('input', () => {
    websiteAnnouncementDirty = true;
  });
}

async function handleSaveWebsiteSettings() {
  const doctorOnline = Boolean($('websiteDoctorOnlineToggle') && $('websiteDoctorOnlineToggle').checked);
  const maxSlots = Math.max(1, Math.min(24, Number($('websiteMaxSlotsInput') && $('websiteMaxSlotsInput').value) || 6));
  if ($('websiteSettingsMessage')) {
    $('websiteSettingsMessage').textContent = 'Saving and publishing status & max slots...';
  }
  try {
    const res = await window.controlCenter.saveWebsiteSettings({ doctorOnline, maxSlots });
    if ($('websiteSettingsMessage')) {
      $('websiteSettingsMessage').textContent = res.supabaseSynced
        ? `Published (Max slots: ${maxSlots}).`
        : 'Saved locally (Supabase sync skipped: ' + (res.supabaseError || 'not configured') + ').';
    }
    await refresh();
  } catch (e) {
    if ($('websiteSettingsMessage')) {
      $('websiteSettingsMessage').textContent = 'Failed to save: ' + e.message;
    }
  }
}

if ($('saveAnnouncementButton')) {
  $('saveAnnouncementButton').addEventListener('click', async () => {
    const category = $('annCategorySelect') ? $('annCategorySelect').value : 'notice';
    const startDate = $('annStartDateInput') ? $('annStartDateInput').value : '';
    const endDate = ($('annEndDateInput') && $('annEndDateInput').value) || startDate;
    const blockBooking = Boolean($('annBlockBookingToggle') && $('annBlockBookingToggle').checked);
    const message = $('websiteAnnouncementInput') ? $('websiteAnnouncementInput').value.trim() : '';

    if (blockBooking && !startDate) {
      if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Select Start Date when blocking booking dates.';
      return;
    }
    if (!message && !blockBooking) {
      if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Enter an announcement message.';
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'End Date cannot be earlier than Start Date.';
      return;
    }
    try {
      const res = await window.controlCenter.upsertWebsiteAnnouncement({
        id: editingAnnouncementId || undefined,
        category,
        startDate,
        endDate,
        blockBooking,
        message
      });
      resetAnnouncementEditor();
      if ($('websiteSettingsMessage')) {
        $('websiteSettingsMessage').textContent = res.supabaseSynced
          ? 'Announcement queued & published to website.'
          : 'Announcement queued locally.';
      }
      await refresh();
    } catch (e) {
      if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Save failed: ' + e.message;
    }
  });
}

if ($('cancelAnnouncementEditButton')) {
  $('cancelAnnouncementEditButton').addEventListener('click', resetAnnouncementEditor);
}

if ($('saveWebsiteSettingsButton')) {
  $('saveWebsiteSettingsButton').addEventListener('click', handleSaveWebsiteSettings);
}
if ($('websiteDoctorOnlineToggle')) {
  $('websiteDoctorOnlineToggle').addEventListener('change', handleSaveWebsiteSettings);
}
if ($('clearWebsiteCacheButton')) {
  $('clearWebsiteCacheButton').addEventListener('click', async () => {
    try {
      await window.controlCenter.clearWebsiteCache();
      if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Cleared past-date monitor cache.';
      await refresh();
    } catch (e) {
      if ($('websiteSettingsMessage')) $('websiteSettingsMessage').textContent = 'Clear failed: ' + e.message;
    }
  });
}
if ($('syncWebsiteBookingsButton')) {
  $('syncWebsiteBookingsButton').addEventListener('click', async () => {
    const btn = $('syncWebsiteBookingsButton');
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Syncing...';
    try {
      const res = await window.controlCenter.syncWebsiteBookings();
      if ($('websiteSettingsMessage')) {
        $('websiteSettingsMessage').textContent = res.ok
          ? `Website bookings synced (${res.totalCount || 0} total, ${res.todayCount || 0} today).`
          : `Sync skipped: ${res.reason || res.error || 'Could not reach Supabase'}`;
      }
      await refresh();
    } catch (e) {
      if ($('websiteSettingsMessage')) {
        $('websiteSettingsMessage').textContent = 'Sync failed: ' + e.message;
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });
}

refresh();
refreshPortalUsers();
updateSyncStatus();
setInterval(refresh, 2500);
setInterval(refreshPortalUsers, 10000);
setInterval(updateSyncStatus, 10000);
