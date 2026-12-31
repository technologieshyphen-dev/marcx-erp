// Request of 29 December 2026 (evening call): staff sign in with a link from an e-mail; Muse works like Claude, without an API key.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startApi } from './helpers.js';
import { startDriveMock } from './drive-mock.js';

let api;
let mock;
let own;
const PW = 'Strong#Pass1';
const until = async (ok) => {
  for (let i = 0; i < 60; i++) {
    const v = await ok();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
};
const data = async (t = own) => (await api.call('GET', '/data', undefined, t)).body.state;
const linkIn = (mail, kind) => new RegExp(`#${kind}=([\\w.-]+)`).exec(mail.text)[1];
before(async () => {
  mock = await startDriveMock();
  api = await startApi({ ...mock.env, SETUP_KEY: 'k' });
  own = (await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'TEST TRADERS' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: PW } })).body.token;
  const rec = (id, more) => ({ op: 'create', collection: 'users', id, record: { id, active: true, pass: '', firstLogin: 'waiting', phone: '', email: '', ...more } });
  const r = await api.call('POST', '/sync', { v: 10, ops: [{ op: 'create', collection: 'staff', id: 'ST1', record: { id: 'ST1', name: 'Asha', history: [] } }, rec('U1', { name: 'Asha', username: 'asha', role: 'staff', staffId: 'ST1', email: 'asha@example.com' }), rec('U2', { name: 'Bala', username: 'bala', role: 'staff' })] }, own);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => {
  await api.close();
  await mock.close();
});

test('first login by e-mail: the link goes to the address, one press and the person is in, once', async () => {
  assert.match((await api.call('POST', '/users/U2/invite', { mail: true }, own)).body.error, /has no e-mail address/);
  const sent = await api.call('POST', '/users/U1/invite', { mail: true }, own);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.url, undefined, 'the link itself is not shown to the owner');
  const mail = mock.mails.at(-1);
  assert.equal(mail.to, 'asha@example.com');
  assert.match(mail.text, /Open MARCX ERP/);
  let u = (await data()).users.find((x) => x.id === 'U1');
  assert.deepEqual([u.email, u.firstLogin, u.invite], ['asha@example.com', 'sent', undefined]);
  const token = linkIn(mail, 'welcome');
  const look = (await api.call('POST', '/auth/invite', { token })).body;
  assert.equal(look.name, 'Asha');
  assert.equal((await api.call('POST', '/auth/invite', { token, password: 'short' })).status, 400, 'everybody chooses an own password');
  const inn = await api.call('POST', '/auth/invite', { token, password: 'Asha-own-77', stay: true });
  assert.equal(inn.status, 200, JSON.stringify(inn.body));
  assert.equal((await data(inn.body.token)).users.find((x) => x.id === 'U1').name, 'Asha');
  const until30 = JSON.parse(Buffer.from(inn.body.token.split('.')[0], 'base64url')).exp - Date.now();
  assert.ok(until30 > 29 * 864e5, 'stays signed in for 30 days');
  assert.equal((await api.call('POST', '/auth/invite', { token, password: 'Other-own-88' })).status, 410, 'once only');
  u = (await data()).users.find((x) => x.id === 'U1');
  assert.equal(u.firstLogin, undefined);
  assert.equal((await api.call('POST', '/auth/login', { login: 'asha', password: '' })).status, 401, 'an empty password opens nothing');

  // a QR code or a copied link proves no address: a password is needed there
  const qr = (await api.call('POST', '/users/U2/invite', {}, own)).body.url.split('#welcome=')[1];
  assert.equal((await api.call('POST', '/auth/invite', { token: qr, password: '' })).status, 400);
  const bala = await api.call('POST', '/auth/invite', { token: qr, password: 'Bala-own-77' });
  assert.ok(bala.body.token, 'in at once after choosing the password');
});

