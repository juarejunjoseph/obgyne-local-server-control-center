const crypto = require('crypto');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text frame
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

class WsBroadcaster {
  constructor({ onLog } = {}) {
    this.clients = new Set();
    this.onLog = onLog || (() => {});
  }

  attach(httpServer) {
    httpServer.on('upgrade', (req, socket) => {
      const upgradeHeader = (req.headers.upgrade || '').toLowerCase();
      if (upgradeHeader !== 'websocket') {
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.destroy();
        return;
      }

      const accept = crypto
        .createHash('sha1')
        .update(key + WS_GUID)
        .digest('base64');

      const headers = [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n'
      ].join('\r\n');

      socket.write(headers);
      this.clients.add(socket);

      socket.on('close', () => this.clients.delete(socket));
      socket.on('error', () => this.clients.delete(socket));
      socket.on('data', buf => {
        // Respond to ping frames (0x89) with pong (0x8A)
        if (buf.length >= 2 && (buf[0] & 0x0f) === 0x09) {
          const pong = Buffer.from([0x8a, 0x00]);
          try { socket.write(pong); } catch {}
        } else if (buf.length >= 2 && (buf[0] & 0x0f) === 0x08) {
          this.clients.delete(socket);
          try { socket.end(); } catch {}
        }
      });

      this.sendTo(socket, { type: 'ws:connected', timestamp: new Date().toISOString() });
    });
  }

  sendTo(socket, payload) {
    if (!socket || socket.destroyed) return false;
    try {
      socket.write(encodeWsFrame(JSON.stringify(payload)));
      return true;
    } catch {
      this.clients.delete(socket);
      return false;
    }
  }

  broadcast(payload) {
    const frame = encodeWsFrame(JSON.stringify(payload));
    let delivered = 0;
    for (const socket of [...this.clients]) {
      if (socket.destroyed) {
        this.clients.delete(socket);
        continue;
      }
      try {
        socket.write(frame);
        delivered += 1;
      } catch {
        this.clients.delete(socket);
      }
    }
    return delivered;
  }

  closeAll() {
    for (const socket of [...this.clients]) {
      try { socket.destroy(); } catch {}
    }
    this.clients.clear();
  }

  clientCount() {
    return this.clients.size;
  }
}

module.exports = { WsBroadcaster, encodeWsFrame };
