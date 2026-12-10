'use strict';

const db = require('../_lib/db');
const auth = require('../_lib/auth');
const { handler, json, method } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  const user = await auth.session(req);
  if (!user || !['staff', 'admin'].includes(user.role)) throw auth.error('UNAUTHORIZED', 401);
  res.setHeader('Cache-Control', 'private, no-store');
  const result = await db.query(
    'SELECT id,email FROM package_recipients WHERE active=true ORDER BY email'
  );
  return json(res, 200, { recipients: result.rows });
});
