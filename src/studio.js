const $ = id => document.getElementById(id);

const state = {
  tables: [],
  activeTable: null,
  page: 1,
  pageSize: 50,
  sortBy: null,
  sortDir: 'DESC',
  search: '',
  unlockSystem: false,
  selectedIds: new Set(),
  currentRows: []
};

function showBanner(msg, isError = false) {
  const el = $('statusBanner');
  el.textContent = msg;
  el.className = 'status-banner ' + (isError ? 'error' : 'success');
  if (!isError) {
    setTimeout(() => { el.classList.add('hidden'); }, 3500);
  }
}

function hideBanner() {
  $('statusBanner').classList.add('hidden');
}

function formatCellValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

async function loadTables() {
  try {
    const tables = await window.controlCenter.studioListTables();
    state.tables = tables;
    $('tableCountBadge').textContent = tables.length;

    const listEl = $('tableList');
    if (!tables.length) {
      listEl.innerHTML = '<div class="empty-msg">No public tables found.</div>';
      return;
    }

    listEl.innerHTML = '';
    for (const t of tables) {
      const btn = document.createElement('button');
      btn.className = 'table-item' + (state.activeTable === t.name ? ' active' : '');
      const lockIcon = t.isSystem && !state.unlockSystem ? '🔒 ' : '';
      btn.innerHTML = `<span>${lockIcon}${t.name}</span><span class="row-badge">${t.rowCount}</span>`;
      btn.addEventListener('click', () => selectTable(t.name));
      listEl.appendChild(btn);
    }

    if (!state.activeTable && tables.length) {
      await selectTable(tables[0].name);
    }
  } catch (err) {
    showBanner('Failed to load schema: ' + err.message, true);
  }
}

async function selectTable(tableName) {
  state.activeTable = tableName;
  state.page = 1;
  state.sortBy = null;
  state.sortDir = 'DESC';
  state.selectedIds.clear();
  updateDeleteButton();
  await loadTablesAndRows();
}

async function loadTablesAndRows() {
  // Re-render sidebar active state
  document.querySelectorAll('.table-item').forEach((el, idx) => {
    const t = state.tables[idx];
    if (t) el.classList.toggle('active', t.name === state.activeTable);
  });
  await loadRows();
}

async function loadRows() {
  if (!state.activeTable) return;
  hideBanner();
  try {
    const res = await window.controlCenter.studioQueryTable({
      table: state.activeTable,
      page: state.page,
      pageSize: state.pageSize,
      sortBy: state.sortBy,
      sortDir: state.sortDir,
      search: state.search
    });

    const meta = res.table;
    state.currentRows = res.rows;
    const locked = meta.isSystem && !state.unlockSystem;

    $('activeTableTitle').textContent = meta.name;
    $('lockBadge').classList.toggle('hidden', !locked);
    $('rowCountLabel').textContent = `${res.total} row(s)`;
    $('newRecordBtn').disabled = locked;
    $('paginationInfo').textContent = `Page ${res.page} of ${res.totalPages} (${res.total} total)`;
    $('prevPageBtn').disabled = res.page <= 1;
    $('nextPageBtn').disabled = res.page >= res.totalPages;

    renderGrid(meta, res.rows, locked);
  } catch (err) {
    showBanner('Query failed: ' + err.message, true);
  }
}

function updateDeleteButton() {
  const count = state.selectedIds.size;
  const meta = state.tables.find(t => t.name === state.activeTable);
  const locked = meta ? (meta.isSystem && !state.unlockSystem) : true;
  $('deleteSelectedBtn').textContent = `Delete Selected (${count})`;
  $('deleteSelectedBtn').disabled = count === 0 || locked;
}

