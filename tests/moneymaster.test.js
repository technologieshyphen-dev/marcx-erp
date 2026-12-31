// Opening position, and the Money Master sheet: read, bring in, compare. All names and amounts are invented.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as A from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { applyMaster, compareMaster, lookAt, openingOf, readMaster, readTabs, receiptParts, sheetAccount } from '../src/lib/moneymaster.js';
import { applyOpening, checkOpening, openType, openingRows } from '../src/lib/opening.js';
import { partyBook } from '../src/lib/party.js';
import { createEmptyData } from '../src/lib/setup.js';
import { removeMany, restoreBin } from '../src/lib/remove.js';
import { redactFor } from '../server/policy.js';
import { realBook } from '../server/start.js';
import { startApi } from './helpers.js';

const hawas = { id: 'USR1', name: 'Hawas', role: 'owner', active: true };
const day = (n) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const START = day(-10);
const dm = (n) => day(n).split('-').reverse().slice(0, 2).join('/');
const book = () => createEmptyData({ company: 'Test', openingDate: START }, { name: 'Hawas', username: 'hawas', pass: 'x' });
const tally = (s) => assert.equal(createEngine(s).balanceCheck().difference, 0, 'the books tally');
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.75, `${m || ''} ${a} ≠ ${b}`);

// ---- opening position -----------------------------------------------------------------------------
test('opening position: money, investors, credit, old balances of dealers and customers', () => {
  const s = book();
  const rows = [
    { type: 'Cash in hand', name: '', amount: 5000 },
    { type: 'bank', name: 'Blue Bank', amount: '20,000' },
    { type: 'Investment', name: 'Rifan', amount: 30000 },
    { type: 'investor', name: 'Card fund', amount: -4000 },
    { type: 'kadam', name: 'Office advance', amount: 7000 },
    { type: 'Dealer owes us', name: 'North Traders', amount: 9000 },
    { type: 'we owe', name: 'Seller One', amount: 2500, phone: '9847000011' },
  ];
  applyOpening(s, { date: START, rows }, hawas);
  let c = createEngine(s);
  near(c.money().total, 25000, 'no money moves for the rest');
  assert.equal(c.openDueAll(), 9000);
  assert.equal(c.openOweAll(), 2500);
  assert.equal(c.capBalance('P-RIFAN'), 30000, 'the partner is found by the first name');
  assert.equal(c.capBalance(s.investors.find((p) => p.name === 'Card fund').id), -4000);
  tally(s);
  assert.deepEqual(openingRows(s).filter((r) => r.type === 'money').map((r) => r.amount), [25000], 'cash and banks are one amount');
  // saved once more without a change: nothing is doubled
  applyOpening(s, { date: START, rows: openingRows(s) }, hawas);
  assert.equal(s.capital.length + s.credits.length + s.contacts.length, 5);
  // the dealer pays: first the old balance, then an advance
  const north = s.contacts.find((k) => k.name === 'North Traders').id;
  const id = A.recordDealerReceipt(s, { contact: north, amount: 10000, date: TODAY, mode: 'Bank', alloc: 'fifo' });
  c = createEngine(s);
  assert.equal(c.openDue(north), 0);
  assert.equal(c.ledger(north).advance, 1000);
  assert.deepEqual(s.pay.filter((p) => p.rcpt === id).map((p) => [A.docName(p.doc), p.amount]), [['Old balance', 9000], ['', 1000]]);
  const P = partyBook(c, s, north);
  assert.equal(P.net, -1000);
  assert.equal(P.closing, -1000, 'the statement ends with the same amount');
  const one = s.contacts.find((k) => k.name === 'Seller One').id;
  assert.throws(() => A.payOldBalance(s, { contact: one, amount: 3000, date: TODAY, mode: 'Cash' }), /More than the old balance/);
  A.payOldBalance(s, { contact: one, amount: 1000, date: TODAY, mode: 'Cash' });
  c = createEngine(s);
  assert.equal(c.openOwe(one), 1500);
  assert.equal(partyBook(c, s, one).closing, -1500);
  near(c.money().total, 34000);
  tally(s);
  assert.throws(() => applyOpening(s, { date: START, rows: openingRows(s).filter((r) => r.name !== 'North Traders') }, hawas), /paid already/);
  assert.throws(() => applyOpening(s, { date: START, rows: [{ type: 'bank', name: 'Blue Bank', amount: 1 }] }, { ...hawas, role: 'ops' }), /Only the owner or an admin/);
  // staff and office never see what was owed or what is in the accounts
  for (const role of ['staff', 'ops', 'billing']) {
    const seen = redactFor(s, { id: 'x', role });
    assert.equal(seen.contacts.some((k) => 'opening' in k), false);
    assert.equal(seen.accounts.some((k) => 'opening' in k), false);
  }
});

