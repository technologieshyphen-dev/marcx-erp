// Minimal Google Drive v3 client (no SDK): OAuth refresh-token or service-account auth + JSON file helpers.
import crypto from 'node:crypto';
import { config } from './config.js';
import { googleCreds } from './credentials.js';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
let cachedToken = null; // { value, expiresAt }

export class DriveError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

const b64url = (input) => Buffer.from(input).toString('base64url');

/** Forget the cached access token (after Google is reconnected). */
export const resetAccessToken = () => (cachedToken = null);

export async function postToken(params) {
  const res = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    const hint = body.error === 'invalid_grant' ? ' — the Google connection was revoked or expired. An owner must reconnect Google Drive.' : '';
    throw new DriveError(`Google sign-in failed: ${body.error_description || body.error || res.status}${hint}`, 502, body);
  }
  return body;
}

/** Returns a valid access token, refreshing it when it is about to expire. */
export async function accessToken() {
  if (cachedToken && cachedToken.expiresAt - 60_000 > Date.now()) return cachedToken.value;
  const creds = await googleCreds();
  let body;
  if (creds?.kind === 'oauth') {
    body = await postToken({
      grant_type: 'refresh_token',
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: creds.refreshToken,
    });
  } else if (creds?.kind === 'service') {
    const { email, key } = creds;
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(JSON.stringify({ iss: email, scope: DRIVE_SCOPE, aud: config.tokenUrl, iat: now, exp: now + 3600 }));
    const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(key).toString('base64url');
    body = await postToken({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    });
  } else {
    throw new DriveError('Google Drive credentials are not configured.', 503);
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in || 3600) * 1000 };
  return cachedToken.value;
}

async function driveFetch(url, init = {}, attempt = 0) {
  const token = await accessToken();
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
    return driveFetch(url, init, attempt + 1);
  }
  if (res.status === 401 && attempt === 0) {
    cachedToken = null;
    return driveFetch(url, init, 1);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    let message = `Google Drive request failed (${res.status})`;
    try {
      message = JSON.parse(detail).error?.message || message;
    } catch {}
    throw new DriveError(message, res.status === 404 ? 404 : 502, detail);
  }
  return res;
}

const ALL_DRIVES = 'supportsAllDrives=true&includeItemsFromAllDrives=true';
const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Lists non-trashed files matching a Drive query. */
export async function listFiles(query) {
  const files = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: `${query} and trashed=false`,
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size,appProperties,webViewLink)',
      pageSize: '1000',
      spaces: 'drive',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await driveFetch(`${config.driveApi}/files?${params}&${ALL_DRIVES}`);
    const body = await res.json();
    files.push(...(body.files || []));
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return files;
}

export async function getFile(id) {
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,webViewLink,trashed&supportsAllDrives=true`);
  return res.json();
}

/** Finds a folder by its marcx app property (or name) inside a parent; creates it when missing. */
export async function ensureFolder(name, { parent = '', role = '' } = {}) {
  const clauses = [`mimeType='${FOLDER_MIME}'`];
  clauses.push(role ? `appProperties has { key='marcx' and value='${q(role)}' }` : `name='${q(name)}'`);
  if (parent) clauses.push(`'${q(parent)}' in parents`);
  const found = await listFiles(clauses.join(' and '));
  if (found.length) return found[0];
  const meta = { name, mimeType: FOLDER_MIME, appProperties: role ? { marcx: role } : {} };
  if (parent) meta.parents = [parent];
  const res = await driveFetch(`${config.driveApi}/files?supportsAllDrives=true&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  });
  return res.json();
}

export async function getFileMeta(id) {
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,parents,size&supportsAllDrives=true`);
  return res.json();
}

export async function downloadBuffer(id) {
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  return Buffer.from(await res.arrayBuffer());
}

export async function downloadText(id) {
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  return res.text();
}

/** Creates a file with content in one multipart request. */
export async function createFile({ name, parent, content, mimeType = 'application/json', appProperties = {} }) {
  const boundary = `marcx${crypto.randomBytes(8).toString('hex')}`;
  const meta = { name, mimeType, parents: parent ? [parent] : undefined, appProperties };
  const binary = Buffer.isBuffer(content);
  const head =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mimeType}${binary ? '' : '; charset=UTF-8'}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = binary ? Buffer.concat([Buffer.from(head), content, Buffer.from(tail)]) : head + content + tail;
  const res = await driveFetch(
    `${config.driveUpload}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,modifiedTime,webViewLink,appProperties`,
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }
  );
  return res.json();
}

/** Replaces the content of an existing file. */
export async function updateFile(id, content, mimeType = 'application/json') {
  const res = await driveFetch(
    `${config.driveUpload}/files/${encodeURIComponent(id)}?uploadType=media&supportsAllDrives=true&fields=id,name,modifiedTime`,
    { method: 'PATCH', headers: { 'Content-Type': Buffer.isBuffer(content) ? mimeType : `${mimeType}; charset=UTF-8` }, body: content }
  );
  return res.json();
}
