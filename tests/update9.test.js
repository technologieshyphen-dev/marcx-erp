// Request of 2 January 2027: a dealer's money splits itself, a bill closed with a discount, the check before every money entry.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { decideChange, requestChange } from '../src/lib/approvals.js';
import { effects } from '../src/lib/effects.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays } from '../src/lib/format.js';
import { buildReports } from '../src/lib/monthreport.js';
import { shownIn } from '../src/lib/names.js';
import { removeMany, restoreBin } from '../src/lib/remove.js';
import { lastSaleNo, nextSaleName, setBuySeries, setSaleSeries } from '../src/lib/series.js';
import { createEmptyData } from '../src/lib/setup.js';
import { NEW_SPLIT, shareOut } from '../src/lib/split.js';
import { authorizeOp, redactFor } from '../server/policy.js';

const OWNER = { id: 'USR1', name: 'Owner', role: 'owner', active: true };
const ADMIN = { id: 'USR2', name: 'Admin', role: 'admin', active: true };
const OFFICE = { id: 'USR3', name: 'Office', role: 'billing', active: true };
let n = 0;
/** A dealer with one bill per price, the first one the oldest, each item bought for 1,000 less. */
function shop(...prices) {
  const s = createEmptyData({ company: 'TEST TRADERS', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: addDays(TODAY, -60), minProfit: 0 }, { name: 'Owner', username: 'owner', email: 'o@example.com', pass: 'x' });
  A.createPurchase(s, { date: addDays(TODAY, -50), staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines: prices.map((p) => ({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `SP${++n}`, cond: 'Used', price: p - 1000 })), payNow: 0 }, 'USR1');
  const units = s.units.slice(-prices.length);
  const bills = prices.map((price, i) => A.createSale(s, { date: addDays(TODAY, i - 20), tax: 'margin', byAdmin: true, buyer: i ? { use: s.sales[0].contact } : { name: 'Blue Traders', phone: '9847022222', type: 'dealer', state: 'Kerala' }, lines: [{ unit: units[i].id, price }] }, 'USR1'));
  return { s, bills, dealer: s.sales[0].contact };
}
const eng = (s) => createEngine(s);
const due = (s, id) => eng(s).saleDue(eng(s).SL(id));
const owes = (s, id) => eng(s).dealersOwe().find((x) => x.k.id === id)?.due || 0;
const pay = (s, dealer, amount, split = {}, extra = {}) => {
  const out = shareOut(eng(s).dealerLines(dealer), amount, { ...NEW_SPLIT, ...split });
  return A.recordDealerReceipt(s, { contact: dealer, amount, mode: 'Cash', date: TODAY, alloc: 'manual', manual: out.manual, ...(split.close && out.discount ? { close: { invoice: out.discount.doc, amount: out.discount.amount, reason: 'Dealer paid less', by: 'Owner' } } : {}), ...extra });
};
const figures = (s) => {
  const c = eng(s);
  return [c.money().total, c.totalProfit().profit, c.stockUnits().length, ...s.sales.map((x) => c.saleDue(x)), c.closing()];
};

test('1: the money goes to the oldest bill first, the rest to the next one, more than all bills is his advance', () => {
  const { s, bills, dealer } = shop(10000, 5000);
  const lines = eng(s).dealerLines(dealer);
  let out = shareOut(lines, 12000, NEW_SPLIT);
  assert.deepEqual(out.manual, { [bills[0]]: 10000, [bills[1]]: 2000 });
  assert.deepEqual(out.parts.map((p) => p.after), [0, 3000]);
  assert.equal(out.advance, 0);
  out = shareOut(lines, 16000, NEW_SPLIT);
  assert.equal(out.advance, 1000);
  assert.deepEqual(shareOut(lines, 4000, NEW_SPLIT).manual, { [bills[0]]: 4000 });

  pay(s, dealer, 12000);
  assert.deepEqual([due(s, bills[0]), due(s, bills[1]), owes(s, dealer)], [0, 3000, 3000]);
  assert.equal(eng(s).salePay(eng(s).SL(bills[1])), 'Part paid');
  pay(s, dealer, 4000);
  assert.deepEqual([due(s, bills[1]), owes(s, dealer)], [0, 0]);
  const adv = s.pay.filter((p) => !p.doc && p.contact === dealer);
  assert.deepEqual(adv.map((p) => p.amount), [1000]);
  // his next bill uses the advance first
  A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { use: s.purchases[0].contact }, lines: [{ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `SP${++n}`, cond: 'Used', price: 2000 }], payNow: 0 }, 'USR1');
  const next = A.createSale(s, { date: TODAY, tax: 'margin', byAdmin: true, buyer: { use: dealer }, lines: [{ unit: s.units.at(-1).id, price: 3000 }] }, 'USR1');
  assert.equal(due(s, next), 2000);
});

