'use strict';

const { createHash, createHmac, randomBytes, scrypt: scryptCb, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const db = require('./db');

const scrypt = promisify(scryptCb);
const COOKIE = 'sac_session';
const SESSION_SECONDS = 12 * 60 * 60;

function error(code, statusCode) {
  const value = new Error(code);
  value.statusCode = statusCode;
  return value;
}

function secret() {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET_NOT_CONFIGURED');
  return process.env.SESSION_SECRET;
}

function normalizeName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-AU');
}

function hashToken(token) {
  return createHash('sha256').update(token).digest();
}

function sessionTokenHash(req) {
  const token = parseCookie(req);
  return token ? hashToken(token) : null;
}

function throttleKey(kind, identity, ip) {
  const value = `${kind}:${identity}:${ip || 'unknown'}`;
  return createHmac('sha256', secret()).update(value).digest();
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'unknown';
}

function parseCookie(req) {
  const header = String(req.headers.cookie || '');
  const pair = header.split(';').map(x => x.trim()).find(x => x.startsWith(`${COOKIE}=`));
  if (!pair) return '';
  try { return decodeURIComponent(pair.slice(COOKIE.length + 1)); }
  catch { return ''; }
}

function setCookie(res, token) {
  // OAuth returns through a cross-site top-level GET; Lax preserves that callback
  // while still withholding the session cookie from cross-site subrequests.
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`);
}

function clearCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
}

async function createSession(res, role, staffId = null) {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    'INSERT INTO auth_sessions(token_hash, role, staff_id, expires_at) VALUES ($1,$2,$3,now() + interval \'12 hours\')',
    [hashToken(token), role, staffId]
  );
  setCookie(res, token);
}

async function session(req) {
  const token = parseCookie(req);
  if (!token) return null;
  const result = await db.query(
    `SELECT s.role, s.staff_id, a.display_name
       FROM auth_sessions s
       LEFT JOIN staff_accounts a ON a.id = s.staff_id
      WHERE s.token_hash = $1 AND s.expires_at > now()
        AND (s.role = 'admin' OR a.active = true)`,
    [hashToken(token)]
  );
  return result.rows[0] || null;
}

async function requireStaff(req) {
  const user = await session(req);
  if (!user || user.role !== 'staff') throw error('UNAUTHORIZED', 401);
  return user;
}

async function requireAdmin(req) {
  const user = await session(req);
  if (!user || user.role !== 'admin') throw error('FORBIDDEN', 403);
  return user;
}

async function logout(req, res) {
  const token = parseCookie(req);
  if (token) await db.query('DELETE FROM auth_sessions WHERE token_hash = $1', [hashToken(token)]);
  clearCookie(res);
}

async function pinVerifier(pin, salt = randomBytes(16)) {
  const derived = await scrypt(pin, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { salt, hash: Buffer.from(derived) };
}

async function verifyPin(pin, salt, expected) {
  const actual = await pinVerifier(pin, Buffer.from(salt));
  return actual.hash.length === expected.length && timingSafeEqual(actual.hash, Buffer.from(expected));
}

async function locked(key) {
  const result = await db.query('SELECT locked_until FROM login_throttles WHERE throttle_key = $1', [key]);
  return !!(result.rows[0]?.locked_until && new Date(result.rows[0].locked_until) > new Date());
}

async function failedAttempt(key) {
  await db.query(
    `INSERT INTO login_throttles(throttle_key, failed_attempts, window_started_at, locked_until)
     VALUES ($1, 1, now(), NULL)
     ON CONFLICT (throttle_key) DO UPDATE SET
       failed_attempts = CASE WHEN login_throttles.window_started_at < now() - interval '15 minutes' THEN 1 ELSE login_throttles.failed_attempts + 1 END,
       window_started_at = CASE WHEN login_throttles.window_started_at < now() - interval '15 minutes' THEN now() ELSE login_throttles.window_started_at END,
       locked_until = CASE
         WHEN login_throttles.window_started_at < now() - interval '15 minutes' THEN NULL
         WHEN login_throttles.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
         ELSE login_throttles.locked_until
       END`, [key]
  );
}

async function clearFailures(keys) {
  await db.query('DELETE FROM login_throttles WHERE throttle_key = ANY($1::bytea[])', [keys]);
}

function safePinEqual(given, expected) {
  if (typeof expected !== 'string' || !/^\d{6}$/.test(expected) || !/^\d{6}$/.test(String(given))) return false;
  const a = createHash('sha256').update(String(given)).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

async function audit(actorRole, actorStaffId, action, targetId = null, details = {}) {
  await db.query(
    'INSERT INTO audit_events(actor_role, actor_staff_id, action, target_id, details) VALUES ($1,$2,$3,$4,$5::jsonb)',
    [actorRole, actorStaffId, action, targetId, JSON.stringify(details)]
  );
}

module.exports = {
  COOKIE, SESSION_SECONDS, error, normalizeName, throttleKey, clientIp,
  sessionTokenHash,
  createSession, session, requireStaff, requireAdmin, logout,
  pinVerifier, verifyPin, locked, failedAttempt, clearFailures,
  safePinEqual, audit
};
