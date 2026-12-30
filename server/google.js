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
    const err = new DriveError(message, res.status === 404 ? 404 : 502, detail);
    err.http = res.status; // what Google really answered (409 = this id is already taken)
    throw err;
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
      fields: 'nextPageToken,files(id,name,mimeType,parents,createdTime,modifiedTime,size,appProperties,webViewLink)',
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
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,webViewLink,trashed,modifiedTime&supportsAllDrives=true`);
  return res.json();
}
/** A Google Doc or Sheet in another format (a Sheet as .xlsx). */
export async function exportFile(id, mimeType) {
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(mimeType)}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Finds a folder by its marcx app property (or name) inside a parent; creates it when missing. */
/**
 * Finds or makes a folder. Two servers can start at the same moment and both make it: then everybody uses the
 * oldest one, and the one made last (still empty) goes to the bin.
 */
export async function ensureFolder(name, { parent = '', role = '' } = {}) {
  const clauses = [`mimeType='${FOLDER_MIME}'`];
  clauses.push(role ? `appProperties has { key='marcx' and value='${q(role)}' }` : `name='${q(name)}'`);
  if (parent) clauses.push(`'${q(parent)}' in parents`);
  const oldest = (list) => list.sort((a, b) => String(a.createdTime).localeCompare(String(b.createdTime)) || String(a.id).localeCompare(String(b.id)))[0];
  const query = clauses.join(' and ');
  const found = oldest(await listFiles(query));
  if (found) return found;
  const meta = { name, mimeType: FOLDER_MIME, appProperties: role ? { marcx: role } : {} };
  if (parent) meta.parents = [parent];
  const res = await driveFetch(`${config.driveApi}/files?supportsAllDrives=true&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  });
  const made = await res.json();
  const first = oldest(await listFiles(query));
  if (!first || first.id === made.id) return made;
  await trashFile(made.id).catch(() => null);
  return first;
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
export async function createFile({ id, name, parent, content, mimeType = 'application/json', contentType = mimeType, appProperties = {} }) {
  const boundary = `marcx${crypto.randomBytes(8).toString('hex')}`;
  const meta = { id: id || undefined, name, mimeType, parents: parent ? [parent] : undefined, appProperties };
  const binary = Buffer.isBuffer(content);
  const head =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${contentType}${binary ? '' : '; charset=UTF-8'}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = binary ? Buffer.concat([Buffer.from(head), content, Buffer.from(tail)]) : head + content + tail;
  const res = await driveFetch(
    `${config.driveUpload}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,size,parents,modifiedTime,webViewLink,appProperties`,
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }
  );
  return res.json();
}

/**
 * Google Drive's own text reader: the picture becomes a temporary Google Doc, its text is taken and the Doc is
 * deleted at once. Free, and the picture never leaves the company's Google account.
 */
export async function ocrImage(buffer, mime, parent) {
  const boundary = `marcx${crypto.randomBytes(8).toString('hex')}`;
  const meta = { name: 'reading a screenshot (temporary)', mimeType: 'application/vnd.google-apps.document', parents: parent ? [parent] : undefined };
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const res = await driveFetch(`${config.driveUpload}/files?uploadType=multipart&supportsAllDrives=true&ocrLanguage=en&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  const { id } = await res.json();
  try {
    const out = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent('text/plain')}`);
    return (await out.text()).replace(/^\uFEFF/, '');
  } finally {
    await deleteFile(id).catch((e) => console.error('[ocr] temporary file', e.message));
  }
}

/** Replaces the content of an existing file. */
export async function updateFile(id, content, mimeType = 'application/json') {
  const res = await driveFetch(
    `${config.driveUpload}/files/${encodeURIComponent(id)}?uploadType=media&supportsAllDrives=true&fields=id,name,modifiedTime`,
    { method: 'PATCH', headers: { 'Content-Type': Buffer.isBuffer(content) ? mimeType : `${mimeType}; charset=UTF-8` }, body: content }
  );
  return res.json();
}

// ---- ids reserved in advance: Drive creates a file with a given id only once (the second try answers 409) ----
let idPool = [];
/** A fresh Drive file id that nobody has used yet. */
export async function newFileId() {
  if (!idPool.length) {
    const res = await driveFetch(`${config.driveApi}/files/generateIds?count=20&space=drive`);
    idPool = (await res.json()).ids || [];
  }
  const id = idPool.shift();
  if (!id) throw new DriveError('Google Drive did not give a file id', 502);
  return id;
}
export const dropIdPool = () => (idPool = []);

/** Moves and / or renames a file. */
export async function moveFile(id, { to, from, name } = {}) {
  const params = new URLSearchParams({ supportsAllDrives: 'true', fields: 'id,name,parents,webViewLink' });
  if (to) params.set('addParents', to);
  if (from) params.set('removeParents', from);
  const res = await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?${params}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(name ? { name } : {}),
  });
  return res.json();
}

/** Puts a file in the Drive bin (Google empties the bin after 30 days). */
export async function trashFile(id) {
  await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

/** Removes a file at once. Only used for the short-lived save journal. */
export async function deleteFile(id) {
  await driveFetch(`${config.driveApi}/files/${encodeURIComponent(id)}?supportsAllDrives=true`, { method: 'DELETE' });
}

/** Space used on the whole Google account: { limit, usage, usageInDrive } in bytes (limit 0 = unlimited). */
export async function storageQuota() {
  const res = await driveFetch(`${config.driveApi}/about?fields=storageQuota,user(emailAddress)`);
  const body = await res.json();
  const q = body.storageQuota || {};
  return { limit: +q.limit || 0, usage: +q.usage || 0, usageInDrive: +q.usageInDrive || 0, account: body.user?.emailAddress || '' };
}

let account = '';
/** The e-mail address of the connected Google account. */
export async function accountOf() {
  account ||= (await storageQuota()).account;
  return account;
}

// ---- big files (PDF up to 5 MB) are sent in pieces, because one request to the app may carry 4.5 MB ----
export async function startUpload({ name, parent, mimeType, size, appProperties = {} }) {
  const res = await driveFetch(`${config.driveUpload}/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,size,webViewLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(size) },
    body: JSON.stringify({ name, mimeType, parents: parent ? [parent] : undefined, appProperties }),
  });
  const url = res.headers.get('location');
  if (!url) throw new DriveError('Google Drive did not start the upload', 502);
  return url;
}
/** Sends one piece. Returns null while more is expected, or the finished file. */
export async function uploadPiece(url, piece, start, total) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Length': String(piece.length), 'Content-Range': `bytes ${start}-${start + piece.length - 1}/${total}` },
    body: piece,
    redirect: 'manual',
  });
  if (res.status === 308) return null;
  if (!res.ok) throw new DriveError(`Upload failed (${res.status})`, 502, await res.text().catch(() => ''));
  return res.json();
}
