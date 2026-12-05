const dgram = require('dgram');

const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;

function encodeDnsName(name) {
  const clean = String(name || '').replace(/\.+$/, '');
  if (!clean) return Buffer.from([0]);
  const parts = clean.split('.');
  const buffers = [];
  for (const part of parts) {
    const label = Buffer.from(part, 'utf8');
    buffers.push(Buffer.from([label.length]), label);
  }
  buffers.push(Buffer.from([0]));
  return Buffer.concat(buffers);
}

function decodeDnsName(buf, offset) {
  const labels = [];
  let pos = offset;
  let jumped = false;
  let nextOffset = offset;
  let guard = 0;

  while (pos < buf.length && guard < 64) {
    guard += 1;
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) nextOffset = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      if (!jumped) nextOffset = pos + 2;
      pos = ((len & 0x3f) << 8) | buf[pos + 1];
      jumped = true;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) break;
    labels.push(buf.slice(pos, pos + len).toString('utf8'));
    pos += len;
    if (!jumped) nextOffset = pos;
  }

  return { name: labels.join('.').toLowerCase(), nextOffset };
}

function parseDnsQueries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return [];
  const flags = buf.readUInt16BE(2);
  // Only handle queries (QR bit = 0)
  if ((flags & 0x8000) !== 0) return [];
  const qdCount = buf.readUInt16BE(4);
  const queries = [];
  let offset = 12;

  for (let i = 0; i < qdCount && offset < buf.length; i += 1) {
    const { name, nextOffset } = decodeDnsName(buf, offset);
    if (nextOffset + 4 > buf.length) break;
    const qtype = buf.readUInt16BE(nextOffset);
    const qclass = buf.readUInt16BE(nextOffset + 2) & 0x7fff;
    queries.push({ name, qtype, qclass });
    offset = nextOffset + 4;
  }

  return queries;
}

function ipToBuffer(ip) {
  const parts = String(ip || '').split('.').map(n => Number(n));
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return Buffer.from(parts);
}

function buildAResponse(hostname, ip, ttl = 120) {
  const ipBuf = ipToBuffer(ip);
  if (!ipBuf) return null;

  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);      // ID = 0 for mDNS
  header.writeUInt16BE(0x8400, 2); // Standard response, authoritative
  header.writeUInt16BE(0, 4);      // QDCOUNT
  header.writeUInt16BE(1, 6);      // ANCOUNT
  header.writeUInt16BE(0, 8);      // NSCOUNT
  header.writeUInt16BE(0, 10);     // ARCOUNT

  const nameBuf = encodeDnsName(hostname);
  const meta = Buffer.alloc(10);
  meta.writeUInt16BE(1, 0);      // TYPE A
  meta.writeUInt16BE(0x8001, 2); // CLASS IN + cache flush
  meta.writeUInt32BE(ttl, 4);    // TTL
  meta.writeUInt16BE(4, 8);      // RDLENGTH

  return Buffer.concat([header, nameBuf, meta, ipBuf]);
}

function buildSrvResponse({ serviceType = '_http._tcp.local', instanceName = 'OB-Gyne Clinic._http._tcp.local', hostname = 'obgyne-clinic.local', port = 8780, ip, ttl = 120 }) {
  const ipBuf = ipToBuffer(ip);
  if (!ipBuf) return null;

  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(0, 4);
  header.writeUInt16BE(3, 6); // PTR + SRV + A
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(0, 10);

  // PTR record
  const ptrName = encodeDnsName(serviceType);
  const ptrRdata = encodeDnsName(instanceName);
  const ptrMeta = Buffer.alloc(10);
  ptrMeta.writeUInt16BE(12, 0); // PTR
  ptrMeta.writeUInt16BE(1, 2);  // IN
  ptrMeta.writeUInt32BE(ttl, 4);
  ptrMeta.writeUInt16BE(ptrRdata.length, 8);

  // SRV record
  const srvName = encodeDnsName(instanceName);
  const srvTarget = encodeDnsName(hostname);
  const srvHeader = Buffer.alloc(6);
  srvHeader.writeUInt16BE(0, 0); // priority
  srvHeader.writeUInt16BE(0, 2); // weight
  srvHeader.writeUInt16BE(port, 4);
  const srvRdata = Buffer.concat([srvHeader, srvTarget]);
  const srvMeta = Buffer.alloc(10);
  srvMeta.writeUInt16BE(33, 0); // SRV
  srvMeta.writeUInt16BE(0x8001, 2);
  srvMeta.writeUInt32BE(ttl, 4);
  srvMeta.writeUInt16BE(srvRdata.length, 8);

  // A record
  const aName = encodeDnsName(hostname);
  const aMeta = Buffer.alloc(10);
  aMeta.writeUInt16BE(1, 0);
  aMeta.writeUInt16BE(0x8001, 2);
  aMeta.writeUInt32BE(ttl, 4);
  aMeta.writeUInt16BE(4, 8);

  return Buffer.concat([
    header,
    ptrName, ptrMeta, ptrRdata,
    srvName, srvMeta, srvRdata,
    aName, aMeta, ipBuf
  ]);
}

