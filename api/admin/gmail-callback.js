'use strict';

const { createHash } = require('node:crypto');
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const gmail = require('../_lib/gmail');
const { handler, method } = require('../_lib/http');

function hash(value) { return createHash('sha256').update(value).digest(); }

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  await auth.requireAdmin(req);

  const state = String(req.query?.state || '');
  const code = String(req.query?.code || '');
  if (!state || !code || req.query?.error) throw auth.error('UNAUTHORIZED', 401);

  const sessionHash = auth.sessionTokenHash(req);
  const stateResult = await db.query(
    'DELETE FROM oauth_states WHERE state_hash=$1 AND admin_session_hash=$2 AND expires_at>now() RETURNING state_hash',
    [hash(state), sessionHash]
  );
  if (!stateResult.rowCount) throw auth.error('UNAUTHORIZED', 401);

  const client = gmail.oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) throw new Error('GMAIL_IDENTITY_UNVERIFIED');
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GMAIL_CLIENT_ID });
  const identity = ticket.getPayload();
  if (!identity?.email_verified || String(identity.email || '').toLowerCase() !== 'repamplify@gmail.com') {
    throw new Error('GMAIL_IDENTITY_MISMATCH');
  }
  if (!tokens.refresh_token) throw new Error('GMAIL_REFRESH_TOKEN_MISSING');

  await gmail.storeRefreshToken(identity.email, tokens.refresh_token);
  await auth.audit('admin', null, 'admin.gmail_connected', null, { email: 'repamplify@gmail.com' });
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Gmail connected</title><body><p>repamplify@gmail.com is connected. You can close this tab and return to the Admin page.</p></body></html>');
});
