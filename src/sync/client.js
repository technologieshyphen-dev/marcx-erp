// Browser client for the MARCX ERP API (Google Drive backed). All calls return parsed JSON or throw ApiError.

const TOKEN_KEY = 'marcx-token';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export const tokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  },
  set(token) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
  },
};

async function request(method, path, { body, token = tokenStore.get(), timeout = 45000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new ApiError(e.name === 'AbortError' ? 'The server took too long to answer.' : 'Cannot reach the server.', 0);
  } finally {
    clearTimeout(timer);
  }
  const type = res.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new ApiError('The API is not available on this host.', res.status || 0);
  const data = await res.json();
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

/** Downloads the full Excel workbook (owners and accountant). */
export async function downloadExcel() {
  const res = await fetch('/api/excel', { headers: { Authorization: `Bearer ${tokenStore.get()}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.error || `Download failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'MARCX-ERP.xlsx';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const api = {
  health: () => request('GET', '/health', { token: '', timeout: 20000 }),
  login: (login, password) => request('POST', '/auth/login', { body: { login, password }, token: '' }),
  people: () => request('GET', '/auth/people', { token: '', timeout: 20000 }),
  recover: (payload) => request('POST', '/auth/recover', { body: payload, token: '' }),
  verify: (challenge, code) => request('POST', '/auth/verify', { body: { challenge, code }, token: '' }),
  setup: (payload) => request('POST', '/setup', { body: payload, token: '', timeout: 90000 }),
  data: () => request('GET', '/data'),
  revision: () => request('GET', '/revision', { timeout: 20000 }),
  sync: (payload) => request('POST', '/sync', { body: payload }),
  exportAll: () => request('GET', '/admin/export'),
  importAll: (backup) => request('POST', '/admin/import', { body: backup }),
  googleConnect: (payload) => request('POST', '/google/connect', { body: payload }),
  system: () => request('GET', '/system', { timeout: 30000 }),
  startReal: (payload) => request('POST', '/start', { body: payload, timeout: 90000 }),
  storage: () => request('GET', '/storage', { timeout: 60000 }),
  backups: () => request('GET', '/backups', { timeout: 30000 }),
  backupNow: (payload) => request('POST', '/backups', { body: payload, timeout: 90000 }),
  testBackup: (id) => request('POST', `/backups/${encodeURIComponent(id)}/test`, { body: {}, timeout: 90000 }),
  arrange: () => request('POST', '/storage/arrange', { body: {}, timeout: 70000 }),
  sharePdf: (payload) => request('POST', '/pdf/share', { body: payload }),
  shareDocs: (payload) => request('POST', '/documents/share', { body: payload }),
  saveExport: (name, content, mime) => request('POST', '/exports', { body: { name, content, mime } }),
};

let serverMode = false;
export const setServerMode = (on) => (serverMode = on);
export const isServerMode = () => serverMode;

/** Copies a CSV the user downloads into the Drive "Exports" folder too (server mode only, best effort). */
export function saveExportCopy(name, content) {
  if (!serverMode || !tokenStore.get()) return;
  api.saveExport(name, content, 'text/csv').catch(() => {});
}

// ---------------------------------------------------------------------------------------------
// Files: photos are shrunk on the phone, big PDFs are sent in pieces, everything goes to Google Drive
// ---------------------------------------------------------------------------------------------
export const MAX_PDF = 5 * 1024 * 1024;
const PHOTO_TARGET = 450 * 1024; // about 300–500 KB per photo

const toBase64 = (blob) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => no(new Error('Could not read the file'));
    r.readAsDataURL(blob);
  });

/** Draws a photo on a canvas, never larger than `side`. */
export async function photoCanvas(file, side = 2000) {
  let img;
  try {
    img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This photo cannot be opened — use JPG or PNG');
  }
  const scale = Math.min(1, side / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  return canvas;
}

/** JPEG of about 300–500 KB from a canvas. */
export async function shrinkCanvas(canvas) {
  let best = null;
  for (const [side, q] of [[1800, 0.82], [1600, 0.76], [1400, 0.7], [1200, 0.64], [1000, 0.58]]) {
    const scale = Math.min(1, side / Math.max(canvas.width, canvas.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(canvas.width * scale));
    c.height = Math.max(1, Math.round(canvas.height * scale));
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    best = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
    if (best.size <= PHOTO_TARGET) break;
  }
  return best;
}

/** Gets a chosen file ready: { blob, mime, name, url } — photos shrunk, PDFs checked. */
export async function prepareFile(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')) {
    if (file.size > MAX_PDF) throw new Error(`${file.name}: a PDF can be 5 MB at most`);
    return { blob: file, mime: 'application/pdf', name: file.name, url: '' };
  }
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name || '')) throw new Error(`${file.name}: choose a photo (JPG / PNG) or a PDF`);
  const blob = await shrinkCanvas(await photoCanvas(file));
  return { blob, mime: 'image/jpeg', name: file.name || 'photo.jpg', url: URL.createObjectURL(blob) };
}

/**
 * Uploads a prepared file. target: { kind: 'purchase', pb } · { kind: 'kyc', contact, pb } ·
 * { kind: 'receipt', date } · { kind: 'expense', date }. → { id, name, mime, size, masked? }
 */
export async function uploadFile({ target, type, file, masked, onProgress }) {
  const { blob, mime, name } = file;
  if (blob.size <= 2.8 * 1024 * 1024) {
    return request('POST', '/files', { body: { target, type, mime, name, masked, data: await toBase64(blob) }, timeout: 90000 });
  }
  const { ticket, piece } = await request('POST', '/files/start', { body: { target, type, mime, name, masked, size: blob.size }, timeout: 60000 });
  for (let at = 0; at < blob.size; at += piece) {
    const r = await request('POST', '/files/piece', { body: { ticket, start: at, data: await toBase64(blob.slice(at, at + piece)) }, timeout: 90000 });
    onProgress?.(Math.min(1, (at + piece) / blob.size));
    if (r.done) return r.saved;
  }
  throw new Error('The upload did not finish — try again');
}

async function openBlob(path) {
  const token = tokenStore.get();
  const res = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new ApiError(b.error || (res.status === 404 ? 'File not found or not yours to see' : 'Could not open the file'), res.status);
  }
  const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || '';
  return { blob: await res.blob(), name };
}

/** Opens a saved file (photo / PDF) with the sign-in token; returns an object URL. */
export const fileUrl = async (id) => URL.createObjectURL((await openBlob(`/files/${encodeURIComponent(id)}`)).blob);

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export async function downloadFile(id) {
  const f = await openBlob(`/files/${encodeURIComponent(id)}?download=1`);
  saveBlob(f.blob, f.name || 'file');
}
/** Invoice / challan / receipt / note / statement PDF. */
export async function downloadPdf(kind, id, range = {}) {
  const q = new URLSearchParams(Object.entries(range).filter(([, v]) => v));
  const f = await openBlob(`/pdf/${kind}/${encodeURIComponent(id)}${q.size ? `?${q}` : ''}`);
  saveBlob(f.blob, f.name || `${id}.pdf`);
}
export async function downloadBackup(id, name) {
  const f = await openBlob(`/backups/${encodeURIComponent(id)}/file?name=${encodeURIComponent(name)}`);
  saveBlob(f.blob, f.name || name);
}
