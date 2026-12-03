'use strict';

const { handleUpload } = require('@vercel/blob/client');
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method, body } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const input = await body(req, 64 * 1024);
  const response = await handleUpload({
    body: input,
    request: req,
    onBeforeGenerateToken: async (pathname, clientPayload) => {
      const staff = await auth.requireStaff(req);
      let payload;
      try { payload = JSON.parse(clientPayload || '{}'); } catch { throw auth.error('INVALID_INPUT', 400); }
      const packageId = String(payload.packageId || '');
      const kind = payload.kind === 'pdf' ? 'pdf' : payload.kind === 'zip' ? 'zip' : '';
      if (!/^[0-9a-f-]{36}$/i.test(packageId) || !kind) throw auth.error('INVALID_INPUT', 400);
      const pending = await db.query('SELECT * FROM pending_packages WHERE id=$1 AND owner_staff_id=$2 AND expires_at>now()', [packageId, staff.staff_id]);
      if (!pending.rows[0] || pending.rows[0][`${kind}_url`]) throw auth.error('UPLOAD_REJECTED', 400);
      const expectedPath = pending.rows[0][`${kind}_path`];
      if (pathname !== expectedPath) throw auth.error('UPLOAD_REJECTED', 400);
      return {
        access: 'private',
        addRandomSuffix: false,
        allowedContentTypes: [kind === 'pdf' ? 'application/pdf' : 'application/zip'],
        tokenPayload: JSON.stringify({ packageId, staffId: staff.staff_id, kind, expectedPath })
      };
    },
    onUploadCompleted: async ({ blob, tokenPayload }) => {
      let payload;
      try { payload = JSON.parse(tokenPayload); } catch { throw new Error('Invalid upload metadata'); }
      if (!payload || !['pdf', 'zip'].includes(payload.kind) || blob.pathname !== payload.expectedPath) throw new Error('Upload metadata mismatch');
      const { head } = require('@vercel/blob');
      const stored = await head(blob.url, { access: 'private' });
      const maxBytes = 100 * 1024 * 1024;
      if (!stored || !Number.isSafeInteger(stored.size) || stored.size < 1 || stored.size > maxBytes) {
        const { del } = require('@vercel/blob');
        await del(blob.url, { access: 'private' });
        throw new Error('File size rejected');
      }
      const result = await db.query(
        `UPDATE pending_packages SET ${payload.kind}_url=$3,${payload.kind}_bytes=$4
         WHERE id=$1 AND owner_staff_id=$2 AND ${payload.kind}_path=$5 AND expires_at>now() RETURNING id`,
        [payload.packageId, payload.staffId, blob.url, stored.size, payload.expectedPath]
      );
      if (!result.rowCount) throw new Error('Pending upload expired');
    }
  });
  json(res, 200, response);
});
