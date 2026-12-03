'use strict';

const { randomUUID } = require('node:crypto');
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  await auth.requireAdmin(req);
  if (req.method === 'GET') {
    const result = await db.query('SELECT id, email, active, created_at AS "createdAt" FROM package_recipients ORDER BY email');
    return json(res, 200, { recipients: result.rows });
  }
  method(req, ['POST', 'DELETE']);
  const input = await body(req, 4096);
  if (req.method === 'POST') {
    const email = String(input.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw auth.error('INVALID_INPUT', 400);
    await db.query('INSERT INTO package_recipients(id,email,active) VALUES($1,$2,true) ON CONFLICT(email) DO UPDATE SET active=true', [randomUUID(), email]);
    await auth.audit('admin', null, 'admin.recipient_added', email);
  } else {
    const id = String(input.id || '');
    await db.query('UPDATE package_recipients SET active=false WHERE id=$1', [id]);
    await auth.audit('admin', null, 'admin.recipient_disabled', id);
  }
  json(res, 200, { ok: true });
});
