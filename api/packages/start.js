'use strict';

const { randomUUID } = require('node:crypto');
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const drive = require('../_lib/drive');
const { handler, json, method, body } = require('../_lib/http');

const MAX_FILE_BYTES = 100 * 1024 * 1024;
function safeFilename(value, fallback) {
  const name = String(value || fallback).replace(/[\\/\r\n\0]/g, '_').replace(/[^\w .()\-]/g, '_').trim().slice(0, 150);
  return name || fallback;
}

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const staff = await auth.requireStaff(req);
  const input = await body(req, 12 * 1024);
  const pdfBytes = Number(input.pdfBytes);
  const zipBytes = Number(input.zipBytes);
  if (!Number.isSafeInteger(pdfBytes) || !Number.isSafeInteger(zipBytes) || pdfBytes < 1 || zipBytes < 1 || pdfBytes > MAX_FILE_BYTES || zipBytes > MAX_FILE_BYTES) throw auth.error('INVALID_INPUT', 400);
  const id = randomUUID();
  const pdfPath = `packages/${id}/appointment.pdf`;
  const zipPath = `packages/${id}/documents.zip`;
  const pdfName = safeFilename(input.pdfName, 'appointment.pdf');
  const zipName = safeFilename(input.zipName, 'documents.zip');
  const status = await drive.connectionStatus();
  if (!status.connected) throw auth.error('DRIVE_NOT_CONNECTED', 409);
  const folderId = await drive.appointmentFolderId();
  const [pdfUpload, zipUpload] = await Promise.all([
    drive.uploadSessionForPackage({ name: pdfName, mimeType: 'application/pdf', size: pdfBytes, folderId }),
    drive.uploadSessionForPackage({ name: zipName, mimeType: 'application/zip', size: zipBytes, folderId })
  ]);
  await db.query(
    `INSERT INTO pending_packages(id,owner_staff_id,client_label,property_label,appointment_date,pdf_path,zip_path,pdf_name,zip_name,pdf_bytes,zip_bytes)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [id, staff.staff_id, String(input.clientLabel || '').slice(0, 200), String(input.propertyLabel || '').slice(0, 300), String(input.appointmentDate || '').slice(0, 32), pdfPath, zipPath, pdfName, zipName, pdfBytes, zipBytes]
  );
  await db.query('UPDATE pending_packages SET drive_pdf_folder_id=$3,drive_zip_folder_id=$4 WHERE id=$1 AND owner_staff_id=$2', [id, staff.staff_id, pdfUpload.folderId, zipUpload.folderId]);
  json(res, 201, { packageId: id, pdfUploadUrl: pdfUpload.uploadUrl, zipUploadUrl: zipUpload.uploadUrl });
});