test('1: one bill only, a line taken out, an amount typed by hand: the lines always add up', () => {
  const { s, bills, dealer } = shop(10000, 5000, 7000);
  const [a, b, c] = bills;
  const lines = eng(s).dealerLines(dealer);
  const sum = (o) => Object.values(o.manual).reduce((x, y) => x + y, 0) + o.advance;
  const one = shareOut(lines, 6000, { ...NEW_SPLIT, how: 'one', one: b });
  assert.deepEqual([one.manual, one.advance], [{ [b]: 5000 }, 1000]);
  const off = shareOut(lines, 6000, { ...NEW_SPLIT, off: [a] });
  assert.deepEqual(off.manual, { [b]: 5000, [c]: 1000 });
  const first = shareOut(lines, 8000, { ...NEW_SPLIT, first: [c] });
  assert.deepEqual(first.manual, { [c]: 7000, [a]: 1000 });
  const own = shareOut(lines, 8000, { ...NEW_SPLIT, own: { [a]: '2000' } });
  assert.deepEqual(own.manual, { [a]: 2000, [b]: 5000, [c]: 1000 });
  for (const o of [one, off, first, own]) assert.equal(sum(o) - 0, sum(o) === 6000 ? 6000 : 8000);
  assert.equal(shareOut(lines, 1000, { ...NEW_SPLIT, own: { [a]: '2000' } }).over, 1000);
  assert.ok(shareOut(lines, 20000, { ...NEW_SPLIT, own: { [b]: '6000' } }).wrong[b]);
  // nothing ticked: all of it is his advance
  assert.equal(shareOut(lines, 500, { ...NEW_SPLIT, off: [a, b, c] }).advance, 500);
});

test('1: a part of a bill that is on hold gets money last', () => {
  const { s, bills, dealer } = shop(10000, 5000);
  A.setLineHold(s, bills[0], s.sales[0].lines[0].unit, true, 'panel line');
  assert.deepEqual(shareOut(eng(s).dealerLines(dealer), 6000, NEW_SPLIT).manual, { [bills[1]]: 5000, [bills[0]]: 1000 });
});

test('1: the remark of a payment is printed only when it is ticked', () => {
  const { s, dealer } = shop(10000);
  const a = pay(s, dealer, 1000, {}, { remark: 'brother paid' });
  const b = pay(s, dealer, 1000, {}, { remark: 'brother paid', remarkPrint: true });
  assert.deepEqual([a, b].map((id) => s.receipts.find((r) => r.id === id).remarkPrint), [false, true]);
});

