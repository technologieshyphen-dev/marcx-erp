import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { startApi } from './helpers.js';

let api;
let owner;
let staff;
before(async () => {
  api = await startApi();
});
after(() => api.close());

const SETUP = {
  company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED', address: 'Mavoor Road, Kozhikode', state: 'Kerala', phone: '9847000111' },
  owner: { name: 'Hawaz', username: 'hawaz', email: 'owner@example.com', phone: '9847100001', password: 'Strong#Pass1' },
};

test('a new install needs setup and has no demo data', async () => {
  const h = await api.call('GET', '/health');
  assert.equal(h.body.storage, 'file');
  assert.equal(h.body.needsSetup, true);
  const login = await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Marcx@2026' });
  assert.equal(login.status, 409);
});

test('setup validates input', async () => {
  const weak = await api.call('POST', '/setup', { ...SETUP, owner: { ...SETUP.owner, password: 'short' } });
  assert.equal(weak.status, 400);
  const noMail = await api.call('POST', '/setup', { ...SETUP, owner: { ...SETUP.owner, email: 'nope' } });
  assert.equal(noMail.status, 400);
});

test('setup creates an empty company with the owner (no e-mail → two-step off)', async () => {
  const r = await api.call('POST', '/setup', SETUP);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  owner = r.body;
  assert.ok(owner.token);
  const s = owner.state;
  assert.equal(s.users.length, 1);
  assert.equal(s.users[0].role, 'owner');
  for (const c of ['sales', 'purchases', 'units', 'contacts', 'items', 'expenses', 'capital']) assert.equal(s[c].length, 0, c);
  // the three partners and their 40/30/30 split come with every new book
  assert.deepEqual(s.investors.filter((i) => i.kind === 'partner').map((i) => i.name), ['Rifan', 'Momi (Muhammed)', 'Hawaz']);
  assert.deepEqual(Object.values(s.settings.profitSplits[0].shares), [40, 30, 30]);
  assert.equal(s.version, 10);
  assert.equal(s.settings.company, 'INMARKX DIGI HUB PRIVATE LIMITED');
  assert.equal(s.settings.twoStep, false);
  assert.deepEqual(s.accounts.map((a) => [a.kind, a.opening || 0]), [['cash', 0], ['bank', 0], ['upi', 0]]);
  const again = await api.call('POST', '/setup', SETUP);
  assert.equal(again.status, 409);
  assert.equal((await api.call('GET', '/health')).body.needsSetup, false);
});

test('login works with the new password only', async () => {
  assert.equal((await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Marcx@2026' })).status, 401);
  const r = await api.call('POST', '/auth/login', { login: 'owner@example.com', password: 'Strong#Pass1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.pass, undefined);
});

test('REST create / read / update / delete a contact', async () => {
  const t = owner.token;
  const c = await api.call('POST', '/records/contacts', { id: 'K1', types: ['customer'], name: 'Test Buyer', phone: '9876543210', state: 'Kerala' }, t);
  assert.equal(c.status, 201);
  assert.equal((await api.call('POST', '/records/contacts', { id: 'K1', name: 'x' }, t)).status, 409);
  assert.equal((await api.call('GET', '/records/contacts/K1', undefined, t)).body.record.name, 'Test Buyer');
  const u = await api.call('PATCH', '/records/contacts/K1', { place: 'Kochi' }, t);
  assert.equal(u.body.record.place, 'Kochi');
  const onDisk = JSON.parse(fs.readFileSync(path.join(api.dir, 'Live', 'contacts.json'), 'utf8'));
  assert.equal(onDisk[0].place, 'Kochi');
  // records are never deleted — not even by the owner
  assert.equal((await api.call('DELETE', '/records/contacts/K1', undefined, t)).status, 403);
  assert.equal((await api.call('GET', '/records/contacts/K1', undefined, t)).status, 200);
});

test('sync: owner adds a staff login; hashes kept; counters merge; audit append-only; reserved names', async () => {
  const t = owner.token;
  const before = (await api.call('GET', '/revision', undefined, t)).body.rev;
  const staffUser = { id: 'USR2', name: 'Nimisha', username: 'nimisha', role: 'staff', active: true, pass: 'a'.repeat(64) };
  const r = await api.call('POST', '/sync', {
    v: DATA_VERSION, baseRev: before,
    ops: [
      { op: 'create', collection: 'users', id: 'USR2', record: staffUser },
      { op: 'create', collection: 'expenses', id: 'E1', record: { id: 'E1', date: '2026-12-06', cat: 'Office', amount: 500, mode: 'Cash' }, index: 0 },
      { op: 'create', collection: 'audit', id: 'LT', record: { id: 'LT', action: 'Test', at: new Date().toISOString() }, index: 0 },
    ],
    meta: { n: { 'INV/26-27': 1 } },
  }, t);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.rev > before);
  const { pass, ...noPass } = staffUser;
  await api.call('POST', '/sync', { ops: [{ op: 'update', collection: 'users', id: 'USR2', record: { ...noPass, phone: '9000000001' } }] }, t);
  const users = JSON.parse(fs.readFileSync(path.join(api.dir, 'Live', 'users.json'), 'utf8'));
  assert.equal(users.find((u) => u.id === 'USR2').pass, 'a'.repeat(64));
  assert.equal((await api.call('POST', '/sync', { ops: [{ op: 'delete', collection: 'audit', id: 'LT' }] }, t)).status, 403);
  assert.equal((await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'auth', id: 'x', record: { id: 'x' } }] }, t)).status, 400);
});