test('sign-in link by e-mail: for staff, once, 15 minutes, and nobody learns which logins exist', async () => {
  const ask = (login) => api.call('POST', '/auth/link', { login });
  const n = mock.mails.length;
  const answers = [await ask('nobody@example.com'), await ask('bala'), await ask('hawas')];
  for (const a of answers) assert.deepEqual([a.status, a.body], [200, { ok: true }]);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mock.mails.length, n, 'unknown, no address, owner: no mail');
  assert.equal((await ask('Asha@Example.com')).status, 200);
  assert.ok(await until(() => mock.mails.length > n));
  const mail = mock.mails.at(-1);
  assert.equal(mail.subject, 'Sign in to MARCX ERP');
  await ask('asha');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(mock.mails.length, n + 1, 'not again within a minute');
  const key = linkIn(mail, 'enter');
  assert.equal((await api.call('POST', '/auth/link/use', { key: 'wrong' })).status, 410);
  assert.deepEqual((await api.call('POST', '/auth/link/use', { key })).body, { name: 'Asha', username: 'asha' });
  const inn = await api.call('POST', '/auth/link/use', { key, go: true });
  assert.ok(inn.body.token, 'looking at the link did not use it up');
  assert.equal((await api.call('POST', '/auth/link/use', { key, go: true })).status, 410);

  // lost phone: a new link from the owner ends the old sign-ins
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await api.call('POST', '/users/U1/invite', { mail: true }, own)).status, 200);
  assert.equal((await api.call('GET', '/data', undefined, inn.body.token)).status, 401);
  assert.equal((await api.call('POST', '/users/U1/invite', {}, inn.body.token)).status, 401);
  // switched off: a link does not help
  assert.equal((await api.call('POST', '/users/U1/off', {}, own)).status, 200);
  const off = await api.call('POST', '/auth/invite', { token: linkIn(mock.mails.at(-1), 'welcome'), password: 'Asha-own-99' });
  assert.equal(off.status, 410);
  assert.match(off.body.error, /switched off/);
});

test('Muse: registers itself, signs in with the MARCX login, reads, and its entry waits as a draft “via Muse”', async () => {
  const back = 'https://agent.meta.ai/api/hatch/oauth/callback';
  const post = (url, body, headers = {}) => fetch(api.base + url, { method: 'POST', redirect: 'manual', headers, body });
  const form = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const connect = async (clientId, viaBasic) => {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: back, scope: 'erp', state: 's1', resource: `${api.base}/mcp`, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const page = await (await fetch(`${api.base}/oauth/authorize?${q}`)).text();
    assert.match(page, /Connect Muse/);
    assert.match(page, /agent\.meta\.ai/, 'it says where the sign-in goes');
    const ok = await post(`/oauth/authorize?${q}`, new URLSearchParams({ login: 'hawas', password: PW }), form);
    const to = new URL(ok.headers.get('location'));
    assert.equal(to.origin + to.pathname, back);
    const body = { grant_type: 'authorization_code', code: to.searchParams.get('code'), redirect_uri: back, code_verifier: verifier, ...(viaBasic ? {} : { client_id: clientId }) };
    return (await post('/oauth/token', new URLSearchParams(body), { ...form, ...(viaBasic ? { Authorization: `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:`).toString('base64')}` } : {}) })).json();
  };
  const reg = await (await post('/oauth/register', JSON.stringify({ client_name: 'Claude', redirect_uris: [back] }), { 'Content-Type': 'application/json' })).json();
  const tok = await connect(reg.client_id);
  assert.ok(tok.access_token, JSON.stringify(tok));
  const rpc = async (t, method, params) => (await post('/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` })).json();
  assert.ok((await rpc(tok.access_token, 'tools/list', {})).result.tools.length > 8);
  await api.call('POST', '/sync', { v: 10, ops: [{ op: 'create', collection: 'items', id: 'IT1', record: { id: 'IT1', sku: 'DAI-AC-1T-3S', cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', hsn: '8415', gst: 18 } }] }, own);
  const d = await rpc(tok.access_token, 'tools/call', { name: 'create_purchase', arguments: { seller_name: 'Anil', seller_phone: '9847000111', no_id_reason: 'Will send it later', items: [{ model: 'Daikin 1 ton 3 star', serial: 'DK-1', price: 25800 }] } });
  assert.equal(d.result.isError, false, d.result.content[0].text);
  const s = await data();
  assert.equal(s.purchases.length, 0);
  assert.equal(s.changes[0].args.via, 'Muse');
  assert.ok(s.audit.some((a) => /via Muse/.test(a.action)), 'the name comes from the address it goes back to, not from what the app calls itself');
  assert.equal((await api.call('GET', '/data', undefined, tok.access_token)).status, 401, 'the token of an assistant is no login');

  // the Client ID that Muse may ask for, sent as "Basic"
  const id = (await api.call('POST', '/ai-apps/client', {}, own)).body.clientId;
  assert.ok((await connect(id, true)).access_token);

  // Disconnect
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await api.call('POST', '/ai-apps/stop', {}, own)).status, 200);
  assert.ok((await rpc(tok.access_token, 'tools/list', {})).error);
  assert.equal((await (await post('/oauth/token', new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token }), form)).json()).error, 'invalid_grant');
  assert.equal((await api.call('GET', '/data', undefined, own)).status, 200, 'the owner stays signed in');
});
