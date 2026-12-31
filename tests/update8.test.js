// Requests of 31 December 2026: proforma invoice (Part 19), staff see only their own work (Part 17), safety (Part 16), SKU change.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { addAreasFor, can, canAdd } from '../src/lib/access.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays } from '../src/lib/format.js';
import { holdProblem, holds, pfState } from '../src/lib/holds.js';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { checkImport, readPriceTable, setPrice, splitChanges } from '../src/lib/prices.js';
import { cancelProforma, convertProforma, extendProforma, markSent, pfAdvance, pfOpen, pfTotal, receiveAdvance, refundAdvance, releaseHold, saveProforma } from '../src/lib/proforma.js';
import { removeMany } from '../src/lib/remove.js';
import { salaryPaid } from '../src/lib/salary.js';
import { createEmptyData } from '../src/lib/setup.js';
import { setSaleSeries } from '../src/lib/series.js';
import { changeSkus, cleanBrand, cleanModel, skuPlan } from '../src/lib/sku.js';
import { diffState } from '../src/sync/diff.js';
import { hashPassword } from '../server/auth.js';
import { proformaPdf } from '../server/pdf.js';
import { redactFor } from '../server/policy.js';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

const PW = 'Strong#Pass1';
const OWNER = { id: 'USR1', name: 'Owner', role: 'owner', active: true };
const customer = { name: 'Blue Traders', phone: '9847022222', type: 'dealer', state: 'Kerala' };
let n = 0;
const buyLine = (x = {}) => ({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `PF${++n}`, cond: 'Used', price: 20000, ...x });
/** A shop with `count` units of one SKU in stock and 50,000 in Money now. */
function shop(count = 6) {
  const s = createEmptyData({ company: 'TEST TRADERS', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: addDays(TODAY, -30), minProfit: 0 }, { name: 'Owner', username: 'owner', email: 'o@example.com', pass: 'x' });
  setSaleSeries(s, { prefix: 'MRC', next: 441 });
  A.createPurchase(s, { date: addDays(TODAY, -5), staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines: Array.from({ length: count }, () => buyLine()), payNow: 0 }, 'USR1');
  return s;
}
const books = (s) => {
  const c = createEngine(s);
  return [c.money().total, c.totalProfit().profit ?? c.totalProfit().total, c.stockUnits().length, s.sales.length, s.n.MRC, c.gstOf ? 0 : 0];
};
const stock = (s) => s.units.filter((u) => u.status === 'in_stock');

// ---- Part 19 ---------------------------------------------------------------------------------------------------------
test('19: five items on hold, nothing in the books, no other bill can sell them, own number series', () => {
  const s = shop(6);
  const item = s.items[0].id;
  const was = JSON.stringify(books(s));
  const pf = saveProforma(s, { date: TODAY, buyer: customer, tax: 'bos', lines: [{ item, qty: 5, price: 26000, disc: 500 }], byAdmin: true }, 'USR1');
  assert.match(pf, /^PF-\d\d-0001$/);
  const p = s.proformas[0];
  assert.deepEqual([p.validUntil, pfTotal(p), pfState(p)], [addDays(TODAY, 7), 127500, 'draft'], 'seven days, the discount is off each piece');
  const c = createEngine(s);
  assert.equal(stock(s).filter((u) => c.onHold(u) === pf).length, 5);
  assert.equal(JSON.stringify(books(s)), was, 'no sale, no profit, no stock out, no bill number used');
  // one unit is free, a second one is not
  const sell = (units, more = {}) => A.createSale(s, { date: TODAY, tax: 'bos', buyer: { name: 'Other', phone: '9847033333', type: 'customer' }, lines: units.map((u) => ({ unit: u.id, price: 27000 })), byAdmin: true, ...more }, 'USR1');
  assert.throws(() => sell(stock(s).slice(0, 2)), /5 on hold for PF-.*Blue Traders.*Release the hold first/);
  assert.equal(sell([stock(s)[0]]), 'MRC-441', 'by SKU only, any one that is over can go');
  assert.throws(() => sell([stock(s)[0]]), /on hold/);
  assert.throws(() => A.sendToDealer(s, stock(s)[0].id, s.contacts[0].id), /on hold/);
  // another customer cannot get them promised either
  const two = saveProforma(s, { date: TODAY, buyer: { ...customer, name: 'Green', phone: '9847044444' }, tax: 'bos', lines: [{ item, qty: 2, price: 26000 }], byAdmin: true }, 'USR1');
  assert.deepEqual([...holds(s).short.values()], [2], '“To arrange”: 2');
  assert.throws(() => saveProforma(structuredClone(s), { date: TODAY, buyer: { ...customer, phone: '9847055555' }, tax: 'bos', lines: [{ item, qty: 1, price: 26000 }] }, 'x'), /Only 0 in stock.*To arrange/, 'only the owner or an admin may promise what is not there');
  cancelProforma(s, { id: two, reason: 'Not wanted' });
  assert.equal(holds(s).short.size, 0);
});

