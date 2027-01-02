// Browser client for the MARCX ERP API (Google Drive backed). All calls return parsed JSON or throw ApiError.

const TOKEN_KEY = 'marcx-token';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const UNLOCK_KEY = 'marcx-unlock';
/**
 * A phone with a PIN keeps this key when the app is closed: { key, name, username, finger }. It opens the app only together with
 * the PIN or the fingerprint, which the server checks.
 */
export const unlockStore = {
  get() {
    try {
      return JSON.parse(localStorage.getItem(UNLOCK_KEY) || 'null');
    } catch {
      return null;
    }
  },
  set(v) {
    try {
      if (v) localStorage.setItem(UNLOCK_KEY, JSON.stringify({ ...unlockStore.get(), ...v }));
      else localStorage.removeItem(UNLOCK_KEY);
    } catch {}
  },
};

/** With a PIN the sign-in lives only as long as the app is open (sessionStorage); without one it stays on the phone. */
export const tokenStore = {
  get() {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || (unlockStore.get() ? '' : localStorage.getItem(TOKEN_KEY)) || '';
    } catch {
      return '';
    }
  },
  set(token) {
    try {
      const open = unlockStore.get() ? sessionStorage : localStorage;
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
      if (token) open.setItem(TOKEN_KEY, token);
    } catch {}
  },
};
/** Another tab of this app that is open hands its sign-in over, so that the PIN is not asked in every tab. */
const tabs = typeof window === 'undefined' || typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('marcx-open');
if (tabs)
  tabs.onmessage = ({ data }) => {
    if (data?.ask && sessionStorage.getItem(TOKEN_KEY)) tabs.postMessage({ token: tokenStore.get(), user: localStorage.getItem('marcx-session') });
  };
export const askOtherTabs = () =>
  new Promise((ok) => {
    if (!tabs) return ok('');
    const done = (v) => (tabs.removeEventListener('message', hear), clearTimeout(t), ok(v));
    const hear = ({ data }) => data?.token && done(data.token);
    const t = setTimeout(() => done(''), 250);
    tabs.addEventListener('message', hear);
    tabs.postMessage({ ask: 1 });
  });

/** A number of this phone or computer, made once. It tells the server whether the login was used here before. */
const DEVICE_KEY = 'marcx-device';
export const deviceId = () => {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) localStorage.setItem(DEVICE_KEY, (id = [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(16).padStart(2, '0')).join('')));
    return id;
  } catch {
    return '';
  }
};

/** Set by the store: saves a change that is still waiting for “Undo” before the server is asked for anything else. */
let settle = null;
export const setSettle = (fn) => (settle = fn);
const QUIET = /^\/(sync|revision|data|health|auth|system|ocr|ai|files|storage)/;

