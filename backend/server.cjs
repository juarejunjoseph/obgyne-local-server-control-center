const http = require('node:http');
const https = require('node:https');
const { isIPv4 } = require('node:net');
const path = require('node:path');
const { readFile, realpath } = require('node:fs/promises');
const { createAuth } = require('./auth.cjs');
const { failure, initializeDatabase, saveRecords, snapshot } = require('./database.cjs');

const apiRoot = '/api/clinic';
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2'
};
const contentPolicy = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "connect-src 'self'", "object-src 'none'",
  "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"
].join('; ');

function json(response, code, body, headers = {}) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify(body));
}

async function readJson(request, maxBytes) {
  if (request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw failure(415, 'Use a JSON request body.');
  }
  if (Number(request.headers['content-length']) > maxBytes) throw failure(413, 'This request is too large.');
  let length = 0;
  const chunks = [];
  // Stopping the iterator on a large chunk preserves the socket long enough to return 413.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxBytes) {
      request.resume();
      throw failure(413, 'This request is too large.');
    }
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw failure(400, 'This request contains invalid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw failure(400, 'Use a JSON object.');
  return data;
}

function checkOrigin(request, scheme) {
  const origin = request.headers.origin;
  if (request.headers['sec-fetch-site'] === 'cross-site' || (origin && origin !== `${scheme}://${request.headers.host}`)) {
    throw failure(403, 'Open the clinic app directly from the server address.');
  }
}

function isPrivateAddress(address = '') {
  const ip = address.toLowerCase().replace(/^::ffff:/, '');
  if (ip === '::1') return true;
  if (!isIPv4(ip)) return false;
  const [first, second] = ip.split('.').map(Number);
  return first === 127 || first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

function verifyPrivateLan(request, scheme) {
  if (isPrivateAddress(request.socket.remoteAddress)) {
    const host = request.headers.host;
    if (host && /^(?:localhost|[\d.]+|\[[\da-f:.]+\])(?::\d{1,5})?$/i.test(host)) {
      try {
        const { hostname } = new URL(`${scheme}://${host}`);
        if (hostname === 'localhost' || isPrivateAddress(hostname.replace(/^\[|\]$/g, ''))) return;
      } catch {
        // Malformed authorities are rejected before processing any route.
      }
    }
  }
  throw failure(403, 'Use the server’s private Wi-Fi address to open the clinic app.');
}

async function serveStatic(root, pathname, request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw failure(405, 'That method is unavailable.');
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    throw failure(400, 'The requested address is invalid.');
  }
  if (relative === '/' || relative === '/clinic' || relative === '/clinic/') relative = '/index.html';
  else if (relative.startsWith('/clinic/')) relative = relative.slice('/clinic'.length);
  const contentType = mime[path.extname(relative).toLowerCase()];
  if (!contentType || /[\\\0]/.test(relative) || relative.split('/').slice(1).some((part) => !part || part.startsWith('.'))) {
    throw failure(404, 'That page is unavailable.');
  }
  let content;
  try {
    const file = await realpath(path.join(root, relative));
    if (!file.startsWith(root + path.sep)) throw failure(404, 'That page is unavailable.');
    content = await readFile(file);
  } catch (error) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw failure(404, 'That page is unavailable.');
    throw error;
  }
  response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length });
  response.end(request.method === 'HEAD' ? undefined : content);
}