test('opening position: rows from Excel are checked', () => {
  assert.deepEqual(['Cash', 'Federal bank', 'Partner', 'Credit given', 'dealer pending', 'to pay customer', 'xyz'].map(openType), ['money', 'money', 'investor', 'credit', 'receivable', 'payable', '']);
  const bad = checkOpening([{ type: '', name: 'A', amount: 1 }, { type: 'investor', name: '', amount: 1 }, { type: 'credit', name: 'B', amount: '' }, { type: 'receivable', name: 'C', amount: 5 }, { type: 'payable', name: 'c ', amount: 5 }]).map((r) => r.bad);
  assert.deepEqual(bad, ['Choose the type', 'Name is empty', 'Amount is empty', '', 'This name is in the list twice']);
});

// ---- the sheet ------------------------------------------------------------------------------------
const D = (n) => new Date(`${day(n)}T00:00:00Z`);
/** A small Money Master with the same tabs and headings as the real one. */
async function workbook(change = () => {}) {
  const t = {
    Dashboard: [[], ['Investment', '', 'Total Withdraw', 'Total credit', '', '', 'NET CLOSING BALANCE'], [0, '', 0, 0, '', '', 0]],
    'SKU Master': [['SKU', 'Product Name', 'Opening Stock'], ['acdaik1/3', 'daikin 1ton 3 star', 1], ['tvs43', 'sony 43inch s25m2', 1]],
    Expenses: [
      ['', 'category', 'description  \n/tr-id', 'Payment Mode', 'Amount', 'Remarks'],
      [D(-40), 'OFFICE', 'old rent', 'Cash', 1000, ''],
      [D(-9), 'LEADS', 'meta ads', 'UPI', 500, ''],
      [D(-8), 'MEERA', 'salary advance', 'cash', 2000, ''],
      [D(-8), 'OFFICE', 'tea', 'Cash', 50, ''],
      [D(-8), 'OFFICE', 'tea', 'Cash', 50, ''],
      [D(-7), 'KURI', 'kuri', '', 700, 'NO DASHBOARD'],
      [D(-6), 'MEERA', 'rolling', 'upi', 6000, ''],
    ],
    'Daily Sales': [
      [' '],
      ['Date', 'Invoice No', 'Customer Name', 'Place', 'Contact No', 'SKU', 'Product Name', 'Qty', 'Customer Cost', 'CUSTUMER \nGIVEN PRICE', 'Handled Staff', 'PAID\nADVANCE', '', '2nd\nPAYMENT', 'TOTAL\nPAYMENT', 'expenses', 'commission'],
      [D(-30), 'mrc-1', 'Old One', 'Kochi', '', 'acdaik1/3', 'daikin 1ton 3 star', 1, 20000, 20000, 'OFFICE', 20000, '', '', 20000],
      [D(-20), 'mrc-2', 'Still Here', 'Kochi', '9847000022', 'tvs43', 'sony 43inch s25m2', 1, 27000, 27000, 'Meera', 27000, '', '', 27000],
      [D(-9), 'mrc-3', 'Anoop', 'kannur', '98470 00033', 'acdaik1/3', 'daikin 1ton 3 star', 1, 21000, 21000, 'Meera', 1000, D(-5), 20000, 21000],
      [D(-7), 'mrc-4', 'Beena', 'kochi', '', 'tvs43', 'sony 43inch s25m2', 1, 28000, 28000, 'OFFICE', 10000, '', '', 10000],
      [D(-6), 'mrc-5', 'Chitra', '', '', 'newsku', 'lloyd 1.5 ton 5 star', 1, 24000, 24000, 'OFFICE', 24000, '', '', 24000],
    ],
    'Profit Report': [
      ['INVOICE', 'Date', 'Customer Name', 'SKU', 'Product Name', 'Qty', 'Customer Cost\n(agreed price)', 'Sold Price', 'Where Sold', 'Expense', 'commission / others', 'NET', 'RECEIVED\nAMOUNT', 'Payment Mode'],
      ['mrc-1', D(-28), 'Old One', '', '', 1, 20000, 23000, 'NORTH', '', '', 3000, 20000, ''],
      ['mrc-3', D(-6), 'Anoop', '', '', 1, 21000, 24000, 'NORTH', 100, '', 2900, 24000, `${dm(-4)} 2:43pm 14000 (1st 30000 bank) + ${dm(-3)} 9:10am 10000`],
      ['mrc-5', D(-5), 'Chitra', '', '', 1, 24000, 26000, 'NORTH', '', '', 2000, 16000, `16000 (${dm(-4)} 2:43pm, 30000 txn, UTR 123456789012)`],
    ],
    ' DEALERSBUYERS': [['invoice', 'Date', 'DEALER?SOLD', 'AGREED', 'RECEIVED', 'PENDING ', '', '', '', 'DEALER/BUYER', 'TOTAL SALES', 'RECEIVED', 'CLEAR', 'PENDING\n(inni tharanullathu)'], ['', '', '', '', '', '', '', '', '', 'NORTH', 73000, 60000, '', 13000], ['', '', '', '', '', '', '', '', '', 'TOTAL', 73000, 60000, '', 13000]],
    'Investment&credit': [
      ['', 'in- come'],
      ['Date', 'Type', 'Amount', 'Remarks', 'Remarks', '', 'Date', 'withdraw/credit', 'Amount', 'Remarks', 'Remarks'],
      [D(-35), 'Investment', 60000, 'rifan', '', '', D(-34), 'CREDIT', 4000, 'code station', ''],
      [D(-33), 'investment', 5000, 'card fund', '', '', D(-32), 'withdraw', 9000, 'card fund', ''],
      [D(-8), 'Investment', 15000, 'New Friend', '', '', D(-7), 'withdraw', 2000, 'rifan', 'home'],
      [D(-6), 'CREDIT RETURN', 1500, 'code station', '', '', '', 'withdraw', 300, 'rifan', ''],
      ['', '', '', '', '', '', D(5), 'withdraw', 700, 'New Friend', ''],
    ],
    'SALARY PAYROLL': [['PAYROLL SETUP'], ['Staff Name', 'Basic Salary', 'travel/ allowence', 'Monthly Target', 'Commission Per Extra Sale'], ['MEERA', 12000, 500, 10, 500]],
  };
  // the closing balance as the sheet works it out: everything in, everything out
  t.Dashboard[2][6] = 20000 + 24000 + 16000 - 100 - (20000 + 27000 + 21000 + 10000 + 24000) - (1000 + 500 + 2000 + 100 + 6000) + (60000 + 5000 + 15000 + 1500) - (4000 + 9000 + 2000 + 300 + 700);
  change(t);
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(t)) wb.addWorksheet(name).addRows(rows.map((r) => r.map((v) => (v === '' ? null : v))));
  return wb.xlsx.writeBuffer();
}
const read = async (change) => readMaster(await readTabs(await workbook(change)));
const check = (m, s) => compareMaster(m, s, createEngine(s), START);
const row = (cmp, group, label) => cmp.groups.find((g) => g.title === group).rows.find((r) => r.label === label);

