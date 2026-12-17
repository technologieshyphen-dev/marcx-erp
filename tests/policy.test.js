// Server-side roles: what each login can load and change (not only hidden in the browser).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword } from '../server/auth.js';
import { startApi } from './helpers.js';

let api;
let owner;
const tok = {};
before(async () => {
  api = await startApi();
});
after(() => api.close());

const user = (id, role, extra = {}) => ({ id, name: id, username: id.toLowerCase(), role, active: true, email: '', phone: '', pass: hashPassword('Pass#2026x'), ...extra });
const login = async (u) => (await api.call('POST', '/auth/login', { login: u, password: 'Pass#2026x' })).body;
const sync = (t, ops, meta) => api.call('POST', '/sync', { ops, meta }, t);

test('setup: owner builds a small book with two teams', async () => {
  const r = await api.call('POST', '/setup', {
    company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED' },
    owner: { name: 'Hawas', username: 'hawas', email: 'hawas@example.com', password: 'Strong#Pass1' },
  });
  owner = r.body;
  const t = owner.token;
  const ops = [
    { op: 'create', collection: 'staff', id: 'SR1', record: { id: 'SR1', name: 'Retail Ravi', team: 'retail', history: [] } },
    { op: 'create', collection: 'users', id: 'RIFAN', record: user('RIFAN', 'admin', { team: 'wholesale' }) },
    { op: 'create', collection: 'users', id: 'RAVI', record: user('RAVI', 'staff', { staffId: 'SR1', team: 'retail' }) },
    { op: 'create', collection: 'users', id: 'BILL', record: user('BILL', 'billing') },
    { op: 'create', collection: 'users', id: 'OFFICE', record: user('OFFICE', 'ops') },
    { op: 'create', collection: 'contacts', id: 'K1', record: { id: 'K1', name: 'Seller', phone: '9847000001', types: ['seller'], idno: 'AADHAAR-1' } },
    { op: 'create', collection: 'purchases', id: 'PB1', record: { id: 'PB1', date: '2026-12-01', contact: 'K1', lines: ['U1'], total: 30000, staff: 'S1', status: 'received' } },
    { op: 'create', collection: 'purchases', id: 'PB2', record: { id: 'PB2', date: '2026-12-01', contact: 'K1', lines: ['U2'], total: 20000, staff: 'SR1', status: 'received' } },
    { op: 'create', collection: 'units', id: 'U1', record: { id: 'U1', pb: 'PB1', serial: 'W1', price: 30000, status: 'sold', sale: 'BOS1' } },
    { op: 'create', collection: 'units', id: 'U2', record: { id: 'U2', pb: 'PB2', serial: 'R1', price: 20000, status: 'in_stock' } },
    { op: 'create', collection: 'sales', id: 'BOS1', record: { id: 'BOS1', date: '2026-12-02', contact: 'K1', tax: 'bos', lines: [{ unit: 'U1', price: 33000 }], exp: 0, comm: 0, status: 'confirmed' } },
    { op: 'create', collection: 'sales', id: 'INV1', record: { id: 'INV1', date: '2026-12-02', contact: 'K1', tax: 'margin', lines: [{ unit: 'U9', price: 5000 }], exp: 0, comm: 0, status: 'confirmed' } },
    { op: 'create', collection: 'priceList', id: 'PL1', record: { id: 'PL1', team: 'retail', item: 'I1', min: 1, max: 2 } },
    { op: 'create', collection: 'priceList', id: 'PL2', record: { id: 'PL2', team: 'wholesale', item: 'I1', min: 3, max: 4 } },
    { op: 'create', collection: 'capital', id: 'CAP1', record: { id: 'CAP1', who: 'P-RIFAN', kind: 'introduced', amount: 100000, date: '2026-12-01' } },
  ];
  const res = await sync(t, ops);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  for (const u of ['RIFAN', 'RAVI', 'BILL', 'OFFICE']) tok[u] = (await login(u.toLowerCase())).token;
  assert.ok(tok.RAVI && tok.BILL);
});

