'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const input = await body(req, 4096);
  const staffId = String(input.staffId || '');
  if (!/^[0-9a-f-]{36}$/i.test(staffId)) throw auth.error('INVALID_INPUT', 400);

  const result = await db.query('SELECT id, display_name FROM staff_accounts WHERE id=$1 AND active=true', [staffId]);
  const staff = result.rows[0];
  if (!staff) throw auth.error('UNAUTHORIZED', 401);

  await auth.logout(req, res);
  await auth.createSession(res, 'staff', staff.id);
  await auth.audit('staff', staff.id, 'staff.session_started');
  json(res, 200, { staff: { id: staff.id, displayName: staff.display_name } });
});
