'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const input = await body(req, 4096);
  const staffId = String(input.staffId || '');
  const pin = String(input.pin || '');
  const newPin = String(input.newPin || '');
  if (!/^[0-9a-f-]{36}$/i.test(staffId) || !/^\d{4}$/.test(pin || newPin)) throw auth.error('INVALID_INPUT', 400);

  const result = await db.query('SELECT id, display_name, pin_salt, pin_hash FROM staff_accounts WHERE id = $1 AND active = true', [staffId]);
  const staff = result.rows[0];
  if (!staff) throw auth.error('UNAUTHORIZED', 401);

  const ip = auth.clientIp(req);
  const keyAccount = auth.throttleKey('staff', staff.id, 'all');
  const keyIp = auth.throttleKey('staff-ip', staff.id, ip);
  if (await auth.locked(keyAccount) || await auth.locked(keyIp)) throw auth.error('RATE_LIMITED', 429);

  if (!staff.pin_hash) {
    if (!/^\d{4}$/.test(newPin)) throw auth.error('INVALID_INPUT', 400);
    const verifier = await auth.pinVerifier(newPin);
    const updated = await db.query(
      'UPDATE staff_accounts SET pin_salt=$2, pin_hash=$3, pin_set_at=now(), updated_at=now() WHERE id=$1 AND pin_hash IS NULL AND active=true RETURNING id',
      [staff.id, verifier.salt, verifier.hash]
    );
    if (!updated.rowCount) throw auth.error('UNAUTHORIZED', 401);
  } else {
    const valid = /^\d{4}$/.test(pin) && await auth.verifyPin(pin, staff.pin_salt, staff.pin_hash);
    if (!valid) {
      await Promise.all([auth.failedAttempt(keyAccount), auth.failedAttempt(keyIp)]);
      throw auth.error('UNAUTHORIZED', 401);
    }
  }

  await auth.clearFailures([keyAccount, keyIp]);
  await auth.logout(req, res);
  await auth.createSession(res, 'staff', staff.id);
  json(res, 200, { staff: { id: staff.id, displayName: staff.display_name } });
});