test('19: exact units, edit with history, extend, release, expire: the items are free again and the books never moved', () => {
  const s = shop(3);
  const [a, b, d] = stock(s);
  const was = JSON.stringify(books(s));
  const pf = saveProforma(s, { date: TODAY, buyer: customer, tax: 'margin', lines: [{ unit: a.id, price: 26000 }, { unit: b.id, price: 26000 }], byAdmin: true }, 'USR1');
  const p = s.proformas[0];
  assert.throws(() => saveProforma(structuredClone(s), { date: TODAY, buyer: { ...customer, phone: '9847044444' }, tax: 'bos', lines: [{ unit: a.id, price: 1 }], byAdmin: true }, 'USR1'), new RegExp(`on hold for ${pf}`));
  saveProforma(s, { id: pf, date: TODAY, buyer: customer, tax: 'margin', validUntil: addDays(TODAY, 1), lines: [{ key: p.lines[0].key, unit: a.id, price: 25000 }, { unit: d.id, price: 25000 }], byAdmin: true }, 'USR1');
  assert.deepEqual([p.history.length, p.history[0].total, pfTotal(p)], [1, 52000, 50000]);
  assert.equal(holdProblem(s, [b.id]), '', 'taken off, so free');
  assert.ok(createEngine(s).alerts().some((x) => x.t === `${pf} expires tomorrow`));
  markSent(s, { id: pf, how: 'WhatsApp' });
  assert.equal(pfState(p), 'sent');
  releaseHold(s, { id: pf });
  assert.deepEqual([pfState(p), holdProblem(s, [a.id])], ['released', '']);
  extendProforma(s, { id: pf, validUntil: addDays(TODAY, 3) });
  assert.match(holdProblem(s, [a.id]), /on hold/);
  p.validUntil = addDays(TODAY, -1);
  assert.deepEqual([pfState(p), holdProblem(s, [a.id])], ['expired', ''], 'the day is over: free by itself');
  assert.ok(createEngine(s).alerts().some((x) => x.t === `${pf} has expired`));
  extendProforma(s, { id: pf, validUntil: TODAY });
  assert.ok(createEngine(s).alerts().some((x) => x.t === `${pf} expires today`));
  assert.throws(() => cancelProforma(s, { id: pf, reason: '' }), /reason/);
  cancelProforma(s, { id: pf, reason: 'Customer said no' });
  assert.throws(() => extendProforma(s, { id: pf, validUntil: addDays(TODAY, 5) }), /finished/);
  assert.equal(JSON.stringify(books(s)), was);
  assert.equal(createEngine(s).balanceCheck().difference, 0);
});

