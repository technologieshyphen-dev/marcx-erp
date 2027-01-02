// Request of 30 December 2026, Part 0: only the two admins see old purchase rates, sold prices, buyers and the profit on an item.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { can, isAdmin, mayOpen, seesPast } from '../src/lib/access.js';
import { TODAY } from '../src/lib/format.js';
import { setPrice } from '../src/lib/prices.js';
import { requestChange } from '../src/lib/approvals.js';
import { createEmptyData } from '../src/lib/setup.js';
import { diffState } from '../src/sync/diff.js';
import { hashPassword } from '../server/auth.js';
import { redactFor } from '../server/policy.js';
import { startApi } from './helpers.js';

const PW = 'Strong#Pass1';
const OLD = '2026-12-20T06:00:00.000Z';
// Amounts and names that appear nowhere else, so each of them can be looked for in what a login gets.
const PAST = { boughtAsha: 23457, boughtBala: 31273, soldHawas: 28911, soldAsha: 35119, repair: 1777, rateBefore: 22229, asked: 26863 };
const BUYERS = ['Zebra Buyers', 'Yak Traders'];
const FRESH = { bought: 41357, sold: 47713, buyer: 'Walker Fresh' };
const LIMITED = ['office', 'clerk'];
const STAFF = ['asha', 'bala']; // see tests/update8.test.js for the whole of Part 17

let api;
let book;
const id = {};
const tok = {};