test('3: closed with a discount: bill paid, ₹1,000 less profit, no money and no stock for it', () => {
  const { s, bills, dealer } = shop(5000);
  const before = eng(s);
  const was = [before.saleProfit(before.SL(bills[0])), before.gstNet(before.SL(bills[0]))];
  const rcpt = pay(s, dealer, 4000, { close: true });
  const c = eng(s);
  const sale = c.SL(bills[0]);
  const note = s.notes[0];
  assert.match(note.id, /^CN\//);
  assert.deepEqual([note.amount, note.reason, note.invoice, note.rcpt, note.discount, note.by, note.units.length], [1000, 'Dealer paid less', bills[0], rcpt, true, 'Owner', 0]);
  assert.deepEqual([c.saleDue(sale), c.salePay(sale)], [0, 'Paid']);
  assert.equal(c.saleProfit(sale), was[0] - 1000);
  assert.ok(c.gstNet(sale) < was[1], 'GST on the profit is worked out again');
  assert.equal(c.money().total - before.money().total, 4000);
  assert.equal(c.stockUnits().length, before.stockUnits().length);
  assert.equal(c.U(sale.lines[0].unit).status, 'sold');
  assert.equal(c.ledger(dealer).balance, 0);
  assert.ok(c.ledger(dealer).rows.some((r) => r.type === 'Discount' && r.credit === 1000));
  assert.equal(c.monthPL(c.pOf(note)).discounts, 1000);
  const [report] = buildReports(s, { from: addDays(TODAY, -60), to: TODAY }, ['discounts']);
  assert.deepEqual(report.rows, [[TODAY, 'Blue Traders', shownIn(s, c.billNo(bills[0])), 1000, 'Dealer paid less', 'Owner', shownIn(s, note.id)]]);
});

test('3: split over several bills: the newest one gets the discount, or the one the owner picks', () => {
  const { s, bills, dealer } = shop(10000, 5000);
  const lines = eng(s).dealerLines(dealer);
  const auto = shareOut(lines, 14000, { ...NEW_SPLIT, close: true });
  assert.deepEqual([auto.discount.doc, auto.discount.amount, auto.manual], [bills[1], 1000, { [bills[0]]: 10000, [bills[1]]: 4000 }]);
  const other = shareOut(lines, 14000, { ...NEW_SPLIT, close: true, closeOn: bills[0] });
  assert.deepEqual([other.discount.doc, other.discount.amount, other.manual], [bills[0], 1000, { [bills[0]]: 9000, [bills[1]]: 5000 }]);
  assert.deepEqual(other.parts.map((p) => p.after), [0, 0]);
  pay(s, dealer, 14000, { close: true, closeOn: bills[0] });
  assert.deepEqual([due(s, bills[0]), due(s, bills[1]), s.notes[0].invoice], [0, 0, bills[0]]);
  // without the tick the bill only stays part paid
  assert.equal(shareOut(lines, 14000, NEW_SPLIT).parts[1].after, 1000);
});

test('3: “Discount / short paid” without any money, never more than what is due and never the whole bill', () => {
  const { s, bills, dealer } = shop(5000);
  assert.throws(() => A.giveDiscount(s, { invoice: bills[0], amount: 5000, reason: 'Dealer paid less' }), /whole bill/);
  assert.throws(() => A.giveDiscount(s, { invoice: bills[0], amount: 500, reason: '' }), /Write why/);
  pay(s, dealer, 4500);
  const out = shareOut(eng(s).dealerLines(dealer), 0, { ...NEW_SPLIT, how: 'one', one: bills[0], close: true, zero: true });
  assert.deepEqual([out.discount.amount, out.parts[0].after], [500, 0]);
  assert.throws(() => A.giveDiscount(s, { invoice: bills[0], amount: 600, reason: 'Dealer paid less' }), /still due/);
  A.giveDiscount(s, { invoice: bills[0], amount: 500, reason: 'Price agreed lower', by: 'Owner' });
  assert.equal(due(s, bills[0]), 0);
});

test('3: staff ask for it: the money is saved, the discount waits for the owner or an Admin', () => {
  const { s, bills, dealer } = shop(5000);
  const rcpt = pay(s, dealer, 4000);
  const id = requestChange(s, { action: 'giveDiscount', args: { invoice: bills[0], amount: 1000, reason: 'Dealer paid less', date: TODAY, rcpt }, ref: bills[0] }, OFFICE);
  assert.deepEqual([due(s, bills[0]), (s.notes || []).length], [1000, 0]);
  assert.throws(() => decideChange(s, { id, approve: true }, OFFICE), /Only the owner or an admin/);
  decideChange(s, { id, approve: true }, ADMIN);
  assert.deepEqual([due(s, bills[0]), s.notes[0].by, s.notes[0].rcpt], [0, 'Admin', rcpt]);
  // the server says no when a login writes such a note by itself
  const op = { op: 'create', collection: 'notes', id: 'CN/26-27/0009', record: { id: 'CN/26-27/0009', kind: 'credit', invoice: bills[0], amount: 1000, date: TODAY, reason: 'x', units: [] } };
  for (const role of ['billing', 'ops', 'accountant']) assert.throws(() => authorizeOp({ ...OFFICE, role }, op, null, {}), /discount|cannot change/, role);
  assert.doesNotThrow(() => authorizeOp(ADMIN, op, null, {}));
});

test('2: deleting the receipt puts everything back, with its discount; the recycle bin brings both back', () => {
  const { s, bills, dealer } = shop(10000, 5000);
  const was = figures(s);
  const rcpt = pay(s, dealer, 14000, { close: true });
  const full = figures(s);
  assert.notDeepEqual(full, was);
  removeMany(s, { items: [{ collection: 'receipts', id: rcpt }], reason: 'Test entry' }, OWNER);
  assert.deepEqual(figures(s), was);
  assert.deepEqual([s.notes[0].status, owes(s, dealer)], ['cancelled', 15000]);
  assert.match(s.bin[0].links.join(), /the discount CN\//);
  restoreBin(s, s.bin[0].id);
  assert.deepEqual(figures(s), full);
  assert.equal(due(s, bills[1]), 0);
});

test('3: a corrected receipt keeps its discount, changes it, or takes it back', () => {
  const { s, bills, dealer } = shop(5000);
  const id = pay(s, dealer, 4000, { close: true });
  const close = (amount) => ({ invoice: bills[0], amount, reason: 'Dealer paid less' });
  A.editReceipt(s, { id, amount: 4000, mode: 'UPI', alloc: 'manual', manual: { [bills[0]]: 4000 }, close: close(1000), reason: 'It was UPI', approvedBy: 'Owner' });
  assert.deepEqual([s.notes.length, due(s, bills[0])], [1, 0]);
  A.editReceipt(s, { id, amount: 4500, alloc: 'manual', manual: { [bills[0]]: 4500 }, close: close(500), reason: 'He paid more', approvedBy: 'Owner' });
  assert.deepEqual([s.notes.map((x) => x.status), due(s, bills[0])], [['cancelled', 'ok'], 0]);
  A.editReceipt(s, { id, amount: 4500, alloc: 'manual', manual: { [bills[0]]: 4500 }, close: null, reason: 'No discount', approvedBy: 'Owner' });
  assert.equal(due(s, bills[0]), 500);
});

test('4: the check window says the bill, the dealer and Money now, before and after', () => {
  const { s, bills, dealer } = shop(60000);
  const next = structuredClone(s);
  pay(next, dealer, 20000);
  const e = effects(s, next);
  const line = (key) => e.lines.find((l) => l.key === key);
  assert.deepEqual([line(`sale:${bills[0]}`).was, line(`sale:${bills[0]}`).now], ['₹60,000', '₹40,000']);
  assert.deepEqual([line(`dealer:${dealer}`).was, line(`dealer:${dealer}`).now], ['₹60,000', '₹40,000']);
  assert.ok(e.money && e.now.was !== e.now.now);
  // a discount moves no money: the window still names it
  A.giveDiscount(next, { invoice: bills[0], amount: 450, reason: 'Dealer paid less' });
  const only = structuredClone(next);
  A.giveDiscount(only, { invoice: bills[0], amount: 1000, reason: 'Dealer paid less' });
  const d = effects(next, only);
  assert.equal(d.money, false);
  assert.equal(d.now.was, d.now.now);
  assert.ok(d.lines.some((l) => l.key === 'profit'));
  // staff see the bill, never a sum of the company
  const mine = effects(s, next, undefined, { past: false });
  assert.deepEqual([mine.now, mine.lines.every((l) => /^(sale|buy):/.test(l.key))], [undefined, true]);
});

test('an open repair job older than a week is said in the alerts', () => {
  const { s } = shop(5000);
  s.jobs = [{ id: 'J1', unit: s.units[0].id, date: addDays(TODAY, -10), status: 'At shop', shop: 'Cool Care' }];
  assert.match(eng(s).alerts().find((a) => /Repair open/.test(a.t)).d, /Daikin/);
});

test('3: a staff login that sells asks for payment and discount together; nothing is saved before the OK', () => {
  const { s, bills, dealer } = shop(5000);
  const seller = { id: 'USR9', name: 'Seller', role: 'staff', active: true, staffId: 'S1', adds: ['purchases', 'sales'] };
  s.users.push(seller);
  s.sales[0].enteredBy = seller.id;
  const args = { receipt: { contact: dealer, amount: 4000, date: TODAY, mode: 'Cash', alloc: 'manual', manual: { [bills[0]]: 4000 } }, close: { invoice: bills[0], amount: 1000, reason: 'Dealer paid less', date: TODAY }, reason: 'Dealer paid less' };
  const id = requestChange(s, { action: 'paidLess', args, ref: bills[0] }, seller);
  assert.deepEqual([due(s, bills[0]), s.pay.filter((p) => p.kind === 'in').length, (s.notes || []).length], [5000, 0, 0]);
  decideChange(s, { id, approve: true }, OWNER);
  assert.deepEqual([due(s, bills[0]), s.receipts.length, s.notes[0].by], [0, 1, 'Owner']);
});

test('an office login that sells opens its pages, also when somebody else bought the item', () => {
  const { s } = shop(5000, 6000);
  const seller = { id: 'USR9', name: 'Seller', role: 'ops', active: true, staffId: 'S9', adds: ['purchases', 'sales'] };
  s.users.push(seller);
  s.staff.push({ id: 'S9', name: 'Seller' });
  s.sales[0].enteredBy = seller.id;
  A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { use: s.purchases[0].contact }, lines: [{ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `SP${++n}`, cond: 'Used', price: 2000 }], payNow: 0 }, 'USR1');
  const c = eng(redactFor(s, seller));
  assert.ok(c.stockUnits().length > 0);
  assert.doesNotThrow(() => [c.alerts(), c.staffPerf(c.curPeriod()), c.stockUnits().map(c.unitAge), c.stockAgeing(), c.fastMovers(90)]);
});

test('Settings: the next sale number does not jump because of a sheet number on a purchase bill', () => {
  const { s } = shop(5000);
  setSaleSeries(s, { prefix: 'MRC', next: 442 });
  setBuySeries(s, 451);
  s.purchases[0].remark = 'mrc-449';
  assert.deepEqual([lastSaleNo(s, 'MRC'), nextSaleName(s)], [441, 'MRC-442']);
});
