// HTTP API for MARCX ERP. One handler serves every /api/* route (Vercel function and local dev server).
import { hashPassword, issueToken, safeEqual, verifyToken } from './auth.js';
import { config, googleCredentialsKind, storageMode } from './config.js';
import { Repo, sanitize } from './repo.js';
import { getStorage } from './storage.js';
import { can } from '../src/lib/access.js';
import { createSeedData } from '../src/lib/seed.js';

const MAX_BODY = 8 * 1024 * 1024;
const httpError = (status, message) => Object.assign(new Error(message), { status });

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && !(req.body instanceof Uint8Array)) {
    return typeof req.body === 'string' ? (req.body ? JSON.parse(req.body) : {}) : req.body;
  }
  if (req.body instanceof Uint8Array) return req.body.length ? JSON.parse(Buffer.from(req.body).toString('utf8')) : {};
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw httpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, 'Body must be JSON');
  }
}

function repo() {
  const storage = getStorage();
  if (!storage) throw httpError(503, 'Storage is not configured. Set the Google Drive environment variables.');
  return new Repo(storage);
}

async function currentUser(req, r) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = verifyToken(token);
  if (!session) throw httpError(401, 'Your session has ended. Please sign in again.');
  const user = (await r.users()).find((u) => u.id === session.uid);
  if (!user || !user.active) throw httpError(401, 'This login is switched off.');
  return user;
}

const publicUser = ({ pass, ...u }) => u;

function stamp(name, ext) {
  return `MARCX-${name}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`;
}