test('19: advance → 3 of 5 on the bill now, the rest later; the numbers of the bills have no gap', () => {
  const s = shop(5);
  const item = s.items[0].id;
  const money = () => createEngine(s).money().total;
  const start = money();
  const pf = saveProforma(s, { date: TODAY, buyer: customer, tax: 'bos', lines: [{ item, qty: 5, price: 26000 }], byAdmin: true }, 'USR1');
  const p = s.proformas[0];
  assert.throws(() => receiveAdvance(s, { id: pf, amount: 130001 + 1, mode: 'Cash' }), /More than the proforma/);
  const profit = createEngine(s).totalProfit();
  receiveAdvance(s, { id: pf, amount: 50000, mode: 'Cash', date: TODAY });
  assert.equal(money(), start + 50000, 'real money');
  assert.equal(createEngine(s).totalProfit().difference, 0);
  assert.equal(createEngine(s).totalProfit().profit, profit.profit, 'an advance is no profit');
  // another bill of the same customer leaves the advance of this proforma alone
  A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines: [buyLine({ model: '2 ton 3 star' })], payNow: 0 }, 'USR1');
  const other = s.units.at(-1);
  assert.equal(A.createSale(s, { date: TODAY, tax: 'bos', buyer: customer, lines: [{ unit: other.id, price: 21000 }], byAdmin: true }, 'USR1'), 'MRC-441');
  assert.equal(pfAdvance(s, p).left, 50000);
  const units = s.units.filter((u) => u.item === item).map((u) => u.id);
  const key = p.lines[0].key;
  assert.throws(() => convertProforma(structuredClone(s), { id: pf, lines: [{ key, units: [other.id] }], byAdmin: true }, 'USR1'), /another SKU/);
  const one = convertProforma(s, { id: pf, lines: [{ key, units: units.slice(0, 3) }], byAdmin: true }, 'USR1');
  assert.equal(one, 'MRC-442');
  let c = createEngine(s);
  assert.deepEqual([c.docPaid(one), c.saleDue(c.SL(one)), c.SL(one).pf], [50000, 28000, pf], 'the advance is on the bill, the balance is open');
  assert.deepEqual([pfState(p), pfOpen(p), p.invoices], ['part', 52000, ['MRC-442']]);
  assert.equal(stock(s).filter((u) => c.onHold(u) === pf).length, 2, 'two are still on hold');
  assert.throws(() => convertProforma(s, { id: pf, lines: [{ key, units }], byAdmin: true }, 'USR1'), /only 2 are open/, 'never twice');
  // money for a part of the rest, one piece taken off for good
  receiveAdvance(s, { id: pf, amount: 60000 > pfOpen(p) ? 52000 : 60000, mode: 'UPI', utr: 'UTR99112233' });
  const two = convertProforma(s, { id: pf, lines: [{ key, units: [units[3]], price: 25000, off: 1 }], byAdmin: true }, 'USR1');
  assert.equal(two, 'MRC-443');
  assert.deepEqual([pfState(p), p.lines[0].off, p.invoices], ['converted', 1, ['MRC-442', 'MRC-443']]);
  assert.throws(() => convertProforma(s, { id: pf, lines: [{ key, units: [units[4]] }], byAdmin: true }, 'USR1'), /finished/);
  assert.equal(pfAdvance(s, p).left, 27000, 'what is over stays as the advance of the customer');
  refundAdvance(s, { id: pf, amount: 27000, mode: 'Cash', reason: 'One piece less' });
  c = createEngine(s);
  assert.deepEqual([pfAdvance(s, p).left, c.balanceCheck().difference, c.totalProfit().difference], [0, 0, 0]);
  assert.equal(money(), start + 50000 + 52000 - 27000);
  assert.deepEqual(s.sales.map((x) => x.id), ['MRC-441', 'MRC-442', 'MRC-443']);
  // the bill is made, so the proforma stays
  assert.throws(() => removeMany(s, { items: [{ collection: 'proformas', id: pf }], reason: 'Not needed' }, OWNER), /became MRC-442/);
});

test('19: GST on top is only an estimate on the paper; the advance is given back when it is cancelled', async () => {
  const s = shop(2);
  const pf = saveProforma(s, { date: TODAY, buyer: { ...customer, state: 'Tamil Nadu' }, tax: 'full', lines: [{ item: s.items[0].id, qty: 2, price: 30000, disc: 1000 }], delivery: addDays(TODAY, 2), note: 'With remote', byAdmin: true }, 'USR1');
  const p = s.proformas[0];
  assert.deepEqual([p.lines[0].base, p.lines[0].price, pfTotal(p)], [29000, 34220, 68440]);
  receiveAdvance(s, { id: pf, amount: 5000, mode: 'Cash' });
  assert.throws(() => removeMany(structuredClone(s), { items: [{ collection: 'proformas', id: pf }], reason: 'Not needed' }, OWNER), /advance was received/);
  cancelProforma(s, { id: pf, reason: 'Too late' });
  refundAdvance(s, { id: pf, mode: 'Cash' });
  assert.equal(createEngine(s).money().total, 0);
  assert.equal((await proformaPdf(s, p)).subarray(0, 5).toString(), '%PDF-');
});

