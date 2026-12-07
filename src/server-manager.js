const crypto = require('crypto');
const http = require('http');
const net = require('net');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { Pool } = require('pg');
const { MdnsResponder } = require('./mdns-service');
const { WsBroadcaster } = require('./ws-broadcaster');
const { DbStudioService } = require('./db-studio-service');
const { SyncService } = require('./sync-service');
const { PortalUpdater } = require('./portal-updater');
const { extractLegacyClinicDataFromSql } = require('./legacy-dump-importer');

function classifyDeviceLabel(userAgent = '') {
  const ua = String(userAgent || '');
  if (!ua) return 'Clinic Client';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Doctor MacBook / Mac';
  if (/iPad/i.test(ua)) return 'Clinic iPad';
  if (/iPhone/i.test(ua)) return 'Clinic iPhone';
  if (/Windows NT/i.test(ua)) return 'Secretary / Clinic PC';
  if (/Android/i.test(ua)) return 'Android Tablet / Phone';
  if (/Linux/i.test(ua)) return 'Linux Workstation';
  return 'Clinic Browser';
}

class ServerManager {
  constructor({ portalPort = 8780, databasePort = 5432, dataDirectory, mdnsHostname = 'obgyne-clinic.local' } = {}) {
    this.portalPort = portalPort;
    this.databasePort = databasePort;
    this.dataDirectory = dataDirectory || process.cwd();
    this.mdnsHostname = mdnsHostname;
    this.portalServer = null;
    this.sseClients = new Set();
    this.pgProcess = null;
    this.pgDataDir = path.join(this.dataDirectory, 'postgresql', 'data');
    this.pgBinDir = path.join(this.dataDirectory, 'postgresql', 'bin');
    this.clients = new Map();
    this.activity = [];
    this.startedAt = null;
    this.pgPool = null;
    this.pgAuthPaused = false;
    this.lastStatsError = null;
    this.statsInFlight = false;
    this.mockMode = false;
    this.mockRunning = false;
    this.mockData = {
      patients: [],
      appointments: [],
      visits: [],
      clinical_documents: [],
      clinic_users: [
        { id: 'doctor1', username: 'doctor', full_name: 'Dr. Test Doctor', role: 'doctor', status: 'Active', permissions: ['all'] },
        { id: 'secretary1', username: 'secretary', full_name: 'Test Secretary', role: 'staff', status: 'Active', permissions: ['patients', 'charts', 'appointments', 'print'] },
      ],
      sync_conflicts: []
    };

    this.wsBroadcaster = new WsBroadcaster({
      onLog: (ev, msg) => this.log(ev, msg)
    });

    this.mdns = new MdnsResponder({
      hostname: this.mdnsHostname,
      port: this.portalPort,
      getIpFn: () => this.getLanAddresses()[0] || '127.0.0.1',
      onLog: (ev, msg) => this.log(ev, msg)
    });

    this.studio = new DbStudioService({
      getPgPool: () => this.pgPool,
      getMockState: () => ({ mockMode: this.mockMode, mockData: this.mockData }),
      onDbChange: payload => this.broadcastDbChange(payload),
      onLog: (ev, msg) => this.log(ev, msg)
    });

    this.syncService = new SyncService({
      dataDirectory: this.dataDirectory,
      getPgPool: () => this.pgPool,
      getMockState: () => ({ mockMode: this.mockMode, mockData: this.mockData }),
      createBackupFn: () => this.createBackup(),
      onDbChange: payload => this.broadcastDbChange(payload),
      onLog: (ev, msg) => this.log(ev, msg)
    });

    this.portalUpdater = new PortalUpdater({
      dataDirectory: this.dataDirectory,
      onLog: (ev, msg) => this.log(ev, msg)
    });
  }

  broadcastDbChange(payload) {
    this.lastDbChangeRevision = new Date().toISOString();
    if (this.wsBroadcaster) {
      this.wsBroadcaster.broadcast({
        type: 'db:change',
        ...payload
      });
    }
    if (this.sseClients && this.sseClients.size > 0) {
      const msg = `event: change\ndata: ${JSON.stringify({ revision: this.lastDbChangeRevision, ...payload })}\n\n`;
      for (const clientRes of [...this.sseClients]) {
        try {
          clientRes.write(msg);
        } catch {
          this.sseClients.delete(clientRes);
        }
      }
    }
  }

  log(event, details) {
    const entry = { time: new Date().toISOString(), event, details };
    this.activity.unshift(entry);
    this.activity = this.activity.slice(0, 100);
    return entry;
  }

  statusSync() {
    return {
      portal: {
        running: Boolean(this.portalServer),
        port: this.portalPort
      },
      database: {
        connected: this.mockMode ? (this.mockRunning === true) : false,
        port: this.databasePort
      }
    };
  }

  getLanAddresses() {
    const addresses = [];
    for (const interfaces of Object.values(os.networkInterfaces())) {
      for (const item of interfaces || []) {
        if (item.family === 'IPv4' && !item.internal) addresses.push(item.address);
      }
    }
    return [...new Set(addresses)];
  }

  normalizeAddress(address = '') {
    return address.replace(/^::ffff:/, '') || 'Unknown';
  }

  recordClient(address, userAgent = '') {
    const ip = this.normalizeAddress(address);
    const deviceLabel = classifyDeviceLabel(userAgent);
    this.clients.set(ip, { ip, userAgent, deviceLabel, lastSeen: new Date().toISOString() });
  }

  activeClients(maxAgeMs = 5 * 60 * 1000) {
    const cutoff = Date.now() - maxAgeMs;
    return [...this.clients.values()].filter(client => Date.parse(client.lastSeen) >= cutoff);
  }

  // ============================================================
  // PostgreSQL Management
  // ============================================================

  async ensurePostgreSQL() {
    // Check if PostgreSQL data directory exists
    if (!fs.existsSync(this.pgDataDir)) {
      await this.initPostgreSQL();
    }
    return true;
  }

  async initPostgreSQL() {
    this.log('PostgreSQL', 'Initializing new database cluster...');

    // Create data directory
    fs.mkdirSync(this.pgDataDir, { recursive: true });

    // For the test, we'll use a simple approach - check if initdb exists
    // In production, we'd bundle PostgreSQL binaries or use a Windows installer
    const initdbPath = this.findPostgresBinary('initdb');
    if (!initdbPath) {
      this.log('PostgreSQL', 'initdb not found - PostgreSQL binaries need to be installed');
      // Development fallback: use mock mode
      if (process.platform !== 'win32') {
        this.log('PostgreSQL', 'Running in mock mode on non-Windows platform');
        return await this.initMockPostgreSQL();
      }
      throw new Error('PostgreSQL binaries not found. Please install PostgreSQL or bundle binaries.');
    }

    return new Promise((resolve, reject) => {
      const initdb = spawn(initdbPath, [
        '-D', this.pgDataDir,
        '--auth-local=trust',
        '--auth-host=md5',
        '--encoding=UTF8',
        '--locale=C'
      ], { stdio: 'pipe' });

      let output = '';
      initdb.stdout.on('data', data => output += data.toString());
      initdb.stderr.on('data', data => output += data.toString());

      initdb.on('close', code => {
        if (code === 0) {
          this.log('PostgreSQL', 'Database cluster initialized successfully');
          // Configure postgresql.conf for local connections
          this.configurePostgreSQL();
          resolve(true);
        } else {
          this.log('PostgreSQL', `initdb failed with code ${code}: ${output}`);
          reject(new Error(`initdb failed: ${output}`));
        }
      });
    });
  }

  async initMockPostgreSQL() {
    this.log('PostgreSQL', 'Mock mode: simulating database initialization');
    this.mockMode = true;
    this.mockData = {
      patients: [],
      appointments: [],
      visits: [],
      clinical_documents: [],
      clinic_users: [
        { id: 'doctor1', username: 'doctor', full_name: 'Dr. Test Doctor', role: 'doctor', status: 'Active', permissions: ['all'] },
        { id: 'secretary1', username: 'secretary', full_name: 'Test Secretary', role: 'staff', status: 'Active', permissions: ['patients', 'charts', 'appointments', 'print'] },
      ],
      sync_conflicts: []
    };
    this.mockPort = this.databasePort;
    // Simulate successful init
    return true;
  }

  async startMockPostgreSQL() {
    this.log('PostgreSQL', 'Mock mode: simulating server start');
    this.mockRunning = true;
    return true;
  }

  async stopMockPostgreSQL() {
    this.log('PostgreSQL', 'Mock mode: simulating server stop');
    this.mockRunning = false;
    return true;
  }

  async getMockDatabaseStats() {
    return {
      patients: this.mockData.patients.length,
      visits: this.mockData.visits.length,
      documents: this.mockData.clinical_documents.length,
      lastBackup: null,
    };
  }

