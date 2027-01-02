// AI connection (Claude, Muse and others): an MCP server at /api/mcp (Streamable HTTP, JSON responses) with OAuth 2.1 sign-in
// using the same ERP logins and permissions. Every write becomes a draft / proforma / pending entry that
// the user confirms in the app (Approvals → Confirm); nothing is posted to the books directly.
import crypto from 'node:crypto';
import { can, canAdd, isAdmin, seesCost, seesInvestors, teamsOf } from '../src/lib/access.js';
import { codesOf, findBySku } from '../src/lib/sku.js';
import { accountForMode } from '../src/lib/money.js';
import { saveProforma } from '../src/lib/proforma.js';
import * as A from '../src/lib/actions.js';
import { requestChange } from '../src/lib/approvals.js';
import { CAPITAL_KINDS } from '../src/lib/capital.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { partyBook } from '../src/lib/party.js';
import { shownIn } from '../src/lib/names.js';
import { buyName } from '../src/lib/series.js';
import { diffState } from '../src/sync/diff.js';
import { renameDeep } from '../src/sync/renumber.js';
import { AADHAAR_TYPES, isKycType, kycDocs, maskId, normalizeId } from '../src/lib/kyc.js';
import { assertRoom } from './backup.js';
import { saveUpload } from './files.js';
import { issueAccessToken, readData, signData } from './auth.js';
import { canSeePurchase, redactFor } from './policy.js';

const VERSION = '3.0.0';
const PROTOCOL = '2025-06-18';
const MAX_ROWS = 200;
const RATE = { perMinute: 40 };
const hits = new Map();

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const b64url = (buf) => Buffer.from(buf).toString('base64url');

function originOf(req) {
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http')).split(',')[0];
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0];
  return `${proto}://${host}`;
}

function rateLimit(key) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
  if (list.length >= RATE.perMinute) {
    const e = new Error('Too many requests from this AI connection — wait a minute.');
    e.status = 429;
    throw e;
  }
  list.push(now);
  hits.set(key, list);
}

