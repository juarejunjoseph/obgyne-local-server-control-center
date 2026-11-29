'use strict';

const clinicApi = '/api/clinic';
let clinicUser = null;
let clinicRevision = -1;
let clinicRecordRevisions = {};
let clinicLastSync = '';
let clinicEvents = null;
let clinicQueue = [];
let clinicSaving = null;
let clinicReading = null;
let clinicError = '';
let clinicConflict = false;
let clinicNeedsRender = false;
let clinicNeedsRead = false;
let clinicSessionEpoch = 0;

function clinicAccount(value) {
  try {
    if (value === undefined) return sessionStorage.getItem('obgyne.lan.account');
    if (value) sessionStorage.setItem('obgyne.lan.account', value);
    else sessionStorage.removeItem('obgyne.lan.account');
  } catch {}
}

function getCurrentUser() { return clinicUser; }
function normalizeRole(role) { return String(role || '').trim().toLowerCase() === 'administrator' ? 'administrator' : 'staff'; }
function isAdministrator() { return !!clinicUser && normalizeRole(clinicUser.role) === 'administrator'; }
function hasPermission(permission) {
  const permissions = clinicUser?.permissions || [];
  return isAdministrator() || permissions.includes('*') || permissions.includes(permission);
}
function hasAnyPermission(...permissions) { return permissions.flat().some(hasPermission); }
function getSyncQueue() { return clinicQueue; }
function clinicStatus() {
  if (clinicConflict) return 'Local records: edit conflict';
  if (clinicError) return 'Local server: connection interrupted';
  if (clinicQueue.length) return 'Local records: saving';
  return clinicLastSync ? 'Local PostgreSQL: connected' : 'Local server: connecting';
}

