const { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { failure } = require('./database.cjs');

const deriveKey = promisify(scrypt);
const sessionCookie = 'obg_local_session';
const inactiveMs = 45 * 60_000;
const maximumSessionMs = 12 * 60 * 60_000;
const loginWindowMs = 60_000;
const permissions = [
  'view_patients', 'add_patients', 'edit_patients', 'generate_forms', 'delete_chart_records',
  'use_rx', 'view_inventory', 'record_deliveries', 'dispense_medicine', 'perform_physical_count', 'view_reports'
];
const pretendHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

function normalizedUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function checkedUsername(value) {
  const username = normalizedUsername(value);
  if (!/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username)) {
    throw failure(400, 'Use 3 to 64 letters, numbers, underscores, dots or hyphens for the username.');
  }
  return username;
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 256) {
    throw failure(400, 'Choose a password with 10 to 256 characters.');
  }
  const salt = randomBytes(16);
  const hash = await deriveKey(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function passwordMatches(password, savedHash) {
  const [salt, wanted] = savedHash.split(':').map((part) => Buffer.from(part, 'hex'));
  const candidate = await deriveKey(password, salt, 64);
  return wanted.length === candidate.length && timingSafeEqual(wanted, candidate);
}

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    fullName: row.name,
    role: row.role,
    status: 'Active',
    permissions: row.role === 'administrator' ? ['*'] : [...permissions]
  };
}

function tokenIn(request) {
  const cookie = request.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookie}=`));
  return cookie?.slice(sessionCookie.length + 1);
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function createAuth(pool, { secureCookies, onSessionEnd }) {
  const sessions = new Map();
  const loginAttempts = new Map();
  const passwordChanges = new Map();
  const cookieAttributes = `Path=/; HttpOnly; SameSite=Strict${secureCookies ? '; Secure' : ''}`;
  let activePasswordChecks = 0;

  function revoke(session) {
    sessions.delete(session.key);
    onSessionEnd(session);
  }

  function prune() {
    const now = Date.now();
    for (const session of sessions.values()) {
      if (session.lastSeen + inactiveMs <= now || session.createdAt + maximumSessionMs <= now) revoke(session);
    }
    for (const [address, attempt] of loginAttempts) {
      if (attempt.expiresAt <= now) loginAttempts.delete(address);
    }
  }

  function sessionFor(request, { touch = true } = {}) {
    prune();
    const token = tokenIn(request);
    const session = token?.length === 43 ? sessions.get(tokenHash(token)) : null;
    if (!session) return null;
    if (touch) session.lastSeen = Date.now();
    return session;
  }

  async function login(request, address, { username, password }) {
    prune();
    const attempt = loginAttempts.get(address) || { count: 0, expiresAt: Date.now() + loginWindowMs };
    if (attempt.count >= 8 || activePasswordChecks >= 4) {
      throw failure(429, 'Too many sign-in attempts. Wait a minute before trying again.');
    }
    attempt.count += 1;
    loginAttempts.set(address, attempt);
    if (typeof password !== 'string' || !password || password.length > 256 || typeof username !== 'string' || username.length > 64) {
      throw failure(401, 'The username or password is incorrect.');
    }
    activePasswordChecks += 1;
    let row;
    try {
      const result = await pool.query('SELECT id, username, name, role, password_hash FROM clinic_accounts WHERE username = $1', [normalizedUsername(username)]);
      row = result.rows[0];
      const passwordChange = passwordChanges.get(row?.id);
      if (!await passwordMatches(password, row?.password_hash || pretendHash) || !row ||
          (passwordChange && passwordChange !== row.password_hash) || passwordChanges.get(row.id) !== passwordChange) {
        throw failure(401, 'The username or password is incorrect.');
      }
    } finally {
      activePasswordChecks -= 1;
    }
    if (sessions.size >= 250) throw failure(503, 'The clinic server has too many active sessions.');
    const previousSession = sessionFor(request, { touch: false });
    if (previousSession) revoke(previousSession);
    loginAttempts.delete(address);
    const token = randomBytes(32).toString('base64url');
    const key = tokenHash(token);
    const user = publicUser(row);
    const now = Date.now();
    sessions.set(key, { key, user, address, lastSeen: now, createdAt: now });
    return { user, cookie: `${sessionCookie}=${token}; ${cookieAttributes}` };
  }

  function logout(request) {
    const session = sessionFor(request, { touch: false });
    if (session) revoke(session);
    return `${sessionCookie}=; Max-Age=0; ${cookieAttributes}`;
  }

  async function createAccount({ username, password, name, fullName, role }) {
    username = checkedUsername(username);
    name = typeof (name || fullName) === 'string' ? (name || fullName).trim() : '';
    if (!name || name.length > 100) throw failure(400, 'Enter an account name up to 100 characters.');
    if (role !== 'administrator' && role !== 'staff') throw failure(400, 'Choose the Doctor or Staff role.');
    const passwordHash = await hashPassword(password);
    const { rows } = await pool.query(`
      INSERT INTO clinic_accounts (id, username, name, role, password_hash)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (username) DO NOTHING RETURNING id, username, name, role
    `, [randomUUID(), username, name, role, passwordHash]);
    if (!rows.length) throw failure(409, 'That username is already assigned.');
    return publicUser(rows[0]);
  }

  async function updateAccountPassword({ username, password }) {
    username = checkedUsername(username);
    const passwordHash = await hashPassword(password);
    const { rows } = await pool.query(`
      UPDATE clinic_accounts SET password_hash = $2, password_changed_at = now()
      WHERE username = $1 RETURNING id, username, name, role
    `, [username, passwordHash]);
    if (!rows.length) throw failure(404, 'That clinic account does not exist.');
    passwordChanges.set(rows[0].id, passwordHash);
    for (const session of sessions.values()) {
      if (session.user.id === rows[0].id) revoke(session);
    }
    return publicUser(rows[0]);
  }

  async function listAccounts() {
    const { rows } = await pool.query('SELECT id, username, name, role FROM clinic_accounts ORDER BY username');
    return rows.map(publicUser);
  }

  function connectedComputers() {
    prune();
    const computers = new Map();
    for (const { address, user, lastSeen } of sessions.values()) {
      const key = `${address}/${user.id}`;
      const previous = computers.get(key);
      if (previous && Date.parse(previous.lastSeen) >= lastSeen) continue;
      computers.set(key, { address, username: user.username, name: user.name, role: user.role, lastSeen: new Date(lastSeen).toISOString() });
    }
    return Array.from(computers.values()).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  }

  function close() {
    for (const session of sessions.values()) revoke(session);
    loginAttempts.clear();
    passwordChanges.clear();
  }

  return { login, logout, sessionFor, prune, createAccount, updateAccountPassword, listAccounts, connectedComputers, close };
}

module.exports = { createAuth };
