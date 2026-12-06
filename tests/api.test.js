import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApi } from './helpers.js';

let api;
let owner;
before(async () => {
  api = await startApi();
});
after(() => api.close());

test('health reports file storage', async () => {
  const r = await api.call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.storage, 'file');
  assert.equal(r.body.configured, true);
});

test('login seeds the company data and returns a token', async () => {
  const bad = await api.call('POST', '/auth/login', { login: 'hawaz', password: 'nope' });
  assert.equal(bad.status, 401);
  const r = await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Marcx@2026' });
  assert.equal(r.status, 200);
  assert.ok(r.body.token);
  assert.equal(r.body.user.username, 'hawaz');
  assert.equal(r.body.user.pass, undefined);
  owner = r.body;
  // other users' password hashes are never sent
  const others = r.body.state.users.filter((u) => u.id !== r.body.user.id);
  assert.ok(others.every((u) => !('pass' in u)));
  assert.ok(r.body.state.users.find((u) => u.id === r.body.user.id).pass);
  // one JSON file per collection + meta
  const files = fs.readdirSync(api.dir);
  for (const f of ['meta.json', 'users.json', 'sales.json', 'units.json', 'audit.json']) assert.ok(files.includes(f), f);
});

test('data requires a session', async () => {
  assert.equal((await api.call('GET', '/data')).status, 401);
  const r = await api.call('GET', '/data', undefined, owner.token);
  assert.equal(r.status, 200);
  assert.ok(r.body.state.sales.length > 10);
});

test('REST create / read / update / delete a contact', async () => {
  const t = owner.token;
  const c = await api.call('POST', '/records/contacts', { id: 'KTEST', types: ['customer'], name: 'Test Buyer', phone: '9876543210', state: 'Kerala' }, t);
  assert.equal(c.status, 201);
  const dup = await api.call('POST', '/records/contacts', { id: 'KTEST', name: 'x' }, t);
  assert.equal(dup.status, 409);
  const g = await api.call('GET', '/records/contacts/KTEST', undefined, t);
  assert.equal(g.body.record.name, 'Test Buyer');
  const u = await api.call('PATCH', '/records/contacts/KTEST', { place: 'Kochi' }, t);
  assert.equal(u.body.record.place, 'Kochi');
  assert.equal(u.body.record.name, 'Test Buyer');
  const onDisk = JSON.parse(fs.readFileSync(path.join(api.dir, 'contacts.json'), 'utf8'));
  assert.equal(onDisk.find((x) => x.id === 'KTEST').place, 'Kochi');
  const d = await api.call('DELETE', '/records/contacts/KTEST', undefined, t);
  assert.equal(d.status, 200);
  assert.equal((await api.call('GET', '/records/contacts/KTEST', undefined, t)).status, 404);
});

test('sync applies batches, keeps password hashes and merges counters', async () => {
  const t = owner.token;
  const before = (await api.call('GET', '/revision', undefined, t)).body.rev;
  const me = owner.state.users.find((u) => u.id === owner.user.id);
  const other = owner.state.users.find((u) => u.id !== owner.user.id);
  const r = await api.call('POST', '/sync', {
    baseRev: before,
    ops: [
      { op: 'create', collection: 'expenses', id: 'ETEST', record: { id: 'ETEST', date: '2026-12-06', cat: 'Office', amount: 500, mode: 'Cash' }, index: 0 },
      { op: 'update', collection: 'users', id: other.id, record: { ...other, phone: '9000000001' } },
      { op: 'update', collection: 'users', id: me.id, record: { ...me, lastLogin: 'x' } },
      { op: 'create', collection: 'audit', id: 'LTEST', record: { id: 'LTEST', action: 'Test', at: new Date().toISOString() }, index: 0 },
    ],
    meta: { n: { 'INV/26-27': 1 } },
  }, t);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rev, before + 1);
  const users = JSON.parse(fs.readFileSync(path.join(api.dir, 'users.json'), 'utf8'));
  assert.ok(users.find((u) => u.id === other.id).pass, 'hash kept');
  assert.equal(users.find((u) => u.id === other.id).phone, '9000000001');
  const expenses = JSON.parse(fs.readFileSync(path.join(api.dir, 'expenses.json'), 'utf8'));
  assert.equal(expenses[0].id, 'ETEST');
  const meta = JSON.parse(fs.readFileSync(path.join(api.dir, 'meta.json'), 'utf8'));
  assert.ok(meta.n['INV/26-27'] >= 1);
  const audit = await api.call('POST', '/sync', { ops: [{ op: 'delete', collection: 'audit', id: 'LTEST' }] }, t);
  assert.equal(audit.status, 403);
});

test('investor logins are read-only', async () => {
  const inv = await api.call('POST', '/auth/login', { login: 'investor', password: 'Invest@2026' });
  assert.equal(inv.status, 200);
  const w = await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'expenses', id: 'EX2', record: { id: 'EX2' } }] }, inv.body.token);
  assert.equal(w.status, 403);
  const own = inv.body.state.users.find((u) => u.id === inv.body.user.id);
  const ok = await api.call('POST', '/sync', { ops: [{ op: 'update', collection: 'users', id: own.id, record: { ...own, lastLogin: 'now' } }] }, inv.body.token);
  assert.equal(ok.status, 200);
});

test('staff cannot edit other users; tampered tokens are refused', async () => {
  const st = await api.call('POST', '/auth/login', { login: 'nimisha', password: 'Staff@2026' });
  const other = st.body.state.users.find((u) => u.id !== st.body.user.id);
  const r = await api.call('POST', '/sync', { ops: [{ op: 'update', collection: 'users', id: other.id, record: { ...other, role: 'owner' } }] }, st.body.token);
  assert.equal(r.status, 403);
  const forged = st.body.token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  assert.equal((await api.call('GET', '/data', undefined, forged)).status, 401);
});

test('export, reset and import keep a backup first', async () => {
  const t = owner.token;
  const ex = await api.call('GET', '/admin/export', undefined, t);
  assert.equal(ex.status, 200);
  assert.equal(ex.body.backup.format, 'MARCX_ERP_BACKUP');
  const reset = await api.call('POST', '/admin/reset', {}, t);
  assert.equal(reset.status, 200);
  const imp = await api.call('POST', '/admin/import', ex.body.backup, t);
  assert.equal(imp.status, 200);
  const backups = fs.readdirSync(path.join(api.dir, 'Backups'));
  assert.ok(backups.length >= 3);
  const data = await api.call('GET', '/data', undefined, t);
  assert.ok(data.body.state.expenses.some((e) => e.id === 'ETEST'));
});

test('CSV exports are saved', async () => {
  const r = await api.call('POST', '/exports', { name: 'sales.csv', content: 'a,b\n1,2' }, owner.token);
  assert.equal(r.status, 200);
  assert.ok(fs.existsSync(path.join(api.dir, 'Exports', 'sales.csv')));
});