function renderGrid(meta, rows, locked) {
  const head = $('gridHead');
  const body = $('gridBody');
  head.innerHTML = '';
  body.innerHTML = '';

  const headRow = document.createElement('tr');
  const checkTh = document.createElement('th');
  checkTh.style.width = '36px';
  const selectAllCb = document.createElement('input');
  selectAllCb.type = 'checkbox';
  selectAllCb.disabled = locked;
  selectAllCb.addEventListener('change', () => {
    state.selectedIds.clear();
    if (selectAllCb.checked) {
      for (const r of rows) {
        if (r[meta.primaryKey] !== undefined) state.selectedIds.add(String(r[meta.primaryKey]));
      }
    }
    document.querySelectorAll('.row-select-cb').forEach(cb => { cb.checked = selectAllCb.checked; });
    updateDeleteButton();
  });
  checkTh.appendChild(selectAllCb);
  headRow.appendChild(checkTh);

  const syncTh = document.createElement('th');
  syncTh.innerHTML = '<div class="col-head"><span class="col-name">Sync</span><span class="col-type">status</span></div>';
  headRow.appendChild(syncTh);

  for (const col of meta.columns) {
    const th = document.createElement('th');
    const arrow = state.sortBy === col.name ? (state.sortDir === 'ASC' ? ' ▲' : ' ▼') : '';
    const pkBadge = col.isPrimaryKey ? '<span class="pk-pill">PK</span>' : '';
    th.innerHTML = `
      <div class="col-head">
        <span class="col-name">${col.name}${pkBadge}${arrow}</span>
        <span class="col-type">${col.dataType}</span>
      </div>`;
    th.addEventListener('click', () => {
      if (state.sortBy === col.name) {
        state.sortDir = state.sortDir === 'ASC' ? 'DESC' : 'ASC';
      } else {
        state.sortBy = col.name;
        state.sortDir = 'ASC';
      }
      loadRows();
    });
    headRow.appendChild(th);
  }
  head.appendChild(headRow);

  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = meta.columns.length + 2;
    td.className = 'empty-msg';
    td.textContent = 'No records found.';
    tr.appendChild(td);
    body.appendChild(tr);
    return;
  }

  for (const row of rows) {
    const tr = document.createElement('tr');
    const pkVal = row[meta.primaryKey];

    const cbTd = document.createElement('td');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'row-select-cb';
    cb.disabled = locked;
    cb.checked = state.selectedIds.has(String(pkVal));
    cb.addEventListener('change', () => {
      if (cb.checked) state.selectedIds.add(String(pkVal));
      else state.selectedIds.delete(String(pkVal));
      updateDeleteButton();
    });
    cbTd.appendChild(cb);
    tr.appendChild(cbTd);

    const syncTd = document.createElement('td');
    const syncState = row.__syncStatus || 'synced';
    syncTd.innerHTML = `<span class="sync-badge ${syncState}">${syncState}</span>`;
    tr.appendChild(syncTd);

    for (const col of meta.columns) {
      const td = document.createElement('td');
      const displayVal = formatCellValue(row[col.name]);
      td.textContent = displayVal;
      td.title = locked ? 'Unlock system tables to edit' : 'Double-click to edit';

      if (!locked && !col.isPrimaryKey) {
        td.addEventListener('dblclick', () => startCellEdit(td, meta, row, col));
      }
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
}

function startCellEdit(td, meta, row, col) {
  if (td.classList.contains('cell-editing')) return;
  const original = formatCellValue(row[col.name]);
  td.classList.add('cell-editing');
  td.textContent = '';

  const input = document.createElement('input');
  input.className = 'cell-input';
  input.value = original;
  td.appendChild(input);
  input.focus();
  input.select();

  let committed = false;
  const cancel = () => {
    if (committed) return;
    committed = true;
    td.classList.remove('cell-editing');
    td.textContent = original;
  };

  const save = async () => {
    if (committed) return;
    committed = true;
    const nextVal = input.value;
    td.classList.remove('cell-editing');
    if (nextVal === original) {
      td.textContent = original;
      return;
    }
    try {
      await window.controlCenter.studioUpdateCell({
        table: meta.name,
        pkColumn: meta.primaryKey,
        pkValue: row[meta.primaryKey],
        column: col.name,
        value: nextVal,
        unlockSystem: state.unlockSystem
      });
      showBanner(`Saved ${meta.name}.${col.name} (updated_at refreshed & broadcast sent)`);
      await loadRows();
    } catch (err) {
      td.textContent = original;
      showBanner('Validation / save error: ' + err.message, true);
    }
  };

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') save();
    else if (e.key === 'Escape') cancel();
  });
  input.addEventListener('blur', save);
}

