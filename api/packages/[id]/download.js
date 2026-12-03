'use strict';

const db = require('../../_lib/db');
const auth = require('../../_lib/auth');
const { get } = require('@vercel/blob');
const { handler, method } = require('../../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  const user = await auth.session(req);
  if (!user) throw auth.error('UNAUTHORIZED', 401);
  const id = String(req.query?.id || '');
  const kind = String(req.query?.kind || '');
  if (!/^[0-9a-f-]{36}$/i.test(id) || !['pdf', 'zip'].includes(kind)) throw auth.error('INVALID_INPUT', 400);
  const isAdmin = user.role === 'admin';
  const result = await db.query(
    `SELECT p.id,p.owner_staff_id,p.pdf_path,p.zip_path,p.pdf_name,p.zip_name
       FROM document_packages p
      WHERE p.id=$1 AND p.expires_at>now() AND ($2::boolean OR p.owner_staff_id=$3)`,
    [id, isAdmin, user.staff_id]
  );
  const row = result.rows[0];
  if (!row) throw auth.error('NOT_FOUND', 404);
  const url = kind === 'pdf' ? row.pdf_path : row.zip_path;
  const filename = kind === 'pdf' ? row.pdf_name : row.zip_name;
  const object = await get(url, { access: 'private' });
  if (!object || object.statusCode !== 200 || !object.stream) throw auth.error('NOT_FOUND', 404);
  await auth.audit(user.role, user.staff_id || null, 'package.downloaded', id, { kind });
  res.statusCode = 200;
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', kind === 'pdf' ? 'application/pdf' : 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${String(filename).replace(/["\r\n]/g, '_')}"`);
  for await (const chunk of object.stream) res.write(Buffer.from(chunk));
  res.end();
});
