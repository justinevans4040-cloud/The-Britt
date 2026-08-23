import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { authenticate } from '@google-cloud/local-auth';
import { google } from 'googleapis';
import mime from 'mime-types';
import { CREDENTIALS_PATH, TOKEN_PATH, GOOGLE_DIR } from './config.js';

const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly'
];

function readCredentials() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(`Google Drive is not configured. Create a Desktop OAuth client in Google Cloud, download it as credentials.json, and put it here: ${CREDENTIALS_PATH}`);
  }
  return JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8'));
}

async function loadSavedAuth() {
  if (!fs.existsSync(TOKEN_PATH)) return null;
  const credentials = readCredentials();
  const key = credentials.installed || credentials.web;
  const client = new google.auth.OAuth2(key.client_id, key.client_secret, (key.redirect_uris || [])[0]);
  client.setCredentials(JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8')));
  return client;
}

export async function getDriveAuth(force = false) {
  fs.mkdirSync(GOOGLE_DIR, { recursive: true });
  if (!force) {
    const existing = await loadSavedAuth();
    if (existing) return existing;
  }
  readCredentials();
  const auth = await authenticate({ scopes: SCOPES, keyfilePath: CREDENTIALS_PATH });
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(auth.credentials, null, 2));
  return auth;
}

export async function connectDrive() {
  const auth = await getDriveAuth(true);
  const drive = google.drive({ version: 'v3', auth });
  const res = await drive.files.list({ pageSize: 1, fields: 'files(id, name)' });
  return { ok: true, message: 'Google Drive authorization is active.', sample: res.data.files || [] };
}

export async function listDriveFiles(pageSize = 10) {
  const auth = await getDriveAuth(false);
  const drive = google.drive({ version: 'v3', auth });
  const result = await drive.files.list({
    pageSize: Math.max(1, Math.min(100, pageSize)),
    fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size, webViewLink)'
  });
  return { ok: true, files: result.data.files || [] };
}

export async function searchDriveFiles(query, pageSize = 10) {
  if (!query || typeof query !== 'string') throw new Error('query is required.');
  const auth = await getDriveAuth(false);
  const drive = google.drive({ version: 'v3', auth });
  const escaped = query.replace(/'/g, "\\'");
  const result = await drive.files.list({
    pageSize: Math.max(1, Math.min(100, Number(pageSize) || 10)),
    q: `name contains '${escaped}' and trashed = false`,
    fields: 'nextPageToken, files(id, name, mimeType, modifiedTime, size, webViewLink)'
  });
  return { ok: true, query, files: result.data.files || [] };
}

export async function downloadFromDrive(fileId, localPath) {
  if (!fileId) throw new Error('fileId is required.');
  if (!localPath) throw new Error('localPath is required.');
  const absolutePath = path.resolve(localPath);
  const auth = await getDriveAuth(false);
  const drive = google.drive({ version: 'v3', auth });
  const metadata = await drive.files.get({ fileId, fields: 'id, name, mimeType, size' });
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });

  if (String(metadata.data.mimeType || '').startsWith('application/vnd.google-apps.')) {
    const exportMime = metadata.data.mimeType === 'application/vnd.google-apps.spreadsheet'
      ? 'text/csv'
      : metadata.data.mimeType === 'application/vnd.google-apps.presentation'
        ? 'application/pdf'
        : 'text/plain';
    const result = await drive.files.export({ fileId, mimeType: exportMime }, { responseType: 'stream' });
    await pipeline(result.data, fs.createWriteStream(absolutePath));
    return { ok: true, fileId, path: absolutePath, exportedMimeType: exportMime, metadata: metadata.data };
  }

  const result = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
  await pipeline(result.data, fs.createWriteStream(absolutePath));
  return { ok: true, fileId, path: absolutePath, metadata: metadata.data };
}

export async function uploadToDrive(localPath, driveName) {
  if (!localPath) throw new Error('localPath is required.');
  const absolutePath = path.resolve(localPath);
  if (!fs.existsSync(absolutePath)) throw new Error(`File does not exist: ${absolutePath}`);
  const stats = fs.statSync(absolutePath);
  if (!stats.isFile()) throw new Error(`Path is not a file: ${absolutePath}`);

  const auth = await getDriveAuth(false);
  const drive = google.drive({ version: 'v3', auth });
  const name = driveName || path.basename(absolutePath);
  const media = {
    mimeType: mime.lookup(absolutePath) || 'application/octet-stream',
    body: fs.createReadStream(absolutePath)
  };
  const requestBody = { name };
  const result = await drive.files.create({
    requestBody,
    media,
    fields: 'id, name, webViewLink, webContentLink, mimeType, size'
  });
  return { ok: true, file: result.data };
}

export function driveStatus() {
  return {
    credentialsPath: CREDENTIALS_PATH,
    credentialsPresent: fs.existsSync(CREDENTIALS_PATH),
    tokenPath: TOKEN_PATH,
    tokenPresent: fs.existsSync(TOKEN_PATH),
    scopes: SCOPES
  };
}
