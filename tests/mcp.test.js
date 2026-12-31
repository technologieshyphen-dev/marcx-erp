// Claude connection: OAuth (DCR + PKCE) and MCP tools, against the in-process API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startApi } from './helpers.js';

let api;
let token; // of the AI connection
let own; // of the owner in the app
before(async () => {
  api = await startApi();
  await api.call('POST', '/setup', { company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: 'Strong#Pass1' } });
});
after(() => api.close());

const raw = (method, url, body, headers = {}) =>
  fetch(api.base + url, { method, redirect: 'manual', headers, body });
const rpc = async (method, params, id = 1, t = token) => {
  const res = await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', id, method, params }), { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) });
  return { status: res.status, headers: res.headers, body: res.status === 202 ? null : await res.json() };
};

test('discovery: protected resource + authorization server metadata', async () => {
  const pr = await (await raw('GET', '/.well-known/oauth-protected-resource')).json();
  assert.match(pr.resource, /\/api\/mcp$/);
  const as = await (await raw('GET', '/.well-known/oauth-authorization-server')).json();
  assert.ok(as.registration_endpoint && as.authorization_endpoint && as.token_endpoint);
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  const noAuth = await rpc('tools/list', {}, 1, '');
  assert.equal(noAuth.status, 401);
  assert.match(noAuth.headers.get('www-authenticate'), /resource_metadata=/);
});

test('OAuth: register → sign in with the ERP login → code → token (PKCE)', async () => {
  const reg = await (await raw('POST', '/oauth/register', JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }), { 'Content-Type': 'application/json' })).json();
  assert.ok(reg.client_id);
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz' });
  const pageRes = await raw('GET', `/oauth/authorize?${q}`);
  assert.equal(pageRes.status, 200);
  assert.match(await pageRes.text(), /Connect Claude/);
  const bad = await raw('POST', `/oauth/authorize?${q}`, new URLSearchParams({ login: 'hawas', password: 'wrong' }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' });
  assert.match(await bad.text(), /Wrong username or password/);
  const ok = await raw('POST', `/oauth/authorize?${q}`, new URLSearchParams({ login: 'hawas', password: 'Strong#Pass1' }).toString(), { 'Content-Type': 'application/x-www-form-urlencoded' });
  assert.equal(ok.status, 302);
  const back = new URL(ok.headers.get('location'));
  assert.equal(back.searchParams.get('state'), 'xyz');
  const code = back.searchParams.get('code');
  const form = (o) => new URLSearchParams(o).toString();
  const wrong = await (await raw('POST', '/oauth/token', form({ grant_type: 'authorization_code', code, client_id: reg.client_id, code_verifier: 'nope', redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }), { 'Content-Type': 'application/x-www-form-urlencoded' })).json();
  assert.equal(wrong.error, 'invalid_grant');
  const tok = await (await raw('POST', '/oauth/token', form({ grant_type: 'authorization_code', code, client_id: reg.client_id, code_verifier: verifier, redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }), { 'Content-Type': 'application/x-www-form-urlencoded' })).json();
  assert.ok(tok.access_token && tok.refresh_token);
  // the refresh token is not a session
  assert.equal((await api.call('GET', '/data', undefined, tok.refresh_token)).status, 401);
  const again = await (await raw('POST', '/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token }), { 'Content-Type': 'application/x-www-form-urlencoded' })).json();
  assert.ok(again.access_token);
  token = tok.access_token;
  own = (await api.call('POST', '/auth/login', { login: 'hawas', password: 'Strong#Pass1' })).body.token;
  // it opens the AI connection and nothing else: it cannot read the whole book or write past the drafts
  assert.equal((await api.call('GET', '/data', undefined, token)).status, 401);
  assert.equal((await api.call('POST', '/sync', { ops: [] }, token)).status, 401);
});

test('MCP: initialize, list tools, read and draft', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.body.result.serverInfo.name, 'marcx-erp');
  const note = await raw('POST', '/mcp', JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });
  assert.equal(note.status, 202);
  const list = await rpc('tools/list', {});
  const names = list.body.result.tools.map((t) => t.name);
  for (const n of ['search', 'get_party_statement', 'get_investor_statement', 'create_purchase', 'create_sale_proforma', 'record_dealer_receipt', 'create_return', 'get_price_range', 'export_report', 'period_summary']) assert.ok(names.includes(n), n);
  // an item to buy
  const s0 = (await api.call('GET', '/data', undefined, own)).body.state;
  await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'items', id: 'IT1', record: { id: 'IT1', sku: 'DAI-AC-1T-3S', cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', hsn: '8415', gst: 18 } }] }, own);
  const call = (name, args) => rpc('tools/call', { name, arguments: args });
  const d = await call('create_purchase', { seller_name: 'Shibin', seller_phone: '9847000111', seller_id_number: '1234 5678 9012', no_id_reason: 'Will send by WhatsApp', seller_place: 'Kannur', items: [{ model: 'Daikin 1 ton 3 star', serial: 'DK-777', price: 25800 }], paid_now: 25800, mode: 'Cash' });
  assert.equal(d.body.result.isError, false, d.body.result.content[0].text);
  const st = (await api.call('GET', '/data', undefined, own)).body.state;
  assert.equal(st.purchases.length, 0); // nothing posted yet
  assert.equal(st.changes[0].action, 'confirmDraft');
  assert.equal(st.changes[0].via, 'Claude');
  assert.equal(st.changes[0].args.args.seller.idno, 'XXXX XXXX 9012', 'only the last 4 digits are kept');
  assert.ok(st.audit.some((a) => /via Claude/.test(a.action)));
  const sum = await call('period_summary', {});
  assert.equal(sum.body.result.isError, false, sum.body.result.content[0].text);
  assert.ok('net_profit' in sum.body.result.structuredContent);
  const srch = await call('search', { query: 'daikin' });
  assert.equal(srch.body.result.structuredContent.items.length, 1);
  const ex = await call('export_report', { report: 'sales' });
  assert.equal(ex.body.result.isError, false, ex.body.result.content[0].text);
  assert.equal(s0.version, 10);
});

