'use strict';

const db = require('../../_lib/db');
const auth = require('../../_lib/auth');
const gmail = require('../../_lib/gmail');
const { handler, json, method, body } = require('../../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  const user = await auth.session(req);
  if (!user) throw auth.error('UNAUTHORIZED', 401);
  const id = String(req.query?.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw auth.error('INVALID_INPUT', 400);
  const input = await body(req, 4096);
  const result = await db.query(
    `SELECT p.*,s.display_name AS staff_name FROM document_packages p
      JOIN staff_accounts s ON s.id=p.owner_staff_id
     WHERE p.id=$1 AND p.expires_at>now() AND ($2::boolean OR p.owner_staff_id=$3)`,
    [id, user.role === 'admin', user.staff_id]
  );
  const pkg = result.rows[0];
  if (!pkg) throw auth.error('NOT_FOUND', 404);
  if (pkg.email_status === 'sending') return json(res, 409, { error: 'SEND_IN_PROGRESS' });
  if (pkg.email_status === 'sent' && input.resendConfirmed !== true) return json(res, 409, { error: 'CONFIRM_RESEND' });

  let recipients;
  if (input.recipientIds === undefined) {
    recipients = await db.query('SELECT id,email FROM package_recipients WHERE active=true ORDER BY email');
  } else {
    const ids = input.recipientIds;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50 || ids.some(value => !/^[0-9a-f-]{36}$/i.test(String(value))) || new Set(ids).size !== ids.length) {
      throw auth.error('INVALID_RECIPIENTS', 400);
    }
    recipients = await db.query('SELECT id,email FROM package_recipients WHERE active=true AND id=ANY($1::uuid[]) ORDER BY email', [ids]);
    if (recipients.rows.length !== ids.length) throw auth.error('INVALID_RECIPIENTS', 400);
  }
  if (!recipients.rows.length) {
    await db.query("UPDATE document_packages SET email_status='failed',email_error_code='no_recipients' WHERE id=$1", [id]);
    return json(res, 200, { packageId: id, status: 'failed', reason: 'no_recipients' });
  }

  const claim = await db.query("UPDATE document_packages SET email_status='sending',email_error_code=NULL WHERE id=$1 AND email_status<>'sending' RETURNING id", [id]);
  if (!claim.rowCount) return json(res, 409, { error: 'SEND_IN_PROGRESS' });
  const addresses = recipients.rows.map(row => row.email);
  try {
    const sent = await gmail.sendPackage(pkg, addresses, pkg.staff_name);
    if (!sent.sent) {
      await db.query("UPDATE document_packages SET email_status='failed',email_error_code=$2,recipients=$3::jsonb WHERE id=$1", [id, sent.reason, JSON.stringify(addresses)]);
      await auth.audit(user.role, user.staff_id || null, 'package.email_failed', id, { reason: sent.reason });
      return json(res, 200, { packageId: id, status: 'failed', reason: sent.reason });
    }
    await db.query("UPDATE document_packages SET email_status='sent',email_error_code=NULL,gmail_message_id=$2,recipients=$3::jsonb,sent_at=now() WHERE id=$1", [id, sent.messageId, JSON.stringify(addresses)]);
    await auth.audit(user.role, user.staff_id || null, 'package.email_sent', id);
    return json(res, 200, { packageId: id, status: 'sent' });
  } catch (error) {
    const reason = error.message === 'GMAIL_NOT_CONFIGURED' ? 'gmail_not_connected'
      : error.message === 'DRIVE_NOT_CONNECTED' ? 'drive_not_connected'
      : ['STORED_FILE_UNAVAILABLE', 'DRIVE_FILE_NOT_FOUND', 'DRIVE_REQUEST_FAILED'].includes(error.message) ? 'stored_file_unavailable'
      : 'gmail_send_failed';
    await db.query("UPDATE document_packages SET email_status='failed',email_error_code=$2 WHERE id=$1", [id, reason]);
    await auth.audit(user.role, user.staff_id || null, 'package.email_failed', id, { reason });
    return json(res, 200, { packageId: id, status: 'failed', reason });
  }
});