class MdnsResponder {
  constructor({ hostname = 'obgyne-clinic.local', port = 8780, getIpFn, onLog } = {}) {
    this.hostname = hostname.toLowerCase();
    this.port = port;
    this.getIpFn = getIpFn || (() => '127.0.0.1');
    this.onLog = onLog || (() => {});
    this.socket = null;
    this.active = false;
    this.lastError = null;
  }

  start() {
    if (this.socket) return Promise.resolve({ active: this.active, hostname: this.hostname });

    return new Promise(resolve => {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

      socket.on('error', err => {
        this.lastError = err.message;
        this.active = false;
        this.onLog('mDNS', `mDNS warning: ${err.message}`);
        resolve({ active: false, hostname: this.hostname, error: err.message });
      });

      socket.on('message', msg => {
        this.handlePacket(msg);
      });

      socket.bind(MDNS_PORT, () => {
        try {
          socket.addMembership(MDNS_ADDR);
          socket.setMulticastTTL(255);
          socket.setMulticastLoopback(true);
          this.socket = socket;
          this.active = true;
          this.lastError = null;
          this.onLog('mDNS', `Advertising http://${this.hostname}:${this.port}/clinic via mDNS`);
          this.announce();
          resolve({ active: true, hostname: this.hostname });
        } catch (err) {
          this.lastError = err.message;
          this.active = false;
          this.onLog('mDNS', `Multicast join warning: ${err.message}`);
          resolve({ active: false, hostname: this.hostname, error: err.message });
        }
      });
    });
  }

  handlePacket(msg) {
    const queries = parseDnsQueries(msg);
    if (!queries.length) return;
    const ip = this.getIpFn();
    if (!ip) return;

    for (const q of queries) {
      if (q.name === this.hostname && (q.qtype === 1 || q.qtype === 255)) {
        const resp = buildAResponse(this.hostname, ip);
        if (resp && this.socket) {
          this.socket.send(resp, 0, resp.length, MDNS_PORT, MDNS_ADDR, () => {});
        }
      } else if ((q.name === '_http._tcp.local' || q.name === '_services._dns-sd._udp.local') && (q.qtype === 12 || q.qtype === 255)) {
        const resp = buildSrvResponse({ hostname: this.hostname, port: this.port, ip });
        if (resp && this.socket) {
          this.socket.send(resp, 0, resp.length, MDNS_PORT, MDNS_ADDR, () => {});
        }
      }
    }
  }

  announce() {
    if (!this.socket || !this.active) return;
    const ip = this.getIpFn();
    if (!ip) return;
    const packet = buildSrvResponse({ hostname: this.hostname, port: this.port, ip });
    if (packet) {
      this.socket.send(packet, 0, packet.length, MDNS_PORT, MDNS_ADDR, () => {});
    }
  }

  stop() {
    if (!this.socket) {
      this.active = false;
      return Promise.resolve(false);
    }
    return new Promise(resolve => {
      try {
        this.socket.close(() => {
          this.socket = null;
          this.active = false;
          resolve(true);
        });
      } catch {
        this.socket = null;
        this.active = false;
        resolve(false);
      }
    });
  }

  status() {
    return {
      active: this.active,
      hostname: this.hostname,
      url: `http://${this.hostname}:${this.port}/clinic`,
      lastError: this.lastError
    };
  }
}

module.exports = {
  MdnsResponder,
  encodeDnsName,
  decodeDnsName,
  parseDnsQueries,
  buildAResponse,
  buildSrvResponse
};