test('MCP v3: units_without_bill and attach_purchase_document', async () => {
  const call = (name, args) => rpc('tools/call', { name, arguments: args });
  // post the drafted purchase first (owner confirms the draft in the app)
  const st = (await api.call('GET', '/data', undefined, own)).body.state;
  assert.ok(st.changes.length);
  await api.call('POST', '/sync', {
    ops: [
      { op: 'create', collection: 'purchases', id: 'PBX', record: { id: 'PBX', date: '2026-12-10', contact: 'KX', lines: ['UX'], total: 9000, staff: 'S1', status: 'received' } },
      { op: 'create', collection: 'units', id: 'UX', record: { id: 'UX', pb: 'PBX', serial: 'SN-X1', brand: 'LG', model: 'T1', price: 9000, status: 'in_stock' } },
      { op: 'create', collection: 'contacts', id: 'KX', record: { id: 'KX', name: 'Seller X', phone: '9847000222', types: ['seller'] } },
    ],
  }, own);
  const list = await call('units_without_bill', {});
  assert.equal(list.body.result.isError, false, list.body.result.content[0].text);
  assert.ok(list.body.result.structuredContent.units.some((u) => u.serial === 'SN-X1'));
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const at = await call('attach_purchase_document', { serial: 'SN-X1', type: 'bill', file_base64: png, mime: 'image/png', original_shop: 'Flipkart', original_bill_no: 'FK-1' });
  assert.equal(at.body.result.isError, false, at.body.result.content[0].text);
  // the file is a draft until it is confirmed in the app
  const st2 = (await api.call('GET', '/data', undefined, own)).body.state;
  const ch = st2.changes[0];
  assert.equal(ch.args.draft, 'addDocument');
  assert.equal(st2.docs.length, 0);
  const { decideChange } = await import('../src/lib/approvals.js');
  const { diffState } = await import('../src/sync/diff.js');
  const next = structuredClone(st2);
  decideChange(next, { id: ch.id, approve: true }, next.users[0]);
  const d = diffState(st2, next);
  assert.equal((await api.call('POST', '/sync', { ops: d.ops, meta: d.meta }, own)).status, 200);
  const bad = await call('attach_purchase_document', { serial: 'SN-X1', type: 'aadhaar_front', file_base64: png, mime: 'image/png' });
  assert.equal(bad.body.result?.isError ?? true, true);
  const kyc = await call('seller_kyc_status', { party: '9847000222' });
  assert.equal(kyc.body.result.structuredContent.kyc_on_file, false);
  const after = await call('units_without_bill', {});
  assert.ok(!after.body.result.structuredContent.units.some((u) => u.serial === 'SN-X1'));
});
