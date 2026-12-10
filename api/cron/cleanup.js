'use strict';

const db = require('../_lib/db');
const drive = require('../_lib/drive');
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
  const hasBlobToken = !!process.env.BLOB_READ_WRITE_TOKEN;
  const expired = await db.query('SELECT id,pdf_path,zip_path FROM document_packages WHERE expires_at<=now() AND ($1::boolean OR (pdf_path LIKE \'drive:%\' AND zip_path LIKE \'drive:%\')) ORDER BY expires_at LIMIT 1000', [hasBlobToken]);
  let removed = 0;
  for (const row of expired.rows) {
    await drive.deleteStoredFile(row.pdf_path);
    await drive.deleteStoredFile(row.zip_path);
    await db.query('DELETE FROM document_packages WHERE id=$1 AND expires_at<=now()', [row.id]);
    removed++;
  }
  const pending = await db.query('SELECT id,pdf_url,zip_url,drive_pdf_file_id,drive_zip_file_id FROM pending_packages WHERE expires_at<=now() AND ($1::boolean OR (drive_pdf_file_id IS NOT NULL OR drive_zip_file_id IS NOT NULL OR (pdf_url IS NULL AND zip_url IS NULL))) ORDER BY expires_at LIMIT 1000', [hasBlobToken]);
  let pendingRemoved = 0;
  for (const row of pending.rows) {
    // Keep the row if a stored file deletion fails so the next scheduled run can retry it.
    if (row.pdf_url) await drive.deleteStoredFile(row.pdf_url);
    if (row.zip_url) await drive.deleteStoredFile(row.zip_url);
    if (row.drive_pdf_file_id) await drive.deleteFile(row.drive_pdf_file_id);
    if (row.drive_zip_file_id) await drive.deleteFile(row.drive_zip_file_id);
    await db.query('DELETE FROM pending_packages WHERE id=$1 AND expires_at<=now()', [row.id]);
    pendingRemoved++;
  }
  await db.query('DELETE FROM auth_sessions WHERE expires_at<=now()');
  await db.query('DELETE FROM oauth_states WHERE expires_at<=now()');
  await db.query("DELETE FROM login_throttles WHERE window_started_at < now() - interval '2 days'");
  json(res, 200, { removed, pendingRemoved });
});