test('19: a login that sells at the list offers the list price', () => {
  const s = shop(2);
  setPrice(s, { item: s.items[0].id, retailMin: 25000, retail: 26000, wholesale: 24000 }, 'Owner');
  s.users.push({ id: 'U2', name: 'Asha', username: 'asha', role: 'staff', active: true, adds: ['purchases', 'sales'] });
  const make = (price, tax = 'bos') => saveProforma(structuredClone(s), { date: TODAY, buyer: customer, tax, lines: [{ item: s.items[0].id, qty: 1, price }] }, 'U2');
  assert.throws(() => make(24000), /price of the list is ₹25,000 – ₹26,000/);
  assert.ok(make(25500));
  assert.ok(make(21610, 'full'), 'with GST on top the price with GST counts');
});

// ---- the SKU change ------------------------------------------------------------------------------------------------------
test('SKU change: 17 of 18, clean names, everything else the same to the last sign', () => {
  assert.deepEqual([cleanBrand('daikin', 'DAI-AC-1T-3S'), cleanBrand('VOLTAS', 'VOL-AC-1T-3S'), cleanModel('AC', '1.5 ton 3star'), cleanModel('AC', '1TON3STAR'), cleanModel('TV', 'Bravia  S25M2')], ['Daikin', 'Voltas', '1.5 ton 3 star', '1 ton 3 star', 'Bravia S25M2']);
  const s = shop(0 + 1);
  const old = [['daik1.5/3', 'AC', 'daikin', '1.5 ton 3star'], ['VOL1/3', 'AC', 'VOLTAS', '1TON3STAR'], ['tvS25m2', 'TV', 'Sony', 'Bravia S25M2']];
  s.items = [];
  s.units = [];
  s.purchases = [];
  for (const [sku, cat, brand, model] of old) s.items.push({ id: sku, sku, cat, brand, model, legacy: true });
  A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines: old.map(([item], i) => ({ item, serial: `OLD${i}`, cond: 'Used', price: 10000 + i })), payNow: 3000, mode: 'Cash' }, 'USR1');
  A.createSale(s, { date: TODAY, tax: 'bos', buyer: customer, lines: [{ unit: s.units[0].id, price: 15000 }], byAdmin: true }, 'USR1');
  const before = structuredClone(s);
  const plan = skuPlan(s);
  assert.equal(plan.find((r) => r.old === 'tvS25m2').need, 'the size, e.g. 55 inch');
  const done = changeSkus(s, plan.filter((r) => !r.next.includes('??')).map(({ id, next }) => ({ id, sku: next })));
  assert.deepEqual(done.map((r) => [r.old, r.sku]).sort(), [['VOL1/3', 'VOL-AC-1T-3S'], ['daik1.5/3', 'DAI-AC-1.5T-3S']]);
  assert.deepEqual([s.units[0].sku, s.units[0].brand, s.units[0].model, s.items[0].codes], ['DAI-AC-1.5T-3S', 'Daikin', '1.5 ton 3 star', ['daik1.5/3']]);
  assert.equal(s.items[2].sku, 'tvS25m2', 'it waits for the size');
  const rest = (x) => JSON.stringify({ ...x, items: 0, units: x.units.map(({ sku, brand, model, cat, ...u }) => u) });
  assert.equal(rest(s), rest(before));
  const [a, b] = [createEngine(before), createEngine(s)];
  assert.deepEqual([b.money(), b.totalProfit().profit, b.stockUnits().length], [a.money(), a.totalProfit().profit, a.stockUnits().length]);
});