/** Route table: [method, pattern, handler]. Patterns use :params. */
const routes = [
  ['GET', '/health', async () => {
    const mode = storageMode();
    const out = {
      ok: true,
      storage: mode,
      credentials: googleCredentialsKind() || null,
      configured: (mode === 'drive' || mode === 'file') && !!config.sessionSecret,
      sessionSecret: !!config.sessionSecret,
      time: new Date().toISOString(),
    };
    if (out.configured) {
      try {
        const info = await getStorage().info();
        out.folder = { name: info.folderName, link: info.folderLink };
      } catch (e) {
        out.configured = false;
        out.error = e.message;
      }
    }
    return out;
  }],

  ['POST', '/auth/login', async ({ body }) => {
    const r = repo();
    const { state, rev } = await r.loadState(); // creates the company data on first run
    const needle = String(body.login || '').trim().toLowerCase();
    const user = (state.users || []).find((u) =>
      [u.username, u.email, u.phone].filter(Boolean).map((v) => String(v).toLowerCase()).includes(needle)
    );
    if (!user) throw httpError(401, 'No user with that username, email or mobile');
    if (!user.active) throw httpError(403, 'This user is switched off. Ask an owner to activate it.');
    if (!safeEqual(hashPassword(String(body.password || '')), user.pass)) throw httpError(401, 'Wrong password');
    return { token: issueToken(user), user: publicUser(user), state: sanitize(state, user), rev };
  }],

  ['GET', '/auth/me', async ({ req }) => {
    const user = await currentUser(req, repo());
    return { user: publicUser(user) };
  }],

  ['GET', '/data', async ({ req }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const { state, rev, updatedAt, updatedBy } = await r.loadState();
    return { state: sanitize(state, user), rev, updatedAt, updatedBy };
  }],

  ['GET', '/revision', async ({ req }) => {
    const r = repo();
    await currentUser(req, r);
    const meta = await r.meta();
    return { rev: meta?.rev || 0, updatedAt: meta?.updatedAt || null, updatedBy: meta?.updatedBy || null };
  }],

  ['POST', '/sync', async ({ req, body }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const before = (await r.meta())?.rev || 0;
    const result = await r.applyOps(user, body.ops || [], body.meta || {});
    // conflict hint: someone else saved since this browser last loaded
    return { ...result, behind: Number.isInteger(body.baseRev) && body.baseRev < before };
  }],

  // ---- REST record API: create / read / update / delete ----
  ['GET', '/records/:collection', async ({ req, params }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const rows = sanitize(state, user)[params.collection];
    if (!rows) throw httpError(404, `No collection "${params.collection}"`);
    return { collection: params.collection, count: rows.length, records: rows };
  }],
  ['GET', '/records/:collection/:id', async ({ req, params }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const { state } = await r.loadState();
    const record = (sanitize(state, user)[params.collection] || []).find((x) => x.id === params.id);
    if (!record) throw httpError(404, 'Record not found');
    return { record };
  }],
  ['POST', '/records/:collection', async ({ req, params, body }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const record = body.record || body;
    if (!record.id) record.id = `${params.collection.slice(0, 2).toUpperCase()}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const existing = ((await r.storage.read(params.collection)) || []).some((x) => x.id === record.id);
    if (existing) throw httpError(409, `A record with id "${record.id}" already exists`);
    const { rev } = await r.applyOps(user, [{ op: 'create', collection: params.collection, id: record.id, record }]);
    return { status: 201, body: { record, rev } };
  }],
  ['PUT', '/records/:collection/:id', async ({ req, params, body }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const record = { ...(body.record || body), id: params.id };
    const rows = (await r.storage.read(params.collection)) || [];
    if (!rows.some((x) => x.id === params.id)) throw httpError(404, 'Record not found');
    const { rev } = await r.applyOps(user, [{ op: 'update', collection: params.collection, id: params.id, record }]);
    return { record, rev };
  }],
  ['PATCH', '/records/:collection/:id', async ({ req, params, body }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const rows = (await r.storage.read(params.collection)) || [];
    const current = rows.find((x) => x.id === params.id);
    if (!current) throw httpError(404, 'Record not found');
    const record = { ...current, ...(body.record || body), id: params.id };
    const { rev } = await r.applyOps(user, [{ op: 'update', collection: params.collection, id: params.id, record }]);
    return { record: params.collection === 'users' ? publicUser(record) : record, rev };
  }],
  ['DELETE', '/records/:collection/:id', async ({ req, params }) => {
    const r = repo();
    const user = await currentUser(req, r);
    const rows = (await r.storage.read(params.collection)) || [];
    if (!rows.some((x) => x.id === params.id)) throw httpError(404, 'Record not found');
    const { rev } = await r.applyOps(user, [{ op: 'delete', collection: params.collection, id: params.id }]);
    return { deleted: params.id, rev };
  }],

  // ---- owner tools ----
  ['GET', '/admin/export', async ({ req }) => {
    const r = repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner can export everything');
    const { state, rev } = await r.loadState();
    const backup = { format: 'MARCX_ERP_BACKUP', version: 1, createdAt: new Date().toISOString(), rev, data: state };
    const saved = await r.storage.saveFile('backup', stamp('backup', 'json'), JSON.stringify(backup, null, 1), 'application/json');
    return { backup, saved };
  }],
  ['POST', '/admin/import', async ({ req, body }) => {
    const r = repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner can restore a backup');
    const data = body?.format === 'MARCX_ERP_BACKUP' ? body.data : body?.data || body;
    if (!data || data.version !== 5 || !Array.isArray(data.users) || !data.users.some((u) => u.role === 'owner' && u.active && u.pass)) {
      throw httpError(400, 'Not a compatible MARCX v5 data snapshot (it needs an active owner with a password).');
    }
    const { state: current } = await r.loadState();
    await r.storage.saveFile('backup', stamp('before-restore', 'json'), JSON.stringify({ format: 'MARCX_ERP_BACKUP', version: 1, createdAt: new Date().toISOString(), data: current }, null, 1), 'application/json');
    const meta = await r.writeState(data, user.name);
    return { rev: meta.rev };
  }],
  ['POST', '/admin/reset', async ({ req }) => {
    const r = repo();
    const user = await currentUser(req, r);
    if (!can(user, 'settings', 'full')) throw httpError(403, 'Only an owner can reset the data');
    const { state: current } = await r.loadState();
    await r.storage.saveFile('backup', stamp('before-reset', 'json'), JSON.stringify({ format: 'MARCX_ERP_BACKUP', version: 1, createdAt: new Date().toISOString(), data: current }, null, 1), 'application/json');
    const meta = await r.writeState(createSeedData(), user.name);
    return { rev: meta.rev };
  }],

  ['POST', '/exports', async ({ req, body }) => {
    const r = repo();
    await currentUser(req, r);
    const name = String(body.name || 'export.csv').replace(/[\\/]/g, '_').slice(0, 120);
    const content = String(body.content || '');
    if (content.length > MAX_BODY) throw httpError(413, 'Export is too large');
    const saved = await r.storage.saveFile('export', name, content, body.mime || 'text/csv');
    return { saved };
  }],
];

const compiled = routes.map(([method, pattern, fn]) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}/?$`);
  return { method, re, keys, fn };
});

/** Resolves the API sub-path from either /api/<path> or a rewrite's ?__path=<path>. */
function apiPath(req) {
  const url = new URL(req.url, 'http://local');
  const rewritten = url.searchParams.get('__path');
  if (rewritten !== null) return `/${rewritten.replace(/^\/+/, '')}`;
  return url.pathname.replace(/^\/api/, '') || '/';
}

export async function handle(req, res) {
  try {
    const path = apiPath(req);
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (method === 'OPTIONS') return send(res, 204, {});
    let matchedPath = false;
    for (const route of compiled) {
      const m = path.match(route.re);
      if (!m) continue;
      matchedPath = true;
      if (route.method !== method) continue;
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await readBody(req) : {};
      const out = await route.fn({ req, params, body });
      if (out && out.status && out.body) return send(res, out.status, out.body);
      return send(res, 200, out);
    }
    throw httpError(matchedPath ? 405 : 404, matchedPath ? 'Method not allowed' : `No API route ${path}`);
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500) console.error('[api]', e);
    send(res, status, { error: e.message || 'Server error' });
  }
}
