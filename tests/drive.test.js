// Google Drive storage + e-mailed sign-in codes (Gmail), against a local mock of Google's APIs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

let drive;
let api;
let token;
before(async () => {
  drive = await startDriveMock();
  api = await startApi(drive.env);
});
after(async () => {
  await api.close();
  await drive.close();
});

const fileNamed = (name) => [...drive.files.values()].find((f) => f.name === name);
const contentOf = (name) => JSON.parse(fileNamed(name).content);
const OWNER = { name: 'Rifan', username: 'rifan', email: 'rifan@example.com', phone: '9847100002', password: 'Drive#Pass2026' };

test('health shows the Drive folder, mail and setup state', async () => {
  const r = await api.call('GET', '/health');
  assert.equal(r.body.storage, 'drive');
  assert.equal(r.body.configured, true, r.body.error);
  assert.equal(r.body.mail, true);
  assert.equal(r.body.needsSetup, true);
  assert.equal(r.body.folder.name, 'MARCX ERP Data');
});

test('setup e-mails a code to the owner before creating the company', async () => {
  const r = await api.call('POST', '/setup', { company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED' }, owner: OWNER });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.verify, true);
  assert.equal(drive.mails.at(-1).to, OWNER.email);
  assert.ok(!fileNamed('meta.json'), 'nothing created yet');
  const wrong = await api.call('POST', '/setup', { challenge: r.body.challenge, code: '000000' });
  assert.equal(wrong.status, 401);
  const ok = await api.call('POST', '/setup', { challenge: r.body.challenge, code: drive.mails.at(-1).code });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.state.settings.twoStep, true);
  const folder = fileNamed('Live');
  assert.deepEqual(folder.parents, [fileNamed('MARCX ERP Data').id]);
  for (const name of ['meta.json', 'users.json', 'sales.json', 'units.json', 'staff.json']) assert.deepEqual(fileNamed(name).parents, [folder.id], name);
  assert.equal(contentOf('sales.json').length, 0);
});

test('owner sign-in needs the e-mailed code', async () => {
  const first = await api.call('POST', '/auth/login', { login: 'rifan', password: OWNER.password });
  assert.equal(first.body.twoStep, true);
  assert.equal(first.body.token, undefined);
  assert.match(first.body.sentTo, /@example\.com$/);
  const code = drive.mails.at(-1).code;
  const v = await api.call('POST', '/auth/verify', { challenge: first.body.challenge, code });
  assert.equal(v.status, 200);
  token = v.body.token;
  const reuse = await api.call('POST', '/auth/verify', { challenge: first.body.challenge, code });
  assert.equal(reuse.status, 400, 'codes are single-use');
});

test('five wrong codes cancel the challenge', async () => {
  const first = await api.call('POST', '/auth/login', { login: 'rifan', password: OWNER.password });
  let last;
  for (let i = 0; i < 5; i++) last = await api.call('POST', '/auth/verify', { challenge: first.body.challenge, code: '111111' });
  assert.equal(last.status, 429);
  const good = await api.call('POST', '/auth/verify', { challenge: first.body.challenge, code: drive.mails.at(-1).code });
  assert.equal(good.status, 400);
});

test('create, update and delete reach the Drive files', async () => {
  const c = await api.call('POST', '/records/expenses', { id: 'EDRIVE', date: '2026-12-06', cat: 'Rent', amount: 15000, mode: 'Bank' }, token);
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.ok(contentOf('expenses.json').some((e) => e.id === 'EDRIVE'));
  await api.call('PATCH', '/records/expenses/EDRIVE', { amount: 16000 }, token);
  assert.equal(contentOf('expenses.json').find((e) => e.id === 'EDRIVE').amount, 16000);
  // money records are voided, never deleted
  const del = await api.call('POST', '/sync', { ops: [{ op: 'delete', collection: 'expenses', id: 'EDRIVE' }] }, token);
  assert.equal(del.status, 403);
  // cancelling is deleting too: it needs the code and the copy in the Google Sheet (POST /remove), also for the owner
  assert.equal((await api.call('PATCH', '/records/expenses/EDRIVE', { status: 'cancelled', cancelReason: 'test' }, token)).status, 403);
  assert.equal(contentOf('expenses.json').find((e) => e.id === 'EDRIVE').status, undefined);
  // plain lists (leave days) can still be deleted
  await api.call('POST', '/records/leaves', { id: 'LVX', staff: 'S1', date: '2026-12-06', days: 1 }, token);
  assert.ok(contentOf('leaves.json').some((e) => e.id === 'LVX'));
  await api.call('POST', '/sync', { ops: [{ op: 'delete', collection: 'leaves', id: 'LVX' }] }, token);
  assert.ok(!contentOf('leaves.json').some((e) => e.id === 'LVX'));
});

test('CSV exports and backups go to subfolders', async () => {
  assert.equal((await api.call('POST', '/exports', { name: 'stock.csv', content: 'sku,qty\nA,1' }, token)).status, 200);
  assert.deepEqual(fileNamed('stock.csv').parents, [fileNamed('Exports').id]);
  assert.equal((await api.call('GET', '/admin/export', undefined, token)).status, 200);
  assert.ok(fileNamed('Backups'));
});

test('an Excel copy is kept in the Drive folder', async () => {
  await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'contacts', id: 'KX', record: { id: 'KX', name: 'Excel Check', types: ['customer'] } }] }, token);
  let f;
  for (let i = 0; i < 50 && !(f = fileNamed('MARCX ERP Data.xlsx')); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(f, 'xlsx created');
  assert.deepEqual(f.parents, [fileNamed('Live').id]);
  assert.equal(f.mimeType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const before = f.modifiedTime;
  await new Promise((r) => setTimeout(r, 20));
  await api.call('POST', '/sync', { ops: [{ op: 'update', collection: 'contacts', id: 'KX', record: { id: 'KX', name: 'Excel Check 2', types: ['customer'] } }] }, token);
  for (let i = 0; i < 50 && fileNamed('MARCX ERP Data.xlsx').modifiedTime === before; i++) await new Promise((r) => setTimeout(r, 100));
  assert.notEqual(fileNamed('MARCX ERP Data.xlsx').modifiedTime, before, 'same file updated, not duplicated');
  assert.equal([...drive.files.values()].filter((x) => x.name === 'MARCX ERP Data.xlsx').length, 1);
});

test('seller bill photos go to the Purchases folder of the month and come back only through the app', async () => {
  await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'purchases', id: 'PBD', record: { id: 'PBD', date: '2026-12-10', contact: 'K', lines: [], total: 1, staff: 'S1', status: 'received' } }] }, token);
  // every byte value, so any text conversion on the way would show
  const original = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256));
  const up = await api.call('POST', '/files', { target: { kind: 'purchase', pb: 'PBD' }, type: 'bill', mime: 'image/png', data: original.toString('base64') }, token);
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const pathOf = (id) => {
    const f = drive.files.get(id);
    return f ? [...(f.parents?.[0] ? pathOf(f.parents[0]) : []), f.name] : [];
  };
  assert.deepEqual(pathOf(up.body.id).slice(0, -1), ['MARCX ERP Data', 'Periods', '2026-12 (06 Dec 2026 - 05 Jan 2027)', 'Purchases', 'PBD']);
  await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'docs', id: 'DD1', record: { id: 'DD1', pb: 'PBD', type: 'bill', fileId: up.body.id, status: 'ok' } }] }, token);
  const res = await fetch(`${api.base}/files/${up.body.id}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 200);
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(original), 'the photo comes back byte for byte');
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${api.base}/files/${up.body.id}`)).status, 401);
});