// ---- payroll and roles ---------------------------------------------------------------------------------------------------
test('Import: a line with the same prices and another note is not counted as a price change', () => {
  const s = createEmptyData({ company: 'T' }, { name: 'O', username: 'o', pass: 'x' });
  s.items.push({ id: 'I1', sku: 'BLU-AC-1T-3S', cat: 'AC', brand: 'Blue Star', model: '1 ton 3 star' }, { id: 'I2', sku: 'DAI-AC-1T-3S', cat: 'AC', brand: 'Daikin', model: '1 ton 3 star' });
  setPrice(s, { item: 'I1', retailMin: 21000, retail: 22000 }, 'Owner');
  const head = ['SKU', 'Category', 'Brand', 'Model / spec', 'Variant', 'Retail min', 'Retail max', 'Wholesale min', 'Wholesale max', 'Active (Yes/No)', 'Notes'];
  const plan = checkImport(s, readPriceTable([head, ['BLU-AC-1T-3S', '', '', '', '', '', '', '', '', 'Yes', 'Old SKU: blu1/3'], ['DAI-AC-1T-3S', '', '', '', '', 22000, 22500, '', '', 'Yes', 'x']]));
  const { priced, rest } = splitChanges(plan.changed);
  assert.deepEqual([priced.map((x) => x.sku), rest.map((x) => x.sku)], [['DAI-AC-1T-3S'], ['BLU-AC-1T-3S']]);
});

test('16 C: a salary is never paid twice, and only the owner undoes an approval, with a reason, before it is paid', () => {
  const s = shop(1);
  Object.assign(s.settings, { openingDate: addDays(TODAY, -120), payrollFrom: '' });
  const id = A.saveStaff(s, { name: 'Asha', phone: '9847000009', basic: 15000, joined: addDays(TODAY, -60), effectiveFrom: '2026-01' });
  const period = createEngine(s).curPeriod();
  A.approveSalaries(s, { period, staff: [id] }, { name: 'Partner', role: 'admin' });
  assert.throws(() => A.reopenSalary(s, { period, staff: id, reason: 'Typed wrong' }, { name: 'Partner', role: 'admin' }), /Only the owner/);
  assert.throws(() => A.reopenSalary(s, { period, staff: id }, OWNER), /reason/);
  A.reopenSalary(s, { period, staff: id, reason: 'Typed wrong' }, OWNER);
  const paid = salaryPaid(s, { staff: id, period, date: TODAY, mode: 'Cash' }, OWNER);
  assert.ok(paid.paid > 0);
  assert.throws(() => salaryPaid(s, { staff: id, period, date: TODAY, mode: 'Cash' }, OWNER), /paid already/);
  assert.throws(() => A.reopenSalary(s, { period, staff: id, reason: 'Typed wrong' }, OWNER), /already paid/);
  assert.equal(s.salPay.length, 1);
});

test('17: what a staff login may open', () => {
  const st = { role: 'staff', staffId: 'S2' };
  for (const page of ['stock', 'items', 'sales', 'staffprofit', 'partners', 'investors', 'banking', 'today', 'dues', 'receipts', 'payments', 'expenses', 'credit', 'reports', 'gst', 'docs', 'exports', 'settings', 'users', 'audit', 'bin', 'returns', 'alerts', 'followups']) assert.equal(can(st, page), false, page);
  for (const page of ['home', 'purchases', 'bills', 'custdocs', 'prices', 'contacts', 'mymoney', 'attendance', 'hr', 'payroll', 'approvals']) assert.equal(can(st, page), true, page);
  assert.deepEqual([canAdd(st, 'purchases'), canAdd(st, 'sales'), canAdd(st, 'payments')], [true, false, false]);
  assert.deepEqual(addAreasFor('staff').map(([a]) => a), ['purchases', 'sales', 'payments']);
  assert.equal(canAdd({ ...st, adds: ['purchases', 'payroll', 'expenses'] }, 'payroll'), false);
  assert.deepEqual([canAdd({ ...st, adds: ['sales'] }, 'sales'), can({ ...st, adds: ['sales'] }, 'sales')], [true, true]);
});