test('staff see only their team: no partners, no other team prices or costs', async () => {
  const s = (await api.call('GET', '/data', undefined, tok.RAVI)).body.state;
  assert.equal(s.investors.length, 0);
  assert.equal(s.capital.length, 0);
  assert.deepEqual(s.priceList.map((r) => r.id), ['PL1']);
  assert.equal(s.units.find((u) => u.id === 'U1').price, null); // wholesale unit: cost hidden
  assert.equal(s.units.find((u) => u.id === 'U2').price, 20000); // own team: visible
  assert.ok(!s.users.find((u) => u.id === 'RIFAN').pass && !('email' in s.users.find((u) => u.id === 'RIFAN')));
  // cannot write sales or price lists
  assert.equal((await sync(tok.RAVI, [{ op: 'update', collection: 'sales', id: 'INV1', record: { id: 'INV1', status: 'cancelled' } }])).status, 403);
  assert.equal((await sync(tok.RAVI, [{ op: 'update', collection: 'priceList', id: 'PL1', record: { id: 'PL1', team: 'retail', min: 0, max: 99 } }])).status, 403);
});

test('billing login sees tax invoices only and never purchase costs', async () => {
  const s = (await api.call('GET', '/data', undefined, tok.BILL)).body.state;
  assert.deepEqual(s.sales.map((x) => x.id), ['INV1']);
  assert.ok(s.units.every((u) => u.price === null));
  assert.ok(s.purchases.every((p) => p.total === null && !p.contact));
  assert.ok(!s.contacts[0].idno);
  // a stock status change keeps the hidden cost on the server
  const r = await sync(tok.BILL, [{ op: 'update', collection: 'units', id: 'U2', record: { id: 'U2', pb: 'PB2', serial: 'R1', price: null, status: 'at_dealer' } }]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const full = (await api.call('GET', '/data', undefined, owner.token)).body.state;
  assert.equal(full.units.find((u) => u.id === 'U2').price, 20000);
  assert.equal(full.units.find((u) => u.id === 'U2').status, 'at_dealer');
});

test('office cannot cancel or change money records; only a change request', async () => {
  assert.equal((await sync(tok.OFFICE, [{ op: 'update', collection: 'sales', id: 'INV1', record: { id: 'INV1', date: '2026-12-02', contact: 'K1', tax: 'margin', lines: [{ unit: 'U9', price: 5000 }], status: 'cancelled' } }])).status, 403);
  const ok = await sync(tok.OFFICE, [{ op: 'create', collection: 'changes', id: 'CR1', record: { id: 'CR1', by: 'OFFICE', status: 'pending', action: 'cancelSale', args: { id: 'INV1', reason: 'Duplicate' } } }]);
  assert.equal(ok.status, 200);
  // cannot approve it
  assert.equal((await sync(tok.OFFICE, [{ op: 'update', collection: 'changes', id: 'CR1', record: { id: 'CR1', by: 'OFFICE', status: 'approved' } }])).status, 403);
  // the admin can
  assert.equal((await sync(tok.RIFAN, [{ op: 'update', collection: 'changes', id: 'CR1', record: { id: 'CR1', by: 'OFFICE', status: 'approved' } }])).status, 200);
  // nobody deletes money records
  assert.equal((await sync(owner.token, [{ op: 'delete', collection: 'sales', id: 'INV1' }])).status, 403);
});

test('admin (Rifan) cannot create or change owner / admin logins; office sees no partner data', async () => {
  assert.equal((await sync(tok.RIFAN, [{ op: 'create', collection: 'users', id: 'X', record: user('X', 'owner') }])).status, 403);
  assert.equal((await sync(tok.RIFAN, [{ op: 'create', collection: 'users', id: 'Y', record: user('Y', 'staff', { team: 'retail' }) }])).status, 200);
  const s = (await api.call('GET', '/data', undefined, tok.OFFICE)).body.state;
  assert.equal(s.capital.length, 0);
  assert.equal(s.settings.profitSplits, undefined);
  // settings: office may not change company settings, and a trimmed copy never wipes hidden ones
  assert.equal((await sync(tok.OFFICE, [], { settings: { ...s.settings, company: 'Other' } })).status, 403);
  assert.equal((await sync(tok.OFFICE, [], { settings: { ...s.settings, brandCodes: { Daikin: 'DAI' } } })).status, 200);
  const full = (await api.call('GET', '/data', undefined, owner.token)).body.state;
  assert.equal(full.settings.brandCodes.Daikin, 'DAI');
  assert.ok(full.settings.profitSplits.length);
});