/** A book with old bills and with bills that Asha entered today. */
function makeBook() {
  const s = createEmptyData({ company: 'TEST TRADERS', twoStep: false }, { name: 'Hawas', username: 'hawas', email: 'h@example.com', pass: hashPassword(PW) });
  const user = (uid, role, more = {}) => s.users.push({ id: uid, name: uid[0].toUpperCase() + uid.slice(1), username: uid, role, active: true, email: '', phone: '', pass: hashPassword(PW), ...more });
  s.staff.push({ id: 'S2', name: 'Asha', history: [] }, { id: 'S3', name: 'Bala', history: [] });
  user('rifan', 'admin');
  user('asha', 'staff', { staffId: 'S2' });
  user('bala', 'staff', { staffId: 'S3' });
  user('office', 'ops');
  user('clerk', 'billing');
  user('ca', 'accountant');
  const by = (list, rid, uid, at) => Object.assign(s[list].find((x) => x.id === rid), { enteredBy: uid, enteredAt: at, by: uid });
  const buy = (n, staff, uid, price, at, seller = 'Seller One', phone = '9847000001') => {
    const pb = A.createPurchase(s, { date: at.slice(0, 10), staff, goods: 'received', byAdmin: true, seller: { name: seller, phone }, lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', serial: `SN${n}`, cond: 'Used', price }], payNow: price, mode: 'Cash', remark: `paid ${price}` }, uid);
    by('purchases', pb, uid, at);
    s.pay.filter((p) => p.doc === pb).forEach((p) => Object.assign(p, { enteredBy: uid, enteredAt: at }));
    return pb;
  };
  const sell = (pb, staff, uid, price, name, phone, at) => {
    const sale = A.createSale(s, { date: at.slice(0, 10), tax: 'bos', staff, buyer: { name, phone, type: 'dealer' }, lines: [{ unit: s.purchases.find((p) => p.id === pb).lines[0], price }], recvNow: price, mode: 'Cash', byAdmin: true }, uid);
    by('sales', sale, uid, at);
    s.receipts.forEach((r) => r.enteredBy || Object.assign(r, { enteredBy: uid, enteredAt: at }));
    return sale;
  };
  const unit = (pb) => s.purchases.find((p) => p.id === pb).lines[0];
  id.p1 = buy(1, 'S2', 'asha', PAST.boughtAsha, OLD);
  id.p2 = buy(2, 'S3', 'bala', PAST.boughtBala, OLD, 'Seller Two', '9847000002');
  id.p3 = buy(3, 'S2', 'asha', PAST.boughtAsha, OLD);
  id.p4 = buy(4, 'S3', 'bala', PAST.boughtBala, OLD, 'Seller Two', '9847000002');
  id.s1 = sell(id.p1, '', s.users[0].id, PAST.soldHawas, BUYERS[0], '9847000011', OLD);
  id.s2 = sell(id.p3, 'S2', 'asha', PAST.soldAsha, BUYERS[1], '9847000012', OLD);
  A.sendToDealer(s, unit(id.p4), s.contacts.find((k) => k.name === BUYERS[0]).id, '2026-12-21');
  s.jobs.push({ id: 'J1', unit: unit(id.p2), status: 'Done', cost: PAST.repair, estimate: PAST.repair, problem: 'Gas', date: '2026-12-21' });
  s.audit.unshift({ id: 'LX', at: OLD, user: 'Hawas', action: 'Created Normal bill', ref: id.s1, detail: `1 item · ${PAST.soldHawas} · ${BUYERS[0]}` });
  // a request of Asha that was answered days ago
  const free = buy(6, 'S2', 'asha', PAST.boughtAsha, OLD);
  requestChange(s, { action: 'saleBelowList', args: { sale: { date: '2026-12-20', tax: 'bos', staff: 'S2', buyer: { name: BUYERS[0], phone: '9847000011' }, lines: [{ unit: unit(free), price: PAST.asked }] }, byId: 'asha', reason: 'Old model' }, ref: BUYERS[0], summary: `asked ${PAST.asked}` }, s.users.find((u) => u.id === 'asha'));
  Object.assign(s.changes[0], { status: 'rejected', at: OLD, decidedAt: OLD, decidedBy: 'Hawas' });
  id.p6 = free;
  // today, by Asha
  const now = new Date().toISOString();
  id.p5 = buy(5, 'S2', 'asha', FRESH.bought, now, 'Seller Three', '9847000003');
  id.p7 = buy(7, 'S2', 'asha', FRESH.bought, now, 'Seller Three', '9847000003');
  Object.assign(s.purchases.find((p) => p.id === id.p5), { date: TODAY });
  id.s3 = sell(id.p5, 'S2', 'asha', FRESH.sold, FRESH.buyer, '9847000013', now);
  id.item = s.items[0].id;
  setPrice(s, { item: id.item, retail: PAST.rateBefore, wholesale: 30303 }, 'Hawas', OLD);
  setPrice(s, { item: id.item, retailMin: 20002, retail: 34344, wholesaleMin: 30304, wholesale: 30304 }, 'Hawas', new Date().toISOString());
  id.unit = Object.fromEntries(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map((k) => [k, unit(id[k])]));
  return s;
}
const seen = (uid) => redactFor(book, book.users.find((u) => u.id === uid));
/** What of these values is in the text (amounts also with an Indian comma). */
const found = (text, values) => values.filter((v) => text.includes(String(v)) || (typeof v === 'number' && text.includes(v.toLocaleString('en-IN'))));

before(async () => {
  book = makeBook();
  api = await startApi();
  const own = (await api.call('POST', '/setup', { company: { company: 'TEST TRADERS' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: PW } })).body.token;
  const r = await api.call('POST', '/admin/import', { format: 'MARCX_ERP_BACKUP', version: 1, data: book }, own);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const u of ['hawas', 'rifan', 'ca', ...LIMITED, ...STAFF]) {
    tok[u] = (await api.call('POST', '/auth/login', { login: u, password: PW })).body.token;
    assert.ok(tok[u], u);
  }
});
after(() => api.close());
const data = async (u) => (await api.call('GET', '/data', undefined, tok[u])).body.state;

test('Part 0: who may see old prices and buyers', () => {
  assert.deepEqual(['owner', 'admin', 'accountant', 'ops', 'staff', 'billing', 'investor'].filter((role) => seesPast({ role })), ['owner', 'admin', 'accountant']);
  assert.deepEqual(['owner', 'admin', 'accountant'].filter((role) => isAdmin({ role })), ['owner', 'admin']);
  for (const role of ['staff', 'ops', 'billing'])
    for (const page of [...(role === 'staff' ? ['stock', 'items', 'sales', 'staffprofit', 'docs', 'alerts'] : []), 'reports', 'exports', 'dues', 'receipts', 'payments', 'banking', 'today', 'gst', 'returns', 'partners', 'audit']) assert.equal(can({ role }, page), false, `${role} ${page}`);
  assert.equal(mayOpen({ role: 'ops' }, '/party/K1'), false);
  assert.equal(mayOpen({ role: 'ops' }, '/bills'), true);
  assert.equal(mayOpen({ role: 'owner' }, '/profit?t=total'), true);
});

test('Part 0: no old price, no sold price and no buyer in the data of staff, office and billing', async () => {
  const values = Object.values(PAST);
  for (const uid of ['hawas', 'rifan', 'ca']) {
    const u = uid === 'hawas' ? book.users[0].id : uid;
    assert.deepEqual(found(JSON.stringify(seen(u)), values), values, `${uid} sees everything`);
  }
  for (const uid of LIMITED) {
    for (const [from, s] of [['redactFor', seen(uid)], ['/data', await data(uid)]]) {
      assert.deepEqual(found(JSON.stringify(s), values), [], `${uid}: an old amount in ${from}`);
      // the people themselves stay in Contacts; nothing says what they bought
      const { contacts, ...rest } = s;
      assert.ok(contacts.some((k) => k.name === BUYERS[0]));
      const ids = book.contacts.filter((k) => BUYERS.includes(k.name)).map((k) => k.id);
      assert.deepEqual(found(JSON.stringify(rest), [...BUYERS, ...ids]), [], `${uid}: a buyer in ${from}`);
      assert.ok(!/"profit"|"cost":\d|"floor"/.test(JSON.stringify(rest)), `${uid}: a profit or cost in ${from}`);
    }
  }
  // staff: their own purchase price, and nothing of all the rest, not even a name
  for (const [uid, own] of [['asha', PAST.boughtAsha], ['bala', PAST.boughtBala]]) {
    const text = JSON.stringify(await data(uid));
    assert.deepEqual(found(text, values), [own], uid);
    assert.deepEqual(found(text, [...BUYERS, FRESH.sold, FRESH.buyer]), [], uid);
    assert.ok(!/"profit"|"cost":\d|"floor"/.test(text), uid);
  }
});

test('Part 0: a staff login has its own bills whole, on any day; nobody else has them', async () => {
  for (const book2 of [book, (() => { const later = structuredClone(book); for (const list of ['purchases', 'sales', 'pay', 'receipts']) for (const r of later[list]) r.enteredAt = OLD; return later; })()]) {
    const a = redactFor(book2, book2.users.find((u) => u.id === 'asha'));
    assert.deepEqual(a.purchases.map((p) => p.id).sort(), [id.p1, id.p3, id.p5, id.p6, id.p7].sort());
    assert.equal(a.purchases.find((p) => p.id === id.p7).total, FRESH.bought);
    assert.equal(a.units.find((u) => u.id === id.unit.p1).price, PAST.boughtAsha);
    assert.equal(a.units.find((u) => u.id === id.unit.p1).sale, 'sold', 'sold, without the bill');
    assert.deepEqual(a.sales, [], 'selling is not ticked for her');
    assert.deepEqual([...new Set(a.pay.map((p) => p.doc))].sort(), [id.p1, id.p3, id.p5, id.p6, id.p7].sort());
  }
  for (const uid of ['bala', 'office', 'clerk']) assert.deepEqual(found(JSON.stringify(await data(uid)), [FRESH.bought, FRESH.sold]), [], uid);
});

test('Part 0: price list: the price each login may see, never the days before', () => {
  const row = (s) => s.priceList.find((r) => r.item === id.item);
  const a = row(seen('asha'));
  assert.deepEqual([a.retailMin, a.retail, a.wholesale, a.history, a.by], [20002, 34344, undefined, undefined, '']);
  assert.equal(row(seen('office')).history, undefined);
  const c = row(seen('clerk'));
  assert.deepEqual([c.retail, c.wholesale], [34344, undefined]);
  // the wholesale price never reaches a staff login: staff do not sell
  const b = structuredClone(book);
  const bala = b.users.find((u) => u.id === 'bala');
  bala.priceShown = 'both';
  assert.equal(row(redactFor(b, bala)).wholesale, undefined);
  bala.adds = ['purchases', 'sales'];
  assert.deepEqual([row(redactFor(b, bala)).retail, row(redactFor(b, bala)).wholesale], [34344, undefined]);
});

test('Part 0: PDFs, the record address and the Excel of the whole book', async () => {
  const pdf = async (u, kind, doc) => (await fetch(`${api.base}/pdf/${kind}/${encodeURIComponent(doc)}`, { headers: { Authorization: `Bearer ${tok[u]}` } })).status;
  for (const u of LIMITED) {
    for (const [kind, doc] of [['purchase', id.p1], ['cover', id.p1], ['purchase', id.p2], ['sale', id.s1], ['sale', id.s2], ['statement', book.contacts.find((k) => k.name === BUYERS[0]).id], ['account', 'all'], ['receipt', book.receipts[0].id], ['payment', book.pay[0].id], ['approval', id.unit.p4]]) {
      assert.equal(await pdf(u, kind, doc), 403, `${u} ${kind}`);
    }
    const x = await fetch(`${api.base}/excel`, { headers: { Authorization: `Bearer ${tok[u]}` } });
    assert.equal(x.status, 403);
    for (const c of ['units', 'purchases', 'sales', 'pay', 'receipts', 'priceList', 'audit', 'changes', 'jobs']) {
      const r = await api.call('GET', `/records/${c}`, undefined, tok[u]);
      assert.deepEqual(found(JSON.stringify(r.body), [...Object.values(PAST), ...BUYERS]), [], `${u} /records/${c}`);
    }
  }
  assert.equal(await pdf('asha', 'purchase', id.p7), 200, 'the voucher of today');
  assert.equal(await pdf('hawas', 'purchase', id.p1), 200);
  assert.equal(await pdf('rifan', 'sale', id.s1), 200);
  for (const [u, own, other] of [['asha', 'p1', 'p2'], ['bala', 'p2', 'p1']]) {
    assert.equal(await pdf(u, 'purchase', id[own]), 200, 'an own bill, on any day');
    for (const [kind, doc] of [['purchase', id[other]], ['cover', id[other]], ['sale', id.s1], ['sale', id.s2], ['statement', book.contacts[0].id], ['account', 'all'], ['receipt', book.receipts[0].id], ['approval', id.unit.p4]]) assert.equal(await pdf(u, kind, doc), 403, `${u} ${kind}`);
    assert.equal((await fetch(`${api.base}/excel`, { headers: { Authorization: `Bearer ${tok[u]}` } })).status, 403);
  }
  // a harmless change answers with what the login may read, not with the whole stored record
  const r = await api.call('PATCH', `/records/units/${encodeURIComponent(id.unit.p2)}`, { location: 'Office' }, tok.office);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.record.price, null);
  // the link a seller got today still opens tomorrow
  const link = await api.call('POST', '/pdf/share', { kind: 'purchase', id: id.p7 }, tok.asha);
  assert.equal(link.status, 200);
  assert.equal((await fetch(link.body.url.replace(/^https?:\/\/[^/]+\/api/, api.base))).status, 200);
  assert.equal((await api.call('POST', '/pdf/share', { kind: 'purchase', id: id.p2 }, tok.asha)).status, 403);
});

