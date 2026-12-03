'use strict';

const auth = require('../_lib/auth');
const { handler, json, method } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['POST']);
  await auth.logout(req, res);
  json(res, 200, { ok: true });
});