test('staff cannot edit other users; investors are read-only; forged tokens refused', async () => {
  const t = owner.token;
  const { createHash } = await import('node:crypto');
  const h = (p) => createHash('sha256').update(`marcx::${p}`).digest('hex');
  await api.call('POST', '/sync', { ops: [
    { op: 'update', collection: 'users', id: 'USR2', record: { id: 'USR2', name: 'Nimisha', username: 'nimisha', role: 'staff', active: true, pass: h('Staff#2026') } },
    { op: 'create', collection: 'users', id: 'USR3', record: { id: 'USR3', name: 'Inv', username: 'inv', role: 'investor', active: true, pass: h('Inv#2026x') } },
  ] }, t);
  staff = (await api.call('POST', '/auth/login', { login: 'nimisha', password: 'Staff#2026' })).body;
  assert.ok(staff.token);
  assert.equal((await api.call('POST', '/sync', { ops: [{ op: 'update', collection: 'users', id: 'USR1', record: { id: 'USR1', role: 'staff' } }] }, staff.token)).status, 403);
  const inv = (await api.call('POST', '/auth/login', { login: 'inv', password: 'Inv#2026x' })).body;
  assert.equal((await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'expenses', id: 'E2', record: { id: 'E2' } }] }, inv.token)).status, 403);
  const forged = staff.token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  assert.equal((await api.call('GET', '/data', undefined, forged)).status, 401);
});

test('backup export and restore keep a copy first; demo reset is gone', async () => {
  const t = owner.token;
  const ex = await api.call('GET', '/admin/export', undefined, t);
  assert.equal(ex.body.backup.format, 'MARCX_ERP_BACKUP');
  assert.equal((await api.call('POST', '/admin/reset', {}, t)).status, 404);
  const imp = await api.call('POST', '/admin/import', ex.body.backup, t);
  assert.equal(imp.status, 200, JSON.stringify(imp.body));
  assert.ok(fs.readdirSync(path.join(api.dir, 'Backups')).length >= 2);
});

test('CSV exports are saved', async () => {
  const r = await api.call('POST', '/exports', { name: 'sales.csv', content: 'a,b\n1,2' }, owner.token);
  assert.equal(r.status, 200);
  assert.ok(fs.existsSync(path.join(api.dir, 'Exports', 'sales.csv')));
});

test('five wrong passwords lock the login for 15 minutes', async () => {
  let r;
  for (let i = 0; i < 5; i++) r = await api.call('POST', '/auth/login', { login: 'nimisha', password: 'wrong-pass-1' });
  assert.equal(r.status, 401);
  assert.match(r.body.error, /locked/);
  const right = await api.call('POST', '/auth/login', { login: 'nimisha', password: 'Staff#2026' });
  assert.equal(right.status, 429, 'even the right password waits until the lock ends');
  const other = await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Strong#Pass1' });
  assert.equal(other.status, 200, 'other logins are not affected');
});

test('owner can recover the login with the setup key', async () => {
  process.env.SETUP_KEY = 'recover-key-1';
  assert.equal((await api.call('POST', '/auth/recover', { setupKey: 'nope', password: 'Brand#New2026' })).status, 403);
  const r = await api.call('POST', '/auth/recover', { setupKey: 'recover-key-1', password: 'Brand#New2026' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.username, 'hawaz');
  assert.equal((await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Strong#Pass1' })).status, 401);
  assert.equal((await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Brand#New2026' })).status, 200);
});

test('an Excel copy of the books is kept up to date and can be downloaded', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const t = (await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Brand#New2026' })).body.token;
  await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'expenses', id: 'EXL1', record: { id: 'EXL1', date: '2026-12-06', cat: 'Rent', amount: 7777, mode: 'Bank' }, index: 0 }] }, t);
  const file = path.join(api.dir, 'Live', 'MARCX ERP Data.xlsx');
  for (let i = 0; i < 40 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 500));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const names = wb.worksheets.map((w) => w.name);
  for (const n of ['Read me', 'Users', 'Contacts', 'Sales', 'Purchases', 'Expenses', 'Settings']) assert.ok(names.includes(n), n);
  const exp = wb.getWorksheet('Expenses');
  const header = exp.getRow(1).values;
  const amountCol = header.indexOf('amount');
  const values = [];
  exp.eachRow((row, i) => i > 1 && values.push(row.getCell(amountCol).value));
  assert.ok(values.includes(7777), 'new expense is in the Excel file');
  const users = wb.getWorksheet('Users');
  assert.ok(!users.getRow(1).values.includes('pass'), 'password hashes are not exported');
  const res = await fetch(`${api.base}/excel`, { headers: { Authorization: `Bearer ${t}` } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /spreadsheetml/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  assert.equal((await fetch(`${api.base}/excel`)).status, 401);
});

test('two-step switched on without Gmail permission never locks the owner out', async () => {
  const t = (await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Brand#New2026' })).body.token;
  const data = (await api.call('GET', '/data', undefined, t)).body;
  const rev = (await api.call('GET', '/revision', undefined, t)).body.rev;
  // security settings do not come with an ordinary save, not even from the owner
  const r = await api.call('POST', '/sync', { v: DATA_VERSION, baseRev: rev, ops: [], meta: { settings: { ...data.state.settings, twoStep: true } } }, t);
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal((await api.call('POST', '/security', { patch: { twoStep: true } }, t)).status, 200);
  const login = await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Brand#New2026' });
  assert.equal(login.status, 200);
  assert.ok(login.body.token, 'password-only sign-in while e-mail cannot be sent');
});

test('a page left open since before an update cannot save with the old rules', async () => {
  const t = (await api.call('POST', '/auth/login', { login: 'hawaz', password: 'Brand#New2026' })).body.token;
  const r = await api.call('POST', '/sync', { baseRev: 1, ops: [], meta: { theme: 'x' } }, t);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Reload this page/);
});
