// Encrypted settings vault for the Google connection made from inside the app (Connect Google Drive).
// On Vercel it lives in a private Vercel Blob store (BLOB_READ_WRITE_TOKEN); locally in DATA_DIR.
// Contents are AES-256-GCM encrypted with a key derived from SESSION_SECRET.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

const NAME = 'marcx-vault/google.enc';
let cache = null; // { at, value }

const key = () => {
  if (!config.sessionSecret) throw Object.assign(new Error('SESSION_SECRET is not set on the server.'), { status: 503 });
  return crypto.createHash('sha256').update(`marcx-vault:${config.sessionSecret}`).digest();
};

function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}

function decrypt(text) {
  const raw = Buffer.from(text, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
}

/** 'blob' on Vercel with a Blob store, 'file' for local development, '' when unavailable. */
export function vaultKind() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  if ((process.env.STORAGE || '').toLowerCase() === 'file' || process.env.VAULT === 'file') return 'file';
  return '';
}

async function readRaw() {
  const kind = vaultKind();
  if (kind === 'blob') {
    const { get } = await import('@vercel/blob');
    const res = await get(NAME, { access: 'private', useCache: false }).catch((e) => {
      if (e?.name === 'BlobNotFoundError' || /not.?found/i.test(e?.message || '')) return null;
      throw e;
    });
    if (!res || res.statusCode !== 200) return null;
    return new Response(res.stream).text();
  }
  if (kind === 'file') {
    try {
      return await fs.readFile(path.resolve(config.dataDir, 'vault-google.enc'), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  return null;
}

export async function readVault() {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  const raw = await readRaw();
  let value = null;
  if (raw) {
    try {
      value = decrypt(raw);
    } catch {
      value = null; // SESSION_SECRET changed: the connection has to be made again
    }
  }
  cache = { at: Date.now(), value };
  return value;
}

export async function writeVault(value) {
  const kind = vaultKind();
  if (!kind) throw Object.assign(new Error('No place to keep the Google connection. Add a Vercel Blob store to the project.'), { status: 503 });
  const text = encrypt(value);
  if (kind === 'blob') {
    const { put } = await import('@vercel/blob');
    await put(NAME, text, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'text/plain' });
  } else {
    await fs.mkdir(path.resolve(config.dataDir), { recursive: true });
    await fs.writeFile(path.resolve(config.dataDir, 'vault-google.enc'), text);
  }
  cache = { at: Date.now(), value };
}

export function clearVaultCache() {
  cache = null;
}