async function request(method, path, { body, token = tokenStore.get(), timeout = 45000, headers } = {}) {
  if (!QUIET.test(path)) await settle?.();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  const text = body !== undefined ? JSON.stringify(body) : undefined;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: text,
      // the app is being closed or left: let a small save finish by itself
      keepalive: document.visibilityState === 'hidden' && !!text && text.length < 60000,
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
  await settle?.();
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

/** The Money Master sheet as an Excel file, read by the server from its Google link (admins only). */
export async function fetchMoneySheet(link) {
  const res = await fetch('/api/moneysheet', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenStore.get()}` }, body: JSON.stringify({ link }) }).catch(() => {
    throw new ApiError('Cannot reach the server.', 0);
  });
  if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).error || `The sheet could not be read (${res.status})`, res.status);
  return res.arrayBuffer();
}

export const api = {
  health: () => request('GET', '/health', { timeout: 20000 }),
  /** more: { stay } — remember this phone for 30 days */
  login: (login, password, more = {}) => request('POST', '/auth/login', { body: { login, password, ...more, device: deviceId() }, token: '', timeout: 60000 }),
  newPass: (ticket, password, more = {}) => request('POST', '/auth/newpass', { body: { ticket, password, ...more, device: deviceId() }, token: '', timeout: 60000 }),
  logout: (more = {}) => request('POST', '/auth/logout', { body: { ...more, device: deviceId() }, timeout: 60000 }),
  changePassword: (payload) => request('POST', '/auth/password', { body: { ...payload, device: deviceId() }, timeout: 60000 }),
  /** Fingerprint or face: the phone keeps the key, the server only its other half. */
  passkeyLogin: async (more = {}) => {
    const { options, ticket } = await request('POST', '/auth/passkey/start', { body: {}, token: '' });
    const { startAuthentication } = await import('@simplewebauthn/browser');
    const response = await startAuthentication({ optionsJSON: options });
    return request('POST', '/auth/passkey', { body: { ticket, response, ...more, device: deviceId() }, token: '', timeout: 60000 });
  },
  /** The PIN of this phone: { pin } or { off: true } → { token, unlock? } */
  pin: (payload) => request('POST', '/auth/pin', { body: { ...payload, device: deviceId() }, timeout: 60000 }),
  unlock: (pin) => request('POST', '/auth/unlock', { body: { key: unlockStore.get()?.key, pin, device: deviceId() }, token: '', timeout: 60000 }),
  forgot: (login) => request('POST', '/auth/forgot', { body: { login }, token: '', timeout: 60000 }),
  newPassword: (payload) => request('POST', '/auth/reset', { body: { ...payload, device: deviceId() }, token: '', timeout: 60000 }),
  help: () => request('GET', '/auth/help', { token: '', timeout: 20000 }),
  passkeyAdd: async () => {
    const { options, ticket } = await request('POST', '/passkeys/start', { body: {} });
    const { startRegistration } = await import('@simplewebauthn/browser');
    const response = await startRegistration({ optionsJSON: options });
    return request('POST', '/passkeys', { body: { ticket, response, device: deviceId() }, timeout: 60000 });
  },
  passkeyRemove: (id) => request('POST', '/passkeys/remove', { body: { id }, timeout: 60000 }),
  sessions: (id) => request('GET', `/users/${encodeURIComponent(id)}/sessions`, { timeout: 30000 }),
  /** Users & roles (the owner): { user, password?, challenge, code } | { staff: [ids] } | { restore: id } */
  saveUser: (payload) => request('POST', '/users/save', { body: { ...payload, device: deviceId() }, timeout: 90000 }),
  userOff: (id) => request('POST', `/users/${encodeURIComponent(id)}/off`, { body: {}, timeout: 60000 }),
  userOn: (id, mail) => request('POST', `/users/${encodeURIComponent(id)}/on`, { body: mail, timeout: 60000 }),
  /** session: only that phone; without it every phone and computer */
  userSignOut: (id, session) => request('POST', `/users/${encodeURIComponent(id)}/signout`, { body: session ? { session } : {}, timeout: 60000 }),
  security: (payload) => request('POST', '/security', { body: payload, timeout: 60000 }),
  /** { mail: true }: the link goes to the saved address. Without it the link comes back, for WhatsApp or a QR code. */
  invite: (id, more = {}) => request('POST', `/users/${encodeURIComponent(id)}/invite`, { body: more, timeout: 60000 }),
  welcome: (token, more = {}) => request('POST', '/auth/invite', { body: { token, ...more, device: deviceId() }, token: '', timeout: 60000 }),
  mailLink: (login) => request('POST', '/auth/link', { body: { login }, token: '', timeout: 60000 }),
  useLink: (key, more = {}) => request('POST', '/auth/link/use', { body: { key, ...more, device: deviceId() }, token: '', timeout: 60000 }),
  museClient: () => request('POST', '/ai-apps/client', { body: {} }),
  stopAi: () => request('POST', '/ai-apps/stop', { body: {}, timeout: 60000 }),
  people: () => request('GET', '/auth/people', { token: '', timeout: 20000 }),
  recover: (payload) => request('POST', '/auth/recover', { body: payload, token: '' }),
  verify: (challenge, code, more = {}) => request('POST', '/auth/verify', { body: { challenge, code, ...more, device: deviceId() }, token: '', timeout: 60000 }),
  setup: (payload) => request('POST', '/setup', { body: payload, token: '', timeout: 90000 }),
  data: () => request('GET', '/data'),
  /** idle: seconds since somebody last touched the app here */
  revision: (idle = 0) => request('GET', '/revision', { timeout: 20000, headers: { 'X-Idle': String(Math.round(idle)) } }),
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
  /** The same screenshot read by Google Drive. It must never hold up the form, so it gets 14 seconds. */
  ocr: async (blob) => request('POST', '/ocr', { body: { data: await toBase64(blob) }, timeout: 14000 }),
  docType: (id, payload) => request('POST', `/documents/${encodeURIComponent(id)}/type`, { body: payload, timeout: 60000 }),
  docEdit: (id, payload) => request('POST', `/documents/${encodeURIComponent(id)}/edit`, { body: payload, timeout: 60000 }),
  attendance: (action) => request('POST', '/attendance', { body: { action }, timeout: 40000 }),
  saveOpening: (payload) => request('POST', '/opening', { body: payload, timeout: 90000 }),
  live: (payload) => request('POST', '/live', { body: payload, timeout: 110000 }),
  reports: () => request('GET', '/reports', { timeout: 30000 }),
  saveReport: (period) => request('POST', '/reports', { body: { period }, timeout: 110000 }),
  sendCode: (purpose) => request('POST', '/codes', { body: { purpose }, timeout: 60000 }),
  deletedSheet: () => request('GET', '/deleted-sheet'),
  makeDeletedSheet: () => request('POST', '/deleted-sheet', { body: {}, timeout: 90000 }),
  mailAgain: (id) => request('POST', '/mail/again', { body: { id }, timeout: 60000 }),
  mailInfo: () => request('GET', '/mail-info'),
  /** { staff, period } or { advance: id } → { sentTo } */
  mailSlip: (payload) => request('POST', '/mail/slip', { body: payload, timeout: 60000 }),
  remove: (payload) => request('POST', '/remove', { body: payload, timeout: 90000 }),
  restoreBin: (id) => request('POST', `/bin/${encodeURIComponent(id)}/restore`, { body: {}, timeout: 90000 }),
  decide: (payload) => request('POST', '/changes/decide', { body: payload, timeout: 90000 }),
  reset: (payload) => request('POST', '/reset', { body: payload, timeout: 110000 }),
  readPhoto: async (payload, blob) => request('POST', '/ai/read', { body: { ...payload, data: await toBase64(blob) }, timeout: 58000 }),
  aiStatus: () => request('GET', '/ai/status', { timeout: 30000 }),
  whatsapp: () => request('GET', '/whatsapp', { timeout: 40000 }),
  whatsappDo: (payload) => request('POST', '/whatsapp', { body: payload, timeout: 60000 }),
  priceSheet: () => request('GET', '/prices/sheet', { timeout: 30000 }),
  priceSheetDo: (payload) => request('POST', '/prices/sheet', { body: payload, timeout: 90000 }),
  sharePdf: (payload) => request('POST', '/pdf/share', { body: payload }),
  known: (body) => request('POST', '/known', { body, timeout: 15000 }),
  ownChange: (body) => request('POST', '/own/change', { body, timeout: 45000 }),
  mailProforma: (id, to) => request('POST', '/mail/proforma', { body: { id, to }, timeout: 45000 }),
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
const PHOTO_MAX = 500 * 1024; // photos are saved with 300–500 KB
const PHOTO_SIDE = 1600; // the long side never goes below this, so small print stays readable
/** Smaller than this and nobody can read a bill in it. */
const TOO_SMALL_KB = 50;
const TOO_SMALL_SIDE = 1000;
const BLURRED = 14;
export const UNCLEAR = 'Photo too small or unclear – take again';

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

/**
 * JPEG of about 300–500 KB from a canvas: long side 2000 down to 1600 px, quality 0.8 down to 0.7
 * (0.9 when the picture is so simple that it still stays small).
 * A very detailed photo may stay a little larger rather than become unreadable.
 */
export async function shrinkCanvas(canvas) {
  let best = null;
  const long = Math.max(canvas.width, canvas.height);
  for (const [side, q] of [[2000, 0.9], [2000, 0.8], [1800, 0.78], [PHOTO_SIDE, 0.78], [PHOTO_SIDE, 0.75], [PHOTO_SIDE, 0.7]]) {
    if (side > long && side > PHOTO_SIDE) continue;
    const scale = Math.min(1, side / long);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(canvas.width * scale));
    c.height = Math.max(1, Math.round(canvas.height * scale));
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    best = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
    if (best.size <= PHOTO_MAX) break;
  }
  return best;
}

/** Is there anything sharp in the picture? The strongest edges of a blurred photo are weak. → 0 … about 255 */
export function sharpness(canvas) {
  const w = 700;
  const h = Math.max(1, Math.round((canvas.height / canvas.width) * w));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const grey = (i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  const hist = new Uint32Array(256);
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      const v = Math.min(255, Math.abs(4 * grey(i) - grey(i - 4) - grey(i + 4) - grey(i - w * 4) - grey(i + w * 4)));
      hist[v | 0]++;
      n++;
    }
  // the value that the sharpest 1% of all points reach
  let left = n * 0.01;
  for (let v = 255; v > 0; v--) if ((left -= hist[v]) <= 0) return v;
  return 0;
}
/** Gets a chosen file ready: { blob, mime, name, url } — photos shrunk, PDFs checked. */
export async function prepareFile(file, { strict = false } = {}) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')) {
    if (file.size > MAX_PDF) throw new Error(`${file.name}: a PDF can be 5 MB at most`);
    return { blob: file, mime: 'application/pdf', name: file.name, url: '' };
  }
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name || '')) throw new Error(`${file.name}: choose a photo (JPG / PNG) or a PDF`);
  const canvas = await photoCanvas(file);
  const blob = await shrinkCanvas(canvas);
  const kb = blob.size / 1024;
  const side = Math.max(canvas.width, canvas.height);
  const sharp = sharpness(canvas);
  // `strict`: bills, ID and other papers that must be readable (a payment screenshot is smaller by nature)
  const bad = side < TOO_SMALL_SIDE || kb < TOO_SMALL_KB || sharp < BLURRED;
  if (strict && bad) throw Object.assign(new Error(`${UNCLEAR} (${Math.round(kb)} KB, ${side} px${sharp < BLURRED ? ', blurred' : ''})`), { unclear: true, url: URL.createObjectURL(blob) });
  return { blob, mime: 'image/jpeg', name: file.name || 'photo.jpg', url: URL.createObjectURL(blob), side, sharp };
}

/**
 * Uploads a prepared file. target: { kind: 'purchase', pb } · { kind: 'kyc', contact, pb } ·
 * { kind: 'receipt', date } · { kind: 'expense', date }. → { id, name, mime, size, masked? }
 */
export async function uploadFile({ target, type, typeName, file, masked, onProgress }) {
  const { blob, mime, name } = file;
  if (blob.size <= 2.8 * 1024 * 1024) {
    return request('POST', '/files', { body: { target, type, typeName, mime, name, masked, data: await toBase64(blob) }, timeout: 90000 });
  }
  const { ticket, piece } = await request('POST', '/files/start', { body: { target, type, typeName, mime, name, masked, size: blob.size }, timeout: 60000 });
  for (let at = 0; at < blob.size; at += piece) {
    const r = await request('POST', '/files/piece', { body: { ticket, start: at, data: await toBase64(blob.slice(at, at + piece)) }, timeout: 90000 });
    onProgress?.(Math.min(1, (at + piece) / blob.size));
    if (r.done) return r.saved;
  }
  throw new Error('The upload did not finish — try again');
}

async function openBlob(path) {
  if (!QUIET.test(path)) await settle?.();
  const token = tokenStore.get();
  const res = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new ApiError(b.error || (res.status === 404 ? 'File not found or not yours to see' : 'Could not open the file'), res.status);
  }
  const head = res.headers.get('content-disposition') || '';
  const full = head.match(/filename\*=UTF-8''([^;]+)/)?.[1];
  const name = full ? decodeURIComponent(full) : head.match(/filename="([^"]+)"/)?.[1] || '';
  return { blob: await res.blob(), name };
}

/** A file the server makes from what is asked (month reports). → { blob, name } */
export async function requestFile(path, body) {
  await settle?.();
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenStore.get()}` }, body: JSON.stringify(body) });
  if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).error || 'The file could not be made', res.status);
  return { blob: await res.blob(), name: (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || '' };
}

/** A saved file → { blob, name }. `download`: written to the audit log as a download when it is an ID file. */
export const fetchFile = (id, { download = false } = {}) => openBlob(`/files/${encodeURIComponent(id)}${download ? '?download=1' : ''}`);
export const fetchPdf = (kind, id) => openBlob(`/pdf/${kind}/${encodeURIComponent(id)}`);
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