test('sheet: read, brought in, the same totals on both sides; a second time adds nothing', async () => {
  const m = await read();
  assert.deepEqual([m.purchases.length, m.sales.length, m.expenses.length, m.moves.length, m.closing], [5, 3, 6, 9, m.closing]);
  assert.ok(m.problems.some((p) => /has no date/.test(p.text)) && m.problems.some((p) => /still to come/.test(p.text)));
  assert.ok(lookAt(m, START).some((t) => /rolling.*6,000.*office expense/.test(t)));
  const o = openingOf(m, START);
  assert.deepEqual(o.dealers, [{ name: 'NORTH', amount: 3000 }], '13,000 today, of which 10,000 is for a new sale');
  assert.deepEqual(o.stock.map((p) => p.no), ['mrc-2']);
  const s = book();
  const out = applyMaster(s, m, { start: START }, hawas);
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.added, { purchases: 4, sales: 2, payments: 5, receipts: 3, expenses: 4, advances: 1, investments: 4, credit: 1 });
  tally(s);
  const cmp = check(m, s);
  assert.deepEqual(cmp.groups.flatMap((g) => g.rows).filter((r) => Math.abs(r.sheet - r.book) > 0.75), []);
  assert.deepEqual(cmp.rows, []);
  assert.equal(cmp.ok, true);
  near(createEngine(s).money().total, m.closing, 'closing balance');
  // the sale keeps the number of the sheet, a receipt carries the UTR of its transfer
  assert.ok(s.sales.some((x) => x.id === 'MRC-3'));
  const big = s.receipts.filter((r) => r.date === day(-4));
  assert.ok(big.some((r) => r.utr === '123456789012' && r.amount === 16000));
  assert.deepEqual(s.pay.filter((p) => p.kind === 'out' && p.doc === s.purchases.find((x) => x.sheet === 'mrc-3').id).map((p) => [p.date, p.amount]), [[day(-9), 1000], [day(-5), 20000]]);
  assert.equal(s.advances[0].amount, 2000);
  assert.equal(s.staff.find((x) => x.id === s.advances[0].staff).name, 'Meera');
  const n = JSON.stringify(s);
  assert.deepEqual(Object.values(applyMaster(s, m, { start: START }, hawas).added).filter(Boolean), []);
  assert.equal(JSON.stringify(s), n, 'nothing is changed by bringing it in again');
  // after a reset the sheet can be brought in from the start
  const fresh = realBook(s, { reset: true });
  fresh.settings.openingDate = START;
  assert.equal(sheetAccount(fresh), null);
  assert.equal(applyMaster(fresh, m, { start: START }, hawas).added.purchases, 4);
  assert.equal(check(m, fresh).ok, true);
});