async function clinicRequest(route, options = {}) {
  const { body, ...settings } = options;
  let response;
  try {
    response = await fetch(clinicApi + route, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      ...settings,
      headers: {
        ...(clinicUser ? { 'X-Clinic-User': clinicUser.id } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch {
    throw new Error('The clinic server is unreachable. Check the server and your Wi-Fi, then refresh.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.ok === false) {
    const error = new Error(result?.error || 'The clinic server could not complete the request.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function clinicUpdateChrome() {
  document.querySelectorAll('[data-sync-live-status]').forEach(el => { el.textContent = clinicStatus(); });
  document.querySelectorAll('[data-sync-queue-count]').forEach(el => { el.textContent = clinicQueue.length; });
  if (state.loggedIn) {
    const notifications = document.querySelector('[data-notification-controls]');
    if (notifications) notifications.innerHTML = notificationBell();
  }
}

function clinicShowError(error) {
  if (clinicError !== error.message) toast(error.message, 'error');
  clinicError = error.message;
  clinicConflict ||= error.status === 409;
  clinicUpdateChrome();
}

async function enterClinic(user) {
  clinicUser = user;
  try {
    await clinicRefresh(false);
  } catch (error) {
    clinicUser = null;
    throw error;
  }
  clinicAccount(user.id);
  state.loggedIn = true;
  state.currentUser = user;
  render();
  clinicOpenEvents();
}

async function restoreClinicSession() {
  const account = clinicAccount();
  if (!account) return;
  const button = document.querySelector('.login-card button[type=submit]');
  if (button) button.disabled = true;
  try {
    const { user } = await clinicRequest('/session');
    if (user.id === account) await enterClinic(user);
    else clinicAccount(null);
  } catch (error) {
    if (error.status === 401) clinicAccount(null);
    const node = document.getElementById('loginError');
    if (node && error.status !== 401) node.textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
}

function clearClinicSession() {
  clinicSessionEpoch += 1;
  clinicEvents?.close();
  clinicEvents = null;
  clinicUser = null;
  clinicQueue = [];
  clinicMemory.clear();
  clinicAccount(null);
  location.reload();
}

async function logout() {
  try {
    await clinicFlush();
    if (clinicQueue.length) throw new Error('Pending changes are still open. Refresh to retry or discard them before signing out.');
    await clinicRequest('/session', { method: 'DELETE' });
    clearClinicSession();
  } catch (error) {
    clinicShowError(error);
  }
}

function clinicEditing() {
  return state.loggedIn && (['formEditor', 'visitSummary'].includes(state.view)
    || !!document.getElementById('modalMount')?.firstElementChild);
}

function clinicMayRender() {
  return state.loggedIn && !clinicEditing()
    && !document.activeElement?.matches('input, select, textarea, [contenteditable]');
}

function clinicResumeUpdates() {
  if (!clinicMayRender()) return;
  if (clinicNeedsRead) {
    clinicNeedsRead = false;
    queueMicrotask(() => clinicRefresh(true).catch(clinicShowError));
  } else if (clinicNeedsRender) {
    clinicNeedsRender = false;
    queueMicrotask(() => {
      if (clinicMayRender()) render();
      else clinicNeedsRender = true;
    });
  }
}

document.addEventListener('focusout', () => queueMicrotask(clinicResumeUpdates));

async function clinicRefresh(allowRender) {
  if (!clinicUser) return;
  if (allowRender && clinicEditing()) {
    clinicNeedsRead = true;
    return;
  }
  if (clinicQueue.length) {
    await clinicFlush();
    if (clinicQueue.length) return;
  }
  if (clinicReading) {
    await clinicReading;
  } else {
    const epoch = clinicSessionEpoch;
    clinicReading = (async () => {
      const result = await clinicRequest('/snapshot');
      if (epoch !== clinicSessionEpoch || clinicQueue.length) return;
      if (allowRender && clinicEditing()) {
        clinicNeedsRead = true;
        return;
      }
      const snapshot = result.snapshot || result;
      const revision = Number(snapshot.revision);
      if (!Number.isFinite(revision) || revision === clinicRevision) return;
      const charts = (snapshot.charts || []).map(row => ({ ...row, syncStatus: 'synced' }));
      savePatients((snapshot.patients || []).map(row => ({ ...row, syncStatus: 'synced' })));
      saveCharts(charts);
      saveAppointments((snapshot.appointments || []).map(row => ({ ...row, syncStatus: 'synced' })));
      for (const [collection, key] of Object.entries(INV_COLLECTION_KEY)) {
        invWrite(key, (snapshot.inventory?.[collection] || []).map(row => ({ ...row, syncStatus: 'synced' })));
      }
      initializeMedicineInventory();
      clinicRecordRevisions = snapshot.recordRevisions || {};
      clinicRevision = revision;
      clinicLastSync = new Date().toISOString();
      clinicNeedsRender = allowRender;
    })();
    try {
      await clinicReading;
    } catch (error) {
      if (error.status === 401 && state.loggedIn && !clinicQueue.length) clearClinicSession();
      throw error;
    } finally {
      clinicReading = null;
    }
  }
  clinicError = '';
  clinicConflict = false;
  if (allowRender && clinicNeedsRender && clinicMayRender()) {
    clinicNeedsRender = false;
    render();
  } else {
    clinicUpdateChrome();
  }
}

function clinicOpenEvents() {
  clinicEvents?.close();
  clinicEvents = new EventSource(clinicApi + '/events');
  const refresh = event => {
    const { revision } = JSON.parse(event.data);
    if (Number(revision) > clinicRevision || clinicQueue.length) clinicRefresh(true).catch(clinicShowError);
  };
  clinicEvents.addEventListener('ready', refresh);
  clinicEvents.addEventListener('change', refresh);
  clinicEvents.addEventListener('error', () => {
    if (!clinicError) clinicError = 'Waiting for the local server to reconnect.';
    clinicUpdateChrome();
    if (clinicEvents?.readyState === EventSource.CLOSED) {
      clinicRefresh(true).catch(clinicShowError);
    }
  });
  clinicEvents.addEventListener('open', () => {
    if (!clinicConflict) clinicError = '';
    clinicUpdateChrome();
  });
}

function clinicOptimisticKey(record) {
  return (record.type === 'inventory_record' || !record.data?.id)
    ? null : [record.type.replace(/_delete$/, ''), record.data.id];
}

function addToSyncQueue(payload) {
  const record = { ...structuredClone(payload), id: createId('LAN'), createdAt: new Date().toISOString() };
  const key = clinicOptimisticKey(record);
  if (key) {
    const [type, id] = key;
    const knownRevision = clinicRecordRevisions[type]?.[id];
    record.expectedRevision = knownRevision ?? 0;
  }
  clinicQueue.push(record);
  clinicUpdateChrome();
  queueMicrotask(() => clinicFlush().then(() => clinicRefresh(true)).catch(clinicShowError));
}

async function clinicFlush() {
  if (clinicSaving) return clinicSaving;
  if (!clinicQueue.length || clinicConflict) return;
  clinicSaving = (async () => {
    while (clinicQueue.length) {
      const batch = clinicQueue.slice(0, 150);
      const seen = new Set();
      const records = batch.map(record => {
        const key = clinicOptimisticKey(record)?.join(':');
        if (!key || !seen.has(key)) {
          if (key) seen.add(key);
          return record;
        }
        const { expectedRevision, ...subsequent } = record;
        return subsequent;
      });
      const { records: saved } = await clinicRequest('/record', { method: 'POST', body: { records } });
      const savedById = new Map(saved.map(entry => [entry.id, entry]));
      for (const entry of saved) {
        const revisions = (clinicRecordRevisions[entry.type] ||= {});
        revisions[entry.recordId] = entry.revision;
      }
      const remaining = clinicQueue.slice(batch.length);
      for (const record of remaining) {
        const key = clinicOptimisticKey(record);
        if (!key) continue;
        const [type, id] = key;
        if (batch.some(sent => {
          const entry = savedById.get(sent.id);
          return entry.type === type && entry.recordId === id;
        })) record.expectedRevision = clinicRecordRevisions[type][id];
      }
      clinicQueue = remaining;
      clinicLastSync = new Date().toISOString();
      clinicError = '';
    }
  })();
  try {
    await clinicSaving;
  } finally {
    clinicSaving = null;
    clinicUpdateChrome();
  }
}

async function refreshClinicRecords() {
  try {
    await clinicRefresh(true);
    if (!clinicQueue.length && !clinicConflict) toast('Clinic records are up to date.', 'success');
  } catch (error) {
    clinicShowError(error);
  }
}

async function discardClinicChanges() {
  if (clinicSaving || !confirm('Discard these pending changes and reload saved clinic records?')) return;
  clinicQueue = [];
  clinicConflict = false;
  clinicRevision = -1;
  closeModal();
  await clinicRefresh(true).catch(clinicShowError);
}

window.addEventListener('beforeunload', event => {
  if (clinicQueue.length) {
    event.preventDefault();
    event.returnValue = '';
  }
});
