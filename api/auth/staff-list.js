'use strict';

const db = require('../_lib/db');
const { handler, json, method } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  const result = await db.query('SELECT id, display_name AS "displayName", (pin_hash IS NOT NULL) AS "pinSet" FROM staff_accounts WHERE active = true ORDER BY display_name');
  json(res, 200, { staff: result.rows });
});
