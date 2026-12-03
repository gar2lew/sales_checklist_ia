'use strict';

const auth = require('../_lib/auth');
const { handler, json, method } = require('../_lib/http');

module.exports = handler(async (req, res) => {
  method(req, ['GET']);
  const user = await auth.session(req);
  if (!user) return json(res, 200, { authenticated: false });
  json(res, 200, {
    authenticated: true,
    role: user.role,
    staff: user.role === 'staff' ? { id: user.staff_id, displayName: user.display_name } : null
  });
});
