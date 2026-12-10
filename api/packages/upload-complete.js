'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const drive = require('../_lib/drive');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const staff = await auth.requireStaff(req);
  const input = await body(req, 4096);
  const id = String(input.packageId || '');
  const kind = String(input.kind || '');
  const fileId = String(input.fileId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !['pdf', 'zip'].includes(kind) || !/^[A-Za-z0-9_-]{10,200}$/.test(fileId)) throw auth.error('INVALID_INPUT', 400);

  const result = await db.query('SELECT * FROM pending_packages WHERE id=$1 AND owner_staff_id=$2 AND expires_at>now()', [id, staff.staff_id]);
  const pending = result.rows[0];
  if (!pending) throw auth.error('NOT_FOUND', 404);
  const alreadyRecorded = kind === 'pdf' ? pending.drive_pdf_file_id : pending.drive_zip_file_id;
  if (alreadyRecorded && alreadyRecorded !== fileId) throw auth.error('UPLOAD_REJECTED', 400);

  const file = await drive.getFile(fileId);
  const expectedName = kind === 'pdf' ? pending.pdf_name : pending.zip_name;
  const expectedType = kind === 'pdf' ? 'application/pdf' : 'application/zip';
  const expectedSize = Number(kind === 'pdf' ? pending.pdf_bytes : pending.zip_bytes);
  const expectedFolder = kind === 'pdf' ? pending.drive_pdf_folder_id : pending.drive_zip_folder_id;
  if (file.trashed || file.name !== expectedName || file.mimeType !== expectedType || Number(file.size) !== expectedSize || !Array.isArray(file.parents) || !file.parents.includes(expectedFolder)) throw auth.error('UPLOAD_REJECTED', 400);

  const column = kind === 'pdf' ? 'drive_pdf_file_id' : 'drive_zip_file_id';
  await db.query(`UPDATE pending_packages SET ${column}=$3 WHERE id=$1 AND owner_staff_id=$2`, [id, staff.staff_id, fileId]);
  json(res, 200, { packageId: id, kind, uploaded: true });
});