// New Record Modal
function openNewRecordModal() {
  const meta = state.tables.find(t => t.name === state.activeTable);
  if (!meta) return;
  $('newRecordModalTitle').textContent = `New Record — ${meta.name}`;
  const form = $('newRecordForm');
  form.innerHTML = '';

  for (const col of meta.columns) {
    if (col.name === 'created_at' || col.name === 'updated_at') continue;
    const wrap = document.createElement('div');
    wrap.className = 'form-field';
    const placeholder = col.isPrimaryKey ? 'Auto-generated if blank' : col.dataType;
    wrap.innerHTML = `
      <label><span>${col.name}${col.isPrimaryKey ? ' (PK)' : ''}</span><span class="muted">${col.dataType}</span></label>
      <input type="text" data-col="${col.name}" placeholder="${placeholder}">
    `;
    form.appendChild(wrap);
  }
  $('newRecordModal').classList.remove('hidden');
}

async function saveNewRecord() {
  const row = {};
  $('newRecordForm').querySelectorAll('input[data-col]').forEach(inp => {
    if (inp.value.trim() !== '') {
      row[inp.dataset.col] = inp.value;
    }
  });

  try {
    await window.controlCenter.studioInsertRow({
      table: state.activeTable,
      row,
      unlockSystem: state.unlockSystem
    });
    $('newRecordModal').classList.add('hidden');
    showBanner(`Inserted new record into ${state.activeTable}`);
    await loadTables();
    await loadRows();
  } catch (err) {
    showBanner('Insert failed: ' + err.message, true);
  }
}

// Delete Modal
function openDeleteModal() {
  const meta = state.tables.find(t => t.name === state.activeTable);
  if (!meta || state.selectedIds.size === 0) return;

  const list = $('deleteSummaryList');
  list.innerHTML = '';
  for (const id of state.selectedIds) {
    const row = state.currentRows.find(r => String(r[meta.primaryKey]) === id);
    const label = row ? (row.name || row.full_name || row.username || row.title || row.patient_id || '') : '';
    const li = document.createElement('li');
    li.textContent = label ? `${meta.primaryKey}: ${id} — ${label}` : `${meta.primaryKey}: ${id}`;
    list.appendChild(li);
  }
  $('deleteModal').classList.remove('hidden');
}

async function confirmDelete() {
  const meta = state.tables.find(t => t.name === state.activeTable);
  if (!meta) return;
  try {
    const res = await window.controlCenter.studioDeleteRows({
      table: meta.name,
      pkColumn: meta.primaryKey,
      pkValues: [...state.selectedIds],
      unlockSystem: state.unlockSystem
    });
    state.selectedIds.clear();
    updateDeleteButton();
    $('deleteModal').classList.add('hidden');
    showBanner(`Deleted ${res.deleted} row(s) from ${meta.name}`);
    await loadTables();
    await loadRows();
  } catch (err) {
    showBanner('Delete failed: ' + err.message, true);
  }
}