// ---- the server ----------------------------------------------------------------------------------------------------------
let drive;
let api;
const tok = {};
const id = {};
const data = async (t) => (await api.call('GET', '/data', undefined, t)).body.state;
const send = async (t, change) => {
  const base = await data(t);
  const next = structuredClone(base);
  const out = change(next);
  const { ops, meta } = diffState(base, next);
  const res = await api.call('POST', '/sync', { v: DATA_VERSION, ops, meta, batch: Math.random().toString(36) }, t);
  return { ...res, out };
};
const login = (u, password = PW, headers = {}) => api.call('POST', '/auth/login', { login: u, password, ...headers });
before(async () => {
  drive = await startDriveMock();
  api = await startApi({ ...drive.env, SETUP_KEY: 'k' });
  const own = (await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'T' }, owner: { name: 'Owner', username: 'owner', email: 'o@example.com', password: PW } })).body;
  const s = shop(3);
  s.settings.twoStep = false;
  s.users[0].pass = hashPassword(PW);
  for (const [i, name] of ['Asha', 'Bala'].entries()) {
    s.staff.push({ id: `ST${i}`, name, history: [{ from: '2026-01', basic: 15000 + i, allow: 0 }], joined: addDays(TODAY, -90) });
    s.users.push({ id: `U${i}`, name, username: name.toLowerCase(), role: 'staff', staffId: `ST${i}`, active: true, pass: hashPassword(PW) });
  }
  s.users.find((u) => u.id === 'U1').adds = ['purchases', 'sales', 'expenses'];
  s.users.push({ id: 'U9', name: 'Partner', username: 'partner', email: 'p@example.com', role: 'admin', active: true, pass: hashPassword(PW) });
  const buy = (staff, serial, seller) => A.createPurchase(s, { date: addDays(TODAY, -3), staff, goods: 'received', byAdmin: true, seller, lines: [buyLine({ serial, price: 11111 })], payNow: 1000, mode: 'Cash' }, 'USR1');
  id.asha = buy('ST0', 'ASHA1', { name: 'Seller Asha', phone: '9847000100' });
  id.bala = buy('ST1', 'BALA1', { name: 'Seller Secret', phone: '9847000200', place: 'Hidden Town', idno: '1234 5678 4321' });
  for (const u of s.units) u.serial === 'BALA1' && (u.price = 98761);
  s.purchases.find((p) => p.id === id.bala).total = 98761;
  setPrice(s, { item: s.items[0].id, retailMin: 24000, retail: 26000, wholesale: 27123 }, 'Owner');
  A.addExpense(s, { date: TODAY, cat: 'Rent', desc: 'Secret rent', amount: 34567, mode: 'Cash', byAdmin: true });
  const r = await api.call('POST', '/admin/import', { format: 'MARCX_ERP_BACKUP', version: 1, data: s }, own.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const u of ['owner', 'asha', 'bala', 'partner']) tok[u] = (await login(u)).body.token;
});
after(async () => {
  await api?.close();
  await drive?.close();
});

test('API 17: the old “Sales” tick of a staff login is taken off once; what the owner ticks later stays', async () => {
  const bala = async () => (await data(tok.owner)).users.find((u) => u.id === 'U1').adds;
  assert.deepEqual(await bala(), ['purchases', 'expenses']);
  const s = await data(tok.owner);
  assert.ok(s.audit.some((l) => l.action === 'Sales switched off for staff' && l.ref === 'bala'));
  const c = await api.call('POST', '/codes', { purpose: 'users' }, tok.owner);
  const saved = await api.call('POST', '/users/save', { user: { ...s.users.find((u) => u.id === 'U1'), team: 'retail', adds: ['purchases', 'sales'] }, challenge: c.body.challenge, code: drive.mails.at(-1).code }, tok.owner);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(await bala(), ['purchases', 'sales']);
});

