'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const user = await auth.requireStaff(req);
  const input = await body(req, 4096);
  const currentPin = String(input.currentPin || '');
  const newPin = String(input.newPin || '');
  if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) throw auth.error('INVALID_INPUT', 400);
  const row = await db.query('SELECT pin_salt, pin_hash FROM staff_accounts WHERE id=$1 AND active=true', [user.staff_id]);
  if (!row.rows[0] || !(await auth.verifyPin(currentPin, row.rows[0].pin_salt, row.rows[0].pin_hash))) throw auth.error('UNAUTHORIZED', 401);
  const verifier = await auth.pinVerifier(newPin);
  await db.query('UPDATE staff_accounts SET pin_salt=$2,pin_hash=$3,pin_set_at=now(),updated_at=now() WHERE id=$1', [user.staff_id, verifier.salt, verifier.hash]);
  await db.query('DELETE FROM auth_sessions WHERE staff_id=$1 AND token_hash<>$2', [user.staff_id, auth.sessionTokenHash(req)]);
  await auth.audit('staff', user.staff_id, 'staff.pin_changed');
  json(res, 200, { ok: true });
});
