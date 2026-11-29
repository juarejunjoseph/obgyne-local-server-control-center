const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'runtime', 'postgres');
for (const tool of ['initdb', 'pg_ctl', 'postgres', 'pg_dump', 'pg_restore']) {
  assert.ok(fs.existsSync(path.join(root, 'bin', tool + '.exe')), 'Missing Windows PostgreSQL tool: ' + tool);
}
assert.ok(fs.existsSync(path.join(root, 'share', 'postgresql.conf.sample')), 'Missing PostgreSQL share files');
assert.ok(fs.existsSync(path.join(root, 'lib')), 'Missing PostgreSQL libraries');