  findPostgresBinary(binary) {
    const exeName = process.platform === 'win32' ? `${binary}.exe` : binary;
    const candidates = [
      path.join(this.pgBinDir, exeName)
    ];

    if (process.platform === 'win32') {
      const roots = [
        'C:\\Program Files\\PostgreSQL',
        'C:\\Program Files (x86)\\PostgreSQL',
        'D:\\Program Files\\PostgreSQL',
        'C:\\PostgreSQL'
      ];
      for (const root of roots) {
        try {
          if (fs.existsSync(root)) {
            const versions = fs.readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
            for (const ver of versions) {
              candidates.push(path.join(root, ver, 'bin', exeName));
            }
          }
        } catch {}
      }
      candidates.push(path.join('C:\\Program Files\\pgAdmin 4\\runtime', exeName));
      candidates.push(path.join('C:\\Program Files\\OB-Gyne Server Control Center Local Test\\resources\\postgres\\bin', exeName));
      if (process.env.LOCALAPPDATA) {
        candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'pgAdmin 4', 'runtime', exeName));
        candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'OB-Gyne Server Control Center Local Test', 'resources', 'postgres', 'bin', exeName));
      }
    } else {
      candidates.push(
        path.join('/opt/homebrew/bin', exeName),
        path.join('/usr/local/bin', exeName),
        path.join('/Applications/Postgres.app/Contents/Versions/latest/bin', exeName)
      );
    }

    // Search system PATH
    const pathEnv = process.env.PATH || '';
    for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
      candidates.push(path.join(dir, exeName));
    }

    for (const p of candidates) {
      try {
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          this.pgBinDir = path.dirname(p);
          return p;
        }
      } catch {}
    }
    return null;
  }

  configurePostgreSQL() {
    const confPath = path.join(this.pgDataDir, 'postgresql.conf');
    let conf = fs.readFileSync(confPath, 'utf8');

    // Ensure we listen on localhost only
    conf = conf.replace(/^#?listen_addresses\s*=.*$/m, "listen_addresses = '127.0.0.1'");
    conf = conf.replace(/^#?port\s*=.*$/m, `port = ${this.databasePort}`);
    conf = conf.replace(/^#?max_connections\s*=.*$/m, 'max_connections = 50');
    conf = conf.replace(/^#?shared_buffers\s*=.*$/m, 'shared_buffers = 64MB');

    fs.writeFileSync(confPath, conf);

    // Configure pg_hba.conf for local trust, LAN md5
    const hbaPath = path.join(this.pgDataDir, 'pg_hba.conf');
    let hba = fs.readFileSync(hbaPath, 'utf8');

    // Replace with our configuration
    hba = `# TYPE  DATABASE        USER            ADDRESS                 METHOD
# Local connections - trust for local server management
local   all             all                                     trust
# IPv4 local connections
host    all             all             127.0.0.1/32            trust
# LAN connections from clinic network - password required
host    all             all             192.168.0.0/16          md5
host    all             all             10.0.0.0/8              md5
host    all             all             172.16.0.0/12           md5
`;
    fs.writeFileSync(hbaPath, hba);
  }

  async startPostgreSQL() {
    // Mock mode for development
    if (this.mockMode) {
      return this.startMockPostgreSQL();
    }

    // If PostgreSQL is already running (e.g., Windows Service), connect pool & verify schema immediately
    const alreadyRunning = await this.checkPort(this.databasePort);
    if (alreadyRunning) {
      this.log('PostgreSQL', 'Detected running PostgreSQL on port ' + this.databasePort);
      if (!this.pgPool) {
        await this.initDatabaseSchema();
      }
      return true;
    }

    await this.ensurePostgreSQL();

    if (this.mockMode) {
      return this.startMockPostgreSQL();
    }

    const pgCtlPath = this.findPostgresBinary('pg_ctl');
    if (!pgCtlPath) {
      throw new Error('pg_ctl not found. PostgreSQL binaries need to be installed.');
    }

    this.log('PostgreSQL', 'Starting PostgreSQL server...');

    return new Promise((resolve, reject) => {
      const pgCtl = spawn(pgCtlPath, [
        '-D', this.pgDataDir,
        '-l', path.join(this.pgDataDir, 'postgresql.log'),
        'start'
      ], { stdio: 'pipe' });

      let output = '';
      pgCtl.stdout.on('data', data => output += data.toString());
      pgCtl.stderr.on('data', data => output += data.toString());

      pgCtl.on('close', async code => {
        if (code === 0) {
          // Wait for PostgreSQL to be ready
          for (let i = 0; i < 30; i++) {
            await new Promise(r => setTimeout(r, 500));
            const ready = await this.checkPort(this.databasePort);
            if (ready) {
              this.log('PostgreSQL', 'Server started successfully');
              await this.initDatabaseSchema();
              resolve(true);
              return;
            }
          }
          reject(new Error('PostgreSQL started but not accepting connections'));
        } else {
          this.log('PostgreSQL', `pg_ctl start failed with code ${code}: ${output}`);
          reject(new Error(`Failed to start PostgreSQL: ${output}`));
        }
      });
    });
  }

  async stopPostgreSQL() {
    // Mock mode for development
    if (this.mockMode) {
      return this.stopMockPostgreSQL();
    }

    const pgCtlPath = this.findPostgresBinary('pg_ctl');
    if (!pgCtlPath) {
      this.log('PostgreSQL', 'pg_ctl not found, cannot stop gracefully');
      return false;
    }

    this.log('PostgreSQL', 'Stopping PostgreSQL server...');

    return new Promise(resolve => {
      const pgCtl = spawn(pgCtlPath, [
        '-D', this.pgDataDir,
        'stop', '-m', 'fast'
      ], { stdio: 'pipe' });

      pgCtl.on('close', code => {
        if (code === 0) {
          this.log('PostgreSQL', 'Server stopped successfully');
          if (this.pgPool) {
            this.pgPool.end().catch(() => {});
            this.pgPool = null;
          }
          resolve(true);
        } else {
          this.log('PostgreSQL', `pg_ctl stop returned code ${code}`);
          resolve(false);
        }
      });
    });
  }

  pgConfigPath() {
    return path.join(this.dataDirectory, 'pg-config.json');
  }

  getPgConfig() {
    const defaults = {
      host: '127.0.0.1',
      port: this.databasePort,
      database: 'obgyne',
      user: 'postgres',
      password: process.env.PGPASSWORD || ''
    };
    const p = this.pgConfigPath();
    if (!fs.existsSync(p)) return defaults;
    try {
      const saved = JSON.parse(fs.readFileSync(p, 'utf8'));
      return {
        ...defaults,
        user: saved.user || defaults.user,
        database: saved.database || defaults.database,
        password: saved.password !== undefined ? String(saved.password) : defaults.password
      };
    } catch {
      return defaults;
    }
  }

  async configurePostgreSQLCredentials({ user = 'postgres', password = '', database = 'obgyne' } = {}) {
    const cfg = {
      user: String(user || 'postgres').trim() || 'postgres',
      password: String(password ?? ''),
      database: String(database || 'obgyne').trim() || 'obgyne',
      updatedAt: new Date().toISOString()
    };
    fs.mkdirSync(this.dataDirectory, { recursive: true });
    fs.writeFileSync(this.pgConfigPath(), JSON.stringify(cfg, null, 2));
    this.pgAuthPaused = false;
    this.lastStatsError = null;
    if (this.pgPool) {
      await this.pgPool.end().catch(() => {});
      this.pgPool = null;
    }
    await this.initDatabaseSchema();
    this.log('PostgreSQL', `Connected as user "${cfg.user}" to database "${cfg.database}"`);
    return { ok: true, user: cfg.user, database: cfg.database };
  }

  async initDatabaseSchema() {
    const pgCfg = this.getPgConfig();
    if (this.pgPool) {
      await this.pgPool.end().catch(() => {});
      this.pgPool = null;
    }

    const adminPool = new Pool({
      host: pgCfg.host,
      port: pgCfg.port,
      database: 'postgres',
      user: pgCfg.user,
      password: pgCfg.password,
      max: 2,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
    });
    adminPool.on('error', () => {});

    try {
      await adminPool.query(`CREATE DATABASE "${pgCfg.database}"`);
      this.log('PostgreSQL', `Created database: ${pgCfg.database}`);
    } catch (e) {
      if (/SASL|password|authentication/i.test(e.message)) {
        await adminPool.end().catch(() => {});
        this.pgAuthPaused = true;
        this.lastStatsError = e.message;
        this.log('PostgreSQL', 'Password required for local PostgreSQL — enter your postgres password in the Database panel and click Connect.');
        return false;
      }
      if (!e.message.includes('already exists')) {
        this.log('PostgreSQL', `Database creation note: ${e.message}`);
      }
    } finally {
      await adminPool.end().catch(() => {});
    }

    // Connect to obgyne database with bounded pool size
    this.pgPool = new Pool({
      host: pgCfg.host,
      port: pgCfg.port,
      database: pgCfg.database,
      user: pgCfg.user,
      password: pgCfg.password,
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 5000,
    });
    this.pgPool.on('error', () => {});
    this.pgAuthPaused = false;
    this.lastStatsError = null;

    // Always ensure core clinic tables exist FIRST so Supabase-only RLS policies in schema.sql never block table creation
    await this.ensureCoreClinicSchema();

    // Run schema / migrations from active portal directory if available (ignore Supabase-only RLS/auth errors on local PG)
    const portalDir = this.portalUpdater.resolveActivePortalDir();
    const schemaPath = path.join(portalDir, 'database', 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      try {
        const schema = fs.readFileSync(schemaPath, 'utf8');
        await this.pgPool.query(schema);
        this.log('PostgreSQL', 'Portal schema applied successfully');
      } catch (e) {
        this.log('PostgreSQL', `Portal schema note (core tables active): ${e.message}`);
      }
    }

    const supportPath = path.join(portalDir, 'database', 'migrations', '002_backup_seed_support.sql');
    if (fs.existsSync(supportPath)) {
      try {
        const support = fs.readFileSync(supportPath, 'utf8');
        await this.pgPool.query(support);
        this.log('PostgreSQL', 'Seed support migration applied');
      } catch (e) {
        this.log('PostgreSQL', `Seed support note: ${e.message}`);
      }
    }

    await this.ensurePerformanceIndexesAndSyncSchema();
  }

  async ensureCoreClinicSchema() {
    if (!this.pgPool) return;
    const coreSql = `
      CREATE TABLE IF NOT EXISTS public.clinic_users (
        id text primary key,
        auth_user_id uuid unique,
        username text unique not null,
        full_name text not null default '',
        role text not null default 'staff',
        status text not null default 'Active',
        permissions jsonb not null default '[]'::jsonb,
        legacy_password_hash text,
        last_login timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      CREATE TABLE IF NOT EXISTS public.patients (
        id text primary key,
        record_date date,
        last_visit_date date,
        name text not null,
        age integer,
        sex text,
        civil_status text,
        contact text,
        patient_status text,
        referred_by text,
        address text,
        weight numeric,
        bp text,
        bmi text,
        occupation text,
        chief_complaint text,
        hpi text,
        pmh jsonb not null default '[]'::jsonb,
        obgyn jsonb not null default '{}'::jsonb,
        ob_score jsonb not null default '{}'::jsonb,
        family_history jsonb not null default '{}'::jsonb,
        personal_social jsonb not null default '{}'::jsonb,
        obgyn_history text,
        family_social text,
        physical_exam text,
        diagnosis text,
        plan text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        deleted_at timestamptz,
        row_version bigint not null default 1
      );
      CREATE TABLE IF NOT EXISTS public.visits (
        id text primary key,
        patient_id text not null references public.patients(id) on delete cascade,
        visit_type text not null,
        visit_date date not null,
        patient_snapshot jsonb not null default '{}'::jsonb,
        follow_up_id text,
        status text not null default 'Active',
        created_by text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        deleted_at timestamptz,
        row_version bigint not null default 1
      );
      CREATE TABLE IF NOT EXISTS public.clinical_documents (
        id text primary key,
        patient_id text not null references public.patients(id) on delete cascade,
        visit_id text references public.visits(id) on delete set null,
        follow_up_id text,
        document_type text not null,
        title text not null default '',
        document_date date,
        data jsonb not null default '{}'::jsonb,
        reviewed_by text,
        reviewed_at timestamptz,
        created_by text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        deleted_at timestamptz,
        row_version bigint not null default 1
      );
      CREATE TABLE IF NOT EXISTS public.appointments (
        id text primary key,
        patient_id text not null references public.patients(id) on delete cascade,
        patient_name text,
        queue_number integer,
        appointment_date date not null,
        appointment_time time,
        status text not null default 'Scheduled',
        reason text,
        notes text,
        created_by text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        deleted_at timestamptz,
        row_version bigint not null default 1
      );
      CREATE TABLE IF NOT EXISTS public.medications (
        id text primary key,
        generic_name text not null,
        brand_name text,
        strength text,
        dosage_form text,
        route text,
        category text,
        status text not null default 'Active',
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      CREATE TABLE IF NOT EXISTS public.inventory_records (
        id text primary key,
        collection text not null,
        data jsonb not null default '{}'::jsonb,
        deleted_at timestamptz,
        updated_at timestamptz not null default now()
      );
      CREATE TABLE IF NOT EXISTS public.clinic_settings (
        key text primary key,
        value jsonb not null default '{}'::jsonb,
        updated_at timestamptz not null default now()
      );
      CREATE TABLE IF NOT EXISTS public.migration_imports (
        id uuid primary key default gen_random_uuid(),
        source_name text not null,
        source_version text,
        exported_at timestamptz,
        imported_at timestamptz not null default now(),
        counts jsonb not null default '{}'::jsonb,
        notes text
      );
    `;
    try {
      await this.pgPool.query(coreSql);
    } catch (e) {
      this.log('PostgreSQL', `Core schema note: ${e.message}`);
    }
  }

  async ensurePerformanceIndexesAndSyncSchema() {
    if (!this.pgPool) return;
    const statements = [
      // Ensure columns needed by indexes & today APIs exist on older schemas
      `ALTER TABLE IF EXISTS public.patients ADD COLUMN IF NOT EXISTS last_visit_date DATE`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS queue_number INTEGER`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS patient_name TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_name TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_age INTEGER`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_sex TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_civil_status TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_phone TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_email TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_address TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS requester_referred_by TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS clinic_location TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS service TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS booking_source TEXT DEFAULT 'clinic'`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS reviewed_by TEXT`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`,
      `ALTER TABLE IF EXISTS public.appointments ALTER COLUMN patient_id DROP NOT NULL`,
      // Composite indexes for "Today's Patients & Appointments"
      `CREATE INDEX IF NOT EXISTS idx_appointments_date_status ON public.appointments (appointment_date, status)`,
      `CREATE INDEX IF NOT EXISTS idx_appointments_source_status_date ON public.appointments (booking_source, status, appointment_date)`,
      `CREATE INDEX IF NOT EXISTS idx_visits_date_patient ON public.visits (visit_date, patient_id)`,
      `CREATE INDEX IF NOT EXISTS idx_patients_id_last_visit ON public.patients (id, last_visit_date)`,
      // Incremental sync support
      `ALTER TABLE IF EXISTS public.patients ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
      `ALTER TABLE IF EXISTS public.appointments ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
      `ALTER TABLE IF EXISTS public.visits ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
      `ALTER TABLE IF EXISTS public.clinical_documents ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
      `ALTER TABLE IF EXISTS public.clinic_users ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
      `ALTER TABLE IF EXISTS public.medications ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ`,
      `CREATE TABLE IF NOT EXISTS public.sync_conflicts (
        id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        local_record JSONB,
        cloud_record JSONB,
        resolved BOOLEAN DEFAULT false,
        resolution TEXT,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )`
    ];

    for (const sql of statements) {
      try {
        await this.pgPool.query(sql);
      } catch (e) {
        this.log('PostgreSQL', `Index/schema note: ${e.message}`);
      }
    }
    this.log('PostgreSQL', 'Performance composite indexes and sync schema verified');
  }

  async seedTestUsers() {
    const users = [
      { id: 'doctor1', username: 'doctor', full_name: 'Dr. Test Doctor', role: 'doctor', status: 'Active', permissions: ['all'] },
      { id: 'secretary1', username: 'secretary', full_name: 'Test Secretary', role: 'staff', status: 'Active', permissions: ['patients', 'charts', 'appointments', 'print'] },
    ];

    for (const u of users) {
      await this.pgPool.query(
        `INSERT INTO public.clinic_users (id, username, full_name, role, status, permissions, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET username=$2, full_name=$3, role=$4, status=$5, permissions=$6, updated_at=NOW()`,
        [u.id, u.username, u.full_name, u.role, u.status, JSON.stringify(u.permissions)]
      );
    }
    this.log('PostgreSQL', 'Test users seeded');
  }

  async getDatabaseStats() {
    // Mock mode for development
    if (this.mockMode) {
      return this.getMockDatabaseStats();
    }

    if (this.pgAuthPaused) {
      return {
        patients: 0,
        visits: 0,
        documents: 0,
        lastBackup: null,
        authRequired: true,
        error: 'PostgreSQL password required — enter password and click Connect.'
      };
    }

    if (!this.pgPool || this.statsInFlight) {
      return { patients: 0, visits: 0, documents: 0, lastBackup: null };
    }

    this.statsInFlight = true;
    try {
      const countsRes = await this.pgPool.query(`
        SELECT
          (SELECT count(*)::int FROM public.patients WHERE deleted_at IS NULL) AS patients,
          (SELECT count(*)::int FROM public.visits WHERE deleted_at IS NULL) AS visits,
          (SELECT count(*)::int FROM public.clinical_documents WHERE deleted_at IS NULL) AS documents
      `);
      let lastBackup = null;
      try {
        const bRes = await this.pgPool.query('SELECT max(imported_at) AS last_backup FROM public.migration_imports');
        lastBackup = bRes.rows[0]?.last_backup || null;
      } catch {}

      this.lastStatsError = null;
      return {
        patients: countsRes.rows[0]?.patients || 0,
        visits: countsRes.rows[0]?.visits || 0,
        documents: countsRes.rows[0]?.documents || 0,
        lastBackup,
      };
    } catch (e) {
      if (/does not exist/i.test(e.message)) {
        await this.ensureCoreClinicSchema();
        await this.ensurePerformanceIndexesAndSyncSchema();
      }
      if (/SASL|password|authentication/i.test(e.message)) {
        this.pgAuthPaused = true;
      }
      if (this.lastStatsError !== e.message) {
        this.lastStatsError = e.message;
        this.log('PostgreSQL', `Stats query error: ${e.message}`);
      }
      return { patients: 0, visits: 0, documents: 0, lastBackup: null, authRequired: this.pgAuthPaused, error: e.message };
    } finally {
      this.statsInFlight = false;
    }
  }

  async createBackup() {
    // Mock mode for development
    if (this.mockMode) {
      return this.createMockBackup();
    }

    if (!this.pgPool) throw new Error('Database not connected');

    const backupDir = path.join(this.dataDirectory, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(backupDir, `obgyne-backup-${timestamp}.sql`);

    const pgDumpPath = this.findPostgresBinary('pg_dump');
    if (!pgDumpPath) {
      throw new Error('pg_dump not found. PostgreSQL binaries need to be installed.');
    }

    const pgCfg = this.getPgConfig();
    return new Promise((resolve, reject) => {
      const pgDump = spawn(pgDumpPath, [
        '-h', pgCfg.host,
        '-p', String(pgCfg.port),
        '-U', pgCfg.user,
        '-d', pgCfg.database,
        '-f', backupFile,
        '--no-password',
        '--verbose',
        '--format=plain',
        '--no-owner',
        '--no-privileges'
      ], { env: { ...process.env, PGPASSWORD: pgCfg.password } });

      let stderr = '';
      pgDump.stderr.on('data', data => stderr += data.toString());

      pgDump.on('close', code => {
        if (code === 0) {
          this.log('Backup', `Backup created: ${path.basename(backupFile)}`);
          resolve(backupFile);
        } else {
          this.log('Backup', `pg_dump failed: ${stderr}`);
          reject(new Error(`Backup failed: ${stderr}`));
        }
      });
    });
  }

  async createMockBackup() {
    const backupDir = path.join(this.dataDirectory, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(backupDir, `obgyne-mock-backup-${timestamp}.sql`);

    // Create a simple mock SQL file
    const mockSql = `-- Mock backup for testing
-- Created: ${new Date().toISOString()}
-- Patients: ${this.mockData.patients.length}
-- Visits: ${this.mockData.visits.length}
-- Documents: ${this.mockData.clinical_documents.length}
`;

    fs.writeFileSync(backupFile, mockSql);
    this.log('Backup', `Mock backup created: ${path.basename(backupFile)}`);
    return backupFile;
  }

  parseSqlPreview(sqlText) {
    const tables = {};
    const ensure = name => {
      if (!tables[name]) tables[name] = { count: 0, ids: new Set(), sampleNames: new Map() };
      return tables[name];
    };

    const lines = String(sqlText || '').split(/\r?\n/);
    let currentCopy = null;

    for (const line of lines) {
      if (currentCopy) {
        if (line === '\\.') {
          currentCopy = null;
          continue;
        }
        const entry = ensure(currentCopy.table);
        entry.count += 1;
        const parts = line.split('\t');
        const idVal = currentCopy.idIdx >= 0 ? parts[currentCopy.idIdx] : null;
        if (idVal && idVal !== '\\N') {
          entry.ids.add(idVal);
          if (currentCopy.nameIdx >= 0 && parts[currentCopy.nameIdx] && parts[currentCopy.nameIdx] !== '\\N') {
            if (entry.sampleNames.size < 250) entry.sampleNames.set(idVal, parts[currentCopy.nameIdx]);
          }
        }
        continue;
      }

      const copyMatch = line.match(/^COPY\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*\(([^)]+)\)\s+FROM\s+stdin;/i);
      if (copyMatch) {
        const table = copyMatch[1];
        const cols = copyMatch[2].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
        currentCopy = {
          table,
          idIdx: cols.indexOf('id'),
          nameIdx: cols.indexOf('name')
        };
        ensure(table);
        continue;
      }

      const insertMatch = line.match(/^INSERT\s+INTO\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*/i);
      if (insertMatch) {
        ensure(insertMatch[1]).count += 1;
      }
    }

    return tables;
  }

  async extractSqlTextFromFile(backupFile) {
    if (!fs.existsSync(backupFile)) throw new Error('Backup file not found');
    if (!this.isPgCustomDump(backupFile)) {
      return fs.readFileSync(backupFile, 'utf8');
    }
    const pgRestorePath = this.findPostgresBinary('pg_restore');
    if (!pgRestorePath) {
      throw new Error('pg_restore not found. Install PostgreSQL or ensure pg_restore.exe is available to read .dump files.');
    }
    const tmpSql = path.join(os.tmpdir(), `obgyne-inspect-${Date.now()}-${process.pid}.sql`);
    try {
      await new Promise((resolve, reject) => {
        const proc = spawn(pgRestorePath, ['--no-owner', '--no-privileges', '-f', tmpSql, backupFile], { stdio: ['ignore', 'pipe', 'pipe'] });
        let err = '';
        proc.stderr.on('data', d => { err += d.toString(); });
        proc.on('close', code => {
          if ((code === 0 || fs.existsSync(tmpSql)) && fs.statSync(tmpSql).size > 0) resolve();
          else reject(new Error(err || 'Unable to inspect .dump file'));
        });
      });
      return fs.readFileSync(tmpSql, 'utf8');
    } finally {
      try { fs.rmSync(tmpSql, { force: true }); } catch {}
    }
  }

  async previewDumpOrSqlDiff(backupFile) {
    const sqlText = await this.extractSqlTextFromFile(backupFile);
    let parsed = this.parseSqlPreview(sqlText);
    const standardRowCount = ['patients', 'visits', 'clinical_documents', 'appointments']
      .reduce((sum, t) => sum + (parsed[t]?.count || 0), 0);

    const legacy = extractLegacyClinicDataFromSql(sqlText);
    let isLegacyClinicRecords = false;
    let legacySourceTables = [];
    if (legacy && standardRowCount === 0) {
      parsed = legacy.parsedMap;
      isLegacyClinicRecords = true;
      legacySourceTables = legacy.sourceTables;
    }

    const targetTables = ['patients', 'visits', 'clinical_documents', 'appointments', 'clinic_users'];
    const tablesSummary = [];
    const sampleNewPatients = [];
    let totalToInsert = 0;

    for (const table of targetTables) {
      const info = parsed[table] || { count: 0, ids: new Set(), sampleNames: new Map() };
      let localIds = new Set();
      let localCount = 0;

      if (this.mockMode) {
        const rows = this.mockData[table] || [];
        localCount = rows.length;
        localIds = new Set(rows.map(r => String(r.id)));
      } else if (this.pgPool) {
        try {
          const res = await this.pgPool.query(`SELECT id::text AS id FROM public."${table}" WHERE deleted_at IS NULL`);
          localCount = res.rows.length;
          localIds = new Set(res.rows.map(r => String(r.id)));
        } catch {
          try {
            const res = await this.pgPool.query(`SELECT id::text AS id FROM public."${table}"`);
            localCount = res.rows.length;
            localIds = new Set(res.rows.map(r => String(r.id)));
          } catch {}
        }
      }

      let newCount = 0;
      let existingCount = 0;
      if (info.ids.size > 0) {
        for (const id of info.ids) {
          if (localIds.has(String(id))) {
            existingCount += 1;
          } else {
            newCount += 1;
            if (table === 'patients' && sampleNewPatients.length < 10) {
              sampleNewPatients.push(info.sampleNames.get(id) || id);
            }
          }
        }
      } else {
        newCount = Math.max(0, info.count - localCount);
        existingCount = Math.min(info.count, localCount);
      }

      totalToInsert += newCount;
      tablesSummary.push({
        table,
        localCount,
        incomingCount: info.count,
        newCount,
        existingCount
      });
    }

    return {
      ok: true,
      filePath: backupFile,
      fileName: path.basename(backupFile),
      isCustomDump: this.isPgCustomDump(backupFile),
      isLegacyClinicRecords,
      legacySourceTables,
      tables: tablesSummary,
      totalToInsert,
      sampleNewPatients
    };
  }

  async importLegacyClinicBackup(backupFile, { onlyNew = true } = {}) {
    const sqlText = await this.extractSqlTextFromFile(backupFile);
    const legacy = extractLegacyClinicDataFromSql(sqlText);
    if (!legacy) {
      throw new Error('This file does not contain 0.3.2-test (clinic_records / obgyne_backup_records) data.');
    }

    if (!this.mockMode && this.pgPool) {
      await this.ensureCoreClinicSchema();
      await this.createBackup().catch(() => null);
    }

    const getExistingIds = async (table) => {
      if (this.mockMode) {
        return new Set((this.mockData[table] || []).filter(r => !r.deleted_at).map(r => String(r.id)));
      }
      if (!this.pgPool) return new Set();
      try {
        const res = await this.pgPool.query(`SELECT id::text AS id FROM public."${table}"`);
        return new Set(res.rows.map(r => String(r.id)));
      } catch {
        return new Set();
      }
    };

    const existingPatients = await getExistingIds('patients');
    const existingVisits = await getExistingIds('visits');
    const existingCharts = await getExistingIds('clinical_documents');
    const existingAppts = await getExistingIds('appointments');
    const existingInventory = await getExistingIds('inventory_records');
    const existingUsers = await getExistingIds('clinic_users');

    let insertedPatients = 0;
    let insertedVisits = 0;
    let insertedCharts = 0;
    let insertedAppointments = 0;
    let insertedInventory = 0;
    let insertedUsers = 0;

    for (const [id, p] of legacy.patients.entries()) {
      if (onlyNew && existingPatients.has(String(id))) continue;
      await this.applyPortalSyncRecord({ type: 'patient', action: 'save', data: p });
      existingPatients.add(String(id));
      insertedPatients += 1;
    }

    for (const [id, v] of legacy.visits.entries()) {
      if (onlyNew && existingVisits.has(String(id))) continue;
      if (this.mockMode) {
        this.mockData.visits.push(v);
      } else if (this.pgPool) {
        if (v.patient_id && !existingPatients.has(String(v.patient_id))) {
          await this.pgPool.query(
            `INSERT INTO public.patients (id, name, created_at, updated_at) VALUES ($1, $2, NOW(), NOW()) ON CONFLICT (id) DO NOTHING`,
            [v.patient_id, 'Patient']
          );
          existingPatients.add(String(v.patient_id));
        }
        await this.pgPool.query(
          `INSERT INTO public.visits (id, patient_id, visit_type, visit_date, patient_snapshot, follow_up_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (id) DO NOTHING`,
          [v.id, v.patient_id, v.visit_type, v.visit_date, JSON.stringify(v.patient_snapshot || {}), v.follow_up_id, v.created_at, v.updated_at]
        );
      }
      existingVisits.add(String(id));
      insertedVisits += 1;
    }

    for (const [id, chart] of legacy.clinical_documents.entries()) {
      if (onlyNew && existingCharts.has(String(id))) continue;
      await this.applyPortalSyncRecord({ type: 'chart', action: 'save', data: chart });
      existingCharts.add(String(id));
      insertedCharts += 1;
    }

    for (const [id, appt] of legacy.appointments.entries()) {
      if (onlyNew && existingAppts.has(String(id))) continue;
      const normalizedAppt = {
        ...appt,
        reason: appt.reason || appt.type || null,
        notes: appt.notes || appt.remarks || null
      };
      await this.applyPortalSyncRecord({ type: 'appointment', action: 'save', data: normalizedAppt });
      existingAppts.add(String(id));
      insertedAppointments += 1;
    }

    for (const [key, inv] of legacy.inventory_records.entries()) {
      if (onlyNew && existingInventory.has(String(key))) continue;
      await this.applyPortalSyncRecord({ type: 'inventory_record', action: 'save', data: inv });
      existingInventory.add(String(key));
      insertedInventory += 1;
    }

    for (const [id, u] of legacy.clinic_users.entries()) {
      if (existingUsers.has(String(id))) continue;
      await this.savePortalUser(u).catch(() => null);
      existingUsers.add(String(id));
      insertedUsers += 1;
    }

    const totalInserted = insertedPatients + insertedVisits + insertedCharts + insertedAppointments + insertedInventory + insertedUsers;
    this.log(
      'Legacy Import',
      `Imported 0.3.2-test backup (${path.basename(backupFile)}): +${insertedPatients} patients, +${insertedCharts} charts, +${insertedAppointments} appointments, +${insertedInventory} inventory`
    );
    this.broadcastDbChange({ table: 'all', action: 'legacy_import', timestamp: new Date().toISOString() });
    return {
      ok: true,
      insertedPatients,
      insertedVisits,
      insertedCharts,
      insertedAppointments,
      insertedInventory,
      insertedUsers,
      totalInserted
    };
  }

  isPgCustomDump(backupFile) {
    const ext = path.extname(backupFile).toLowerCase();
    if (ext === '.dump' || ext === '.backup') return true;
    try {
      const fd = fs.openSync(backupFile, 'r');
      const buf = Buffer.alloc(5);
      fs.readSync(fd, buf, 0, 5, 0);
      fs.closeSync(fd);
      return buf.toString('ascii') === 'PGDMP';
    } catch {
      return false;
    }
  }

  async restoreBackup(backupFile) {
    // Mock mode for development
    if (this.mockMode) {
      return this.restoreMockBackup(backupFile);
    }

    if (!fs.existsSync(backupFile)) throw new Error('Backup file not found');

    // Never run destructive pg_restore --clean on 0.3.2-test (clinic_records / obgyne_backup_records) dumps;
    // safely merge missing records into the relational tables instead.
    try {
      const preview = await this.previewDumpOrSqlDiff(backupFile);
      if (preview && preview.isLegacyClinicRecords) {
        return await this.importLegacyClinicBackup(backupFile);
      }
    } catch {}

    const pgCfg = this.getPgConfig();

    if (this.isPgCustomDump(backupFile)) {
      const pgRestorePath = this.findPostgresBinary('pg_restore');
      if (!pgRestorePath) {
        throw new Error('pg_restore not found. PostgreSQL binaries need to be installed.');
      }

      await new Promise((resolve, reject) => {
        const pgRestore = spawn(pgRestorePath, [
          '-h', pgCfg.host,
          '-p', String(pgCfg.port),
          '-U', pgCfg.user,
          '-d', pgCfg.database,
          '--clean',
          '--if-exists',
          '--no-owner',
          '--no-privileges',
          backupFile
        ], { env: { ...process.env, PGPASSWORD: pgCfg.password } });

        let stderr = '';
        pgRestore.stderr.on('data', data => stderr += data.toString());

        pgRestore.on('close', code => {
          // pg_restore may exit with 1 on non-fatal warnings (e.g., IF EXISTS notices)
          if (code === 0 || (code === 1 && !/FATAL:|could not connect|error:/i.test(stderr))) {
            this.log('Restore', `Custom dump restored from: ${path.basename(backupFile)}`);
            resolve(true);
          } else {
            this.log('Restore', `pg_restore failed: ${stderr}`);
            reject(new Error(`Restore failed: ${stderr}`));
          }
        });
      });

      await this.ensurePerformanceIndexesAndSyncSchema();
      this.broadcastDbChange({ table: 'all', action: 'restore', timestamp: new Date().toISOString() });
      return true;
    }

    const psqlPath = this.findPostgresBinary('psql');
    if (!psqlPath) {
      // Fallback for plain SQL files without COPY FROM stdin when psql binary isn't installed locally
      if (this.pgPool) {
        const sqlContent = fs.readFileSync(backupFile, 'utf8');
        if (!/COPY\s+.*\s+FROM\s+stdin;/i.test(sqlContent)) {
          const cleanedSql = sqlContent
            .split(/\r?\n/)
            .filter(line => !line.trim().startsWith('\\'))
            .join('\n');
          await this.pgPool.query(cleanedSql);
          this.log('Restore', `SQL restored via pgPool from: ${path.basename(backupFile)}`);
          await this.ensurePerformanceIndexesAndSyncSchema();
          this.broadcastDbChange({ table: 'all', action: 'restore', timestamp: new Date().toISOString() });
          return true;
        }
      }
      throw new Error('psql not found. Install PostgreSQL (or add its bin folder to PATH) to restore SQL/Dump backups.');
    }

    // For plain SQL format, use psql
    await new Promise((resolve, reject) => {
      const psql = spawn(psqlPath, [
        '-h', pgCfg.host,
        '-p', String(pgCfg.port),
        '-U', pgCfg.user,
        '-d', pgCfg.database,
        '-f', backupFile,
        '--no-password',
        '-v', 'ON_ERROR_STOP=1'
      ], { env: { ...process.env, PGPASSWORD: pgCfg.password } });

      let stderr = '';
      psql.stderr.on('data', data => stderr += data.toString());

      psql.on('close', code => {
        if (code === 0) {
          this.log('Restore', `Backup restored from: ${path.basename(backupFile)}`);
          resolve(true);
        } else {
          this.log('Restore', `psql restore failed: ${stderr}`);
          reject(new Error(`Restore failed: ${stderr}`));
        }
      });
    });

    await this.ensurePerformanceIndexesAndSyncSchema();
    this.broadcastDbChange({ table: 'all', action: 'restore', timestamp: new Date().toISOString() });
    return true;
  }

  async restoreMockBackup(backupFile) {
    if (!fs.existsSync(backupFile)) throw new Error('Backup file not found');
    this.log('Restore', `Mock restore from: ${path.basename(backupFile)}`);
    return true;
  }

  listBackups() {
    const backupDir = path.join(this.dataDirectory, 'backups');
    if (!fs.existsSync(backupDir)) return [];
    return fs.readdirSync(backupDir)
      .filter(f => f.endsWith('.sql') || f.endsWith('.dump') || f.endsWith('.backup') || f.endsWith('.json'))
      .map(f => ({ name: f, path: path.join(backupDir, f), mtime: fs.statSync(path.join(backupDir, f)).mtime }))
      .sort((a, b) => b.mtime - a.mtime);
  }

  // ============================================================
  // Portal Serving
  // ============================================================

  getPortalAssets() {
    const portalRoot = this.portalUpdater.resolveActivePortalDir();
    const assets = {
      html: path.join(portalRoot, 'index.html'),
      styles: path.join(portalRoot, 'styles.css'),
      inventoryCss: path.join(portalRoot, 'inventory.css'),
      dispensingCss: path.join(portalRoot, 'dispensing.css'),
      manifest: path.join(portalRoot, 'manifest.json'),
      sw: path.join(portalRoot, 'service-worker.js'),
      appJs: path.join(portalRoot, 'app.js'),
      storageJs: path.join(portalRoot, 'storage.js'),
      usersJs: path.join(portalRoot, 'users.js'),
      syncJs: path.join(portalRoot, 'sync.js'),
      cloudDbJs: path.join(portalRoot, 'cloud-database.js'),
      inventoryJs: path.join(portalRoot, 'inventory.js'),
      dispensingJs: path.join(portalRoot, 'dispensing.js'),
      assetsDir: path.join(portalRoot, 'assets'),
    };
    return assets;
  }

  servePortalAsset(req, res, assetPath) {
    const ext = path.extname(assetPath).toLowerCase();
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.webmanifest': 'application/manifest+json',
    };

    const noStoreExts = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest']);

    if (!fs.existsSync(assetPath) || fs.statSync(assetPath).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    res.writeHead(200, {
      'content-type': mimeTypes[ext] || 'application/octet-stream',
      'cache-control': noStoreExts.has(ext) ? 'no-store, max-age=0' : 'private, max-age=3600'
    });
    fs.createReadStream(assetPath).pipe(res);
  }

  localPortalBridgeScript() {
    return `<script>
(function(){
  // Configure portal to run local-first against Server Control Center on any port (8780 / obgyne-clinic.local)
  window.isRunningFromLocalHub = function() { return true; };
  window.isOnlineSyncEnabled = function() { return true; };
  window.isCloudDatabaseEnabled = function() { return true; };
  try { localStorage.setItem('obgyne_supabase_sync_authorized_v1', 'local-hub'); } catch (e) {}

  var origGetDatabaseConfig = window.getDatabaseConfig;
  window.getDatabaseConfig = function() {
    var base = (typeof origGetDatabaseConfig === 'function') ? origGetDatabaseConfig() : {};
    return Object.assign({}, base, {
      enabled: true,
      localHubEnabled: true,
      localHubUrl: location.origin,
      preferLocalHub: true
    });
  };

  // Unregister stale service workers so clinic browsers never serve old cached HTML/JS
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(function(regs) {
      regs.forEach(function(r) { r.unregister(); });
    }).catch(function(){});
  }

  var origAuth = window.authenticateUser;
  window.authenticateUser = async function(username, password) {
    try {
      var res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ username: username, password: password })
      });
      if (res.ok) {
        var data = await res.json();
        if (data && data.ok && data.user) {
          var u = data.user;
          var role = (u.role === 'admin' || u.role === 'doctor' || u.role === 'administrator') ? 'administrator' : 'staff';
          var mapped = {
            id: u.id,
            username: u.username,
            fullName: u.full_name || u.username,
            role: role,
            status: 'Active',
            permissions: role === 'administrator' ? ['*'] : (Array.isArray(u.permissions) ? u.permissions : ['view_patients','add_patients','edit_patients','generate_forms','view_reports']),
            lastLogin: new Date().toISOString()
          };
          if (typeof getUsers === 'function' && typeof saveUsers === 'function') {
            var list = getUsers();
            var idx = list.findIndex(function(x){ return String(x.username||'').toLowerCase() === mapped.username.toLowerCase(); });
            if (idx >= 0) list[idx] = Object.assign({}, list[idx], mapped);
            else list.push(mapped);
            saveUsers(list);
          }
          if (typeof setCurrentUser === 'function') setCurrentUser(mapped);
          return mapped;
        }
      }
      if (res.status === 401 && typeof origAuth === 'function') {
        return await origAuth(username, password);
      }
    } catch (e) {
      if (typeof origAuth === 'function') return await origAuth(username, password);
    }
    return null;
  };

  // Auto-flush pending queue & pull local PostgreSQL records into portal browser on load if already logged in
  window.addEventListener('load', function() {
    if (typeof state !== 'undefined' && state.loggedIn) {
      var p = (typeof syncPendingRecords === 'function')
        ? syncPendingRecords(false).catch(function(){})
        : Promise.resolve();
      p.then(function() {
        if (typeof downloadOnlineRecords === 'function') {
          return downloadOnlineRecords(false, false, true, false).then(function() {
            if (typeof render === 'function') render();
          }).catch(function(){});
        }
      });
    }
  });

  try {
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var ws = new WebSocket(proto + location.host);
    ws.onmessage = function(ev) {
      try {
        var msg = JSON.parse(ev.data);
        if (msg && msg.type === 'db:change') {
          window.dispatchEvent(new CustomEvent('obgyne:db-change', { detail: msg }));
          if (typeof state !== 'undefined' && state.loggedIn && typeof downloadOnlineRecords === 'function') {
            downloadOnlineRecords(false, false, true, false).catch(function(){});
          }
        }
      } catch (e) {}
    };
  } catch (e) {}
})();
</script>`;
  }

  portalHtml() {
    const assets = this.getPortalAssets();
    // Read and serve the actual portal index.html
    try {
      let html = fs.readFileSync(assets.html, 'utf8');
      // Replace version query strings to avoid cache issues during development
      html = html.replace(/\?v=[^"']+/g, '');
      const bridge = this.localPortalBridgeScript();
      if (html.includes('</body>')) {
        html = html.replace('</body>', bridge + '\n</body>');
      } else {
        html += bridge;
      }
      return html;
    } catch (e) {
      return this.demoPortalHtml();
    }
  }

  demoPortalHtml() {
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OB-Gyne Local Portal TEST</title><style>body{font-family:Arial,sans-serif;background:#f4f7f7;color:#10252a;margin:0}.top{background:#006f70;color:white;padding:18px 28px}.card{max-width:520px;margin:70px auto;background:white;border:1px solid #d8e0e2;padding:32px;box-shadow:0 8px 24px #00000012}h1{margin-top:0}label{display:block;margin:16px 0 6px}input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #b8c6ca}button{margin-top:22px;width:100%;padding:13px;background:#007f80;color:white;border:0;font-weight:700}.test{background:#fff4cf;border:1px solid #e1bd45;padding:10px;margin-bottom:22px}</style></head><body><div class="top"><strong>OB-Gyne Local Portal</strong></div><main class="card"><div class="test">TEST MODE - fictional data only</div><h1>Clinic login</h1><p>The local server is online and reachable on this network.</p><label>Username</label><input placeholder="Test username"><label>Password</label><input type="password" placeholder="Test password"><button type="button">Log in (demo)</button></main></body></html>';
  }

  startPortal() {
    if (this.portalServer) return Promise.resolve(false);

    return new Promise((resolve, reject) => {
      const server = http.createServer(async (req, res) => {
        this.recordClient(req.socket.remoteAddress, req.headers['user-agent']);

        const url = new URL(req.url, 'http://localhost');
        const assets = this.getPortalAssets();

        // SSE real-time change stream for connected clinic browsers
        if (url.pathname === '/local-hub/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-store',
            'Connection': 'keep-alive'
          });
          res.write(': connected\n\n');
          this.sseClients.add(res);
          req.on('close', () => this.sseClients.delete(res));
          return;
        }

        // API & local-hub endpoints for the portal (including /.netlify/functions/* shim for local LAN mode)
        if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/functions/') || url.pathname.startsWith('/local-hub/')) {
          await this.handleApiRequest(req, res, url);
          return;
        }

        // Static assets (serve portal at / and /clinic)
        if (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/clinic' || url.pathname === '/clinic/') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(this.portalHtml());
        }

        // Map portal asset paths
        let assetPath = null;
        if (url.pathname === '/styles.css') assetPath = assets.styles;
        else if (url.pathname === '/inventory.css') assetPath = assets.inventoryCss;
        else if (url.pathname === '/dispensing.css') assetPath = assets.dispensingCss;
        else if (url.pathname === '/manifest.json') assetPath = assets.manifest;
        else if (url.pathname === '/service-worker.js') assetPath = assets.sw;
        else if (url.pathname === '/app.js') assetPath = assets.appJs;
        else if (url.pathname === '/storage.js') assetPath = assets.storageJs;
        else if (url.pathname === '/users.js') assetPath = assets.usersJs;
        else if (url.pathname === '/sync.js') assetPath = assets.syncJs;
        else if (url.pathname === '/cloud-database.js') assetPath = assets.cloudDbJs;
        else if (url.pathname === '/inventory.js') assetPath = assets.inventoryJs;
        else if (url.pathname === '/dispensing.js') assetPath = assets.dispensingJs;
        else if (url.pathname.startsWith('/assets/')) {
          assetPath = path.join(assets.assetsDir, url.pathname.replace('/assets/', ''));
        }

        if (assetPath) {
          this.servePortalAsset(req, res, assetPath);
        } else {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('Not found');
        }
      });

      server.once('error', reject);
      this.wsBroadcaster.attach(server);
      server.listen(this.portalPort, '0.0.0.0', async () => {
        this.portalServer = server;
        this.startedAt = new Date().toISOString();
        this.log('Service', 'Portal started on port ' + this.portalPort);
        await this.mdns.start();
        this.syncService.startScheduler();
        // Automatically mark Doctor as In Today when Control Center starts & monitor website bookings
        this.saveWebsiteSettings({ doctorOnline: true }, { silent: true }).catch(() => {});
        this.syncWebsiteBookingsNow({ silent: true }).catch(() => {});
        this.startWebsiteSyncTimer();
        resolve(true);
      });
    });
  }

  async getTodayAppointments(dateStr = null) {
    const targetDate = dateStr || new Date().toISOString().slice(0, 10);
    if (this.mockMode) {
      return (this.mockData.appointments || [])
        .filter(a => !a.deleted_at && String(a.appointment_date || '').slice(0, 10) === targetDate)
        .map(a => ({
          id: a.id,
          patient_id: a.patient_id,
          name: a.patient_name || a.name || '',
          age: a.age ?? null,
          queue_number: a.queue_number ?? null,
          status: a.status || 'Scheduled',
          time: a.appointment_time || a.time || ''
        }));
    }
    if (!this.pgPool) return [];
    const sql = dateStr
      ? `SELECT a.id, a.patient_id, COALESCE(p.name, a.patient_name) AS name, p.age,
                a.queue_number, a.status, a.appointment_time AS time
         FROM public.appointments a
         LEFT JOIN public.patients p ON p.id = a.patient_id
         WHERE a.deleted_at IS NULL AND a.appointment_date = $1::date
         ORDER BY a.queue_number ASC NULLS LAST, a.appointment_time ASC NULLS LAST`
      : `SELECT a.id, a.patient_id, COALESCE(p.name, a.patient_name) AS name, p.age,
                a.queue_number, a.status, a.appointment_time AS time
         FROM public.appointments a
         LEFT JOIN public.patients p ON p.id = a.patient_id
         WHERE a.deleted_at IS NULL AND a.appointment_date = CURRENT_DATE
         ORDER BY a.queue_number ASC NULLS LAST, a.appointment_time ASC NULLS LAST`;
    const res = dateStr ? await this.pgPool.query(sql, [dateStr]) : await this.pgPool.query(sql);
    return res.rows;
  }

  async getTodayPatients(dateStr = null) {
    const targetDate = dateStr || new Date().toISOString().slice(0, 10);
    if (this.mockMode) {
      const todayAppts = new Map(
        (this.mockData.appointments || [])
          .filter(a => !a.deleted_at && String(a.appointment_date || '').slice(0, 10) === targetDate)
          .map(a => [String(a.patient_id), a])
      );
      return (this.mockData.patients || [])
        .filter(p => !p.deleted_at && (todayAppts.has(String(p.id)) || String(p.last_visit_date || '').slice(0, 10) === targetDate))
        .map(p => {
          const appt = todayAppts.get(String(p.id));
          return {
            id: p.id,
            name: p.name,
            age: p.age ?? null,
            queue_number: appt?.queue_number ?? null,
            status: appt?.status || p.patient_status || 'Waiting',
            time: appt?.appointment_time || ''
          };
        });
    }
    if (!this.pgPool) return [];
    const sql = dateStr
      ? `SELECT DISTINCT ON (p.id)
                p.id, p.name, p.age, a.queue_number,
                COALESCE(a.status, p.patient_status) AS status,
                a.appointment_time AS time
         FROM public.patients p
         LEFT JOIN public.appointments a
           ON a.patient_id = p.id AND a.deleted_at IS NULL AND a.appointment_date = $1::date
         WHERE p.deleted_at IS NULL
           AND (a.id IS NOT NULL OR p.last_visit_date = $1::date)
         ORDER BY p.id, a.queue_number ASC NULLS LAST`
      : `SELECT DISTINCT ON (p.id)
                p.id, p.name, p.age, a.queue_number,
                COALESCE(a.status, p.patient_status) AS status,
                a.appointment_time AS time
         FROM public.patients p
         LEFT JOIN public.appointments a
           ON a.patient_id = p.id AND a.deleted_at IS NULL AND a.appointment_date = CURRENT_DATE
         WHERE p.deleted_at IS NULL
           AND (a.id IS NOT NULL OR p.last_visit_date = CURRENT_DATE)
         ORDER BY p.id, a.queue_number ASC NULLS LAST`;
    const res = dateStr ? await this.pgPool.query(sql, [dateStr]) : await this.pgPool.query(sql);
    return res.rows;
  }

  async getPatientChartById(patientId) {
    if (this.mockMode) {
      const patient = (this.mockData.patients || []).find(p => String(p.id) === String(patientId) && !p.deleted_at);
      if (!patient) return null;
      const visits = (this.mockData.visits || []).filter(v => String(v.patient_id) === String(patientId) && !v.deleted_at);
      const documents = (this.mockData.clinical_documents || []).filter(d => String(d.patient_id) === String(patientId) && !d.deleted_at);
      return { patient, visits, documents };
    }
    if (!this.pgPool) return null;
    const pRes = await this.pgPool.query(`SELECT * FROM public.patients WHERE id = $1 AND deleted_at IS NULL LIMIT 1`, [patientId]);
    if (!pRes.rows.length) return null;
    const [vRes, dRes] = await Promise.all([
      this.pgPool.query(`SELECT * FROM public.visits WHERE patient_id = $1 AND deleted_at IS NULL ORDER BY visit_date DESC`, [patientId]),
      this.pgPool.query(`SELECT * FROM public.clinical_documents WHERE patient_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`, [patientId])
    ]);
    return { patient: pRes.rows[0], visits: vRes.rows, documents: dRes.rows };
  }

  async buildLocalPortalSnapshot() {
    if (this.mockMode) {
      const invGrouped = {};
      for (const item of (this.mockData.inventory_records || [])) {
        if (!item || item.deleted_at || !item.collection) continue;
        if (!invGrouped[item.collection]) invGrouped[item.collection] = [];
        invGrouped[item.collection].push(item.data);
      }
      return {
        patients: (this.mockData.patients || []).filter(p => !p.deleted_at),
        charts: (this.mockData.clinical_documents || []).filter(c => !c.deleted_at),
        appointments: (this.mockData.appointments || []).filter(a => !a.deleted_at),
        users: (this.mockData.clinic_users || []).map(u => ({
          id: u.id,
          username: u.username,
          fullName: u.full_name || u.username,
          role: (u.role === 'admin' || u.role === 'doctor' || u.role === 'administrator') ? 'administrator' : 'staff',
          status: u.status || 'Active',
          permissions: u.permissions || []
        })),
        inventory: invGrouped,
        deletedPatients: (this.mockData.patients || []).filter(p => p.deleted_at).map(p => ({ id: p.id })),
        deletedCharts: (this.mockData.clinical_documents || []).filter(c => c.deleted_at).map(c => ({ id: c.id })),
        deletedAppointments: (this.mockData.appointments || []).filter(a => a.deleted_at).map(a => ({ id: a.id }))
      };
    }

    if (!this.pgPool) {
      return { patients: [], charts: [], appointments: [], users: [], inventory: {}, deletedPatients: [], deletedCharts: [], deletedAppointments: [] };
    }

    const [pRes, dRes, aRes, uRes, delPRes, delDRes, delARes, invRes] = await Promise.all([
      this.pgPool.query(`SELECT *, to_char(record_date, 'YYYY-MM-DD') AS record_date_str FROM public.patients WHERE deleted_at IS NULL ORDER BY updated_at DESC`),
      this.pgPool.query(`SELECT *, to_char(document_date, 'YYYY-MM-DD') AS document_date_str FROM public.clinical_documents WHERE deleted_at IS NULL ORDER BY updated_at DESC`),
      this.pgPool.query(`
        SELECT a.*,
               to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date_str,
               COALESCE(a.patient_name, p.name) AS resolved_patient_name
        FROM public.appointments a
        LEFT JOIN public.patients p ON p.id = a.patient_id
        WHERE a.deleted_at IS NULL
        ORDER BY a.appointment_date DESC
      `),
      this.pgPool.query(`SELECT id, username, full_name, role, status, permissions, updated_at FROM public.clinic_users`),
      this.pgPool.query(`SELECT id FROM public.patients WHERE deleted_at IS NOT NULL`),
      this.pgPool.query(`SELECT id FROM public.clinical_documents WHERE deleted_at IS NOT NULL`),
      this.pgPool.query(`SELECT id FROM public.appointments WHERE deleted_at IS NOT NULL`),
      this.pgPool.query(`SELECT collection, data FROM public.inventory_records WHERE deleted_at IS NULL`).catch(() => ({ rows: [] }))
    ]);

    const patients = pRes.rows.map(r => ({
      id: r.id,
      recordDate: r.record_date_str || (r.record_date instanceof Date ? this.manilaDateKey(r.record_date) : r.record_date),
      name: r.name,
      age: r.age,
      sex: r.sex,
      civilStatus: r.civil_status,
      contact: r.contact,
      patientStatus: r.patient_status,
      referredBy: r.referred_by,
      address: r.address,
      weight: r.weight,
      bp: r.bp,
      bmi: r.bmi,
      occupation: r.occupation,
      chiefComplaint: r.chief_complaint,
      hpi: r.hpi,
      pmh: r.pmh,
      obgyn: r.obgyn,
      obScore: r.ob_score,
      familyHistory: r.family_history,
      personalSocial: r.personal_social,
      obgynHistory: r.obgyn_history,
      familySocial: r.family_social,
      physicalExam: r.physical_exam,
      diagnosis: r.diagnosis,
      plan: r.plan,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncStatus: 'synced'
    }));

    const charts = dRes.rows.map(r => ({
      id: r.id,
      patientId: r.patient_id,
      visitId: r.visit_id,
      followUpId: r.follow_up_id,
      type: r.document_type,
      documentType: r.document_type,
      title: r.title,
      visitDate: r.document_date_str || r.document_date,
      documentDate: r.document_date_str || r.document_date,
      data: r.data,
      reviewedBy: r.reviewed_by,
      reviewedAt: r.reviewed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncStatus: 'synced'
    }));

    const appointments = aRes.rows.map(r => ({
      id: r.id,
      patientId: r.patient_id,
      patientName: r.resolved_patient_name || r.patient_name || r.requester_name || '',
      appointmentDate: r.appointment_date_str || (r.appointment_date instanceof Date ? this.manilaDateKey(r.appointment_date) : String(r.appointment_date || '').slice(0, 10)),
      appointmentTime: r.appointment_time ? String(r.appointment_time).slice(0, 5) : '',
      status: r.status,
      reason: r.reason || r.service,
      notes: r.notes,
      clinicLocation: r.clinic_location || '',
      service: r.service || r.reason || '',
      bookingSource: r.booking_source || (r.created_by === 'website' ? 'website' : 'clinic'),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncStatus: 'synced'
    }));

    const users = uRes.rows.map(u => ({
      id: u.id,
      username: u.username,
      fullName: u.full_name || u.username,
      role: (u.role === 'admin' || u.role === 'doctor' || u.role === 'administrator') ? 'administrator' : 'staff',
      status: u.status || 'Active',
      permissions: (u.role === 'admin' || u.role === 'doctor' || u.role === 'administrator') ? ['*'] : (u.permissions || []),
      updatedAt: u.updated_at
    }));

    const inventory = {};
    for (const row of invRes.rows) {
      if (!row.collection) continue;
      if (!inventory[row.collection]) inventory[row.collection] = [];
      inventory[row.collection].push(row.data);
    }

    return {
      patients,
      charts,
      appointments,
      users,
      inventory,
      deletedPatients: delPRes.rows.map(r => ({ id: r.id })),
      deletedCharts: delDRes.rows.map(r => ({ id: r.id })),
      deletedAppointments: delARes.rows.map(r => ({ id: r.id }))
    };
  }

  async applyPortalSyncRecord(payload) {
    if (!payload || !payload.type || !payload.data) return;
    const { type, action, data } = payload;
    const now = new Date().toISOString();

    const toNullableInt = v => {
      if (v === '' || v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(n) : null;
    };
    const toNullableNum = v => {
      if (v === '' || v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const toNullableDate = v => {
      if (!v) return null;
      const s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      const parsed = Date.parse(s);
      return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10);
    };

    if (this.mockMode) {
      if (type === 'patient' && data.id) {
        const list = this.mockData.patients || (this.mockData.patients = []);
        if (action === 'delete') {
          list.forEach(p => { if (p.id === data.id) p.deleted_at = now; });
          (this.mockData.clinical_documents || []).forEach(c => { if ((c.patientId || c.patient_id) === data.id) c.deleted_at = now; });
          (this.mockData.appointments || []).forEach(a => { if ((a.patientId || a.patient_id) === data.id) a.deleted_at = now; });
        } else {
          const idx = list.findIndex(p => p.id === data.id);
          const rec = { ...data, deleted_at: null, updatedAt: now, updated_at: now };
          if (idx >= 0) list[idx] = rec; else list.unshift(rec);
        }
      } else if (type === 'patient_delete' && data.id) {
        (this.mockData.patients || []).forEach(p => { if (p.id === data.id) p.deleted_at = now; });
        (this.mockData.clinical_documents || []).forEach(c => { if ((c.patientId || c.patient_id) === data.id) c.deleted_at = now; });
        (this.mockData.appointments || []).forEach(a => { if ((a.patientId || a.patient_id) === data.id) a.deleted_at = now; });
      } else if (type === 'chart' && data.id) {
        const list = this.mockData.clinical_documents || (this.mockData.clinical_documents = []);
        const idx = list.findIndex(c => c.id === data.id);
        const rec = { ...data, deleted_at: action === 'delete' ? now : null, updatedAt: now, updated_at: now };
        if (idx >= 0) list[idx] = rec; else list.unshift(rec);
      } else if (type === 'chart_delete' && data.id) {
        (this.mockData.clinical_documents || []).forEach(c => { if (c.id === data.id) c.deleted_at = now; });
      } else if (type === 'appointment' && data.id) {
        const list = this.mockData.appointments || (this.mockData.appointments = []);
        const idx = list.findIndex(a => a.id === data.id);
        const rec = { ...data, deleted_at: action === 'delete' ? now : null, updatedAt: now, updated_at: now };
        if (idx >= 0) list[idx] = rec; else list.unshift(rec);
      } else if (type === 'appointment_delete' && data.id) {
        (this.mockData.appointments || []).forEach(a => { if (a.id === data.id) a.deleted_at = now; });
      } else if (type === 'inventory_record' && data.collection && data.record) {
        const list = this.mockData.inventory_records || (this.mockData.inventory_records = []);
        const rec = data.record;
        const rid = Object.entries(rec).find(([k, v]) => (/Id$/.test(k) || ['medicineId', 'batchId', 'ledgerId', 'auditLogId', 'id'].includes(k)) && v)?.[1] || crypto.randomUUID();
        const key = `${data.collection}:${rid}`;
        const idx = list.findIndex(x => x.id === key);
        const entry = { id: key, collection: data.collection, data: rec, deleted_at: action === 'delete' ? now : null };
        if (idx >= 0) list[idx] = entry; else list.push(entry);
      }
      this.broadcastDbChange({ table: type, action: action || 'save', recordId: data.id, timestamp: now });
      return;
    }

    if (!this.pgPool) throw new Error('PostgreSQL database is not connected');
    await this.ensureCoreClinicSchema();

    const ensureParentPatient = async (patientId, fallbackName = 'Patient') => {
      if (!patientId) return;
      await this.pgPool.query(
        `INSERT INTO public.patients (id, name, created_at, updated_at) VALUES ($1, $2, NOW(), NOW()) ON CONFLICT (id) DO NOTHING`,
        [patientId, fallbackName]
      );
    };

    if (type === 'patient_delete' && data.id) {
      await this.pgPool.query(`UPDATE public.patients SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [data.id]);
      await this.pgPool.query(`UPDATE public.clinical_documents SET deleted_at = NOW(), updated_at = NOW() WHERE patient_id = $1`, [data.id]);
      await this.pgPool.query(`UPDATE public.visits SET deleted_at = NOW(), updated_at = NOW() WHERE patient_id = $1`, [data.id]);
      await this.pgPool.query(`UPDATE public.appointments SET deleted_at = NOW(), updated_at = NOW() WHERE patient_id = $1`, [data.id]);
      this.log('Portal Sync', `Deleted patient ${data.id} and related records in PostgreSQL`);
      this.broadcastDbChange({ table: 'patients', action: 'delete', recordId: data.id, timestamp: now });
      return;
    }

    if (type === 'chart_delete' && data.id) {
      await this.pgPool.query(`UPDATE public.clinical_documents SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [data.id]);
      this.broadcastDbChange({ table: 'clinical_documents', action: 'delete', recordId: data.id, timestamp: now });
      return;
    }

    if (type === 'appointment_delete' && data.id) {
      await this.pgPool.query(`UPDATE public.appointments SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [data.id]);
      this.broadcastDbChange({ table: 'appointments', action: 'delete', recordId: data.id, timestamp: now });
      return;
    }

    if (type === 'patient' && data.id) {
      if (action === 'delete') {
        await this.pgPool.query(`UPDATE public.patients SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [data.id]);
      } else {
        await this.syncService.upsertPgRow(this.pgPool, 'patients', {
          id: data.id,
          record_date: toNullableDate(data.recordDate || data.record_date),
          name: data.name || '',
          age: toNullableInt(data.age),
          sex: data.sex || null,
          civil_status: data.civilStatus || data.civil_status || null,
          contact: data.contact || null,
          patient_status: data.patientStatus || data.patient_status || null,
          referred_by: data.referredBy || data.referred_by || null,
          address: data.address || null,
          weight: toNullableNum(data.weight),
          bp: data.bp || null,
          bmi: data.bmi !== undefined && data.bmi !== null ? String(data.bmi) : null,
          occupation: data.occupation || null,
          chief_complaint: data.chiefComplaint || data.chief_complaint || null,
          hpi: data.hpi || null,
          pmh: data.pmh || [],
          obgyn: data.obgyn || {},
          ob_score: data.obScore || data.ob_score || {},
          family_history: data.familyHistory || data.family_history || {},
          personal_social: data.personalSocial || data.personal_social || {},
          obgyn_history: data.obgynHistory || data.obgyn_history || null,
          family_social: data.familySocial || data.family_social || null,
          physical_exam: data.physicalExam || data.physical_exam || null,
          diagnosis: data.diagnosis || null,
          plan: data.plan || null,
          updated_at: now
        });
      }
      this.log('Portal Sync', `Saved patient ${data.name || data.id} to PostgreSQL`);
      this.broadcastDbChange({ table: 'patients', action: action || 'save', recordId: data.id, timestamp: now });
    } else if (type === 'chart' && data.id) {
      if (action === 'delete') {
        await this.pgPool.query(`UPDATE public.clinical_documents SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [data.id]);
      } else {
        const patientId = data.patientId || data.patient_id;
        await ensureParentPatient(patientId, data.patientName || 'Patient');
        let validVisitId = data.visitId || data.visit_id || null;
        if (validVisitId) {
          const vCheck = await this.pgPool.query(`SELECT 1 FROM public.visits WHERE id = $1 LIMIT 1`, [validVisitId]);
          if (!vCheck.rows.length) validVisitId = null;
        }
        await this.syncService.upsertPgRow(this.pgPool, 'clinical_documents', {
          id: data.id,
          patient_id: patientId,
          visit_id: validVisitId,
          follow_up_id: data.followUpId || data.follow_up_id || null,
          document_type: data.documentType || data.document_type || data.type || 'Chart',
          title: data.title || '',
          document_date: toNullableDate(data.documentDate || data.document_date || data.visitDate),
          data: data.data || {},
          reviewed_by: data.reviewedBy || data.reviewed_by || null,
          reviewed_at: data.reviewedAt || data.reviewed_at || null,
          updated_at: now
        });
      }
      this.log('Portal Sync', `Saved clinical document ${data.id} to PostgreSQL`);
      this.broadcastDbChange({ table: 'clinical_documents', action: action || 'save', recordId: data.id, timestamp: now });
    } else if (type === 'appointment' && data.id) {
      if (action === 'delete') {
        await this.pgPool.query(`UPDATE public.appointments SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [data.id]);
      } else {
        const patientId = data.patientId || data.patient_id;
        await ensureParentPatient(patientId, data.patientName || 'Patient');
        await this.syncService.upsertPgRow(this.pgPool, 'appointments', {
          id: data.id,
          patient_id: patientId,
          patient_name: data.patientName || data.patient_name || null,
          appointment_date: toNullableDate(data.appointmentDate || data.appointment_date) || new Date().toISOString().slice(0, 10),
          appointment_time: data.appointmentTime || data.appointment_time || null,
          status: data.status || 'Scheduled',
          reason: data.reason || null,
          notes: data.notes || null,
          updated_at: now
        });
      }
      this.log('Portal Sync', `Saved appointment ${data.id} to PostgreSQL`);
      this.broadcastDbChange({ table: 'appointments', action: action || 'save', recordId: data.id, timestamp: now });
    } else if (type === 'inventory_record' && data.collection && data.record) {
      const rec = data.record;
      const rid = Object.entries(rec).find(([k, v]) => (/Id$/.test(k) || ['medicineId', 'batchId', 'ledgerId', 'auditLogId', 'id'].includes(k)) && v)?.[1] || crypto.randomUUID();
      const key = `${data.collection}:${rid}`;
      if (action === 'delete') {
        await this.pgPool.query(`UPDATE public.inventory_records SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [key]);
      } else {
        await this.pgPool.query(
          `INSERT INTO public.inventory_records (id, collection, data, deleted_at, updated_at)
           VALUES ($1, $2, $3, NULL, NOW())
           ON CONFLICT (id) DO UPDATE SET collection = EXCLUDED.collection, data = EXCLUDED.data, deleted_at = NULL, updated_at = NOW()`,
          [key, data.collection, JSON.stringify(rec)]
        );
      }
      this.log('Inventory Sync', `Saved ${data.collection} (${rid}) to PostgreSQL`);
      this.broadcastDbChange({ table: 'inventory_records', collection: data.collection, action: action || 'save', recordId: rid, timestamp: now });
    } else if (type === 'user' && data.username) {
      await this.savePortalUser({
        id: data.id,
        username: data.username,
        fullName: data.fullName || data.full_name,
        role: data.role,
        status: data.status || 'Active'
      });
    } else {
      this.log('Portal Sync', `Received ${type} (${action || 'save'})`);
    }
  }

  async handleApiRequest(req, res, url) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');

    try {
      if (url.pathname === '/.netlify/functions/sync-snapshot' && req.method === 'GET') {
        const mode = url.searchParams.get('mode') || 'ping';
        if (mode === 'ping') {
          const stats = await this.getDatabaseStats().catch(() => ({ patients: 0 }));
          return res.end(JSON.stringify({
            ok: true,
            mode: 'ping',
            localHub: true,
            connected: true,
            patientCount: stats.patients || 0,
            revision: this.lastDbChangeRevision || this.startedAt || '1',
            serverTime: new Date().toISOString()
          }));
        }
        const snapshot = await this.buildLocalPortalSnapshot();
        return res.end(JSON.stringify({
          ok: true,
          localHub: true,
          localHubAuthoritative: true,
          completeClinicalSnapshot: true,
          freshFromSupabase: true,
          ...snapshot
        }));
      }

      if (url.pathname === '/.netlify/functions/sync-record' && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const payload = JSON.parse(body || '{}');
        await this.applyPortalSyncRecord(payload);
        return res.end(JSON.stringify({ ok: true, localHub: true, cloudSynced: true, syncedAt: new Date().toISOString() }));
      }

      if (url.pathname === '/local-hub/sync-now' && req.method === 'POST') {
        try {
          const result = await this.syncService.syncIncremental();
          return res.end(JSON.stringify({ ok: true, uploaded: result.synced || 0, remaining: 0 }));
        } catch (err) {
          return res.end(JSON.stringify({ ok: true, skipped: true, uploaded: 0, remaining: 0, note: err.message }));
        }
      }

      if (url.pathname === '/api/health') {
        const stats = await this.getDatabaseStats();
        return res.end(JSON.stringify({
          ok: true,
          service: 'OB-Gyne Local Portal',
          version: '27.0.0-alpha.28',
          mode: 'clinic-lan',
          mdns: this.mdns.status(),
          database: { connected: true, ...stats },
        }));
      }

      if (url.pathname === '/api/auth/login' && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const { username, password } = JSON.parse(body || '{}');
        const user = await this.authenticatePortalUser(username, password);
        if (!user) {
          res.writeHead(401);
          return res.end(JSON.stringify({ ok: false, error: 'Invalid username or password' }));
        }
        return res.end(JSON.stringify({ ok: true, user }));
      }

      if (url.pathname === '/api/users' && req.method === 'GET') {
        const users = await this.listPortalUsers();
        return res.end(JSON.stringify({ ok: true, users }));
      }

      if (url.pathname === '/api/appointments/today' && req.method === 'GET') {
        const dateParam = url.searchParams.get('date') || null;
        const appointments = await this.getTodayAppointments(dateParam);
        return res.end(JSON.stringify({ ok: true, appointments }));
      }

      if (url.pathname === '/api/patients/today' && req.method === 'GET') {
        const dateParam = url.searchParams.get('date') || null;
        const patients = await this.getTodayPatients(dateParam);
        return res.end(JSON.stringify({ ok: true, patients }));
      }

      if (url.pathname.startsWith('/api/patients/') && req.method === 'GET') {
        const patientId = decodeURIComponent(url.pathname.replace('/api/patients/', ''));
        const chart = await this.getPatientChartById(patientId);
        if (!chart) {
          res.writeHead(404);
          return res.end(JSON.stringify({ ok: false, error: 'Patient not found' }));
        }
        return res.end(JSON.stringify({ ok: true, ...chart }));
      }

      if (url.pathname === '/api/patients' && req.method === 'GET') {
        if (this.mockMode) {
          const patients = (this.mockData.patients || [])
            .filter(p => !p.deleted_at)
            .map(p => ({ id: p.id, name: p.name, age: p.age, patient_status: p.patient_status, last_visit_date: p.last_visit_date }));
          return res.end(JSON.stringify({ ok: true, patients }));
        }
        const result = await this.pgPool.query(
          "SELECT id, name, age, patient_status, last_visit_date, updated_at FROM public.patients WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100"
        );
        return res.end(JSON.stringify({ ok: true, patients: result.rows }));
      }

      if (url.pathname === '/api/patients' && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const data = JSON.parse(body || '{}');
        const inserted = await this.studio.insertRow({ table: 'patients', row: data });
        return res.end(JSON.stringify({ ok: true, patient: inserted.row }));
      }

      res.writeHead(404);
      res.end(JSON.stringify({ ok: false, error: 'API endpoint not found' }));
    } catch (e) {
      this.log('API Error', `${req.method} ${url.pathname}: ${e.message}`);
      res.writeHead(500);
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  }

  async stopPortal() {
    this.stopWebsiteSyncTimer();
    this.saveWebsiteSettings({ doctorOnline: false }, { silent: true }).catch(() => {});
    this.syncService.stopScheduler();
    await this.mdns.stop();
    this.wsBroadcaster.closeAll();
    for (const res of [...this.sseClients]) {
      try { res.end(); } catch {}
    }
    this.sseClients.clear();
    if (!this.portalServer) return false;
    return new Promise(resolve => {
      this.portalServer.close(() => {
        this.portalServer = null;
        this.log('Service', 'Portal stopped');
        resolve(true);
      });
    });
  }

  async restartPortal() {
    await this.stopPortal();
    return this.startPortal();
  }

  checkPort(port, host = '127.0.0.1', timeout = 500) {
    return new Promise(resolve => {
      const socket = net.createConnection({ port, host });
      const finish = value => { socket.destroy(); resolve(value); };
      socket.setTimeout(timeout);
      socket.once('connect', () => finish(true));
      socket.once('timeout', () => finish(false));
      socket.once('error', () => finish(false));
    });
  }

  async status() {
    const addresses = this.getLanAddresses();

    // Mock mode: database is "connected" if mock is running
    let dbConnected, dbStats;
    if (this.mockMode) {
      dbConnected = this.mockRunning === true;
      dbStats = await this.getMockDatabaseStats();
    } else {
      dbConnected = await this.checkPort(this.databasePort);
      dbStats = dbConnected ? await this.getDatabaseStats() : { patients: 0, visits: 0, documents: 0, lastBackup: null };
    }

    const mdnsStatus = this.mdns.status();
    const syncStatus = await this.syncService.getStatus();
    const websiteSummary = await this.getWebsiteBookingsSummary().catch(() => ({
      totalCount: 0, todayCount: 0, bookings: [], settings: this.getWebsiteSettings()
    }));

    return {
      portal: {
        running: Boolean(this.portalServer),
        port: this.portalPort,
        localUrl: 'http://127.0.0.1:' + this.portalPort + '/clinic',
        mdnsUrl: mdnsStatus.url,
        lanUrls: addresses.map(ip => 'http://' + ip + ':' + this.portalPort + '/clinic'),
        startedAt: this.startedAt,
        wsClients: this.wsBroadcaster.clientCount(),
        version: this.getPortalVersionInfo()
      },
      mdns: mdnsStatus,
      database: {
        connected: dbConnected,
        port: this.databasePort,
        label: 'PostgreSQL',
        ...dbStats
      },
      sync: syncStatus,
      website: websiteSummary,
      network: { addresses },
      clients: this.activeClients(),
      activity: this.activity
    };
  }

  createTestBackup() {
    const directory = path.join(this.dataDirectory, 'backups');
    fs.mkdirSync(directory, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(directory, 'obgyne-test-backup-' + stamp + '.json');
    fs.writeFileSync(file, JSON.stringify({
      testMode: true,
      createdAt: new Date().toISOString(),
      note: 'Prototype backup marker only. No patient data or PostgreSQL dump is included.'
    }, null, 2));
    this.log('Backup', 'Test backup marker created: ' + path.basename(file));
    return file;
  }

  // ============================================================
  // Portal Updates (https://github.com/juarejunjoseph/obgyne-supabase.git)
  // ============================================================

  getPortalVersionInfo() {
    return this.portalUpdater.getLocalVersionInfo();
  }

  async checkPortalUpdates() {
    return this.portalUpdater.checkForUpdates();
  }

  async applyPortalUpdate() {
    const wasRunning = Boolean(this.portalServer);
    const result = await this.portalUpdater.applyUpdate();
    if (wasRunning) {
      await this.restartPortal();
    }
    return result;
  }

  async seedFromJsonFile(jsonFilePath) {
    if (!jsonFilePath || !fs.existsSync(jsonFilePath)) {
      throw new Error('Backup JSON file not found');
    }
    const raw = JSON.parse(fs.readFileSync(jsonFilePath, 'utf8'));
    const snapshot = raw.tables ? raw.tables : raw;
    const res = await this.restoreOrMergeCloud({
      mode: 'merge',
      cloudSnapshot: {
        patients: snapshot.patients || [],
        appointments: snapshot.appointments || [],
        visits: snapshot.visits || [],
        clinical_documents: snapshot.clinical_documents || []
      }
    });
    this.log('Seed', `Imported JSON backup (${res.inserted} inserted, ${res.updated} updated)`);
    return res;
  }

  // ============================================================
  // Website Status, Clinic Announcement & Bookings Monitor
  // ============================================================

  manilaDateKey(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
  }

  websiteSettingsPath() {
    return path.join(this.dataDirectory, 'website-settings.json');
  }

  pruneWebsiteSettings(raw = {}, today = this.manilaDateKey()) {
    const blockingCategories = new Set(['holiday', 'vacation', 'clinic_closed', 'doctor_out']);
    const incomingList = Array.isArray(raw.scheduledAnnouncements) ? raw.scheduledAnnouncements : [];
    const activeAnnouncements = [];
    let expiredCount = 0;

    for (const item of incomingList) {
      if (!item || typeof item !== 'object') continue;
      const startDate = String(item.startDate || '').slice(0, 10);
      const endDate = String(item.endDate || startDate || '').slice(0, 10);
      if (endDate && endDate < today) {
        expiredCount += 1;
        continue;
      }
      const category = ['notice', 'holiday', 'vacation', 'clinic_closed', 'doctor_out'].includes(item.category)
        ? item.category
        : 'notice';
      const blockBooking = typeof item.blockBooking === 'boolean'
        ? item.blockBooking
        : blockingCategories.has(category);
      activeAnnouncements.push({
        id: String(item.id || `ann-${crypto.randomUUID()}`),
        category,
        startDate,
        endDate,
        message: String(item.message || '').trim(),
        blockBooking
      });
    }

    activeAnnouncements.sort((a, b) => (a.startDate || '9999-12-31').localeCompare(b.startDate || '9999-12-31'));

    const existingClosures = Array.isArray(raw.closures) ? raw.closures : [];
    const manualClosures = existingClosures.filter(c => {
      if (!c || !c.startDate || c.fromAnnouncementId) return false;
      const cEnd = String(c.endDate || c.startDate).slice(0, 10);
      return cEnd >= today;
    });
    const derivedClosures = activeAnnouncements
      .filter(a => a.blockBooking && a.startDate)
      .map(a => ({
        fromAnnouncementId: a.id,
        startDate: a.startDate,
        endDate: a.endDate || a.startDate,
        reason: a.message || a.category
      }));

    const summaryText = activeAnnouncements.length
      ? activeAnnouncements.map(a => a.message).filter(Boolean).join(' · ')
      : String(raw.announcement || '').trim();

    return {
      expiredCount,
      cleaned: {
        announcement: summaryText,
        doctorOnline: raw.doctorOnline !== undefined ? Boolean(raw.doctorOnline) : Boolean(this.portalServer),
        maxSlots: Math.max(1, Math.min(24, Number(raw.maxSlots) || 6)),
        scheduledAnnouncements: activeAnnouncements,
        availabilityOverrides: raw.availabilityOverrides && typeof raw.availabilityOverrides === 'object' ? raw.availabilityOverrides : {},
        closures: [...manualClosures, ...derivedClosures],
        lastMonitorDate: raw.lastMonitorDate || today,
        updatedAt: raw.updatedAt || null
      }
    };
  }

  getWebsiteSettings() {
    const today = this.manilaDateKey();
    const p = this.websiteSettingsPath();
    if (!fs.existsSync(p)) {
      return this.pruneWebsiteSettings({}, today).cleaned;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      const { cleaned, expiredCount } = this.pruneWebsiteSettings(raw, today);
      if (expiredCount > 0) {
        fs.mkdirSync(this.dataDirectory, { recursive: true });
        fs.writeFileSync(p, JSON.stringify(cleaned, null, 2));
        this.log('Website', `Auto-cleared ${expiredCount} expired clinic announcement${expiredCount === 1 ? '' : 's'}`);
        this.syncService.publishWebsiteSettingsToSupabase(cleaned).catch(() => {});
      }
      return cleaned;
    } catch {
      return this.pruneWebsiteSettings({}, today).cleaned;
    }
  }

  async saveWebsiteSettings(patch = {}, { silent = false } = {}) {
    const today = this.manilaDateKey();
    const prev = this.getWebsiteSettings();
    const merged = {
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString()
    };
    const { cleaned: next, expiredCount } = this.pruneWebsiteSettings(merged, today);
    fs.mkdirSync(this.dataDirectory, { recursive: true });
    fs.writeFileSync(this.websiteSettingsPath(), JSON.stringify(next, null, 2));

    if (!this.mockMode && this.pgPool) {
      try {
        await this.pgPool.query(
          `INSERT INTO public.clinic_settings (key, value, updated_at)
           VALUES ('website_booking_settings', $1, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [JSON.stringify(next)]
        );
      } catch {}
    }

    let supabaseSynced = false;
    let supabaseError = '';
    try {
      const pubRes = await this.syncService.publishWebsiteSettingsToSupabase(next);
      supabaseSynced = !pubRes.localOnly;
      if (pubRes.localOnly) supabaseError = 'Supabase not configured';
    } catch (err) {
      supabaseError = err.message;
      if (!silent) {
        this.log('Website', `Publish warning: ${err.message}`);
      }
    }

    if (!silent) {
      const expiredNote = expiredCount > 0 ? ` (auto-cleared ${expiredCount} expired)` : '';
      this.log(
        'Website',
        `Updated website settings (${next.doctorOnline ? 'Doctor In' : 'Doctor Out'}, maxSlots: ${next.maxSlots}, queue: ${next.scheduledAnnouncements.length})${expiredNote}`
      );
    }
    return {
      ok: true,
      settings: next,
      publishedToSupabase: supabaseSynced,
      supabaseSynced,
      supabaseError
    };
  }

  async upsertWebsiteAnnouncement(item = {}) {
    const prev = this.getWebsiteSettings();
    const list = [...(prev.scheduledAnnouncements || [])];
    const id = String(item.id || `ann-${crypto.randomUUID()}`);
    const nextItem = {
      id,
      category: item.category || 'notice',
      startDate: String(item.startDate || '').slice(0, 10),
      endDate: String(item.endDate || item.startDate || '').slice(0, 10),
      message: String(item.message || '').trim(),
      blockBooking: typeof item.blockBooking === 'boolean' ? item.blockBooking : undefined
    };
    const idx = list.findIndex(x => x.id === id);
    const isEdit = idx >= 0;
    if (isEdit) list[idx] = nextItem;
    else list.push(nextItem);
    const res = await this.saveWebsiteSettings({ scheduledAnnouncements: list }, { silent: true });
    this.log('Website', `${isEdit ? 'Updated' : 'Queued'} announcement (${nextItem.category} ${nextItem.startDate || 'always'}..${nextItem.endDate || 'always'})`);
    return res;
  }

  async deleteWebsiteAnnouncement(id) {
    const prev = this.getWebsiteSettings();
    const list = (prev.scheduledAnnouncements || []).filter(x => x.id !== id);
    const res = await this.saveWebsiteSettings({ scheduledAnnouncements: list }, { silent: true });
    this.log('Website', `Deleted scheduled announcement (${id})`);
    return res;
  }

  rotateDailyWebsiteMonitorCache(today = this.manilaDateKey()) {
    const settings = this.getWebsiteSettings();
    if (settings.lastMonitorDate && settings.lastMonitorDate < today) {
      if (this.mockMode && Array.isArray(this.mockData.appointments)) {
        this.mockData.appointments = this.mockData.appointments.filter(a => {
          const isWeb = a.booking_source === 'website' || a.bookingSource === 'website' || a.created_by === 'website' || a.status === 'Online Booked';
          if (!isWeb) return true;
          return String(a.appointment_date || a.appointmentDate || '').slice(0, 10) >= today;
        });
      }
      settings.lastMonitorDate = today;
      fs.mkdirSync(this.dataDirectory, { recursive: true });
      fs.writeFileSync(this.websiteSettingsPath(), JSON.stringify(settings, null, 2));
      this.log('Website Booking', `Auto-cleared previous day monitor cache (date changed to ${today})`);
    }
    return settings;
  }

  async clearWebsiteMonitorCache() {
    const today = this.manilaDateKey();
    if (this.mockMode && Array.isArray(this.mockData.appointments)) {
      this.mockData.appointments = this.mockData.appointments.filter(a => {
        const isWeb = a.booking_source === 'website' || a.bookingSource === 'website' || a.created_by === 'website' || a.status === 'Online Booked';
        if (!isWeb) return true;
        return String(a.appointment_date || a.appointmentDate || '').slice(0, 10) >= today;
      });
    }
    const settings = this.getWebsiteSettings();
    settings.lastMonitorDate = today;
    fs.mkdirSync(this.dataDirectory, { recursive: true });
    fs.writeFileSync(this.websiteSettingsPath(), JSON.stringify(settings, null, 2));
    this.log('Website Booking', 'Cleared past-date website bookings from Control Center monitor cache');
    return this.getWebsiteBookingsSummary();
  }

  async getWebsiteBookingsSummary() {
    const today = this.manilaDateKey();
    const settings = this.rotateDailyWebsiteMonitorCache(today);
    const syncCfg = this.syncService.readConfig();
    let rows = [];

    if (this.mockMode) {
      rows = (this.mockData.appointments || [])
        .filter(a => !a.deleted_at && (a.booking_source === 'website' || a.bookingSource === 'website' || a.created_by === 'website' || a.status === 'Online Booked'))
        .map(a => ({
          id: a.id,
          patientName: a.patient_name || a.patientName || a.requester_name || '',
          date: String(a.appointment_date || a.appointmentDate || '').slice(0, 10),
          time: a.appointment_time || a.appointmentTime || '',
          clinicLocation: a.clinic_location || a.clinicLocation || '',
          service: a.service || a.reason || '',
          status: a.status || 'Online Booked',
          syncedLocal: true,
          syncedSupabase: Boolean(a.last_synced_at || syncCfg.configured)
        }))
        .filter(r => !r.date || r.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    } else if (this.pgPool) {
      try {
        const res = await this.pgPool.query(`
          SELECT a.id,
                 COALESCE(p.name, a.requester_name, a.patient_name, 'Online Patient') AS patient_name,
                 to_char(a.appointment_date, 'YYYY-MM-DD') AS date,
                 coalesce(a.appointment_time::text, '') AS time,
                 coalesce(a.clinic_location, '') AS clinic_location,
                 coalesce(a.service, a.reason, '') AS service,
                 a.status,
                 a.last_synced_at
          FROM public.appointments a
          LEFT JOIN public.patients p ON p.id = a.patient_id
          WHERE a.deleted_at IS NULL
            AND a.appointment_date >= $1::date
            AND (a.booking_source = 'website' OR a.created_by = 'website' OR a.status = 'Online Booked')
          ORDER BY a.appointment_date ASC, a.appointment_time ASC
          LIMIT 100
        `, [today]);
        rows = res.rows.map(r => ({
          id: r.id,
          patientName: r.patient_name,
          date: String(r.date || '').slice(0, 10),
          time: String(r.time || '').slice(0, 5),
          clinicLocation: r.clinic_location,
          service: r.service,
          status: r.status,
          syncedLocal: true,
          syncedSupabase: Boolean(r.last_synced_at || syncCfg.configured)
        }));
      } catch {}
    }

    const todayCount = rows.filter(r => r.date === today).length;
    return {
      totalCount: rows.length,
      todayCount,
      todayDate: today,
      bookings: rows,
      settings,
      supabaseConfigured: Boolean(syncCfg.configured),
      lastSyncedAt: this.lastWebsiteSyncAt || syncCfg.lastSync || null
    };
  }

  async syncWebsiteBookingsNow({ silent = false } = {}) {
    try {
      const pullRes = await this.syncService.pullWebsiteBookings();
      if (pullRes.ok) {
        this.lastWebsiteSyncAt = new Date().toISOString();
      }
      const summary = await this.getWebsiteBookingsSummary();
      if (!silent && pullRes.ok) {
        this.log('Website Booking', `Checked website bookings (${pullRes.count} total, ${pullRes.newBookings} new)`);
      }
      return {
        ...pullRes,
        totalCount: summary.totalCount,
        todayCount: summary.todayCount,
        summary
      };
    } catch (err) {
      if (!silent) this.log('Website Booking', `Sync error: ${err.message}`);
      throw err;
    }
  }

  startWebsiteSyncTimer() {
    this.stopWebsiteSyncTimer();
    this.websiteSyncTimer = setInterval(() => {
      this.syncWebsiteBookingsNow({ silent: true }).catch(() => {});
    }, 60000);
    if (this.websiteSyncTimer.unref) this.websiteSyncTimer.unref();
  }

  stopWebsiteSyncTimer() {
    if (this.websiteSyncTimer) {
      clearInterval(this.websiteSyncTimer);
      this.websiteSyncTimer = null;
    }
  }

  // ============================================================
  // Incremental Supabase Sync & Conflict Resolution
  // ============================================================

  async getSyncStatus() {
    return this.syncService.getStatus();
  }

  async configureSync(endpoint, token, scheduleEnabled = false, scheduleTime = '18:00') {
    return this.syncService.configure({ endpoint, token, scheduleEnabled, scheduleTime });
  }

  async syncAppointments(options = {}) {
    return this.syncService.syncIncremental(options);
  }

  async restoreOrMergeCloud(options = {}) {
    return this.syncService.restoreOrMerge(options);
  }

  async pullFromSupabase(options = {}) {
    return this.syncService.pullFromSupabase(options);
  }

  async listSyncConflicts() {
    return this.syncService.listConflicts();
  }

  async resolveSyncConflict(conflictId, resolution) {
    return this.syncService.resolveConflict({ conflictId, resolution });
  }

  async getPendingAppointments() {
    if (this.mockMode) {
      return (this.mockData.appointments || []).filter(
        a => !a.deleted_at && (!a.last_synced_at || (a.updated_at && Date.parse(a.updated_at) > Date.parse(a.last_synced_at)))
      );
    }
    if (!this.pgPool) return [];
    try {
      const result = await this.pgPool.query(
        "SELECT * FROM public.appointments WHERE deleted_at IS NULL AND (last_synced_at IS NULL OR updated_at > last_synced_at) ORDER BY appointment_date ASC"
      );
      return result.rows;
    } catch {
      return [];
    }
  }

  // ============================================================
  // Safe Database Offload & Reset Controls (Local-Only)
  // ============================================================

  async exportRecoveryJsonArchive(prefix = 'obgyne-recovery') {
    const backupDir = path.join(this.dataDirectory, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(backupDir, `${prefix}-${stamp}.json`);
    const snapshot = {
      exportedAt: new Date().toISOString(),
      mode: this.mockMode ? 'mock' : 'postgresql',
      tables: {}
    };

    if (this.mockMode) {
      snapshot.tables = JSON.parse(JSON.stringify(this.mockData));
    } else if (this.pgPool) {
      for (const table of ['patients', 'appointments', 'visits', 'clinical_documents', 'clinic_users', 'sync_conflicts']) {
        try {
          const res = await this.pgPool.query(`SELECT * FROM public."${table}"`);
          snapshot.tables[table] = res.rows;
        } catch {
          snapshot.tables[table] = [];
        }
      }
    }

    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2));
    this.log('Backup', `Recovery archive exported: ${path.basename(file)}`);
    return file;
  }

  /**
   * Option A: Reset Local Test Data
   * - Exports a timestamped local recovery backup first
   * - Truncates patients, visits, clinical_documents, appointments, sync_conflicts
   * - Preserves staff user accounts, roles, Supabase credentials, and server settings
   */
  async resetLocalTestData() {
    let backupFile = null;
    try {
      backupFile = !this.mockMode && this.pgPool ? await this.createBackup() : await this.exportRecoveryJsonArchive('obgyne-test-reset-backup');
    } catch {
      backupFile = await this.exportRecoveryJsonArchive('obgyne-test-reset-backup');
    }

    if (this.mockMode) {
      this.mockData.patients = [];
      this.mockData.appointments = [];
      this.mockData.visits = [];
      this.mockData.clinical_documents = [];
      this.mockData.sync_conflicts = [];
    } else if (this.pgPool) {
      for (const table of ['clinical_documents', 'visits', 'appointments', 'patients', 'sync_conflicts', 'sync_queue']) {
        try {
          await this.pgPool.query(`TRUNCATE TABLE public."${table}" CASCADE`);
        } catch {}
      }
    }

    this.log('Reset', `Local test data reset (staff & settings preserved). Backup: ${path.basename(backupFile)}`);
    this.broadcastDbChange({ table: 'all', action: 'reset_test_data', timestamp: new Date().toISOString() });
    return { ok: true, backupFile, preservedStaffAndSettings: true };
  }

  /**
   * Option B: Factory Reset This Server
   * - Requires typing "RESET"
   * - Exports a timestamped local recovery backup first
   * - Wipes all local database records, staff accounts, Supabase credentials, and local server config
   */
  async factoryResetServer(confirmationText = '') {
    if (String(confirmationText).trim() !== 'RESET') {
      throw new Error('Factory reset requires typing RESET to confirm.');
    }

    let backupFile = null;
    try {
      backupFile = !this.mockMode && this.pgPool ? await this.createBackup() : await this.exportRecoveryJsonArchive('obgyne-factory-reset-backup');
    } catch {
      backupFile = await this.exportRecoveryJsonArchive('obgyne-factory-reset-backup');
    }

    if (this.mockMode) {
      this.mockData.patients = [];
      this.mockData.appointments = [];
      this.mockData.visits = [];
      this.mockData.clinical_documents = [];
      this.mockData.clinic_users = [];
      this.mockData.sync_conflicts = [];
    } else if (this.pgPool) {
      for (const table of ['clinical_documents', 'visits', 'appointments', 'patients', 'clinic_users', 'users', 'sync_conflicts', 'sync_queue']) {
        try {
          await this.pgPool.query(`TRUNCATE TABLE public."${table}" CASCADE`);
        } catch {}
      }
    }

    // Remove local credential/config files
    for (const cfg of ['sync-config.json', 'gdrive-config.json', 'pg-config.json', 'server-config.json']) {
      const cfgPath = path.join(this.dataDirectory, cfg);
      if (fs.existsSync(cfgPath)) {
        fs.unlinkSync(cfgPath);
      }
    }
    this.syncService.stopScheduler();

    this.log('Factory Reset', `Server factory reset completed. Recovery backup: ${path.basename(backupFile)}`);
    this.broadcastDbChange({ table: 'all', action: 'factory_reset', timestamp: new Date().toISOString() });
    return { ok: true, backupFile, cleanSlate: true };
  }

  // ============================================================
  // Clinic Portal User Configuration (Admin / Doctor / Staff)
  // ============================================================

  hashUserPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(password), salt, 32).toString('hex');
    return `scrypt:${salt}:${derived}`;
  }

  verifyUserPassword(password, storedHash) {
    if (!storedHash) return false;
    const raw = String(password || '');
    if (storedHash.startsWith('scrypt:')) {
      const [, salt, hex] = storedHash.split(':');
      if (!salt || !hex) return false;
      const derived = crypto.scryptSync(raw, salt, 32);
      const target = Buffer.from(hex, 'hex');
      return derived.length === target.length && crypto.timingSafeEqual(derived, target);
    }
    if (storedHash.startsWith('sha256:')) {
      const digest = crypto.createHash('sha256').update(raw).digest('hex');
      return digest === storedHash.slice(7);
    }
    return raw === storedHash;
  }

  defaultPermissionsForRole(role) {
    const r = String(role || 'staff').toLowerCase();
    if (r === 'admin' || r === 'doctor') return ['all'];
    return ['patients', 'charts', 'appointments', 'print'];
  }

  async listPortalUsers() {
    if (this.mockMode) {
      return (this.mockData.clinic_users || []).map(u => ({
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        role: u.role,
        status: u.status,
        hasPassword: Boolean(u.legacy_password_hash)
      }));
    }
    if (!this.pgPool) return [];
    try {
      const res = await this.pgPool.query(
        `SELECT id, username, full_name, role, status, (legacy_password_hash IS NOT NULL AND legacy_password_hash <> '') AS has_password
         FROM public.clinic_users
         ORDER BY role ASC, username ASC`
      );
      return res.rows.map(r => ({
        id: r.id,
        username: r.username,
        full_name: r.full_name,
        role: r.role,
        status: r.status,
        hasPassword: Boolean(r.has_password)
      }));
    } catch {
      return [];
    }
  }

  async savePortalUser({ id, username, fullName, role = 'staff', password = '', status = 'Active' } = {}) {
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!cleanUsername) throw new Error('Username is required');
    const cleanRole = String(role || 'staff').trim().toLowerCase();
    const cleanName = String(fullName || cleanUsername).trim();
    const permissions = this.defaultPermissionsForRole(cleanRole);
    const userId = id || cleanUsername;
    const passwordHash = password ? this.hashUserPassword(password) : null;

    if (this.mockMode) {
      const list = this.mockData.clinic_users || (this.mockData.clinic_users = []);
      const existing = list.find(u => u.id === userId || u.username === cleanUsername);
      if (existing) {
        existing.username = cleanUsername;
        existing.full_name = cleanName;
        existing.role = cleanRole;
        existing.status = status;
        existing.permissions = permissions;
        if (passwordHash) existing.legacy_password_hash = passwordHash;
      } else {
        list.push({
          id: userId,
          username: cleanUsername,
          full_name: cleanName,
          role: cleanRole,
          status,
          permissions,
          legacy_password_hash: passwordHash
        });
      }
      this.log('Users', `Saved portal user "${cleanUsername}" (${cleanRole})`);
      return { ok: true, username: cleanUsername, role: cleanRole };
    }

    if (!this.pgPool) throw new Error('Database not connected');
    await this.ensureCoreClinicSchema();

    if (passwordHash) {
      await this.pgPool.query(
        `INSERT INTO public.clinic_users (id, username, full_name, role, status, permissions, legacy_password_hash, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
         ON CONFLICT (username) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           role = EXCLUDED.role,
           status = EXCLUDED.status,
           permissions = EXCLUDED.permissions,
           legacy_password_hash = EXCLUDED.legacy_password_hash,
           updated_at = NOW()`,
        [userId, cleanUsername, cleanName, cleanRole, status, JSON.stringify(permissions), passwordHash]
      );
    } else {
      await this.pgPool.query(
        `INSERT INTO public.clinic_users (id, username, full_name, role, status, permissions, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
         ON CONFLICT (username) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           role = EXCLUDED.role,
           status = EXCLUDED.status,
           permissions = EXCLUDED.permissions,
           updated_at = NOW()`,
        [userId, cleanUsername, cleanName, cleanRole, status, JSON.stringify(permissions)]
      );
    }

    this.log('Users', `Saved portal user "${cleanUsername}" (${cleanRole})`);
    this.broadcastDbChange({ table: 'clinic_users', action: 'upsert', recordId: userId, timestamp: new Date().toISOString() });
    return { ok: true, username: cleanUsername, role: cleanRole };
  }

  async deletePortalUser(id) {
    if (!id) throw new Error('User ID is required');
    if (this.mockMode) {
      this.mockData.clinic_users = (this.mockData.clinic_users || []).filter(u => u.id !== id);
      return { ok: true };
    }
    if (!this.pgPool) throw new Error('Database not connected');
    await this.pgPool.query(`DELETE FROM public.clinic_users WHERE id = $1`, [id]);
    this.log('Users', `Deleted portal user ${id}`);
    return { ok: true };
  }

  async authenticatePortalUser(username, password) {
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!cleanUsername) return null;

    if (this.mockMode) {
      const u = (this.mockData.clinic_users || []).find(x => x.username.toLowerCase() === cleanUsername && x.status === 'Active');
      if (!u || !this.verifyUserPassword(password, u.legacy_password_hash)) return null;
      return { id: u.id, username: u.username, full_name: u.full_name, role: u.role, permissions: u.permissions };
    }

    if (!this.pgPool) return null;
    const res = await this.pgPool.query(
      `SELECT id, username, full_name, role, status, permissions, legacy_password_hash
       FROM public.clinic_users
       WHERE lower(username) = $1 AND status = 'Active'
       LIMIT 1`,
      [cleanUsername]
    );
    const u = res.rows[0];
    if (!u || !this.verifyUserPassword(password, u.legacy_password_hash)) return null;
    await this.pgPool.query(`UPDATE public.clinic_users SET last_login = NOW() WHERE id = $1`, [u.id]).catch(() => {});
    return { id: u.id, username: u.username, full_name: u.full_name, role: u.role, permissions: u.permissions };
  }

  // ============================================================
  // Windows 11 Firewall Configuration
  // ============================================================

  async getFirewallStatus() {
    if (process.platform !== 'win32') {
      return {
        configured: false,
        platform: process.platform,
        message: 'Windows Firewall rules apply on Windows 11 hosts (TCP ' + this.portalPort + ', UDP 5353).'
      };
    }
    return new Promise(resolve => {
      execFile('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=OB-Gyne Clinic Portal'], (err, stdout) => {
        const configured = !err && stdout && stdout.includes('OB-Gyne Clinic Portal');
        resolve({
          configured,
          platform: 'win32',
          message: configured
            ? `Inbound rules active for TCP ${this.portalPort} and mDNS UDP 5353`
            : 'Firewall rules not yet configured'
        });
      });
    });
  }

  async configureWindowsFirewall() {
    if (process.platform !== 'win32') {
      return {
        ok: false,
        message: 'Firewall rules can only be applied on Windows 11.'
      };
    }

    const psScript = path.join(__dirname, '..', 'scripts', 'setup-windows-firewall.ps1');
    return new Promise((resolve, reject) => {
      execFile('powershell.exe', [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-File', psScript,
        '-PortalPort', String(this.portalPort)
      ], (err, stdout, stderr) => {
        if (err) {
          this.log('Firewall', `Firewall setup failed: ${stderr || err.message}`);
          return reject(new Error(stderr || err.message));
        }
        this.log('Firewall', `Configured Windows Firewall for TCP ${this.portalPort} and mDNS UDP 5353`);
        resolve({ ok: true, output: stdout });
      });
    });
  }
}

module.exports = { ServerManager };
