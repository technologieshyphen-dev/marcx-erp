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
  uploadBill: (payload) => request('POST', '/attachments', { body: payload, timeout: 90000 }),
  uploadDoc: (payload) => request('POST', '/documents', { body: payload, timeout: 90000 }),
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

/** Fetches a bill photo with the sign-in token and returns an object URL for <img>/<a>. */
export async function billUrl(id) {
  const token = tokenStore.get();
  const res = await fetch(`/api/attachments/${encodeURIComponent(id)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error('Could not open the bill photo');
  return URL.createObjectURL(await res.blob());
}

/** Shrinks a phone photo (max 1600 px, JPEG) before upload. PDFs go as they are. */
export async function prepareBill(file) {
  if (file.type === 'application/pdf') {
    const b64 = await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(',')[1]);
      r.onerror = no;
      r.readAsDataURL(file);
    });
    return { mime: 'application/pdf', data: b64, name: file.name };
  }
  const img = await createImageBitmap(file);
  // Aim for about 1 MB or less: shrink further if a photo is still big.
  let out = '';
  for (const [side, q] of [[1600, 0.82], [1400, 0.72], [1200, 0.62], [1000, 0.55]]) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    out = canvas.toDataURL('image/jpeg', q).split(',')[1];
    if (out.length * 0.75 <= 1024 * 1024) break;
  }
  return { mime: 'image/jpeg', data: out, name: file.name };
}

/** Opens a purchase document (photo / PDF) with the sign-in token; returns an object URL. */
export async function docUrl(fileId) {
  const token = tokenStore.get();
  const res = await fetch(`/api/documents/${encodeURIComponent(fileId)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(res.status === 404 ? 'File not found or not yours to see' : 'Could not open the file');
  return URL.createObjectURL(await res.blob());
}
