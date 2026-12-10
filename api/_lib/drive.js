'use strict';

const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const { get, del } = require('@vercel/blob');
const db = require('./db');

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_FOLDER_NAME = 'Sales Checklist Documents';

function encryptionKey() {
  const key = Buffer.from(String(process.env.GMAIL_TOKEN_ENCRYPTION_KEY || ''), 'base64');
  if (key.length !== 32) throw new Error('DRIVE_NOT_CONFIGURED');
  return key;
}

function encryptToken(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

function decryptToken(row) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(row.refresh_token_iv));
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag));
  return Buffer.concat([decipher.update(Buffer.from(row.refresh_token_ciphertext)), decipher.final()]).toString('utf8');
}

function oauthClient() {
  if (!process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.DRIVE_REDIRECT_URI) throw new Error('DRIVE_NOT_CONFIGURED');
  return new OAuth2Client(process.env.GMAIL_CLIENT_ID, process.env.GMAIL_CLIENT_SECRET, process.env.DRIVE_REDIRECT_URI);
}

async function storeCredentials(email, refreshToken, rootFolderId, clientUploadFolderId) {
  const encrypted = encryptToken(refreshToken);
  await db.query(
    `INSERT INTO drive_credentials(singleton,email,refresh_token_ciphertext,refresh_token_iv,refresh_token_tag,root_folder_id,client_upload_folder_id)
     VALUES(true,$1,$2,$3,$4,$5,$6)
     ON CONFLICT(singleton) DO UPDATE SET email=EXCLUDED.email,refresh_token_ciphertext=EXCLUDED.refresh_token_ciphertext,refresh_token_iv=EXCLUDED.refresh_token_iv,refresh_token_tag=EXCLUDED.refresh_token_tag,root_folder_id=EXCLUDED.root_folder_id,client_upload_folder_id=EXCLUDED.client_upload_folder_id,updated_at=now()`,
    [email, encrypted.ciphertext, encrypted.iv, encrypted.tag, rootFolderId, clientUploadFolderId]
  );
}

async function connectionStatus() {
  const result = await db.query('SELECT email,root_folder_id,client_upload_folder_id,updated_at AS "connectedAt" FROM drive_credentials WHERE singleton=true');
  const row = result.rows[0];
  return { connected: row?.email === 'repamplify@gmail.com' && !!row.root_folder_id, email: row?.email || null, connectedAt: row?.connectedAt || null, folderUrl: row?.root_folder_id ? `https://drive.google.com/drive/folders/${encodeURIComponent(row.root_folder_id)}` : null, clientUploadFolderUrl: row?.client_upload_folder_id ? `https://drive.google.com/drive/folders/${encodeURIComponent(row.client_upload_folder_id)}` : null };
}

async function currentFolderIds() {
  const result = await db.query('SELECT root_folder_id,client_upload_folder_id FROM drive_credentials WHERE singleton=true AND email=$1', ['repamplify@gmail.com']);
  return result.rows[0] || {};
}

async function accessToken() {
  const result = await db.query('SELECT * FROM drive_credentials WHERE singleton=true');
  const row = result.rows[0];
  if (!row || row.email !== 'repamplify@gmail.com' || !row.root_folder_id) throw new Error('DRIVE_NOT_CONNECTED');
  const client = oauthClient();
  client.setCredentials({ refresh_token: decryptToken(row) });
  const token = await client.getAccessToken();
  if (!token.token) throw new Error('DRIVE_NOT_CONNECTED');
  return { token: token.token, rootFolderId: row.root_folder_id };
}

async function apiRequest(url, options = {}, token) {
  const response = await fetch(url, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    const error = new Error(response.status === 404 ? 'DRIVE_FILE_NOT_FOUND' : 'DRIVE_REQUEST_FAILED');
    error.statusCode = response.status === 404 ? 404 : 502;
    throw error;
  }
  return response;
}

async function createFolder(name, parentId, token) {
  const response = await apiRequest(`${DRIVE_API}/files?fields=id,name,mimeType,parents`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] })
  }, token);
  return response.json();
}

async function ensureFolder(parentId, name, token) {
  const q = encodeURIComponent(`name = '${name.replace(/'/g, "\\'")}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const response = await apiRequest(`${DRIVE_API}/files?q=${q}&pageSize=10&fields=files(id,name)`, {}, token);
  const result = await response.json();
  return result.files?.[0] || createFolder(name, parentId, token);
}

async function createRootFolder(token) {
  const response = await apiRequest(`${DRIVE_API}/files?fields=id,name,mimeType`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: ROOT_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' })
  }, token);
  return (await response.json()).id;
}

async function createClientUploadFolder(token, rootFolderId) {
  const folder = await ensureFolder(rootFolderId, 'Client Documents', token);
  return folder.id;
}

async function appointmentFolderId() {
  const { rootFolderId, token } = await accessToken();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [year, month, day] = today.split('-');
  const packages = await ensureFolder(rootFolderId, 'Appointment Packages', token);
  const y = await ensureFolder(packages.id, year, token);
  const m = await ensureFolder(y.id, month, token);
  const folder = await ensureFolder(m.id, day, token);
  return folder.id;
}

async function createUploadSession({ name, mimeType, size, token, folderId }) {
  const response = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=id,name,mimeType,size,parents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(size) },
    body: JSON.stringify({ name, mimeType, parents: [folderId] })
  });
  if (response.status !== 200 && response.status !== 201) throw new Error('DRIVE_UPLOAD_SESSION_FAILED');
  const location = response.headers.get('location');
  if (!location || !location.startsWith('https://www.googleapis.com/upload/drive/v3/')) throw new Error('DRIVE_UPLOAD_SESSION_FAILED');
  return location;
}

async function uploadSessionForPackage({ name, mimeType, size, folderId }) {
  const { token } = await accessToken();
  const parentId = folderId || await appointmentFolderId();
  const uploadUrl = await createUploadSession({ name, mimeType, size, token, folderId: parentId });
  return { uploadUrl, folderId: parentId };
}

async function getFile(fileId) {
  const { token } = await accessToken();
  const response = await apiRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,parents,webViewLink,trashed`, {}, token);
  return response.json();
}

async function downloadBytes(fileId) {
  const { token } = await accessToken();
  const response = await apiRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {}, token);
  return Buffer.from(await response.arrayBuffer());
}

async function deleteFile(fileId) {
  const { token } = await accessToken();
  try { await apiRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }, token); }
  catch (error) { if (error.message !== 'DRIVE_FILE_NOT_FOUND') throw error; }
}

async function storedBytes(reference) {
  const value = String(reference || '');
  if (value.startsWith('drive:')) return downloadBytes(value.slice(6));
  const object = await get(value, { access: 'private' });
  if (!object || object.statusCode !== 200 || !object.stream) throw new Error('STORED_FILE_UNAVAILABLE');
  const chunks = [];
  for await (const part of object.stream) chunks.push(Buffer.from(part));
  return Buffer.concat(chunks);
}

async function deleteStoredFile(reference) {
  const value = String(reference || '');
  if (value.startsWith('drive:')) return deleteFile(value.slice(6));
  return del(value, { access: 'private' });
}

module.exports = { oauthClient, storeCredentials, connectionStatus, currentFolderIds, createRootFolder, createClientUploadFolder, appointmentFolderId, uploadSessionForPackage, getFile, downloadBytes, deleteFile, storedBytes, deleteStoredFile };
