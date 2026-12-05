const crypto = require('crypto');

const SYSTEM_TABLES = new Set([
  'schema_migrations',
  'migration_imports',
  'sync_conflicts',
  'sync_queue',
  '_prisma_migrations',
  'knex_migrations',
  'knex_migrations_lock',
  'typeorm_metadata',
  'spatial_ref_sys'
]);

function isSystemTable(tableName) {
  const lower = String(tableName || '').toLowerCase();
  return SYSTEM_TABLES.has(lower) || lower.startsWith('pg_') || lower.startsWith('_');
}

function quoteIdent(name) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: ${name}`);
  }
  return `"${name}"`;
}

function validateAndCoerceValue(rawValue, dataType, isNullable = true) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    if (!isNullable) {
      throw new Error('Value cannot be empty for non-nullable column');
    }
    return null;
  }

  const type = String(dataType || 'text').toLowerCase();

  if (type.includes('bool')) {
    if (typeof rawValue === 'boolean') return rawValue;
    const s = String(rawValue).trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
    throw new Error(`Invalid boolean value: ${rawValue}`);
  }

  if (type === 'integer' || type === 'int4' || type === 'smallint' || type === 'int2' || type === 'bigint' || type === 'int8') {
    const num = Number(rawValue);
    if (!Number.isInteger(num)) {
      throw new Error(`Invalid integer value: ${rawValue}`);
    }
    return num;
  }

  if (type === 'numeric' || type === 'decimal' || type === 'real' || type === 'float4' || type === 'double precision' || type === 'float8') {
    const num = Number(rawValue);
    if (!Number.isFinite(num)) {
      throw new Error(`Invalid numeric value: ${rawValue}`);
    }
    return num;
  }

  if (type === 'json' || type === 'jsonb') {
    if (typeof rawValue === 'object') return rawValue;
    try {
      return JSON.parse(String(rawValue));
    } catch {
      throw new Error('Invalid JSON syntax');
    }
  }

  if (type === 'date' || type.includes('timestamp')) {
    const s = String(rawValue).trim();
    const parsed = Date.parse(s);
    if (Number.isNaN(parsed)) {
      throw new Error(`Invalid date/timestamp: ${rawValue}`);
    }
    return type === 'date' ? s.slice(0, 10) : new Date(parsed).toISOString();
  }

  if (type === 'uuid') {
    const s = String(rawValue).trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
      throw new Error(`Invalid UUID: ${rawValue}`);
    }
    return s;
  }

  return String(rawValue);
}

function detectDestructiveSql(sql) {
  const cleaned = String(sql || '')
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();

  if (!cleaned) return { destructive: false, reason: null };

  if (/\bDROP\s+(TABLE|DATABASE|SCHEMA|INDEX|VIEW|COLUMN)\b/i.test(cleaned)) {
    return { destructive: true, reason: 'DROP statement detected — this permanently removes schema objects or data.' };
  }
  if (/\bTRUNCATE\b/i.test(cleaned)) {
    return { destructive: true, reason: 'TRUNCATE statement detected — this wipes all rows from the target table.' };
  }
  if (/\bALTER\s+TABLE\b[\s\S]*\bDROP\b/i.test(cleaned)) {
    return { destructive: true, reason: 'ALTER TABLE ... DROP statement detected.' };
  }

  // DELETE without WHERE
  const deleteMatches = cleaned.match(/\bDELETE\s+FROM\b[^;]*/gi) || [];
  for (const stmt of deleteMatches) {
    if (!/\bWHERE\b/i.test(stmt)) {
      return { destructive: true, reason: 'DELETE without WHERE clause detected — this deletes every row in the table.' };
    }
  }

  // UPDATE without WHERE
  const updateMatches = cleaned.match(/\bUPDATE\b[^;]*/gi) || [];
  for (const stmt of updateMatches) {
    if (!/\bWHERE\b/i.test(stmt)) {
      return { destructive: true, reason: 'UPDATE without WHERE clause detected — this modifies every row in the table.' };
    }
  }

  return { destructive: false, reason: null };
}

function deriveSyncStatus(row, conflictIds = new Set()) {
  if (!row) return 'synced';
  if (row.id !== undefined && conflictIds.has(String(row.id))) return 'conflict';
  if (row.sync_status === 'conflict') return 'conflict';
  if (row.synced === false) return 'pending';
  if (row.updated_at && !row.last_synced_at && !row.synced_at) return 'pending';
  const lastSynced = row.last_synced_at || row.synced_at;
  if (row.updated_at && lastSynced) {
    if (Date.parse(row.updated_at) > Date.parse(lastSynced)) return 'pending';
  }
  return 'synced';
}

class DbStudioService {
  constructor({ getPgPool, getMockState, onDbChange, onLog } = {}) {
    this.getPgPool = getPgPool || (() => null);
    this.getMockState = getMockState || (() => ({ mockMode: false, mockData: {} }));
    this.onDbChange = onDbChange || (() => {});
    this.onLog = onLog || (() => {});
  }

  isMock() {
    const state = this.getMockState();
    return Boolean(state && state.mockMode);
  }

  getMockData() {
    const state = this.getMockState();
    return (state && state.mockData) || {};
  }

  async listTables() {
    if (this.isMock()) {
      return this.listMockTables();
    }
    const pool = this.getPgPool();
    if (!pool) throw new Error('PostgreSQL database is not connected');

    const tablesRes = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC
    `);

    const colsRes = await pool.query(`
      SELECT
        c.table_name,
        c.column_name,
        c.data_type,
        c.udt_name,
        c.is_nullable,
        c.column_default,
        c.ordinal_position
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
      ORDER BY c.table_name ASC, c.ordinal_position ASC
    `);

    const pkRes = await pool.query(`
      SELECT tc.table_name, kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY'
    `);

    const pkMap = new Map();
    for (const r of pkRes.rows) {
      if (!pkMap.has(r.table_name)) pkMap.set(r.table_name, new Set());
      pkMap.get(r.table_name).add(r.column_name);
    }

    const colMap = new Map();
    for (const c of colsRes.rows) {
      if (!colMap.has(c.table_name)) colMap.set(c.table_name, []);
      const pks = pkMap.get(c.table_name) || new Set();
      colMap.get(c.table_name).push({
        name: c.column_name,
        dataType: c.data_type === 'USER-DEFINED' ? c.udt_name : c.data_type,
        nullable: c.is_nullable === 'YES',
        defaultValue: c.column_default,
        isPrimaryKey: pks.has(c.column_name)
      });
    }

    const tables = [];
    for (const t of tablesRes.rows) {
      let rowCount = 0;
      try {
        const cntRes = await pool.query(`SELECT count(*)::int AS count FROM public.${quoteIdent(t.table_name)}`);
        rowCount = cntRes.rows[0]?.count || 0;
      } catch {
        rowCount = 0;
      }
      const columns = colMap.get(t.table_name) || [];
      const primaryKey = columns.find(c => c.isPrimaryKey)?.name || columns[0]?.name || 'id';
      tables.push({
        name: t.table_name,
        rowCount,
        isSystem: isSystemTable(t.table_name),
        primaryKey,
        columns
      });
    }

    return tables;
  }

  listMockTables() {
    const defaultSchemas = {
      patients: ['id', 'name', 'age', 'sex', 'patient_status', 'contact', 'last_visit_date', 'created_at', 'updated_at', 'last_synced_at'],
      appointments: ['id', 'patient_id', 'patient_name', 'age', 'queue_number', 'status', 'appointment_date', 'appointment_time', 'created_at', 'updated_at', 'last_synced_at'],
      visits: ['id', 'patient_id', 'visit_date', 'chief_complaint', 'diagnosis', 'plan', 'created_at', 'updated_at', 'last_synced_at'],
      clinical_documents: ['id', 'patient_id', 'title', 'document_type', 'created_at', 'updated_at', 'last_synced_at'],
      clinic_users: ['id', 'username', 'full_name', 'role', 'status', 'permissions', 'created_at', 'updated_at'],
      sync_conflicts: ['id', 'table_name', 'record_id', 'local_record', 'cloud_record', 'resolved', 'resolution', 'created_at']
    };

    const data = this.getMockData();
    const tables = [];
    for (const [name, rows] of Object.entries(data)) {
      if (!Array.isArray(rows)) continue;
      const sample = rows[0] || {};
      const keySet = new Set(defaultSchemas[name] || ['id', 'created_at', 'updated_at']);
      for (const r of rows.slice(0, 10)) {
        for (const k of Object.keys(r)) keySet.add(k);
      }
      const inferredCols = [...keySet].map(k => {
        const val = sample[k];
        let dataType = 'text';
        if (k === 'age' || k === 'queue_number') dataType = 'integer';
        else if (k === 'resolved' || typeof val === 'boolean') dataType = 'boolean';
        else if (typeof val === 'number') dataType = Number.isInteger(val) ? 'integer' : 'numeric';
        else if (k === 'permissions' || k === 'local_record' || k === 'cloud_record' || (val && typeof val === 'object')) dataType = 'jsonb';
        else if (k.endsWith('_at')) dataType = 'timestamptz';
        else if (k.endsWith('_date')) dataType = 'date';
        return {
          name: k,
          dataType,
          nullable: k !== 'id',
          defaultValue: null,
          isPrimaryKey: k === 'id'
        };
      });
      tables.push({
        name,
        rowCount: rows.length,
        isSystem: isSystemTable(name),
        primaryKey: 'id',
        columns: inferredCols
      });
    }
    return tables.sort((a, b) => a.name.localeCompare(b.name));
  }

  async getTableMeta(tableName) {
    const tables = await this.listTables();
    const meta = tables.find(t => t.name === tableName);
    if (!meta) throw new Error(`Table "${tableName}" not found`);
    return meta;
  }

  async queryTable({ table, page = 1, pageSize = 50, sortBy = null, sortDir = 'DESC', search = '' } = {}) {
    const meta = await this.getTableMeta(table);
    const safePage = Math.max(1, Number(page) || 1);
    const safeSize = Math.min(100, Math.max(10, Number(pageSize) || 50));
    const offset = (safePage - 1) * safeSize;
    const validCols = new Set(meta.columns.map(c => c.name));
    const effectiveSortCol = sortBy && validCols.has(sortBy)
      ? sortBy
      : (validCols.has('updated_at') ? 'updated_at' : meta.primaryKey);
    const effectiveSortDir = String(sortDir).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    if (this.isMock()) {
      const data = this.getMockData();
      let rows = [...(data[table] || [])];
      const conflicts = new Set((data.sync_conflicts || []).filter(c => c.table_name === table && !c.resolved).map(c => String(c.record_id)));

      if (search && search.trim()) {
        const needle = search.trim().toLowerCase();
        rows = rows.filter(r => Object.values(r).some(v => String(v ?? '').toLowerCase().includes(needle)));
      }

      if (effectiveSortCol) {
        rows.sort((a, b) => {
          const av = a[effectiveSortCol] ?? '';
          const bv = b[effectiveSortCol] ?? '';
          const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
          return effectiveSortDir === 'ASC' ? cmp : -cmp;
        });
      }

      const total = rows.length;
      const sliced = rows.slice(offset, offset + safeSize).map(r => ({
        ...r,
        __syncStatus: deriveSyncStatus(r, conflicts)
      }));

      return {
        table: meta,
        rows: sliced,
        total,
        page: safePage,
        pageSize: safeSize,
        totalPages: Math.max(1, Math.ceil(total / safeSize))
      };
    }

    const pool = this.getPgPool();
    const qTable = `public.${quoteIdent(table)}`;
    const params = [];
    let whereSql = '';

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const clauses = meta.columns.map(c => `CAST(${quoteIdent(c.name)} AS TEXT) ILIKE $1`);
      if (clauses.length) whereSql = `WHERE ${clauses.join(' OR ')}`;
    }

    const countRes = await pool.query(`SELECT count(*)::int AS total FROM ${qTable} ${whereSql}`, params);
    const total = countRes.rows[0]?.total || 0;

    const orderSql = effectiveSortCol ? `ORDER BY ${quoteIdent(effectiveSortCol)} ${effectiveSortDir} NULLS LAST` : '';
    params.push(safeSize, offset);
    const limitPlaceholder = `$${params.length - 1}`;
    const offsetPlaceholder = `$${params.length}`;

    const rowsRes = await pool.query(
      `SELECT * FROM ${qTable} ${whereSql} ${orderSql} LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      params
    );

    const conflictIds = new Set();
    try {
      const cRes = await pool.query(
        `SELECT record_id FROM public.sync_conflicts WHERE table_name = $1 AND resolved = false`,
        [table]
      );
      for (const r of cRes.rows) conflictIds.add(String(r.record_id));
    } catch {
      // sync_conflicts table may not exist yet
    }

    const rows = rowsRes.rows.map(r => ({
      ...r,
      __syncStatus: deriveSyncStatus(r, conflictIds)
    }));

    return {
      table: meta,
      rows,
      total,
      page: safePage,
      pageSize: safeSize,
      totalPages: Math.max(1, Math.ceil(total / safeSize))
    };
  }

  async updateCell({ table, pkColumn, pkValue, column, value, unlockSystem = false } = {}) {
    if (isSystemTable(table) && !unlockSystem) {
      throw new Error(`Table "${table}" is locked (system/migration table). Enable "Unlock System Tables" to edit.`);
    }

    const meta = await this.getTableMeta(table);
    const colMeta = meta.columns.find(c => c.name === column);
    if (!colMeta) throw new Error(`Column "${column}" not found in "${table}"`);

    const coerced = validateAndCoerceValue(value, colMeta.dataType, colMeta.nullable);
    const pk = pkColumn || meta.primaryKey;
    const hasUpdatedAt = meta.columns.some(c => c.name === 'updated_at');

    if (this.isMock()) {
      const rows = this.getMockData()[table] || [];
      const row = rows.find(r => String(r[pk]) === String(pkValue));
      if (!row) throw new Error(`Record ${pkValue} not found`);
      row[column] = coerced;
      if (hasUpdatedAt) row.updated_at = new Date().toISOString();
      if ('synced' in row) row.synced = false;
      this.onLog('Studio', `Updated ${table}.${column} for ${pk}=${pkValue}`);
      this.onDbChange({ table, action: 'update', recordId: pkValue, column, timestamp: new Date().toISOString() });
      return { ok: true, row };
    }

    const pool = this.getPgPool();
    const sets = [`${quoteIdent(column)} = $1`];
    const params = [colMeta.dataType === 'jsonb' || colMeta.dataType === 'json' ? (coerced === null ? null : JSON.stringify(coerced)) : coerced];
    if (hasUpdatedAt && column !== 'updated_at') {
      sets.push(`"updated_at" = NOW()`);
    }
    if (meta.columns.some(c => c.name === 'synced') && column !== 'synced') {
      sets.push(`"synced" = false`);
    }
    params.push(pkValue);

    const res = await pool.query(
      `UPDATE public.${quoteIdent(table)} SET ${sets.join(', ')} WHERE ${quoteIdent(pk)} = $2 RETURNING *`,
      params
    );
    if (!res.rows.length) throw new Error(`Record ${pkValue} not found`);

    this.onLog('Studio', `Updated ${table}.${column} for ${pk}=${pkValue}`);
    this.onDbChange({ table, action: 'update', recordId: pkValue, column, timestamp: new Date().toISOString() });
    return { ok: true, row: res.rows[0] };
  }

  async insertRow({ table, row = {}, unlockSystem = false } = {}) {
    if (isSystemTable(table) && !unlockSystem) {
      throw new Error(`Table "${table}" is locked (system/migration table). Enable "Unlock System Tables" to insert.`);
    }

    const meta = await this.getTableMeta(table);
    const pkCol = meta.columns.find(c => c.name === meta.primaryKey);
    const payload = { ...row };
    const now = new Date().toISOString();

    // Auto-generate ID if omitted and not serial
    if (pkCol && (payload[pkCol.name] === undefined || payload[pkCol.name] === '')) {
      const hasSerialDefault = pkCol.defaultValue && String(pkCol.defaultValue).includes('nextval');
      if (!hasSerialDefault) {
        payload[pkCol.name] = crypto.randomUUID();
      }
    }

    if (meta.columns.some(c => c.name === 'created_at') && !payload.created_at) {
      payload.created_at = now;
    }
    if (meta.columns.some(c => c.name === 'updated_at') && !payload.updated_at) {
      payload.updated_at = now;
    }

    const cleanRow = {};
    for (const col of meta.columns) {
      if (payload[col.name] !== undefined && payload[col.name] !== '') {
        cleanRow[col.name] = validateAndCoerceValue(payload[col.name], col.dataType, col.nullable);
      }
    }

    if (this.isMock()) {
      const list = this.getMockData()[table];
      if (!Array.isArray(list)) throw new Error(`Table "${table}" not found`);
      list.unshift(cleanRow);
      const recordId = cleanRow[meta.primaryKey];
      this.onLog('Studio', `Inserted row into ${table} (${recordId})`);
      this.onDbChange({ table, action: 'insert', recordId, timestamp: now });
      return { ok: true, row: cleanRow };
    }

    const pool = this.getPgPool();
    const keys = Object.keys(cleanRow);
    if (!keys.length) throw new Error('No values provided for insert');

    const colSql = keys.map(quoteIdent).join(', ');
    const valPlaceholders = keys.map((_, i) => `$${i + 1}`).join(', ');
    const values = keys.map(k => {
      const col = meta.columns.find(c => c.name === k);
      const v = cleanRow[k];
      if (col && (col.dataType === 'jsonb' || col.dataType === 'json') && v !== null) {
        return JSON.stringify(v);
      }
      return v;
    });

    const res = await pool.query(
      `INSERT INTO public.${quoteIdent(table)} (${colSql}) VALUES (${valPlaceholders}) RETURNING *`,
      values
    );
    const inserted = res.rows[0];
    const recordId = inserted[meta.primaryKey];
    this.onLog('Studio', `Inserted row into ${table} (${recordId})`);
    this.onDbChange({ table, action: 'insert', recordId, timestamp: now });
    return { ok: true, row: inserted };
  }

  async deleteRows({ table, pkColumn, pkValues = [], unlockSystem = false } = {}) {
    if (isSystemTable(table) && !unlockSystem) {
      throw new Error(`Table "${table}" is locked (system/migration table). Enable "Unlock System Tables" to delete.`);
    }
    if (!Array.isArray(pkValues) || pkValues.length === 0) {
      throw new Error('No rows selected for deletion');
    }

    const meta = await this.getTableMeta(table);
    const pk = pkColumn || meta.primaryKey;

    if (this.isMock()) {
      const data = this.getMockData();
      const set = new Set(pkValues.map(String));
      const before = (data[table] || []).length;
      data[table] = (data[table] || []).filter(r => !set.has(String(r[pk])));
      const deleted = before - data[table].length;
      this.onLog('Studio', `Deleted ${deleted} row(s) from ${table}`);
      this.onDbChange({ table, action: 'delete', recordIds: pkValues, timestamp: new Date().toISOString() });
      return { ok: true, deleted };
    }

    const pool = this.getPgPool();
    const placeholders = pkValues.map((_, i) => `$${i + 1}`).join(', ');
    const res = await pool.query(
      `DELETE FROM public.${quoteIdent(table)} WHERE ${quoteIdent(pk)} IN (${placeholders})`,
      pkValues
    );
    this.onLog('Studio', `Deleted ${res.rowCount} row(s) from ${table}`);
    this.onDbChange({ table, action: 'delete', recordIds: pkValues, timestamp: new Date().toISOString() });
    return { ok: true, deleted: res.rowCount };
  }

  async runSql({ sql, allowDestructive = false } = {}) {
    const queryText = String(sql || '').trim();
    if (!queryText) throw new Error('SQL query cannot be empty');

    const check = detectDestructiveSql(queryText);
    if (check.destructive && !allowDestructive) {
      return {
        ok: false,
        requiresConfirmation: true,
        reason: check.reason
      };
    }

    if (this.isMock()) {
      return {
        ok: true,
        rows: [],
        fields: [],
        rowCount: 0,
        command: 'MOCK',
        message: 'SQL Runner executed in mock mode (connect PostgreSQL on Windows for full SQL execution).'
      };
    }

    const pool = this.getPgPool();
    if (!pool) throw new Error('PostgreSQL database is not connected');

    const res = await pool.query(queryText);
    this.onLog('Studio SQL', `Executed ${res.command || 'SQL'} (${res.rowCount ?? 0} rows)`);
    return {
      ok: true,
      rows: res.rows || [],
      fields: (res.fields || []).map(f => f.name),
      rowCount: res.rowCount ?? (res.rows ? res.rows.length : 0),
      command: res.command || 'QUERY'
    };
  }
}

module.exports = {
  DbStudioService,
  isSystemTable,
  validateAndCoerceValue,
  detectDestructiveSql,
  deriveSyncStatus
};
