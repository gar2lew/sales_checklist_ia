'use strict';

const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const db = require('./db');
const { get } = require('@vercel/blob');

function encryptionKey() {
  const key = Buffer.from(String(process.env.GMAIL_TOKEN_ENCRYPTION_KEY || ''), 'base64');
  if (key.length !== 32) throw new Error('GMAIL_NOT_CONFIGURED');
  return key;
}

function encryptRefreshToken(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

function decryptRefreshToken(row) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(row.refresh_token_iv));
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag));
  return Buffer.concat([decipher.update(Buffer.from(row.refresh_token_ciphertext)), decipher.final()]).toString('utf8');
}

function oauthClient() {
  if (!process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.GMAIL_REDIRECT_URI) throw new Error('GMAIL_NOT_CONFIGURED');
  return new OAuth2Client(process.env.GMAIL_CLIENT_ID, process.env.GMAIL_CLIENT_SECRET, process.env.GMAIL_REDIRECT_URI);
}

async function storeRefreshToken(email, token) {
  const encrypted = encryptRefreshToken(token);
  await db.query(
    `INSERT INTO gmail_credentials(singleton,email,refresh_token_ciphertext,refresh_token_iv,refresh_token_tag)
     VALUES(true,$1,$2,$3,$4)
     ON CONFLICT(singleton) DO UPDATE SET email=EXCLUDED.email,refresh_token_ciphertext=EXCLUDED.refresh_token_ciphertext,refresh_token_iv=EXCLUDED.refresh_token_iv,refresh_token_tag=EXCLUDED.refresh_token_tag,updated_at=now()`,
    [email, encrypted.ciphertext, encrypted.iv, encrypted.tag]
  );
}

async function connectionStatus() {
  const result = await db.query('SELECT email,updated_at AS "connectedAt" FROM gmail_credentials WHERE singleton=true');
  return { connected: result.rows[0]?.email === 'repamplify@gmail.com', email: result.rows[0]?.email || null, connectedAt: result.rows[0]?.connectedAt || null };
}

async function getAccessToken() {
  const result = await db.query('SELECT * FROM gmail_credentials WHERE singleton=true');
  if (!result.rows[0] || result.rows[0].email !== 'repamplify@gmail.com') throw new Error('GMAIL_NOT_CONFIGURED');
  const client = oauthClient();
  client.setCredentials({ refresh_token: decryptRefreshToken(result.rows[0]) });
  const access = await client.getAccessToken();
  if (!access.token) throw new Error('GMAIL_NOT_CONFIGURED');
  return access.token;
}

async function blobBytes(url) {
  const result = await get(url, { access: 'private' });
  if (!result || result.statusCode !== 200 || !result.stream) throw new Error('STORED_FILE_UNAVAILABLE');
  const chunks = [];
  for await (const part of result.stream) chunks.push(Buffer.from(part));
  return Buffer.concat(chunks);
}

function safeHeader(value) {
  return String(value || '').replace(/[\r\n\0]/g, ' ').replace(/[^\x20-\x7E]/g, '?').slice(0, 180);
}

function encodeFilename(value) {
  return String(value || 'document').replace(/["\r\n\0]/g, '_').replace(/[^\x20-\x7E]/g, '_').slice(0, 150);
}

function makeMimeMessage({ recipients, subject, body, pdfName, zipName, pdfBytes, zipBytes }) {
  const boundary = `sac_${randomBytes(18).toString('hex')}`;
  const to = recipients.map(safeHeader).join(', ');
  const parts = [
    `From: repamplify@gmail.com`, `To: ${to}`, `Subject: ${safeHeader(subject)}`,
    'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(body, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n'),
    `--${boundary}`, 'Content-Type: application/pdf; name="' + encodeFilename(pdfName) + '"',
    'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="' + encodeFilename(pdfName) + '"', '',
    pdfBytes.toString('base64').replace(/.{1,76}/g, '$&\r\n'),
    `--${boundary}`, 'Content-Type: application/zip; name="' + encodeFilename(zipName) + '"',
    'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="' + encodeFilename(zipName) + '"', '',
    zipBytes.toString('base64').replace(/.{1,76}/g, '$&\r\n'),
    `--${boundary}--`, ''
  ];
  return Buffer.from(parts.join('\r\n'), 'utf8').toString('base64url');
}

async function sendPackage(pkg, recipients, staffName) {
  const pdfBytes = await blobBytes(pkg.pdf_path);
  const zipBytes = await blobBytes(pkg.zip_path);
  if (pdfBytes.length + zipBytes.length > 18 * 1024 * 1024) return { sent: false, reason: 'attachments_too_large' };
  const token = await getAccessToken();
  const subject = `${safeHeader(staffName)} - Sales Appointment - ${safeHeader(pkg.client_label)} - ${safeHeader(pkg.property_label)} - ${safeHeader(pkg.appointment_date)}`;
  const body = `Hi Indya,\n\nPlease see the attached appointment documents and folder for:\n\n${pkg.client_label}\n${pkg.property_label}\n${pkg.appointment_date}\n\nAttached are the complete appointment PDF and a ZIP folder containing the separated documents for filing and processing.\n\nRegards,\n\n${staffName}`;
  const raw = makeMimeMessage({ recipients, subject, body, pdfName: pkg.pdf_name, zipName: pkg.zip_name, pdfBytes, zipBytes });
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw })
  });
  if (!response.ok) throw new Error('GMAIL_SEND_FAILED');
  const result = await response.json();
  return { sent: true, messageId: String(result.id || '') };
}

module.exports = { oauthClient, encryptRefreshToken, storeRefreshToken, connectionStatus, sendPackage };