// ---------------------------------------------------------------------------------------------
// OAuth 2.1 (authorization code + PKCE, dynamic client registration) — stateless signed values
// ---------------------------------------------------------------------------------------------
function metadata(req) {
  const o = originOf(req);
  return {
    issuer: o,
    authorization_endpoint: `${o}/api/oauth/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['erp'],
  };
}
const resourceMeta = (req) => ({
  resource: `${originOf(req)}/api/mcp`,
  authorization_servers: [originOf(req)],
  bearer_methods_supported: ['header'],
  scopes_supported: ['erp'],
  resource_name: 'MARCX ERP',
});

function readClient(clientId) {
  const c = readData(clientId);
  return c && c.typ === 'client' ? c : null;
}

/** Which assistant it is, by the address the sign-in goes back to: a name alone can be made up. */
const APPS = [[/(^|\.)claude\.(ai|com)$/, 'Claude'], [/(^|\.)(muse\.ai|agent\.meta\.ai)$/, 'Muse'], [/(^|\.)(chatgpt|openai)\.com$/, 'ChatGPT']];
function appOf(uri, name = '') {
  const host = new URL(uri).hostname;
  const known = APPS.find(([re]) => re.test(host))?.[1];
  if (known) return known;
  const own = String(name).replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 30);
  return ['localhost', '127.0.0.1'].includes(host) ? own || 'AI app' : `${own || 'AI app'} (${host})`;
}
/** The client id is a signed copy of what was registered (RFC 7591), so nothing has to be stored. It is not a secret. */
export function makeClient(name, uris) {
  const clientId = signData({ typ: 'client', cid: crypto.randomBytes(8).toString('hex'), name, redirect_uris: uris }, 5 * 365 * 24 * 3600_000);
  return { client_id: clientId, client_name: name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
}

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef2fb;font:15px system-ui,-apple-system,Segoe UI,sans-serif;color:#141a33}
.card{width:min(420px,92vw);background:#fff;border-radius:20px;padding:28px;box-shadow:0 20px 60px -20px #1e3a8a55}
h1{font-size:21px;margin:0 0 6px}p{color:#596180;margin:0 0 18px;font-size:13.5px;line-height:1.5}
label{display:block;font-size:12.5px;font-weight:600;margin:12px 0 6px}input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #d7dcea;border-radius:12px;font-size:15px}
button{margin-top:18px;width:100%;padding:12px;border:0;border-radius:12px;background:#1e3a8a;color:#fff;font-weight:700;font-size:15px;cursor:pointer}
.err{background:#fde8ea;color:#b4232f;padding:10px 12px;border-radius:12px;font-size:13px;margin-bottom:8px}.brand{font-weight:800;color:#1e3a8a;letter-spacing:.02em;margin-bottom:14px}
ul{padding-left:18px;color:#596180;font-size:12.5px}</style></head><body><div class="card">${body}</div></body></html>`;
}

function loginPage(q, { error = '', challenge = '', sentTo = '', clientName = 'AI app' } = {}) {
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope']
    .map((k) => `<input type="hidden" name="${k}" value="${esc(q[k] || '')}">`)
    .join('');
  const fields = challenge
    ? `<input type="hidden" name="challenge" value="${esc(challenge)}"><label>Code sent to ${esc(sentTo)}</label><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" autofocus required>`
    : `<label>Username / email / mobile</label><input name="login" autocomplete="username" autofocus required><label>Password</label><input name="password" type="password" autocomplete="current-password" required>`;
  return page(
    `Connect ${clientName} to MARCX ERP`,
    `<div class="brand">MARCX ERP</div><h1>Connect ${esc(clientName)}</h1>
<p>Sign in with your ERP login. ${esc(clientName)} will be able to do only what your role can do. Every entry it makes waits as a draft until you confirm it in the app.</p>
<p>After this you go back to <b>${esc(new URL(q.redirect_uri).host)}</b>. Go on only if you started this yourself.</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}<form method="post">${hidden}${fields}<button type="submit">${challenge ? 'Verify and connect' : 'Sign in and connect'}</button></form>
<ul><li>Read: search, statements, price ranges, period summary, exports</li><li>Write: drafts only (purchase, proforma, receipt, return)</li></ul>`
  );
}

function validAuthorizeQuery(q) {
  const client = readClient(q.client_id);
  if (!client) return 'Unknown client. Remove the connection in your AI app and add it again.';
  if (!client.redirect_uris.includes(q.redirect_uri)) return 'This redirect address is not registered for the client.';
  if (q.response_type && q.response_type !== 'code') return 'Only response_type=code is supported.';
  if (!q.code_challenge || (q.code_challenge_method || 'S256') !== 'S256') return 'PKCE (S256) is required.';
  return '';
}

export function mcpRoutes({ repo, checkLogin, spendChallenge, currentUserFromToken, endedBefore, httpError }) {
  const html = (body, status = 200) => ({ html: body, status });
  const finish = (q, user) => {
    const code = signData(
      { typ: 'code', uid: user.id, cid: readClient(q.client_id).cid, ru: q.redirect_uri, cc: q.code_challenge, via: appOf(q.redirect_uri, readClient(q.client_id).name) },
      5 * 60_000
    );
    const u = new URL(q.redirect_uri);
    u.searchParams.set('code', code);
    if (q.state) u.searchParams.set('state', q.state);
    return { redirect: u.toString() };
  };

  return [
    ['GET', '/.well-known/oauth-authorization-server', async ({ req }) => metadata(req)],
    ['GET', '/.well-known/oauth-authorization-server/:rest', async ({ req }) => metadata(req)],
    ['GET', '/.well-known/openid-configuration', async ({ req }) => metadata(req)],
    ['GET', '/.well-known/oauth-protected-resource', async ({ req }) => resourceMeta(req)],
    ['GET', '/.well-known/oauth-protected-resource/:a', async ({ req }) => resourceMeta(req)],
    ['GET', '/.well-known/oauth-protected-resource/:a/:b', async ({ req }) => resourceMeta(req)],

    ['POST', '/oauth/register', async ({ body }) => {
      const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
      if (!uris.length || !uris.every((u) => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u))) {
        throw httpError(400, 'redirect_uris must be https addresses');
      }
      return { status: 201, body: makeClient(String(body.client_name || 'AI app').slice(0, 60), uris.slice(0, 10)) };
    }],

    ['GET', '/oauth/authorize', async ({ req }) => {
      const q = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      const bad = validAuthorizeQuery(q);
      if (bad) return html(page('Cannot connect', `<h1>Cannot connect</h1><p>${esc(bad)}</p>`), 400);
      return html(loginPage(q, { clientName: appOf(q.redirect_uri, readClient(q.client_id).name) }));
    }],

    ['POST', '/oauth/authorize', async ({ req, body }) => {
      const qs = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      const q = { ...qs, ...body };
      const bad = validAuthorizeQuery(q);
      if (bad) return html(page('Cannot connect', `<h1>Cannot connect</h1><p>${esc(bad)}</p>`), 400);
      const clientName = appOf(q.redirect_uri, readClient(q.client_id).name);
      const r = await repo();
      try {
        if (body.challenge) {
          const ch = await spendChallenge(r, body.challenge, body.code, 'login');
          const user = (await r.users()).find((u) => u.id === ch.uid && u.active);
          if (!user) throw httpError(403, 'This login is switched off.');
          return finish(q, user);
        }
        const out = await checkLogin(r, body.login, body.password);
        if (out.twoStep) return html(loginPage(q, { challenge: out.challenge, sentTo: out.sentTo, clientName }));
        return finish(q, out.user);
      } catch (e) {
        return html(loginPage(q, { error: e.message, clientName, challenge: body.challenge, sentTo: body.challenge ? 'your e-mail' : '' }), e.status || 400);
      }
    }],

    ['POST', '/oauth/token', async ({ req, body: sent }) => {
      // some apps send the client id as "Basic" sign-in instead of in the form
      const basic = /^Basic (.+)$/i.exec(req.headers.authorization || '');
      const body = { ...sent, ...(!sent.client_id && basic ? { client_id: decodeURIComponent(Buffer.from(basic[1], 'base64').toString().split(':')[0]) } : {}) };
      const oauthError = (error, description) => ({ status: 400, body: { error, error_description: description } });
      const r = await repo();
      const users = await r.users();
      const issue = (user, cid, via) => ({
        access_token: issueAccessToken(user, { cid, via }, 3600_000),
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: signData({ typ: 'refresh', uid: user.id, cid, via }, 30 * 24 * 3600_000),
        scope: 'erp',
      });
      if (body.grant_type === 'authorization_code') {
        const c = readData(String(body.code || ''));
        if (!c || c.typ !== 'code') return oauthError('invalid_grant', 'Code expired or invalid');
        const client = readClient(String(body.client_id || ''));
        if (!client || client.cid !== c.cid) return oauthError('invalid_client', 'Client does not match');
        if (body.redirect_uri && body.redirect_uri !== c.ru) return oauthError('invalid_grant', 'redirect_uri does not match');
        const verifier = String(body.code_verifier || '');
        if (b64url(crypto.createHash('sha256').update(verifier).digest()) !== c.cc) return oauthError('invalid_grant', 'PKCE check failed');
        const user = users.find((u) => u.id === c.uid && u.active);
        if (!user) return oauthError('invalid_grant', 'Login switched off');
        return issue(user, c.cid, c.via || 'Claude');
      }
      if (body.grant_type === 'refresh_token') {
        const t = readData(String(body.refresh_token || ''));
        if (!t || t.typ !== 'refresh') return oauthError('invalid_grant', 'Refresh token expired — connect again');
        const user = users.find((u) => u.id === t.uid && u.active);
        if (!user) return oauthError('invalid_grant', 'Login switched off');
        if (endedBefore(user.since, t) || endedBefore(user.aiSince, t)) return oauthError('invalid_grant', 'Disconnected in MARCX ERP. Connect again');
        return issue(user, t.cid, t.via || 'Claude');
      }
      return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
    }],

    ['GET', '/mcp', async () => ({ status: 405, body: { error: 'Use POST (this server answers with JSON, no event stream).' } })],
    ['DELETE', '/mcp', async () => ({ status: 200, body: {} })],
    ['POST', '/mcp', async ({ req, body }) => {
      let user;
      try {
        user = await currentUserFromToken(req);
      } catch {
        return {
          status: 401,
          body: { jsonrpc: '2.0', error: { code: -32001, message: 'Sign in required' }, id: body?.id ?? null },
          headers: { 'WWW-Authenticate': `Bearer resource_metadata="${originOf(req)}/.well-known/oauth-protected-resource"` },
        };
      }
      const batch = Array.isArray(body) ? body : [body];
      const out = [];
      for (const msg of batch) {
        const res = await handleRpc(msg, user, { repo, req });
        if (res) out.push(res);
      }
      if (!out.length) return { status: 202, body: null };
      return Array.isArray(body) ? out : out[0];
    }],
  ];
}

