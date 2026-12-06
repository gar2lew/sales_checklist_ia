'use strict';

const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const input = await body(req, 4096);
  const email = String(input.email || '').trim().toLowerCase();
  const adminEmail = String(process.env.ADMIN_EMAIL || 'gar2lew@gmail.com').toLowerCase();
  const pin = String(input.password || '');
  const ip = auth.clientIp(req);
  const key = auth.throttleKey('admin', adminEmail, ip);
  const accountKey = auth.throttleKey('admin', adminEmail, 'all-devices');
  if (await auth.locked(key) || await auth.locked(accountKey)) throw auth.error('RATE_LIMITED', 429);
  if (email !== adminEmail || !auth.safePinEqual(pin, process.env.ADMIN_PASSWORD)) {
    await auth.failedAttempt(accountKey);
    await auth.failedAttempt(key);
    throw auth.error('UNAUTHORIZED', 401);
  }
  await auth.clearFailures([key, accountKey]);
  await auth.logout(req, res);
  await auth.createSession(res, 'admin');
  json(res, 200, { admin: { email: adminEmail, name: 'Garry Lewis' } });
});
