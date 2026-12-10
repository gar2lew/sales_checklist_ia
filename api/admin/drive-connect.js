'use strict';

const { randomBytes, createHash } = require('node:crypto');
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const drive = require('../_lib/drive');
const { handler, json, method } = require('../_lib/http');

function hash(value) { return createHash('sha256').update(value).digest(); }

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  await auth.requireAdmin(req);
  const action = String(req.query?.action || 'status');
  if (action === 'status') return json(res, 200, await drive.connectionStatus());

  if (action === 'connect') {
    const state = randomBytes(32).toString('base64url');
    await db.query('INSERT INTO oauth_states(state_hash,admin_session_hash,expires_at) VALUES($1,$2,now()+interval \'10 minutes\')', [hash(state), auth.sessionTokenHash(req)]);
    const client = drive.oauthClient();
    const url = client.generateAuthUrl({
      access_type: 'offline', prompt: 'consent', include_granted_scopes: true,
      scope: ['https://www.googleapis.com/auth/drive.file', 'openid', 'email'], state
    });
    res.statusCode = 302;
    res.setHeader('Location', url);
    res.setHeader('Cache-Control', 'no-store');
    return res.end();
  }

  if (action !== 'callback') throw auth.error('INVALID_INPUT', 400);
  const state = String(req.query?.state || '');
  const code = String(req.query?.code || '');
  if (!state || !code || req.query?.error) throw auth.error('UNAUTHORIZED', 401);
  const stateResult = await db.query('DELETE FROM oauth_states WHERE state_hash=$1 AND admin_session_hash=$2 AND expires_at>now() RETURNING state_hash', [hash(state), auth.sessionTokenHash(req)]);
  if (!stateResult.rowCount) throw auth.error('UNAUTHORIZED', 401);

  const client = drive.oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) throw new Error('DRIVE_IDENTITY_UNVERIFIED');
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GMAIL_CLIENT_ID });
  const identity = ticket.getPayload();
  if (!identity?.email_verified || String(identity.email || '').toLowerCase() !== 'repamplify@gmail.com') throw new Error('DRIVE_IDENTITY_MISMATCH');
  if (!tokens.refresh_token || !tokens.access_token) throw new Error('DRIVE_REFRESH_TOKEN_MISSING');
  const existingFolders = await drive.currentFolderIds();
  const rootFolderId = existingFolders.root_folder_id || await drive.createRootFolder(tokens.access_token);
  const clientUploadFolderId = existingFolders.client_upload_folder_id || await drive.createClientUploadFolder(tokens.access_token, rootFolderId);
  await drive.storeCredentials(identity.email, tokens.refresh_token, rootFolderId, clientUploadFolderId);
  await auth.audit('admin', null, 'admin.drive_connected', null, { email: 'repamplify@gmail.com', rootFolderId });
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Drive connected</title><body><p>Google Drive is connected as repamplify@gmail.com. The Sales Checklist Documents folder is ready. You can close this tab and return to the Admin page.</p></body></html>');
});
