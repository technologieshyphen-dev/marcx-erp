// The same create / update / delete flows, stored through the Google Drive client (against a local mock).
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

test('health shows the Drive folder', async () => {
  const r = await api.call('GET', '/health');
  assert.equal(r.body.storage, 'drive');
  assert.equal(r.body.credentials, 'oauth');
  assert.equal(r.body.configured, true, r.body.error);
  assert.equal(r.body.folder.name, 'MARCX ERP Data');
});

test('first login creates one JSON file per collection in the Drive folder', async () => {
  const r = await api.call('POST', '/auth/login', { login: 'rifan', password: 'Marcx@2026' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  token = r.body.token;
  const folder = fileNamed('MARCX ERP Data');
  assert.equal(folder.mimeType, 'application/vnd.google-apps.folder');
  for (const name of ['meta.json', 'users.json', 'sales.json', 'purchases.json', 'units.json']) {
    const f = fileNamed(name);
    assert.ok(f, name);
    assert.deepEqual(f.parents, [folder.id]);
  }
  assert.equal(contentOf('meta.json').rev, 1);
});

test('create, update and delete reach the Drive files', async () => {
  const c = await api.call('POST', '/records/expenses', { id: 'EDRIVE', date: '2026-12-06', cat: 'Rent', amount: 15000, mode: 'Bank' }, token);
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.ok(contentOf('expenses.json').some((e) => e.id === 'EDRIVE'));
  const u = await api.call('PATCH', '/records/expenses/EDRIVE', { amount: 16000 }, token);
  assert.equal(u.status, 200);
  assert.equal(contentOf('expenses.json').find((e) => e.id === 'EDRIVE').amount, 16000);
  const s = await api.call('POST', '/sync', { ops: [{ op: 'delete', collection: 'expenses', id: 'EDRIVE' }] }, token);
  assert.equal(s.status, 200);
  assert.ok(!contentOf('expenses.json').some((e) => e.id === 'EDRIVE'));
  // a brand-new collection gets its own file
  const n = await api.call('POST', '/sync', { ops: [{ op: 'create', collection: 'letters', id: 'HR1', record: { id: 'HR1', kind: 'offer' } }] }, token);
  assert.equal(n.status, 200);
  assert.equal(contentOf('letters.json')[0].id, 'HR1');
  assert.ok(contentOf('meta.json').collections.includes('letters'));
});

test('data is read back from the Drive files', async () => {
  const r = await api.call('GET', '/data', undefined, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.state.letters[0].id, 'HR1');
  assert.ok(r.body.rev >= 4);
});

test('CSV exports and backups go to subfolders', async () => {
  const e = await api.call('POST', '/exports', { name: 'stock.csv', content: 'sku,qty\nA,1' }, token);
  assert.equal(e.status, 200);
  const exportsFolder = fileNamed('Exports');
  assert.deepEqual(fileNamed('stock.csv').parents, [exportsFolder.id]);
  const b = await api.call('GET', '/admin/export', undefined, token);
  assert.equal(b.status, 200);
  assert.ok(fileNamed('Backups'));
});