// ---------------------------------------------------------------------------------------------
// JSON-RPC + tools
// ---------------------------------------------------------------------------------------------
async function handleRpc(msg, user, ctx) {
  const id = msg?.id;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid request');
  if (id === undefined) return null; // notification (e.g. notifications/initialized)
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: msg.params?.protocolVersion || PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'marcx-erp', title: 'MARCX ERP', version: VERSION },
        instructions:
          'MARCX ERP (INMARKX DIGI HUB). Money in INR; accounting periods run from the 6th to the 5th. Every write tool creates a draft or pending entry the user must confirm in the app (Approvals → Confirm, or Sales → Proformas). Ask for missing details (seller phone, serial/IMEI) instead of guessing.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.filter((t) => t.allowed(user)).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool || !tool.allowed(user)) return fail(-32602, `Unknown tool ${msg.params?.name}`);
      try {
        rateLimit(user.id);
        const result = await tool.run(msg.params?.arguments || {}, user, ctx);
        const out = inShort(ctx.book, result);
        return reply({ content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 1) }], structuredContent: typeof out === 'object' ? out : undefined, isError: false });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

/** Every number of before in an answer is written as it is called today. `id` stays: other tools find the record by it. */
const inShort = (e, v, key = '') => (!e || key === 'id' ? v : typeof v === 'string' ? shownIn(e, v) : Array.isArray(v) ? v.map((x) => inShort(e, x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inShort(e, x, k)])) : v);

async function load(user, ctx) {
  const r = await ctx.repo();
  const { state } = await r.loadState();
  const view = redactFor(state, user);
  ctx.book = view;
  return { r, state, view, c: createEngine(view) };
}

/** The assistant this request comes from (old connections: Claude). */
const via = (user) => (user.via && user.via !== 'claude' ? user.via : 'Claude');