test('API 17: nothing of others or of the company is in the data of a staff login', async () => {
  const s = await data(tok.asha);
  const text = JSON.stringify(s);
  for (const secret of ['Seller Secret', 'Hidden Town', '98761', 'BALA1', id.bala, 'Bala', 'Partner', 'Owner', 'Secret rent', '34567', '27123', '4321', 'o@example.com', '15001']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(s.purchases.map((p) => p.id), [id.asha]);
  assert.deepEqual(s.contacts.map((k) => k.name), ['Seller Asha']);
  assert.deepEqual(Object.values(s.inStock), [true], '“In stock” and no number');
  assert.ok(!('MRC' in s.n) && !Object.keys(s.n).some((k) => /^(PR|INV|BOS|PF)/.test(k)), 'not how many bills we write');
  assert.ok(!('updatedBy' in (await api.call('GET', '/revision', undefined, tok.asha)).body), 'not who saved last');
  for (const c of Object.keys(s).filter((k) => Array.isArray(s[k]))) assert.ok(!JSON.stringify((await api.call('GET', `/records/${c}`, undefined, tok.asha)).body).includes('Secret'), c);
  assert.equal((await api.call('GET', `/records/purchases/${id.bala}`, undefined, tok.asha)).status, 404);
  // a new list in the book is hidden until somebody adds it on purpose
  const book = await data(tok.owner);
  assert.deepEqual(redactFor({ ...book, somethingNew: [{ id: 'X', text: 'secret' }] }, book.users.find((u) => u.id === 'U0')).somethingNew, []);
});

test('API 17: a seller and a serial number of somebody else: only yes or no, and never a second contact', async () => {
  const ask = async (body) => (await api.call('POST', '/known', body, tok.asha)).body;
  assert.deepEqual(await ask({ phone: '9847000200', serials: ['bala1', 'NEW1'] }), { known: true, id: false, taken: ['BALA1'] });
  assert.deepEqual(await ask({ phone: '9847999999' }), { known: false, id: false, taken: [] });
  const buy = (serial) => (x) => A.createPurchase(x, { date: TODAY, staff: 'ST0', goods: 'received', byAdmin: true, seller: { name: 'Typed Name', phone: '9847000200' }, lines: [buyLine({ serial, item: x.items[0].id, price: 25000 })], payNow: 0 }, 'U0');
  const twin = await send(tok.asha, buy('BALA1'));
  assert.equal(twin.status, 409);
  assert.ok(!twin.body.error.includes(id.bala), 'the message names no bill of others');
  const ok = await send(tok.asha, buy('NEW1'));
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.behind, true, 'the page loads the real person');
  const all = await data(tok.owner);
  const same = all.contacts.filter((k) => k.phone === '9847000200');
  assert.deepEqual(same.map((k) => [k.name, k.place]), [['Seller Secret', 'Hidden Town']], 'one person, his details are not overwritten');
  assert.equal(all.purchases.find((p) => p.id === ok.out).contact, same[0].id);
});

test('API 17: staff correct their own bill with a reason; nothing of others can be written', async () => {
  const change = (action, args, t = tok.asha) => api.call('POST', '/own/change', { action, args }, t);
  const mine = (await data(tok.asha)).purchases.find((p) => p.id === id.asha);
  assert.equal((await change('editPurchase', { id: id.asha, reason: '', lines: [] })).status, 400);
  assert.equal((await change('editPurchase', { id: id.bala, reason: 'Wrong price', lines: [] })).status, 403);
  const r = await change('editPurchase', { id: id.asha, reason: 'Wrong price', staff: 'ST1', lines: [{ unit: mine.lines[0], price: 12222 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const all = await data(tok.owner);
  const p = all.purchases.find((x) => x.id === id.asha);
  assert.deepEqual([p.total, p.staff], [12222, 'ST0'], '“Bought by” stays');
  assert.match(JSON.stringify(all.audit[0]), /Corrected an own purchase bill.*Wrong price.*11,111 → ₹12,222/);
  const other = all.purchases.find((x) => x.id === id.bala);
  const op = (collection, record, was) => api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'update', collection, id: record.id, record, was }] }, tok.asha);
  for (const [c, rec] of [['purchases', { ...other, remark: 'x' }], ['units', { ...all.units.find((u) => u.id === other.lines[0]), cond: 'New box' }], ['contacts', { ...all.contacts.find((k) => k.name === 'Raju'), name: 'x' }], ['items', { ...all.items[0], hsn: '1' }]]) assert.equal((await op(c, rec)).status, 403, c);
  // the state of an own item is not hers to change
  const unit = all.units.find((u) => u.id === p.lines[0]);
  await op('units', { ...unit, status: 'sold', location: 'x' });
  assert.equal((await data(tok.owner)).units.find((u) => u.id === unit.id).status, 'in_stock');
  assert.equal((await change('editPurchase', { id: id.asha, reason: 'Wrong price' }, tok.partner)).status, 403);
});