test('Part 0: a save by a login without the old prices never wipes them', async () => {
  const change = async (u, fn) => {
    const base = await data(u);
    const next = structuredClone(base);
    fn(next);
    const { ops, meta } = diffState(base, next);
    const r = await api.call('POST', '/sync', { v: 10, ops, meta, batch: Math.random().toString(36) }, tok[u]);
    assert.equal(r.status, 200, `${u}: ${JSON.stringify(r.body)}`);
  };
  const before = await data('hawas');
  await change('office', (s) => A.moveUnits(s, { units: [id.unit.p6], to: 'Godown', date: TODAY }, { name: 'Office' }));
  await change('office', (s) => A.returnFromDealer(s, id.unit.p4));
  await change('office', (s) => (s.contacts.find((k) => k.name === BUYERS[1]).place = 'Kochi'));
  const full = await data('hawas');
  const u = (s, k) => s.units.find((x) => x.id === id.unit[k]);
  assert.equal(u(full, 'p6').price, PAST.boughtAsha);
  assert.deepEqual([u(full, 'p4').status, u(full, 'p4').dealer, u(full, 'p4').price], ['in_stock', '', PAST.boughtBala]);
  assert.equal(u(full, 'p1').sale, id.s1);
  for (const list of ['purchases', 'sales', 'pay', 'receipts', 'priceList', 'jobs']) assert.deepEqual(full[list], before[list], list);
  // the office sends it to a dealer again: the name arrives, and is not shown back
  await change('office', (s) => A.sendToDealer(s, id.unit.p4, s.contacts.find((k) => k.name === BUYERS[0]).id));
  assert.equal(u(await data('hawas'), 'p4').dealer, book.contacts.find((k) => k.name === BUYERS[0]).id);
  assert.equal(u(await data('office'), 'p4').dealer, '');
});

