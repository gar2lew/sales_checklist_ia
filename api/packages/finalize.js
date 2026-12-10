'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const drive = require('../_lib/drive');
const { handler, json, method, body } = require('../_lib/http');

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
  const pdfFileId = String(pending.drive_pdf_file_id || '');
  const zipFileId = String(pending.drive_zip_file_id || '');
  if (!pdfFileId || !zipFileId) throw auth.error('UPLOAD_REJECTED', 400);
  const [pdf, zip] = await Promise.all([drive.getFile(pdfFileId), drive.getFile(zipFileId)]);
  if (pdf.name !== pending.pdf_name || zip.name !== pending.zip_name || pdf.mimeType !== 'application/pdf' || zip.mimeType !== 'application/zip' || !pdf.parents?.includes(pending.drive_pdf_folder_id) || !zip.parents?.includes(pending.drive_zip_folder_id)) throw auth.error('UPLOAD_REJECTED', 400);

  const inserted = await db.query(
    `INSERT INTO document_packages(id,owner_staff_id,client_label,property_label,appointment_date,pdf_path,zip_path,pdf_bytes,zip_bytes,pdf_name,zip_name,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()+interval '30 days')
     ON CONFLICT(id) DO NOTHING RETURNING id`,
    [id, staff.staff_id, pending.client_label, pending.property_label, pending.appointment_date, `drive:${pdfFileId}`, `drive:${zipFileId}`, Number(pdf.size), Number(zip.size), pending.pdf_name, pending.zip_name]
  );
  if (!inserted.rowCount) throw auth.error('UPLOAD_REJECTED', 400);
  await db.query('DELETE FROM pending_packages WHERE id=$1 AND owner_staff_id=$2', [id, staff.staff_id]);
  await auth.audit('staff', staff.staff_id, 'package.stored', id);
  json(res, 201, { packageId: id, status: 'stored' });
});
