'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { head } = require('@vercel/blob');
const { handler, json, method, body } = require('../_lib/http');

function assertPrivateBlob(url, expectedPath) {
  let parsed;
  try { parsed = new URL(url); } catch { throw auth.error('UPLOAD_REJECTED', 400); }
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.private.blob.vercel-storage.com') || !decodeURIComponent(parsed.pathname).endsWith(`/${expectedPath}`)) throw auth.error('UPLOAD_REJECTED', 400);
}

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const staff = await auth.requireStaff(req);
  const input = await body(req, 8 * 1024);
  const id = String(input.packageId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw auth.error('INVALID_INPUT', 400);
  const existing = await db.query('SELECT id,owner_staff_id,email_status FROM document_packages WHERE id=$1 AND owner_staff_id=$2', [id, staff.staff_id]);
  if (existing.rows[0]) return json(res, 200, { packageId: id, status: existing.rows[0].email_status });
  const pendingResult = await db.query('SELECT * FROM pending_packages WHERE id=$1 AND owner_staff_id=$2 AND expires_at>now()', [id, staff.staff_id]);
  const pending = pendingResult.rows[0];
  if (!pending) throw auth.error('NOT_FOUND', 404);
  const pdfUrl = String(input.pdfUrl || pending.pdf_url || '');
  const zipUrl = String(input.zipUrl || pending.zip_url || '');
  assertPrivateBlob(pdfUrl, pending.pdf_path);
  assertPrivateBlob(zipUrl, pending.zip_path);
  let pdf, zip;
  try {
    [pdf, zip] = await Promise.all([head(pdfUrl, { access: 'private' }), head(zipUrl, { access: 'private' })]);
  } catch { throw auth.error('UPLOAD_REJECTED', 400); }
  if (pdf.pathname !== pending.pdf_path || zip.pathname !== pending.zip_path || pdf.contentType !== 'application/pdf' || zip.contentType !== 'application/zip') throw auth.error('UPLOAD_REJECTED', 400);

  const inserted = await db.query(
    `INSERT INTO document_packages(id,owner_staff_id,client_label,property_label,appointment_date,pdf_path,zip_path,pdf_bytes,zip_bytes,pdf_name,zip_name,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()+interval '30 days')
     ON CONFLICT(id) DO NOTHING RETURNING id`,
    [id, staff.staff_id, pending.client_label, pending.property_label, pending.appointment_date, pdfUrl, zipUrl, Number(pdf.size), Number(zip.size), pending.pdf_name, pending.zip_name]
  );
  if (!inserted.rowCount) throw auth.error('UPLOAD_REJECTED', 400);
  await db.query('DELETE FROM pending_packages WHERE id=$1 AND owner_staff_id=$2', [id, staff.staff_id]);
  await auth.audit('staff', staff.staff_id, 'package.stored', id);
  json(res, 201, { packageId: id, status: 'stored' });
});