test('sheet: new rows are added later, entries made by hand are recognised, differences are shown', async () => {
  const s = book();
  applyMaster(s, await read(), { start: START }, hawas);
  const box = sheetAccount(s).id;
  // entered by hand in the system …
  A.addExpense(s, { date: TODAY, cat: 'Office', desc: 'Seal', amount: 270, acct: box });
  // … and by hand in the sheet, together with a sale, a second payment and a new expense
  const m = await read((t) => {
    t.Expenses.push([D(0), 'OFFICE', 'seal', '', 270, ''], [D(0), 'OFFICE', 'current bill', '', 900, '']);
    const p = t['Daily Sales'].find((r) => r[1] === 'mrc-4');
    Object.assign(p, { 12: D(0), 13: 18000, 14: 28000 });
    t['Profit Report'].push(['mrc-4', D(0), 'Beena', '', '', 1, 28000, 33000, 'SOUTH', '', '', 5000, 5000, 'cash']);
    t[' DEALERSBUYERS'].splice(2, 0, ['', '', '', '', '', '', '', '', '', 'SOUTH', 33000, 5000, '', 28000]);
    t.Dashboard[2][6] += -270 - 900 - 18000 + 5000;
  });
  let cmp = check(m, s);
  assert.equal(cmp.ok, false);
  assert.deepEqual(cmp.rows.map((r) => r.what).sort(), ['Expense', 'Paid to customer', 'Sale']);
  assert.equal(cmp.fresh, 2);
  const out = applyMaster(s, m, { start: START }, hawas);
  assert.deepEqual(out.problems, []);
  assert.deepEqual([out.added.sales, out.added.expenses, out.added.payments, out.added.receipts, out.added.purchases], [1, 1, 1, 1, 0]);
  cmp = check(m, s);
  assert.equal(cmp.ok, true, JSON.stringify(cmp.rows));
  tally(s);
  // only in the system
  A.addExpense(s, { date: TODAY, cat: 'Office', desc: 'Pen', amount: 40, acct: box });
  cmp = check(m, s);
  assert.deepEqual(cmp.rows.map((r) => [r.what, r.sheet, r.book]), [['Expense', null, 40]]);
  const now = row(cmp, 'Now', 'Closing balance (cash + bank)');
  near(now.sheet - now.book, 40);
});

