'use strict';

const APP_ORIGIN = process.env.APP_ORIGIN;

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function method(req, allowed) {
  if (!allowed.includes(req.method)) {
    const error = new Error('METHOD_NOT_ALLOWED');
    error.statusCode = 405;
    throw error;
  }
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  const expected = APP_ORIGIN || `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}`;
  if (origin !== expected) {
    const error = new Error('ORIGIN_REJECTED');
    error.statusCode = 403;
    throw error;
  }
}

async function body(req, maxBytes = 64 * 1024) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body) > maxBytes) throw Object.assign(new Error('REQUEST_TOO_LARGE'), { statusCode: 413 });
    try { return JSON.parse(req.body); }
    catch { throw Object.assign(new Error('INVALID_JSON'), { statusCode: 400 }); }
  }
  let raw = '';
  for await (const part of req) {
    raw += part.toString('utf8');
    if (Buffer.byteLength(raw) > maxBytes) {
      const error = new Error('REQUEST_TOO_LARGE');
      error.statusCode = 413;
      throw error;
    }
  }
  if (!raw) return {};
  try { return JSON.parse(raw); }
  catch {
    const error = new Error('INVALID_JSON');
    error.statusCode = 400;
    throw error;
  }
}

function fail(res, error) {
  const status = Number(error && error.statusCode) || (error && error.message === 'DATABASE_UNAVAILABLE' ? 503 : 500);
  const known = new Set(['METHOD_NOT_ALLOWED', 'ORIGIN_REJECTED', 'REQUEST_TOO_LARGE', 'INVALID_JSON', 'DATABASE_UNAVAILABLE', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMITED', 'INVALID_INPUT', 'UPLOAD_REJECTED', 'EMAIL_NOT_CONFIGURED', 'DRIVE_NOT_CONNECTED']);
  json(res, status, { error: known.has(error && error.message) ? error.message : 'REQUEST_FAILED' });
}

function handler(fn) {
  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') sameOrigin(req);
      await fn(req, res);
    } catch (error) {
      fail(res, error);
    }
  };
}

module.exports = { json, method, body, handler, sameOrigin, fail };