test('Part 0: a purchase for more than the purchase price is marked on the server too', async () => {
  const save = async (u, fn) => {
    const base = await data(u);
    const next = structuredClone(base);
    fn(next);
    const { ops, meta } = diffState(base, next);
    return api.call('POST', '/sync', { v: 10, ops, meta, batch: Math.random().toString(36) }, tok[u]);
  };
  const buy = (n, price) => (s) => {
    const pb = A.createPurchase(s, { date: TODAY, staff: 'S3', goods: 'received', byAdmin: true, seller: { name: 'Seller Two', phone: '9847000002' }, lines: [{ item: id.item, serial: `RG${n}`, cond: 'Used', price }] }, 'bala');
    delete s.purchases.find((p) => p.id === pb).range; // a phone that says nothing about it
  };
  for (const [n, price] of [[1, 36000], [2, 30000]]) {
    const r = await save('bala', buy(n, price));
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const all = (await data('hawas')).purchases.slice(-2);
  assert.deepEqual(all.map((p) => [p.range.status, p.range.over.length]), [['pending', 1], ['ok', 0]]);
  assert.equal(all[0].range.over[0].max, 34344);
});

test('Part 8: the SKU box: code first, then brand and model, the ones used last on top', async () => {
  const { searchSkus, skuRows, recentSkus, wordsIn, groupBySku, daysText } = await import('../src/lib/stocklist.js');
  const item = (i, sku, cat, brand, model) => ({ id: i, sku, cat, brand, model });
  const S = {
    items: [item('A', 'AcVOL1/3', 'AC', 'Voltas', '1 ton 3 star'), item('B', 'AcVOL1.5/3', 'AC', 'Voltas', '1.5 ton 3 star'), item('C', 'TV43', 'TV', 'Sony', '43 Bravia'), { ...item('D', 'OLD', 'TV', 'Sony', 'x'), deleted: true }],
    units: [
      { id: 'U1', item: 'A', cat: 'AC', cond: 'Used', status: 'in_stock', serial: 'S1' },
      { id: 'U2', item: 'A', cat: 'AC', cond: 'Used', status: 'at_dealer', serial: 'S2' },
      { id: 'U3', item: 'A', cat: 'AC', cond: 'New box', status: 'in_stock', serial: 'S3' },
      { id: 'U4', item: 'C', cat: 'TV', cond: 'Used', status: 'sold', serial: 'S4' },
    ],
    purchases: [
      { id: 'P1', date: '2026-12-01', enteredBy: 'x', lines: ['U1'] },
      { id: 'P2', date: '2026-12-02', enteredBy: 'me', lines: ['U4'] },
    ],
    sales: [],
  };
  const rows = skuRows(S);
  assert.deepEqual(rows.map((r) => [r.sku, r.stock, r.conds]), [['AcVOL1/3', 3, 'Used 2 · New box 1'], ['AcVOL1.5/3', 0, ''], ['TV43', 0, '']]);
  assert.deepEqual(recentSkus(S, { id: 'me' }), ['C', 'A'], 'my own bills first');
  const empty = searchSkus(rows, '', ['C']);
  assert.deepEqual([empty.last.map((r) => r.id), empty.rows.map((r) => r.id)], [['C'], ['A', 'B']]);
  const ids = (q) => searchSkus(rows, q).rows.map((r) => r.id);
  assert.deepEqual(ids('voltas 1 ton'), ['A']);
  assert.deepEqual(ids('vol13')[0], 'A', 'without the slash');
  assert.deepEqual(ids('acvol'), ['A', 'B']);
  assert.deepEqual(ids('bravia sony'), ['C']);
  assert.deepEqual(ids('zzz'), []);
  assert.ok(wordsIn('AC used', 'AcVOL1/3 Voltas 1 ton 3 star Used'));
  const g = groupBySku(S, S.units.filter((u) => u.status !== 'sold'));
  assert.deepEqual(g.map((x) => [x.sku, x.name, x.units.length]), [['AcVOL1/3', 'Voltas 1 ton 3 star', 3]]);
  assert.deepEqual([daysText([1]), daysText([4, 12]), daysText([])], ['1 day', '4–12 days', '']);
});

test('Part 8: an item on a proforma is “On hold” for everybody, without the name of the buyer', async () => {
  const { createEngine } = await import('../src/lib/engine.js');
  const { saveProforma } = await import('../src/lib/proforma.js');
  const s = structuredClone(book);
  const pf = saveProforma(s, { date: TODAY, tax: 'bos', buyer: { name: BUYERS[1], phone: '9847000012', type: 'dealer' }, lines: [{ unit: id.unit.p6, price: PAST.asked }], byAdmin: true }, s.users[0].id);
  const unit = s.units.find((u) => u.id === id.unit.p6);
  assert.equal(createEngine(s).onHold(unit), pf);
  for (const uid of LIMITED) {
    const v = redactFor(s, s.users.find((u) => u.id === uid));
    assert.equal(createEngine(v).onHold(v.units.find((u) => u.id === unit.id)), true, uid);
    assert.deepEqual(found(JSON.stringify({ ...v, contacts: [] }), [PAST.asked, ...BUYERS, pf]), [], uid);
  }
  Object.assign(s.proformas[0], { status: 'cancelled' });
  assert.equal(createEngine(s).onHold(unit), '');
});