// SQL Runner
async function executeSql(allowDestructive = false) {
  const sql = $('sqlInput').value.trim();
  const msgEl = $('sqlMessage');
  msgEl.classList.add('hidden');
  if (!sql) return;

  try {
    const res = await window.controlCenter.studioRunSql({ sql, allowDestructive });
    if (res.requiresConfirmation) {
      if (confirm(`⚠️ DESTRUCTIVE SQL WARNING\n\n${res.reason}\n\nAre you sure you want to execute this query?`)) {
        return executeSql(true);
      }
      return;
    }

    msgEl.textContent = res.message || `${res.command} completed (${res.rowCount} row(s))`;
    msgEl.className = 'status-banner success';

    const head = $('sqlResultHead');
    const body = $('sqlResultBody');
    head.innerHTML = '';
    body.innerHTML = '';

    const fields = res.fields && res.fields.length ? res.fields : (res.rows[0] ? Object.keys(res.rows[0]) : []);
    if (fields.length) {
      const tr = document.createElement('tr');
      for (const f of fields) {
        const th = document.createElement('th');
        th.textContent = f;
        tr.appendChild(th);
      }
      head.appendChild(tr);

      for (const r of res.rows) {
        const rowTr = document.createElement('tr');
        for (const f of fields) {
          const td = document.createElement('td');
          td.textContent = formatCellValue(r[f]);
          rowTr.appendChild(td);
        }
        body.appendChild(rowTr);
      }
    } else {
      body.innerHTML = '<tr><td class="empty-msg">Query executed with no result rows.</td></tr>';
    }
  } catch (err) {
    msgEl.textContent = 'SQL Error: ' + err.message;
    msgEl.className = 'status-banner error';
  }
}

// Event wiring
$('tabTableEditor').addEventListener('click', () => {
  $('tabTableEditor').classList.add('active');
  $('tabSqlRunner').classList.remove('active');
  $('tableEditorView').classList.add('active');
  $('sqlRunnerView').classList.remove('active');
});

$('tabSqlRunner').addEventListener('click', () => {
  $('tabSqlRunner').classList.add('active');
  $('tabTableEditor').classList.remove('active');
  $('sqlRunnerView').classList.add('active');
  $('tableEditorView').classList.remove('active');
});

$('unlockSystemToggle').addEventListener('change', e => {
  state.unlockSystem = e.target.checked;
  loadTables().then(loadRows);
});

$('refreshSchemaBtn').addEventListener('click', () => loadTables().then(loadRows));
$('refreshRowsBtn').addEventListener('click', loadRows);
$('searchInput').addEventListener('input', e => {
  state.search = e.target.value;
  state.page = 1;
  loadRows();
});
$('pageSizeSelect').addEventListener('change', e => {
  state.pageSize = Number(e.target.value) || 50;
  state.page = 1;
  loadRows();
});
$('prevPageBtn').addEventListener('click', () => {
  if (state.page > 1) { state.page -= 1; loadRows(); }
});
$('nextPageBtn').addEventListener('click', () => {
  state.page += 1;
  loadRows();
});

$('newRecordBtn').addEventListener('click', openNewRecordModal);
$('closeNewModalBtn').addEventListener('click', () => $('newRecordModal').classList.add('hidden'));
$('cancelNewModalBtn').addEventListener('click', () => $('newRecordModal').classList.add('hidden'));
$('saveNewRecordBtn').addEventListener('click', saveNewRecord);

$('deleteSelectedBtn').addEventListener('click', openDeleteModal);
$('closeDeleteModalBtn').addEventListener('click', () => $('deleteModal').classList.add('hidden'));
$('cancelDeleteBtn').addEventListener('click', () => $('deleteModal').classList.add('hidden'));
$('confirmDeleteBtn').addEventListener('click', confirmDelete);

$('runSqlBtn').addEventListener('click', () => executeSql(false));
$('clearSqlBtn').addEventListener('click', () => {
  $('sqlInput').value = '';
  $('sqlResultHead').innerHTML = '';
  $('sqlResultBody').innerHTML = '<tr><td class="empty-msg">Run a SQL query to inspect results.</td></tr>';
  $('sqlMessage').classList.add('hidden');
});

loadTables();