test('sheet: only from the first day on; expenses can be left out, or deleted later, and do not come back', async () => {
  const m = await read();
  const s = book();
  const rolling = m.expenses.find((x) => x.desc === 'rolling');
  const out = applyMaster(s, m, { start: START, skip: [{ key: rolling.key, text: 'MEERA · rolling', amount: 6000 }] }, hawas);
  assert.equal(out.added.expenses, 3);
  // nothing older than the first day, apart from what was still unsold
  const old = s.purchases.filter((p) => p.date < START);
  assert.deepEqual(old.map((p) => p.sheet), ['mrc-2']);
  assert.equal([...s.sales, ...s.expenses, ...s.advances, ...s.receipts].some((x) => x.date < START), false);
  assert.equal(s.capital.every((x) => x.date >= START), true);
  assert.deepEqual(s.items.map((i) => i.sku).sort(), ['DAI-AC-1T-3S', 'LLY-AC-1.5T-5S', 'SNY-TV-43-S25M2'], 'only items that are used');
  let cmp = check(m, s);
  assert.equal(cmp.ok, true, JSON.stringify(cmp.rows));
  assert.deepEqual(cmp.left.map((x) => x.amount), [6000]);
  near(createEngine(s).money().total, m.closing + 6000, 'the money is counted as still there');
  tally(s);
  // deleted here afterwards: an expense and a salary advance
  const tea = s.expenses.find((x) => x.desc === 'tea').id;
  removeMany(s, { items: [{ collection: 'expenses', id: tea }, { collection: 'advances', id: s.advances[0].id }], reason: 'Not ours' }, hawas);
  cmp = check(m, s);
  assert.equal(cmp.ok, true, JSON.stringify(cmp.rows));
  assert.equal(cmp.left.length, 3);
  assert.deepEqual(Object.values(applyMaster(s, m, { start: START }, hawas).added).filter(Boolean), [], 'reading the sheet again does not bring them back');
  tally(s);
  // taken out of the recycle bin: counted again on both sides
  restoreBin(s, s.bin.find((b) => b.kind === 'expenses').id);
  cmp = check(m, s);
  assert.equal(cmp.ok, true);
  assert.equal(cmp.left.length, 2);
  assert.equal('sheetSkip' in redactFor(s, { id: 'x', role: 'staff' }).settings, false);
});

test('sheet: another file, changed headings, payment notes', async () => {
  await assert.rejects(readTabs(Buffer.from('not a workbook')), /cannot be opened/);
  assert.throws(() => readMaster([{ name: 'Sheet1', rows: [] }]), /“Daily Sales” is not in this file/);
  await assert.rejects(read((t) => (t.Expenses[0][4] = 'Rupees')), /headings of “Expenses” were changed/);
  const parts = (note, total) => receiptParts(note, total, day(-6)).map((p) => [p.date, p.amount]);
  assert.deepEqual(parts('', 500), [[day(-6), 500]]);
  assert.deepEqual(parts('cash', 0), []);
  assert.deepEqual(parts(`Existing 12500: van 3000 + 9500 UPI + 20000 (${dm(-2)} 7:29pm, to A)`, 32500), [[day(-6), 12500], [day(-2), 20000]]);
  assert.deepEqual(parts(`${dm(-2)} 5:00pm 99000 (all)`, 1000), [[day(-6), 1000]], 'more than was received: not used');
});

// ---- the link -------------------------------------------------------------------------------------
let api;
let token;
const real = globalThis.fetch;
before(async () => {
  api = await startApi();
  const r = await api.call('POST', '/setup', { company: { company: 'Test' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: 'Strong#Pass1' }, skipTwoStep: true });
  token = r.body.token;
});
after(async () => {
  globalThis.fetch = real;
  await api.close();
});
test('API: the sheet is read by its link, only from Google Sheets and only for an admin', async () => {
  assert.ok(token);
  const asked = [];
  const bytes = Buffer.from(await workbook());
  let answer = () => new Response(bytes, { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
  globalThis.fetch = (url, o) => (String(url).startsWith('https://docs.google.com/') ? (asked.push(String(url)), Promise.resolve(answer())) : real(url, o));
  const post = (link, t = token) => real(`${api.base}/moneysheet`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ link }) });
  const id = 'abcDEF1234567890_abcdefghij-XYZ';
  const ok = await post(`https://docs.google.com/spreadsheets/d/${id}/edit?gid=0#gid=0`);
  assert.equal(ok.status, 200);
  assert.equal(readMaster(await readTabs(await ok.arrayBuffer())).purchases.length, 5);
  assert.deepEqual(asked, [`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`]);
  for (const link of ['', 'https://example.com/spreadsheets/d/abcDEF1234567890_abcdefghij', `https://docs.google.com.evil.example/spreadsheets/d/${id}`, `http://docs.google.com/spreadsheets/d/${id}`]) assert.equal((await post(link)).status, 400);
  assert.equal(asked.length, 1);
  assert.equal((await post(`https://docs.google.com/spreadsheets/d/${id}/edit`, '')).status, 401);
  answer = () => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } });
  const closed = await post(`https://docs.google.com/spreadsheets/d/${id}/edit`);
  assert.equal(closed.status, 403);
  assert.match((await closed.json()).error, /Anyone with the link/);
});
