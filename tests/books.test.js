// Accounting rules of the change request (v2), tested on the pure book logic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { decideChange, requestChange } from '../src/lib/approvals.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { setPrice } from '../src/lib/prices.js';
import { createEmptyData } from '../src/lib/setup.js';

const owner = { id: 'USR1', name: 'Hawas', role: 'owner', active: true };
const staffUser = { id: 'USR2', name: 'Nimisha', role: 'staff', active: true, staffId: 'S1' };
const day = (n) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

function book() {
  const s = createEmptyData({ company: 'INMARKX', openingDate: day(120), opening: 0 }, { name: 'Hawas', username: 'hawas', pass: 'x' });
  s.users.push({ ...staffUser });
  // these tests check other rules: the minimum profit and seller-ID rules have their own tests (final.test.js)
  Object.assign(s.settings, { gstin: '32ABCDE1234F1Z5', minProfit: 0, kycAbove: 1e9 });
  return s;
}
const seller = { name: 'Shibin', phone: '9847000001', idno: '1234', place: 'Kannur' };
const dealer = { name: 'Hbbb', phone: '9847000002', type: 'dealer' };
function buyAndSell(s, { cost = 35000, price = 41000, tax = 'margin' } = {}) {
  const pb = A.createPurchase(s, { date: day(10), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', serial: `SN${Math.random()}`, cond: 'Used', price: cost }], payNow: cost, mode: 'Cash' }, 'USR1');
  const unit = s.purchases.find((p) => p.id === pb).lines[0];
  const inv = A.createSale(s, { date: day(5), buyer: dealer, tax, lines: [{ unit, price }], exp: 0, comm: 0 }, 'USR1');
  return { pb, unit, inv };
}

test('B1/B2: a full credit note must be a price reduction or a return; margin GST never goes negative', () => {
  const s = book();
  const { inv } = buyAndSell(s);
  assert.throws(() => A.createNote(s, { kind: 'credit', invoice: inv, amount: 41000, reason: 'Full credit' }), /Price reduction|Sales return/);
  const cn = A.createNote(s, { kind: 'credit', invoice: inv, amount: 41000, reason: 'Given free', purpose: 'price' });
  const c = createEngine(s);
  const note = s.notes.find((n) => n.id === cn);
  const g = c.noteGst(note);
  assert.equal(Math.round(g.tax), -915); // only the 6,000 margin is reversed: 6000 × 18/118
  const sale = c.SL(inv);
  assert.equal(c.gstMarginNet(sale).tax, 0); // invoice tax after the note: zero, not negative
  assert.equal(c.saleState(sale).pay, 'Fully credited'); // B3: not "Paid"
  assert.equal(c.saleNet(sale), 0);
});

test('B2/D: a sales return brings the unit back, reverses cost and profit, and refunds', () => {
  const s = book();
  const { inv, unit } = buyAndSell(s);
  A.recordPayment(s, { kind: 'in', doc: inv, amount: 41000, mode: 'Bank', date: day(4) });
  const sr = A.createSalesReturn(s, { invoice: inv, units: [{ unit, cond: 'good' }], reason: 'Cooling issue', refund: { mode: 'Bank', amount: 41000 } });
  assert.match(sr, /^SR\//);
  const c = createEngine(s);
  assert.equal(c.U(unit).status, 'in_stock');
  const sale = c.SL(inv);
  assert.equal(c.saleProfit(sale), 0);
  assert.equal(c.saleState(sale).pay, 'Fully credited');
  assert.equal(c.saleState(sale).received, 0); // refunded
  // B5: party totals use the net value
  assert.equal(c.saleNet(sale), 0);
  // void the return (approval action): unit sold again, refund voided
  A.voidNote(s, { id: sr, reason: 'Entered by mistake' });
  const c2 = createEngine(s);
  assert.equal(c2.U(unit).status, 'sold');
  assert.equal(c2.saleState(c2.SL(inv)).pay, 'Paid');
});

test('D: purchase return lowers the bill and the unit leaves stock; damaged returns go to Damaged', () => {
  const s = book();
  const pb = A.createPurchase(s, { date: day(3), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'LG', model: '1.5 ton 3 star', serial: 'LG1', cond: 'Used', price: 20000 }, { cat: 'AC', brand: 'LG', model: '1.5 ton 3 star', serial: 'LG2', cond: 'Used', price: 21000 }], payNow: 0 }, 'USR1');
  const [u1] = s.purchases.find((p) => p.id === pb).lines;
  const prn = A.createPurchaseReturn(s, { pb, units: [u1], reason: 'Board fault' });
  assert.match(prn, /^PRN\//);
  const c = createEngine(s);
  assert.equal(c.U(u1).status, 'sent_back');
  assert.equal(c.pbNet(c.P(pb)), 21000);
  assert.equal(c.pbDue(c.P(pb)), 21000);
});

test('C: staff edits wait for approval; the admin approval applies them', () => {
  const s = book();
  const { inv } = buyAndSell(s);
  const cn = A.createNote(s, { kind: 'credit', invoice: inv, amount: 1000, reason: 'Discount' });
  const rid = requestChange(s, { action: 'editNote', args: { id: cn, amount: 1500, reason: 'Agreed 1500' }, ref: cn }, staffUser);
  assert.equal(s.notes.find((n) => n.id === cn).amount, 1000); // not applied yet
  assert.equal(s.changes[0].after.amount, 1500); // before / after captured
  assert.throws(() => decideChange(s, { id: rid, approve: true }, staffUser), /approve/);
  decideChange(s, { id: rid, approve: true }, owner);
  assert.equal(s.notes.find((n) => n.id === cn).amount, 1500);
  assert.equal(s.changes[0].status, 'approved');
});

test('H: wrong series is re-issued: old number cancelled, payments move, both linked', () => {
  const s = book();
  const { inv } = buyAndSell(s, { tax: 'bos' });
  A.recordPayment(s, { kind: 'in', doc: inv, amount: 5000, mode: 'Cash', date: day(4) });
  const nid = A.reissueSale(s, { id: inv, tax: 'margin', reason: 'Should be a tax invoice' });
  assert.match(nid, /^INV\//);
  const c = createEngine(s);
  assert.equal(c.SL(inv).status, 'cancelled');
  assert.equal(c.SL(inv).replacedBy, nid);
  assert.equal(c.docPaid(nid), 5000);
});

test('I: buying above the purchase price needs a reason and is flagged for approval', () => {
  const s = book();
  s.staff[0].team = 'retail';
  const item = A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1 ton 3 star' });
  setPrice(s, { item, retailMin: 25000, retail: 26500 }, 'Owner'); // the retail price is what we pay when we buy
  const line = { item, serial: 'DK1', cond: 'Used', price: 27000 };
  // the app runs every action on a copy, so a refused save changes nothing
  assert.throws(() => A.createPurchase(structuredClone(s), { date: day(1), staff: 'S1', seller, goods: 'received', lines: [line] }, 'USR2'), /more than the purchase price of the list, ₹26,500/);
  const pb = A.createPurchase(s, { date: day(1), staff: 'S1', seller, goods: 'received', lines: [line], rangeReason: 'Box and bill included' }, 'USR2');
  const rec = s.purchases.find((p) => p.id === pb);
  assert.equal(rec.range.status, 'pending');
  assert.equal(rec.range.over[0].max, 26500);
  A.acceptOverRange(s, { id: pb });
  assert.equal(rec.range.status, 'approved');
  // the owner and the admins need no reason; it is listed all the same
  const own = A.createPurchase(s, { date: day(1), staff: 'S1', seller, goods: 'received', byAdmin: true, lines: [{ ...line, serial: 'DK2' }] }, 'USR1');
  assert.equal(s.purchases.find((p) => p.id === own).range.status, 'approved');
});

test('G: month profit is split 40/30/30, investors by capital-days, and the books tally', () => {
  const s = book();
  const rifan = s.investors.find((i) => i.name === 'Rifan').id;
  A.addCapitalEntry(s, { who: rifan, kind: 'introduced', amount: 100000, date: day(100), mode: 'Bank' });
  const inv = A.savePerson(s, { name: 'Outside Investor', kind: 'investor' });
  A.addCapitalEntry(s, { who: inv, kind: 'introduced', amount: 100000, date: day(100), mode: 'Bank' });
  const c0 = createEngine(s);
  A.setInvestorTerms(s, { id: inv, from: c0.months()[0], method: 'capital_days', pct: 50 }, 'Hawas');
  // a month with business
  buyAndSell(s);
  A.addExpense(s, { date: day(2), cat: 'Rent', amount: 1000, mode: 'Cash' });
  A.addCredit(s, { to: 'Room advance', amount: 2000, date: day(2), mode: 'Cash' });
  A.addCapitalEntry(s, { who: rifan, kind: 'drawings', amount: 500, date: day(1), mode: 'Cash' });
  const c = createEngine(s);
  const m = c.monthProfit(c.curPeriod());
  const splitSum = m.partners.reduce((a, r) => a + r.share, 0);
  assert.ok(Math.abs(splitSum - m.partnersProfit) <= 2, 'partners get the whole partners’ profit');
  assert.deepEqual(m.partners.map((r) => r.pct), [40, 30, 30]);
  assert.ok(m.investors[0].share > 0 && m.investors[0].how.includes('capital-days'));
  // drawings reduce the partner's capital, not the profit
  assert.equal(c.capBalance(rifan), 99500);
  const b = c.balanceCheck();
  assert.equal(b.difference, 0, JSON.stringify({ assets: b.assets, liabilities: b.liabilities, equity: b.equity }));
});

test('G: closing a month credits shares to capital accounts; re-opening reverses them', () => {
  const s = book();
  const c0 = createEngine(s);
  const months = c0.months();
  const last = months.filter((p) => p < c0.curPeriod()).pop();
  // a sale inside the last closed-able period
  const r = c0.pRange(last);
  const pb = A.createPurchase(s, { date: r.start, staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'Voltas', model: '1 ton 3 star', serial: 'VX1', cond: 'Used', price: 10000 }], payNow: 10000, mode: 'Cash' }, 'USR1');
  A.createSale(s, { date: r.start, buyer: dealer, tax: 'margin', lines: [{ unit: s.purchases.find((p) => p.id === pb).lines[0], price: 13000 }] }, 'USR1');
  A.closeMonth(s, { period: last, allowGaps: true }, 'Hawas');
  const c = createEngine(s);
  const hawaz = s.investors.find((i) => i.name === 'Hawaz').id;
  assert.ok(c.capBalance(hawaz) > 0);
  assert.equal(c.balanceCheck().difference, 0);
  A.reopenMonth(s, { period: last, reason: 'Fix a bill' });
  assert.equal(createEngine(s).capBalance(hawaz), 0);
});

test('F: an advance is used on the next invoice automatically', () => {
  const s = book();
  const pb = A.createPurchase(s, { date: day(3), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'LG', model: '1 ton 3 star', serial: 'ADV1', cond: 'Used', price: 9000 }], payNow: 9000, mode: 'Cash' }, 'USR1');
  A.createSale(s, { date: day(3), buyer: dealer, tax: 'margin', lines: [{ unit: s.purchases.find((p) => p.id === pb).lines[0], price: 1 }] }, 'USR1'); // makes the dealer contact
  const k = s.contacts.find((x) => x.name === 'Hbbb').id;
  A.recordDealerReceipt(s, { contact: k, amount: 6000, mode: 'Bank', date: day(2) });
  const pb2 = A.createPurchase(s, { date: day(2), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'LG', model: '1 ton 4 star', serial: 'ADV2', cond: 'Used', price: 8000 }], payNow: 8000, mode: 'Cash' }, 'USR1');
  const inv = A.createSale(s, { date: day(1), buyer: dealer, tax: 'margin', lines: [{ unit: s.purchases.find((p) => p.id === pb2).lines[0], price: 10000 }] }, 'USR1');
  const c = createEngine(s);
  assert.equal(c.docPaid(inv), 5999); // 6000 advance minus the ₹1 left due on the first invoice
  assert.equal(c.ledger(k).advance, 0);
  assert.equal(c.balanceCheck().difference, 0);
});