test('API 19: what is on hold cannot be sold by a phone that does not know it; a proforma goes out as PDF by e-mail', async () => {
  const s0 = await data(tok.owner);
  const item = s0.units.find((u) => u.serial === 'PF' + (n - 1)) || s0.units.find((u) => u.status === 'in_stock');
  const free = s0.units.filter((u) => u.status === 'in_stock');
  const made = await send(tok.owner, (x) => saveProforma(x, { date: TODAY, buyer: customer, tax: 'bos', lines: [{ unit: free[0].id, price: 26000 }], byAdmin: true }, 'USR1'));
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.ok(item);
  const blind = await send(tok.partner, (x) => {
    x.proformas = [];
    return A.createSale(x, { date: TODAY, tax: 'bos', buyer: { name: 'Quick', phone: '9847066666', type: 'customer' }, lines: [{ unit: free[0].id, price: 27000 }], byAdmin: true }, 'U9');
  });
  assert.ok([403, 409].includes(blind.status), JSON.stringify(blind.body));
  const sale = (pf) => api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'create', collection: 'sales', id: 'MRC-900', record: { id: 'MRC-900', date: TODAY, tax: 'bos', contact: s0.contacts[0].id, lines: [{ unit: free[0].id, price: 27000 }], status: 'confirmed', ...(pf ? { pf } : {}) } }] }, tok.partner);
  const no = await sale();
  assert.equal(no.status, 409);
  assert.match(no.body.error, new RegExp(`on hold for ${made.out}`));
  const mail = await api.call('POST', '/mail/proforma', { id: made.out, to: 'buyer@example.com' }, tok.owner);
  assert.equal(mail.status, 200, JSON.stringify(mail.body));
  assert.equal(drive.mails.at(-1).to, 'buyer@example.com');
  assert.match(drive.mails.at(-1).text, /filename="PF-\d\d-0001\.pdf"/);
  const after = (await data(tok.owner)).proformas[0];
  assert.deepEqual([after.status, after.sentBy], ['sent', 'E-mail']);
  assert.equal((await api.call('POST', '/mail/proforma', { id: made.out, to: 'x@example.com' }, tok.asha)).status, 403);
  // cancelled with a reason by an admin, deleted by nobody but the owner
  assert.equal((await send(tok.partner, (x) => cancelProforma(x, { id: made.out, reason: 'Not wanted' }))).status, 200);
});

test('API 16 H: switching a login off ends every session at once; a new role or password too; five wrong passwords lock and tell', async () => {
  const phone = (await login('bala')).body.token;
  const tablet = (await login('bala')).body.token;
  assert.equal((await api.call('GET', '/data', undefined, phone)).status, 200);
  assert.equal((await api.call('POST', '/users/U1/off', {}, tok.partner)).status, 403, 'only the owner');
  assert.equal((await api.call('POST', '/users/U1/off', {}, tok.owner)).status, 200);
  for (const t of [phone, tablet]) assert.equal((await api.call('GET', '/data', undefined, t)).status, 401);
  assert.match((await login('bala')).body.error, /switched off/);
  assert.equal((await api.call('POST', '/users/U1/on', {}, tok.owner)).status, 400, 'on again needs the code');
  const c = await api.call('POST', '/codes', { purpose: 'users' }, tok.owner);
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com');
  const on = await api.call('POST', '/users/U1/on', { challenge: c.body.challenge, code: drive.mails.at(-1).code }, tok.owner);
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal((await api.call('GET', '/data', undefined, phone)).status, 401, 'they have to sign in again');
  let r;
  for (let i = 0; i < 5; i++) r = await login('bala', 'wrong-pass-9');
  assert.match(r.body.error, /locked/);
  for (let i = 0; i < 40 && !/locked/i.test(drive.mails.at(-1).subject + drive.mails.at(-1).text); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com');
});