async function createClinicServer({ pool, clinicRoot, host = '127.0.0.1', port = 8768, secureCookies = false, privateLan = false, tls }) {
  if (secureCookies && !tls) throw new Error('Secure cookies require HTTPS certificate settings.');
  const root = await realpath(clinicRoot);
  await initializeDatabase(pool);
  const scheme = tls ? 'https' : 'http';
  const streams = new Map();
  let stopping = false;
  const auth = createAuth(pool, {
    secureCookies: Boolean(tls),
    onSessionEnd(session) {
      for (const [response, owner] of streams) {
        if (owner === session) response.end();
      }
    }
  });

  async function getRevision() {
    const { rows } = await pool.query('SELECT revision FROM clinic_state WHERE singleton');
    return Number(rows[0].revision);
  }

  function sendEvent(response, event, payload) {
    if (!response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)) response.destroy();
  }

  async function notifyChange(revision, reason = 'import') {
    if (!streams.size) return;
    revision ??= await getRevision();
    for (const response of streams.keys()) sendEvent(response, 'change', { revision, reason });
  }

  async function route(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', contentPolicy);
    response.setHeader('X-Frame-Options', 'DENY');
    if (stopping) throw failure(503, 'The clinic server is stopping.');
    if (privateLan) verifyPrivateLan(request, scheme);
    if (!request.url?.startsWith('/') || request.url.startsWith('//')) throw failure(400, 'The requested address is invalid.');
    const { pathname } = new URL(request.url, `${scheme}://clinic.local`);
    if (!pathname.startsWith(apiRoot + '/')) return serveStatic(root, pathname, request, response);
    const endpoint = pathname.slice(apiRoot.length);
    checkOrigin(request, scheme);
    if (endpoint === '/login' && request.method === 'POST') {
      const data = await readJson(request, 4096);
      const address = (request.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
      const { user, cookie } = await auth.login(request, address, data);
      return json(response, 200, { ok: true, user }, { 'Set-Cookie': cookie });
    }
    const expectedUser = request.headers['x-clinic-user'];
    const session = auth.sessionFor(request, { touch: false });
    if (expectedUser && session?.user.id !== expectedUser) throw failure(401, 'Sign in to continue.');
    if (endpoint === '/session' && request.method === 'DELETE') {
      return json(response, 200, { ok: true }, { 'Set-Cookie': auth.logout(request) });
    }
    if (!session) throw failure(401, 'Sign in to continue.');
    auth.sessionFor(request);
    if (endpoint === '/session' && request.method === 'GET') {
      return json(response, 200, { ok: true, user: session.user });
    }
    if (endpoint === '/snapshot' && request.method === 'GET') {
      return json(response, 200, await snapshot(pool));
    }
    if (endpoint === '/record' && request.method === 'POST') {
      const incoming = await readJson(request, 8 * 1024 * 1024);
      if (auth.sessionFor(request, { touch: false }) !== session) throw failure(401, 'Sign in to continue.');
      const { revision, records, changed } = await saveRecords(pool, session.user, incoming.records ?? [incoming]);
      if (changed) await notifyChange(revision, 'save');
      return json(response, 200, { ok: true, revision, records });
    }
    if (endpoint === '/events' && request.method === 'GET') {
      if (streams.size >= 50) throw failure(503, 'Too many clinic tabs are open.');
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
      streams.set(response, session);
      response.on('close', () => streams.delete(response));
      const revision = await getRevision();
      if (!response.writableEnded && !response.destroyed) sendEvent(response, 'ready', { revision, reason: 'connection' });
      return;
    }
    throw failure(404, 'This clinic operation is unavailable.');
  }

  function handler(request, response) {
    route(request, response).catch((error) => {
      if (response.destroyed || response.writableEnded) return;
      if (response.headersSent) return response.destroy();
      const statusCode = error.statusCode || 500;
      json(response, statusCode, { ok: false, error: statusCode < 500 ? error.message : 'The local clinic server could not complete that request.' });
    });
  }

  const server = tls ? https.createServer(tls, handler) : http.createServer(handler);
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const heartbeat = setInterval(() => {
    auth.prune();
    for (const response of streams.keys()) {
      if (!response.writableEnded && !response.write(': keepalive\n\n')) response.destroy();
    }
  }, 15_000);
  heartbeat.unref();

  let closePromise;
  function close() {
    if (closePromise) return closePromise;
    stopping = true;
    clearInterval(heartbeat);
    auth.close();
    closePromise = new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    return closePromise;
  }

  return {
    address: () => server.address(),
    async status() {
      const { rows } = await pool.query(`
        SELECT revision, (SELECT count(*) FROM clinic_accounts) AS account_count
        FROM clinic_state WHERE singleton
      `);
      const address = server.address();
      return {
        running: server.listening && !stopping,
        host: address?.address || host,
        port: address?.port ?? port,
        revision: Number(rows[0].revision),
        connectedComputers: auth.connectedComputers(),
        accountCount: Number(rows[0].account_count)
      };
    },
    close,
    notifyChange,
    createAccount: auth.createAccount,
    updateAccountPassword: auth.updateAccountPassword,
    listAccounts: auth.listAccounts
  };
}

module.exports = { createClinicServer, initializeDatabase };