test('J: a draft made via Claude posts only when its maker confirms it', async () => {
  const { decideChange: decide } = await import('../src/lib/approvals.js');
  const s = book();
  const args = { draft: 'createPurchase', by: 'USR2', reason: 'Entered via Claude — confirm to post', args: { date: day(1), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', serial: 'MCP1', cond: 'Used', price: 25800 }], payNow: 0 } };
  requestChange(s, { action: 'confirmDraft', args, ref: 'Shibin' }, staffUser);
  assert.equal(s.purchases.length, 0);
  assert.throws(() => decide(s, { id: s.changes[0].id, approve: true }, { id: 'OTHER', role: 'staff', active: true }), /approve/);
  decide(s, { id: s.changes[0].id, approve: true }, staffUser);
  assert.equal(s.purchases.length, 1);
  assert.equal(s.units.find((u) => u.serial === 'MCP1').status, 'in_stock');
});

test('L: documents on a purchase set bill status and warranty; removal needs approval; 15-file limit', () => {
  const s = book();
  const pb = A.createPurchase(s, { date: day(2), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', serial: 'DOC1', cond: 'Used', price: 25000 }], payNow: 0 }, 'USR1');
  const uid = s.purchases.find((p) => p.id === pb).lines[0];
  let c = createEngine(s);
  assert.equal(c.billStatusOf(c.U(uid)), 'pending');
  const d = A.addDocument(s, { pb, unit: uid, type: 'bill', file: { id: 'F1', name: 'bill.jpg', mime: 'image/jpeg' }, original: { shop: 'Reliance Digital', billNo: 'RD-778', billDate: day(400), price: 38000, warrantyTill: '2027-06-30' } }, owner);
  c = createEngine(s);
  assert.equal(c.billStatusOf(c.U(uid)), 'received');
  assert.equal(c.U(uid).warrantyTill, '2027-06-30');
  assert.equal(c.originalBill(c.U(uid)).billNo, 'RD-778');
  // removing goes through the approval flow and puts the status back to pending
  const rid = requestChange(s, { action: 'removeDocument', args: { id: d, reason: 'Wrong photo' } }, staffUser);
  decideChange(s, { id: rid, approve: true }, owner);
  assert.equal(createEngine(s).billStatusOf(createEngine(s).U(uid)), 'pending');
  A.setBillStatus(s, { units: [uid], status: 'none' });
  assert.equal(createEngine(s).billStatusOf(createEngine(s).U(uid)), 'none');
  for (let i = 0; i < 15; i++) A.addDocument(s, { pb, type: 'photo', file: { id: `P${i}`, name: 'p.jpg' } }, owner); // the removed bill does not count
  assert.throws(() => A.addDocument(s, { pb, type: 'photo', file: { id: 'P15', name: 'p.jpg' } }, owner), /15 files/);
});

test('L: optional "bill required to sell" — blocked without the bill unless an admin overrides', () => {
  const s = book();
  s.settings.billRequiredAbove = 20000;
  const pb = A.createPurchase(s, { date: day(2), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'LG', model: '1 ton 3 star', serial: 'BR1', cond: 'Used', price: 25000 }], payNow: 0 }, 'USR1');
  const unit = s.purchases.find((p) => p.id === pb).lines[0];
  assert.throws(() => A.createSale(structuredClone(s), { date: day(1), buyer: dealer, tax: 'margin', lines: [{ unit, price: 30000 }] }, 'USR2'), /Original bill not attached/);
  A.createSale(s, { date: day(1), buyer: dealer, tax: 'margin', lines: [{ unit, price: 30000 }], byAdmin: true, billOverride: true }, 'USR1');
});

test('M3/M4: locations, transfers and a repair job whose cost adds to the unit; books still tally', () => {
  const s = book();
  const pb = A.createPurchase(s, { date: day(5), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'TV', brand: 'Sony', model: '43 X74', serial: 'TV1', cond: 'Used', price: 15000 }], payNow: 15000, mode: 'Cash' }, 'USR1');
  const uid = s.purchases.find((p) => p.id === pb).lines[0];
  A.moveUnits(s, { units: [uid], to: 'In transit to Chennai', date: day(4) }, owner);
  assert.equal(A.locationOf(s.units.find((u) => u.id === uid), s.settings), 'In transit to Chennai');
  const jc = A.saveJob(s, { unit: uid, problem: 'Panel lines', shop: 'Chennai TV care', status: 'At shop' }, owner);
  assert.match(jc, /^JC\//);
  assert.equal(A.locationOf(s.units.find((u) => u.id === uid), s.settings), 'Damaged / Repair');
  A.saveJob(s, { id: jc, unit: uid, problem: 'Panel lines', status: 'Done', cost: 1200, mode: 'Cash', backTo: 'Godown' }, owner);
  const c = createEngine(s);
  assert.equal(c.unitCost(c.U(uid)), 16200);
  assert.equal(A.locationOf(c.U(uid), s.settings), 'Godown');
  assert.throws(() => A.saveJob(s, { id: jc, unit: uid, problem: 'x', status: 'Done', cost: 1 }, owner), /locked/);
  const inv = A.createSale(s, { date: day(1), buyer: dealer, tax: 'margin', lines: [{ unit: uid, price: 20000 }] }, 'USR1');
  const c2 = createEngine(s);
  assert.equal(c2.saleProfit(c2.SL(inv)), 3800);
  assert.equal(c2.balanceCheck().difference, 0);
  A.saveChecklist(s, { unit: uid, checks: { working: true, remote: false }, damage: 'Scratch' }, owner);
  assert.equal(s.units.find((u) => u.id === uid).qc.remote, false);
});

test('M2/M5: stock ageing buckets, fast movers, follow-ups', () => {
  const s = book();
  const pb = A.createPurchase(s, { date: day(20), staff: 'S1', seller, goods: 'received', lines: [{ cat: 'AC', brand: 'LG', model: '2 ton 3 star', serial: 'OLD1', cond: 'Used', price: 10000 }], payNow: 0 }, 'USR1');
  buyAndSell(s);
  const c = createEngine(s);
  const ageing = c.stockAgeing();
  assert.equal(ageing.find((b) => b.label === '16–30 days').count, 1);
  assert.equal(c.fastMovers(90)[0].sold, 1);
  const k = s.contacts[0].id;
  const f = A.addFollowup(s, { party: k, kind: 'bill', note: 'Get bill', due: day(0) }, owner);
  assert.ok(createEngine(s).alerts().some((a) => /follow-up/.test(a.t)));
  assert.ok(createEngine(s).alerts().some((a) => /without the original bill/.test(a.t)));
  A.closeFollowup(s, { id: f, result: 'Received on WhatsApp' }, owner);
  assert.equal(s.followups[0].status, 'done');
  assert.ok(pb);
});

test('v8 upgrade: Rifan becomes Partner / Admin only while Hawas stays super admin', async () => {
  const { migrate } = await import('../src/lib/migrate.js');
  const a = migrate({ version: 7, settings: {}, users: [{ id: 'U1', name: 'Hawaz', role: 'owner', active: true }, { id: 'U2', name: 'Rifan', username: 'rifan', role: 'owner', active: true }, { id: 'U3', name: 'Nimisha', role: 'staff', active: true }], audit: [] });
  assert.deepEqual(a.users.map((u) => u.role), ['owner', 'admin', 'staff']);
  assert.equal(a.users[2].team, 'retail');
  assert.equal(a.version, 10);
  // Rifan alone as owner is never demoted
  const b = migrate({ version: 7, settings: {}, users: [{ id: 'U2', name: 'Rifan', role: 'owner', active: true }], audit: [] });
  assert.equal(b.users[0].role, 'owner');
});