/** Runs an action on a copy of the book and saves the difference as the user (with an audit entry "via Claude", "via Muse"). */
async function write(user, ctx, fn, audit) {
  const r = await ctx.repo();
  const { state } = await r.loadState();
  const next = structuredClone(state);
  const result = fn(next);
  next.audit = next.audit || [];
  next.audit.unshift({
    id: `L${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
    at: new Date().toISOString(),
    user: `${user.name} (via ${via(user)})`,
    action: `${audit.action} · via ${via(user)}`,
    ref: audit.ref || (typeof result === 'string' ? result : ''),
    detail: audit.detail || '',
  });
  const { ops, meta } = diffState(state, next);
  const saved = await r.applyOps(user, ops, meta);
  return saved.renamed ? renameDeep(result, saved.renamed) : result;
}

const findParty = (c, S, q) => {
  const t = String(q || '').trim().toLowerCase();
  const digits = t.replace(/\D/g, '');
  const list = (S.contacts || []).filter(
    (k) => k.id.toLowerCase() === t || (digits.length >= 6 && String(k.phone).endsWith(digits.slice(-10))) || k.name.toLowerCase() === t
  );
  if (list.length) return list[0];
  const loose = (S.contacts || []).filter((k) => k.name.toLowerCase().includes(t));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) throw new Error(`More than one party matches "${q}": ${loose.slice(0, 6).map((k) => `${k.name} (${k.phone})`).join(', ')} — use the phone number`);
  throw new Error(`No party found for "${q}"`);
};
/** One item by its serial / IMEI, its number (MX-451) or the code the app keeps it under. */
const unitBy = (S, c, q) => {
  const t = String(q || '').trim().toUpperCase();
  return S.units.find((u) => u.serial.toUpperCase() === t) || S.units.find((u) => u.id.toUpperCase() === t || c.mx(u).toUpperCase() === t);
};
const round = (n) => Math.round((+n || 0) * 100) / 100;
const need = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const draft = (user, ctx, name, args, summary) =>
  write(
    user,
    ctx,
    (s) =>
      requestChange(
        s,
        { action: 'confirmDraft', args: { draft: name, args, by: user.id, reason: `Entered via ${via(user)} — confirm to post`, via: via(user) }, ref: summary.ref, summary: summary.text },
        user
      ),
    { action: `Draft ${name}`, ref: summary.ref, detail: summary.text }
  ).then((id) => ({
    draft: id,
    status: 'pending — confirm it in MARCX ERP → Approvals',
    summary: summary.text,
  }));

const ACCOUNT_HELP = 'How it is paid: "Cash", "Bank" or "UPI". Left out: the same as mode. It is only a label, there is one balance for the business.';
/** The account a person named → { acct }, or an error that lists the choices. */
function accountArg(S, name) {
  if (!name) return {};
  const x = /^(cash|bank|upi)$/i.test(String(name).trim()) ? accountForMode(S, { cash: 'Cash', bank: 'Bank', upi: 'UPI' }[String(name).trim().toLowerCase()]) : A.matchAccount(S, name);
  need(x, `“${name}” is not known. Say Cash, Bank or UPI`);
  return { acct: x.id };
}

const TOOLS = [
  {
    name: 'search',
    title: 'Search the book',
    description: 'Find units by IMEI/serial, parties by phone or name, documents by number (MRC-, MX-, INV/, BOS/, PB/, PR/, SR/, PRN/) and items by model or SKU.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'IMEI, serial, phone, bill number, model…' } }, required: ['query'] },
    annotations: { readOnlyHint: true },
    allowed: (u) => u.role !== 'investor',
    async run({ query }, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const q = String(query || '').trim().toLowerCase();
      need(q.length >= 2, 'Type at least 2 characters');
      const hit = (...v) => v.some((x) => String(x || '').toLowerCase().includes(q));
      const cost = seesCost(user);
      return {
        units: S.units.filter((u) => hit(u.serial, u.id, c.mx(u), c.skuWords(u), `${u.brand} ${u.model}`)).slice(0, 20).map((u) => ({ id: u.id, number: c.mx(u), item: c.uname(u), sku: u.sku, serial: u.serial, condition: u.cond, status: u.status, cost: cost ? u.price : undefined, bill: u.pb, sale: u.sale || undefined })),
        parties: S.contacts.filter((k) => hit(k.name, k.phone, k.place)).slice(0, 10).map((k) => ({ id: k.id, name: k.name, phone: k.phone, types: k.types, place: k.place })),
        sales: S.sales.filter((s) => hit(s.id, c.billNo(s.id))).slice(0, 10).map((s) => ({ id: s.id, bill: c.billNo(s.id), date: s.date, buyer: c.C(s.contact).name, net: c.saleNet(s), due: c.saleDue(s), status: c.saleState(s).stage, payment: c.salePay(s) })),
        purchases: S.purchases.filter((p) => hit(p.id, c.billNo(p.id))).slice(0, 10).map((p) => ({ id: p.id, bill: c.billNo(p.id), date: p.date, seller: c.C(p.contact).name, total: cost ? c.pbNet(p) : undefined, due: cost ? c.pbDue(p) : undefined, status: p.status })),
        items: S.items.filter((i) => hit(codesOf(i).join(' '), i.brand, i.model)).slice(0, 10).map((i) => ({ id: i.id, sku: i.sku, name: `${i.brand} ${i.model}`, category: i.cat })),
      };
    },
  },
  {
    name: 'get_party_statement',
    title: 'Party statement',
    description: 'Statement of a dealer / buyer / seller: what they owe, what we owe, advance, ageing (0–30 / 31–60 / 60+) and the latest entries.',
    inputSchema: { type: 'object', properties: { party: { type: 'string', description: 'Name, phone or id' }, from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['party'] },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'contacts') && u.role !== 'staff',
    async run({ party, from, to }, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const k = findParty(c, S, party);
      const B = partyBook(c, S, k.id, from || '', to || '9999-12-31');
      return {
        party: { name: k.name, phone: k.phone, types: k.types },
        they_owe_us: round(B.theyOwe),
        we_owe_them: round(B.weOwe),
        advance_with_us: round(B.advance),
        net: round(B.net),
        overdue: round(B.overdue),
        ageing: { '0-30': round(B.ageing.a), '31-60': round(B.ageing.b), '60+': round(B.ageing.c) },
        entries: B.rows.slice(-40).map((r) => ({ date: r.date, type: r.type, ref: r.ref, debit: r.debit, credit: r.credit, balance: round(r.bal) })),
      };
    },
  },
  {
    name: 'get_investor_statement',
    title: 'Partner / investor statement',
    description: 'Capital account of a partner or investor: capital introduced and withdrawn, drawings, profit credited and paid, running balance, and this month’s capital-days.',
    inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Partner / investor name (investors may leave it empty for their own)' } } },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'investors'),
    async run({ name }, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const list = [...c.partners(), ...c.investors()];
      const p = user.role === 'investor' ? list.find((x) => x.id === user.investorId) : list.find((x) => x.name.toLowerCase().includes(String(name || '').toLowerCase()));
      need(p, `No partner or investor named "${name}"`);
      const L = c.capLedger(p.id);
      return {
        name: p.name,
        kind: p.kind,
        profit_share: p.kind === 'partner' ? `${c.splitAt(c.curPeriod())[p.id] ?? 0}% of partners' profit` : c.termsAt(p, c.curPeriod()) || 'not set',
        capital_now: round(c.capitalOn(p.id, '9999-12-31')),
        introduced: L.introduced,
        withdrawn: L.withdrawn,
        drawings: L.drawings,
        profit_credited: L.credited,
        loss_debited: L.debited,
        profit_paid: L.paid,
        balance: round(L.closing),
        capital_days_this_period: Math.round(c.capitalDays(p.id, c.curPeriod()).total),
        entries: L.rows.slice(-30).map((r) => ({ date: r.date, entry: CAPITAL_KINDS[r.kind]?.label, amount: r.amount, balance: round(r.bal), remark: r.remark })),
      };
    },
  },
  {
    name: 'get_price_range',
    title: 'Price list',
    description: 'Today’s prices of a model from the daily price list: the selling price this login may see, from – up to (retail, wholesale or both). The retail price is also the purchase price: what we pay when we buy.',
    inputSchema: { type: 'object', properties: { model: { type: 'string', description: 'Model, brand or SKU, e.g. "Daikin 1 ton 3 star"' }, condition: { type: 'string', enum: ['New box', 'Used', 'Under warranty', 'Open box', 'Refurbished'] } }, required: ['model'] },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'prices'),
    async run({ model, condition }, user, ctx) {
      const { view: S } = await load(user, ctx);
      const q = String(model).toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      const rows = (S.priceList || []).filter((r) => !r.hidden && r.status !== 'cancelled' && (isAdmin(user) || (!r.team && !r.staff) || r.team === user.team || r.staff === user.staffId) && words.every((w) => `${r.name} ${r.sku} ${codesOf(S.items.find((i) => i.id === r.item)).join(' ')}`.toLowerCase().includes(w)) && (!condition || !r.cond || r.cond === condition));
      need(rows.length, `No price for "${model}"${condition ? ` (${condition})` : ''} in your list`);
      const team = (id) => teamsOf(S.settings).find((t) => t.id === id)?.name || id;
      return { ranges: rows.slice(0, 20).map((r) => ({ model: r.name, sku: r.sku, condition: r.cond || 'any', ...(r.retail ? (user.role === 'staff' ? { purchase_price_min: r.retailMin || r.retail, purchase_price_max: r.retail } : { retail_min: r.retailMin || r.retail, retail_max: r.retail }) : {}), ...(r.wholesale ? { wholesale_min: r.wholesaleMin || r.wholesale, wholesale_max: r.wholesale } : {}), ...(r.team ? { team: team(r.team) } : {}), notes: r.notes, valid_from: r.from })) };
    },
  },
  {
    name: 'money_now',
    title: 'Money now',
    description: 'Money now: the one balance of the business (cash and bank together), money in and out today and this month, by cash, bank and UPI.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'banking'),
    async run(a, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const m = c.money();
      const words = (list) => Object.fromEntries(list.filter((x) => x.n).map((x) => [x.how, { in: Math.round(x.inn), out: Math.round(x.out) }]));
      const { start, end } = c.pRange(c.curPeriod());
      const note = (S.settings.bankNotes || []).at(-1);
      return {
        total: Math.round(m.total),
        below_zero: m.below,
        today_in: Math.round(m.todayIn),
        today_out: Math.round(m.todayOut),
        today_by_way_of_paying: words(m.today),
        this_month_by_way_of_paying: words(c.moneyBy(start, end)),
        ...(note ? { bank_balance_noted: { date: note.date, amount: note.amount } } : {}),
      };
    },
  },
  {
    name: 'period_summary',
    title: 'Period summary',
    description: 'P&L and position for an accounting period (6th → 5th): sales, cost, expenses, salaries, net profit, partners’ split, cash & bank, what dealers owe and what we owe.',
    inputSchema: { type: 'object', properties: { period: { type: 'string', description: 'YYYY-MM (the month the period starts in). Default: current period.' } } },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'reports') || can(u, 'partners'),
    async run({ period }, user, ctx) {
      const { c } = await load(user, ctx);
      const p = period && /^\d{4}-\d{2}$/.test(period) ? period : c.curPeriod();
      const pl = c.monthPL(p);
      const out = { period: p, dates: c.pRange(p), invoices: pl.invoices, items_sold: pl.count, turnover: round(pl.turnover), items_bought: pl.bought, bought_value: round(pl.boughtVal), received: round(pl.recv), paid_to_sellers: round(pl.paidSellers) };
      if (seesCost(user)) {
        const mp = c.monthProfit(p);
        Object.assign(out, { cost_of_goods: round(mp.cogs), sale_expenses: round(mp.saleExp), office_expenses: round(mp.office), other_income: round(mp.otherIncome), salaries: round(mp.salaries), net_profit: mp.net, expenses_by_category: Object.fromEntries(mp.expensesByCat) });
        if (can(user, 'partners')) {
          if (seesInvestors(user)) Object.assign(out, { investors_share: mp.investorTotal, partners_profit: mp.partnersProfit, partners: mp.partners.map((r) => ({ name: r.p.name, pct: r.pct, share: r.share })) });
          out.month_closed = !!mp.closed;
          const b = c.balanceCheck();
          Object.assign(out, { cash_and_bank: round(b.cash), receivable: round(b.receivables), payable: round(b.payables), books_tally: Math.abs(b.difference) <= 1 });
        }
      }
      return out;
    },
  },
  {
    name: 'export_report',
    title: 'Export a report',
    description: 'Rows of a report for a period or dates (sales, purchases, stock, expenses, cash, payments, returns, partner_profit). Also saves a CSV copy in the Drive folder "Exports".',
    inputSchema: {
      type: 'object',
      properties: {
        report: { type: 'string', enum: ['sales', 'purchases', 'stock', 'expenses', 'cash', 'payments', 'returns', 'partner_profit'] },
        period: { type: 'string', description: 'YYYY-MM; default the current period' },
        from: { type: 'string', description: 'YYYY-MM-DD (instead of period)' },
        to: { type: 'string', description: 'YYYY-MM-DD' },
      },
      required: ['report'],
    },
    annotations: { readOnlyHint: false },
    allowed: (u) => can(u, 'exports'),
    async run({ report, period, from, to }, user, ctx) {
      const { r, view: S, c } = await load(user, ctx);
      const { buildSheets } = await import('../src/lib/exportAll.js');
      const p = period && /^\d{4}-\d{2}$/.test(period) ? period : c.curPeriod();
      const range = from ? { start: from, end: to || TODAY } : c.pRange(p);
      const names = { sales: 'Sales', purchases: 'Purchases', stock: 'Stock', expenses: 'Expenses', cash: 'Cash & Bank', payments: 'Payments', returns: 'Returns', partner_profit: 'Partner profit' };
      if (report === 'partner_profit') need(seesInvestors(user), 'Only the owner can see partner profit');
      if (['expenses', 'cash'].includes(report)) need(can(user, report === 'cash' ? 'banking' : 'expenses'), 'Your role cannot see this report');
      const sheet = buildSheets(c, S, { from: range.start, to: range.end }).find((s) => s.name === names[report]);
      need(sheet, 'Unknown report');
      const [head, ...rows] = sheet.rows;
      const csv = [head, ...rows].map((row) => row.map((v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''))).join(',')).join('\n');
      const name = `MARCX-${report}-${range.start}_${range.end}.csv`;
      const saved = await r.storage.saveFile('export', name, csv, 'text/csv').catch(() => null);
      return { report, from: range.start, to: range.end, rows_total: rows.length, columns: head, rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS, drive_file: saved?.link || saved?.name || null };
    },
  },
  {
    name: 'create_purchase',
    title: 'Draft a purchase bill',
    description: 'Drafts a purchase (e.g. "Daikin 1 ton 3 star from Anil Thrissur ₹25,800 cash"). Checks the team price range. The bill is posted only after the user confirms the draft in the app.',
    inputSchema: {
      type: 'object',
      properties: {
        seller_name: { type: 'string' },
        seller_phone: { type: 'string', description: '10-digit mobile' },
        seller_id_number: { type: 'string', description: 'PAN, other ID, or only the last 4 digits of the Aadhaar number (never more than the last 4 are kept)' },
        no_id_reason: { type: 'string', description: 'Why there is no photo of the seller ID yet (needed when none is on file)' },
        seller_place: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { model: { type: 'string', description: 'Model or SKU from the item master' }, serial: { type: 'string', description: 'Serial / IMEI' }, no_serial_reason: { type: 'string', description: 'Only when the item has no readable serial: why (e.g. sticker removed). It then gets a temporary number.' }, price: { type: 'number' }, condition: { type: 'string', enum: ['New box', 'Used', 'Under warranty', 'Open box', 'Refurbished'] } },
            required: ['model', 'price'],
          },
        },
        paid_now: { type: 'number', description: 'Amount paid now (0 if nothing)' },
        mode: { type: 'string', enum: ['Cash', 'UPI', 'Bank', 'Cheque'] },
        account: { type: 'string', description: ACCOUNT_HELP },
        remark: { type: 'string', description: 'Printed on the voucher, e.g. “Without remote” (300 letters at most)' },
        received: { type: 'boolean', description: 'Goods in hand now (default true)' },
        above_range_reason: { type: 'string', description: 'Needed when a price is above the team range' },
        date: { type: 'string', description: 'YYYY-MM-DD, default today' },
      },
      required: ['seller_name', 'seller_phone', 'items'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    allowed: (u) => can(u, 'purchases', 'own'),
    async run(a, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const staffId = user.staffId || S.staff.find((s) => s.office)?.id;
      need(staffId, 'No staff record to book the purchase to');
      const lines = (a.items || []).map((it, i) => {
        const q = String(it.model || '').toLowerCase();
        const words = q.split(/\s+/).filter(Boolean);
        const live = S.items.filter((x) => !x.deleted);
        const item = findBySku(live, q) || live.filter((x) => words.every((w) => `${x.brand} ${x.model} ${codesOf(x).join(' ')}`.toLowerCase().includes(w)))[0];
        need(item, `Item ${i + 1}: "${it.model}" is not in the item master — add it in Items & SKU first`);
        const noSerial = !it.serial && !!it.no_serial_reason;
        need(it.serial || noSerial, `Item ${i + 1}: give the serial / IMEI, or say why there is none (no_serial_reason)`);
        return { item: item.id, serial: String(it.serial || '').toUpperCase(), price: +it.price, cond: it.condition || 'Used', ...(noSerial ? { noSerial: true, noSerialReason: String(it.no_serial_reason) } : {}) };
      });
      const args = {
        date: a.date || TODAY,
        staff: staffId,
        seller: { name: a.seller_name, phone: String(a.seller_phone || '').replace(/\D/g, '').slice(-10), ...normalizeId(a.seller_id_number), place: a.seller_place || '' },
        goods: a.received === false ? 'ordered' : 'received',
        lines,
        payNow: +a.paid_now || 0,
        mode: a.mode || 'Cash',
        ...accountArg(S, a.account),
        ...(a.remark ? { remark: String(a.remark), remarkPrint: true } : {}),
        rangeReason: a.above_range_reason || '',
        kycReason: a.no_id_reason || '',
        notes: `Entered via ${via(user)}`,
      };
      const total = lines.reduce((s, l) => s + l.price, 0);
      return draft(user, ctx, 'createPurchase', args, { ref: a.seller_name, text: `${lines.length} item(s) from ${a.seller_name} · ₹${total.toLocaleString('en-IN')}${args.payNow ? ` · paid ${args.mode} ₹${args.payNow.toLocaleString('en-IN')}` : ''}` });
    },
  },
  {
    name: 'create_sale_proforma',
    title: 'Make a proforma invoice',
    description: 'Creates a proforma for units in stock and keeps them on hold for the customer. It becomes a locked invoice only when the user converts it in the app (and picks GST bill or Normal bill).',
    inputSchema: {
      type: 'object',
      properties: {
        buyer_name: { type: 'string' },
        buyer_phone: { type: 'string' },
        items: { type: 'array', items: { type: 'object', properties: { serial: { type: 'string', description: 'Serial / IMEI, or the item number (MX-…)' }, price: { type: 'number' } }, required: ['serial', 'price'] } },
        tax: { type: 'string', enum: ['margin', 'full', 'bos'], description: 'margin = GST bill on the margin (default), full = GST bill with 18% on top of the price, bos = Normal bill' },
        note: { type: 'string' },
      },
      required: ['buyer_name', 'buyer_phone', 'items'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    allowed: (u) => canAdd(u, 'sales'),
    async run(a, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      need(!(user.role === 'billing' && a.tax === 'bos'), 'Your login makes GST bills only');
      const lines = (a.items || []).map((it) => {
        const u = unitBy(S, c, it.serial);
        need(u, `No unit with serial ${it.serial}`);
        return { unit: u.id, price: +it.price };
      });
      const id = await write(
        user,
        ctx,
        (s) => saveProforma(s, { date: TODAY, buyer: { name: a.buyer_name, phone: String(a.buyer_phone).replace(/\D/g, '').slice(-10), type: 'dealer' }, tax: a.tax || 'margin', lines, note: a.note || `Made via ${via(user)}`, byAdmin: isAdmin(user) }, user.id),
        { action: 'Created proforma', detail: `${lines.length} item(s) for ${a.buyer_name}` }
      );
      return { proforma: id, status: 'draft, the items are on hold. Open Sales → Proforma to convert it to an invoice', total: lines.reduce((s, l) => s + l.price, 0) };
    },
  },
  {
    name: 'record_dealer_receipt',
    title: 'Draft a dealer receipt',
    description: 'Drafts money received from a dealer (allocated oldest invoice first; leftover becomes advance). Posted after the user confirms it in the app.',
    inputSchema: { type: 'object', properties: { dealer: { type: 'string', description: 'Name or phone' }, amount: { type: 'number' }, mode: { type: 'string', enum: ['Cash', 'UPI', 'Bank', 'Cheque'] }, account: { type: 'string', description: ACCOUNT_HELP }, utr: { type: 'string', description: 'UPI transaction ID / UTR / cheque no. The same UTR is refused twice.' }, payer: { type: 'string', description: 'Name of the account it came from' }, app: { type: 'string', description: 'GPay, PhonePe, bank …' }, date: { type: 'string', description: 'YYYY-MM-DD, default today' } }, required: ['dealer', 'amount'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
    allowed: (u) => can(u, 'receipts', 'full'),
    async run(a, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const k = findParty(c, S, a.dealer);
      need(+a.amount > 0, 'Amount must be more than zero');
      return draft(user, ctx, 'recordDealerReceipt', { contact: k.id, amount: +a.amount, mode: a.mode || 'Bank', ...accountArg(S, a.account), utr: a.utr || a.reference || '', payer: a.payer || '', app: a.app || '', date: a.date || TODAY, note: `Entered via ${via(user)}` }, { ref: k.name, text: `₹${(+a.amount).toLocaleString('en-IN')} from ${k.name} by ${a.mode || 'Bank'}${a.utr ? ` · UTR ${a.utr}` : ''}` });
    },
  },
  {
    name: 'create_return',
    title: 'Draft a return',
    description: 'Drafts a sales return (unit comes back from a buyer) or a purchase return (unit goes back to the seller). Posted after the user confirms it in the app.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['sale', 'purchase'] },
        serials: { type: 'array', items: { type: 'string' } },
        reason: { type: 'string' },
        condition: { type: 'string', enum: ['good', 'damaged'], description: 'Sales return only' },
        refund: { type: 'string', enum: ['adjust', 'Cash', 'Bank'], description: 'Adjust in balance (default) or refund' },
        refund_amount: { type: 'number' },
      },
      required: ['kind', 'serials', 'reason'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    allowed: (u) => can(u, 'returns', 'full'),
    async run(a, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const units = (a.serials || []).map((sn) => {
        const u = unitBy(S, c, sn);
        need(u, `No unit with serial ${sn}`);
        return u;
      });
      need(units.length, 'Give at least one serial / IMEI');
      const refund = { mode: a.refund || 'adjust', amount: +a.refund_amount || 0 };
      if (a.kind === 'sale') {
        const inv = units[0].sale;
        need(inv && units.every((u) => u.sale === inv), 'All units must be on the same invoice');
        return draft(user, ctx, 'createSalesReturn', { invoice: inv, units: units.map((u) => ({ unit: u.id, cond: a.condition || 'good' })), reason: a.reason, refund }, { ref: inv, text: `Sales return of ${units.map((u) => u.serial).join(', ')} on ${inv}` });
      }
      const pb = units[0].pb;
      need(units.every((u) => u.pb === pb), 'All units must be on the same purchase bill');
      return draft(user, ctx, 'createPurchaseReturn', { pb, units: units.map((u) => u.id), reason: a.reason, refund }, { ref: pb, text: `Purchase return of ${units.map((u) => u.serial).join(', ')} to ${c.C(c.P(pb)?.contact).name}` });
    },
  },
];

TOOLS.push(
  {
    name: 'attach_purchase_document',
    title: "Attach the seller's bill / a photo to a purchase",
    description:
      "Adds a file to a purchase (or one unit): the customer's original purchase bill, warranty card, product photo, box sticker, PAN or other ID. Give an https link to the image/PDF or the file as base64. Aadhaar photos are added in the app only, because the number must be covered first. The file is a draft until the user confirms it in Approvals.",
    inputSchema: {
      type: 'object',
      properties: {
        purchase: { type: 'string', description: 'Purchase bill no (MX-…) — or give serial instead' },
        serial: { type: 'string', description: 'Serial / IMEI of the unit' },
        type: { type: 'string', enum: ['bill', 'warranty', 'photo', 'box', 'pan', 'other_id', 'other'] },
        file_url: { type: 'string', description: 'https link to a JPG / PNG / WebP / PDF (max 4 MB)' },
        file_base64: { type: 'string' },
        mime: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
        original_shop: { type: 'string' },
        original_bill_no: { type: 'string' },
        original_bill_date: { type: 'string', description: 'YYYY-MM-DD' },
        original_price: { type: 'number' },
        warranty_till: { type: 'string', description: 'YYYY-MM-DD' },
      },
      required: ['type'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    allowed: (u) => can(u, 'bills', 'own') || can(u, 'purchases', 'own'),
    async run(a, user, ctx) {
      const { r, state, view, c } = await load(user, ctx);
      let unit = null;
      let pbId = (state.purchases || []).find((p) => p.id === a.purchase || buyName(p) === String(a.purchase || '').toUpperCase())?.id || a.purchase;
      if (a.serial) {
        unit = unitBy(view, c, a.serial);
        need(unit, `No unit with serial ${a.serial}`);
        pbId = unit.pb;
      }
      need(pbId, 'Give the purchase bill no or the serial');
      need(canSeePurchase(state, user, pbId), 'You cannot add files to this purchase');
      let buf;
      let mime = a.mime || '';
      if (a.file_url) {
        need(/^https:\/\//.test(a.file_url), 'Only https links');
        const res = await fetch(a.file_url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
        need(res.ok, `Could not download the file (${res.status})`);
        mime = mime || String(res.headers.get('content-type') || '').split(';')[0];
        buf = Buffer.from(await res.arrayBuffer());
      } else {
        need(a.file_base64, 'Give file_url or file_base64');
        buf = Buffer.from(String(a.file_base64).replace(/^data:[^,]+,/, ''), 'base64');
      }
      need(/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mime), 'Only JPG, PNG, WebP or PDF');
      need(!AADHAAR_TYPES.includes(a.type), 'Aadhaar photos are added in the app, where the number is covered first');
      await assertRoom(r);
      const saved = await saveUpload(r, user, { target: { kind: 'purchase', pb: pbId }, type: a.type, mime, data: buf.toString('base64') });
      const out = await draft(
        user,
        ctx,
        'addDocument',
        {
          pb: pbId,
          unit: isKycType(a.type) ? '' : unit?.id || '',
          type: a.type,
          file: { id: saved.id, name: saved.name, mime, size: saved.size },
          original: { shop: a.original_shop, billNo: a.original_bill_no, billDate: a.original_bill_date, price: a.original_price, warrantyTill: a.warranty_till },
          warrantyTill: a.warranty_till,
          note: `Attached via ${via(user)}`,
        },
        { ref: pbId, text: `${A.DOC_TYPES[a.type]} for ${pbId}${unit ? ` · ${unit.serial}` : ''}` }
      );
      return { ...out, purchase: pbId, unit: unit?.serial || null, type: A.DOC_TYPES[a.type] };
    },
  },
  {
    name: 'units_without_bill',
    title: "Units without the seller's original bill",
    description: 'Units we still own whose original purchase bill has not been collected yet (or the seller has none), with seller phone for a reminder.',
    inputSchema: { type: 'object', properties: { include_no_bill: { type: 'boolean', description: 'Also list units where the seller has no bill' } } },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'bills') || can(u, 'stock'),
    async run({ include_no_bill }, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      const rows = S.units
        .filter((u) => ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status))
        .filter((u) => {
          const st = c.billStatusOf(u);
          return st === 'pending' || (include_no_bill && st === 'none');
        })
        .filter((u) => S.purchases.find((p) => p.id === u.pb)?.contact)
        .map((u) => {
          const pb = c.P(u.pb);
          return { number: c.mx(u), serial: u.serial, item: c.uname(u), status: c.billStatusOf(u), purchase: c.billNo(pb.id), bought_on: pb.date, days: c.unitAge(u), seller: c.C(pb.contact).name, seller_phone: c.C(pb.contact).phone, bought_by: c.staffName(pb.staff) };
        });
      return { count: rows.length, units: rows.slice(0, MAX_ROWS) };
    },
  },
  {
    name: 'seller_kyc_status',
    title: 'Is the seller’s ID on file?',
    description: 'Whether a seller already has ID photos on record (Aadhaar, PAN, other ID), by mobile number or name — or, without a party, the purchases made without seller ID, by staff. ID numbers are never returned in full.',
    inputSchema: { type: 'object', properties: { party: { type: 'string', description: 'Mobile number or name; leave empty for the list of purchases without ID' } } },
    annotations: { readOnlyHint: true },
    allowed: (u) => can(u, 'purchases', 'own') && u.role !== 'billing',
    async run({ party }, user, ctx) {
      const { view: S, c } = await load(user, ctx);
      if (party) {
        const k = findParty(c, S, party);
        const files = kycDocs(S, k.id);
        return { seller: k.name, phone: k.phone, kyc_on_file: files.length > 0, files: files.map((d) => ({ type: A.DOC_TYPES[d.type], added_on: String(d.at).slice(0, 10), added_by: d.byName })), id_number: maskId(k.idno) || null, pan: maskId(k.pan) || null, purchases: S.purchases.filter((p) => p.contact === k.id && p.status !== 'cancelled').length };
      }
      const rows = S.purchases.filter((p) => p.status !== 'cancelled' && p.contact && !kycDocs(S, p.contact).length);
      const byStaff = {};
      rows.forEach((p) => (byStaff[c.staffName(p.staff)] = (byStaff[c.staffName(p.staff)] || 0) + 1));
      return { purchases_without_id: rows.length, by_staff: byStaff, latest: rows.slice(-50).reverse().map((p) => ({ purchase: p.id, date: p.date, seller: c.C(p.contact).name, phone: c.C(p.contact).phone, bought_by: c.staffName(p.staff), reason: p.kycSkip?.reason || '' })) };
    },
  }
);

export const TOOL_NAMES = TOOLS.map((t) => t.name);
