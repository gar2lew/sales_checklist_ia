'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { del } = require('@vercel/blob');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  const user = await auth.session(req);
  if (!user) throw auth.error('UNAUTHORIZED', 401);
  const admin = user.role === 'admin';
  if (req.method === 'GET') {
    const search = String(req.query?.q || '').trim().slice(0, 120);
    const result = await db.query(
      `SELECT p.id,p.owner_staff_id,s.display_name AS "staffName",p.client_label AS "clientName",p.property_label AS "propertyAddress",p.appointment_date AS "appointmentDate",p.pdf_name AS "pdfName",p.zip_name AS "zipName",p.pdf_bytes AS "pdfBytes",p.zip_bytes AS "zipBytes",p.email_status AS "emailStatus",p.email_error_code AS "emailError",p.created_at AS "createdAt",p.sent_at AS "sentAt",p.expires_at AS "expiresAt"
         FROM document_packages p JOIN staff_accounts s ON s.id=p.owner_staff_id
        WHERE p.expires_at>now() AND ($1::boolean OR p.owner_staff_id=$2)
          AND ($3='' OR concat_ws(' ',s.display_name,p.client_label,p.property_label) ILIKE '%' || $3 || '%')
        ORDER BY p.created_at DESC LIMIT 200`,
      [admin, user.staff_id, search]
    );
    return json(res, 200, { packages: result.rows });
  }

  if (req.method === 'DELETE') {
    await auth.requireAdmin(req);
    const input = await body(req, 4096);
    const id = String(input.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw auth.error('INVALID_INPUT', 400);
    const result = await db.query('SELECT pdf_path,zip_path FROM document_packages WHERE id=$1', [id]);
    if (!result.rows[0]) throw auth.error('NOT_FOUND', 404);
    await Promise.all([del(result.rows[0].pdf_path, { access: 'private' }), del(result.rows[0].zip_path, { access: 'private' })]);
    await db.query('DELETE FROM document_packages WHERE id=$1', [id]);
    await auth.audit('admin', null, 'admin.package_deleted', id);
    return json(res, 200, { ok: true });
  }
  method(req, ['GET', 'DELETE']);
});
