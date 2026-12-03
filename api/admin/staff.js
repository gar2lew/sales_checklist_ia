'use strict';

const { randomUUID } = require('node:crypto');
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  const admin = await auth.requireAdmin(req);
  if (req.method === 'GET') {
    const result = await db.query('SELECT id, display_name AS "displayName", active, (pin_hash IS NOT NULL) AS "pinSet", created_at AS "createdAt" FROM staff_accounts ORDER BY display_name');
    return json(res, 200, { staff: result.rows });
  }

  method(req, ['POST', 'PATCH']);
  const input = await body(req, 16 * 1024);
  if (req.method === 'POST') {
    const names = input.action === 'import' ? input.names : [input.displayName];
    if (!Array.isArray(names) || names.length > 200) throw auth.error('INVALID_INPUT', 400);
    const changed = [];
    for (const item of names) {
      const displayName = String(item || '').trim().replace(/\s+/g, ' ').slice(0, 120);
      const normalized = auth.normalizeName(displayName);
      if (!normalized) continue;
      const inserted = await db.query(
        `INSERT INTO staff_accounts(id, display_name, normalized_name)
         VALUES ($1,$2,$3) ON CONFLICT (normalized_name) DO NOTHING
         RETURNING id, display_name AS "displayName", active, (pin_hash IS NOT NULL) AS "pinSet"`,
        [randomUUID(), displayName, normalized]
      );
      if (inserted.rows[0]) changed.push(inserted.rows[0]);
    }
    await auth.audit('admin', null, input.action === 'import' ? 'admin.staff_imported' : 'admin.staff_created', null, { count: changed.length });
    return json(res, 200, { staff: changed });
  }

  const id = String(input.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw auth.error('INVALID_INPUT', 400);
  const existing = await db.query('SELECT id, display_name FROM staff_accounts WHERE id=$1', [id]);
  if (!existing.rows[0]) throw auth.error('NOT_FOUND', 404);

  if (input.action === 'reset-pin') {
    await db.query('UPDATE staff_accounts SET pin_salt=NULL,pin_hash=NULL,pin_set_at=NULL,updated_at=now() WHERE id=$1', [id]);
    await db.query('DELETE FROM auth_sessions WHERE staff_id=$1', [id]);
    await auth.audit('admin', null, 'admin.staff_pin_reset', id);
  } else if (input.action === 'rename') {
    const displayName = String(input.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    const normalized = auth.normalizeName(displayName);
    if (!normalized) throw auth.error('INVALID_INPUT', 400);
    try {
      await db.query('UPDATE staff_accounts SET display_name=$2,normalized_name=$3,updated_at=now() WHERE id=$1', [id, displayName, normalized]);
    } catch {
      throw auth.error('INVALID_INPUT', 400);
    }
    await auth.audit('admin', null, 'admin.staff_renamed', id);
  } else if (input.action === 'set-active') {
    const active = input.active === true;
    await db.query('UPDATE staff_accounts SET active=$2,updated_at=now() WHERE id=$1', [id, active]);
    if (!active) await db.query('DELETE FROM auth_sessions WHERE staff_id=$1', [id]);
    await auth.audit('admin', null, active ? 'admin.staff_activated' : 'admin.staff_deactivated', id);
  } else {
    throw auth.error('INVALID_INPUT', 400);
  }
  json(res, 200, { ok: true });
});
