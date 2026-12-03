'use strict';

const db = require('../_lib/db');
const { del } = require('@vercel/blob');
const { handler, json, method } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  const expected = process.env.CRON_SECRET;
  const authorization = String(req.headers.authorization || '');
  if (!expected || authorization !== `Bearer ${expected}`) {
    const error = new Error('FORBIDDEN');
    error.statusCode = 403;
    throw error;
  }
  const expired = await db.query('SELECT id,pdf_path,zip_path FROM document_packages WHERE expires_at<=now() ORDER BY expires_at LIMIT 1000');
  let removed = 0;
  for (const row of expired.rows) {
    await del(row.pdf_path, { access: 'private' });
    await del(row.zip_path, { access: 'private' });
    await db.query('DELETE FROM document_packages WHERE id=$1 AND expires_at<=now()', [row.id]);
    removed++;
  }
  const pending = await db.query('SELECT id,pdf_url,zip_url FROM pending_packages WHERE expires_at<=now() ORDER BY expires_at LIMIT 1000');
  let pendingRemoved = 0;
  for (const row of pending.rows) {
    // Keep the row if Blob deletion fails so the next scheduled run can retry it.
    if (row.pdf_url) await del(row.pdf_url, { access: 'private' });
    if (row.zip_url) await del(row.zip_url, { access: 'private' });
    await db.query('DELETE FROM pending_packages WHERE id=$1 AND expires_at<=now()', [row.id]);
    pendingRemoved++;
  }
  await db.query('DELETE FROM auth_sessions WHERE expires_at<=now()');
  await db.query('DELETE FROM oauth_states WHERE expires_at<=now()');
  await db.query("DELETE FROM login_throttles WHERE window_started_at < now() - interval '2 days'");
  json(res, 200, { removed, pendingRemoved });
});
