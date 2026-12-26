import test from 'node:test';
import assert from 'node:assert/strict';
import { addCapitalEntry, addExpense, addTransfer, createPurchase, createSale, recordDealerReceipt } from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { closeAccount, moveToAccount, payVia, saveAccount } from '../src/lib/money.js';
import { DATA_VERSION, migrate } from '../src/lib/migrate.js';
import { createEmptyData } from '../src/lib/setup.js';

const book = (extra = {}) => {
  const s = createEmptyData({ company: 'Test', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: TODAY, ...extra }, { name: 'Hawas', username: 'hawas', pass: 'x' });
  s.staff.push({ id: 'ST1', name: 'Anil', phone: '9000000001', joined: TODAY, history: [] });
  return s;
};
const day = (n) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

test('v9 → v10: opening and old entries go to money accounts, the balance stays the same', () => {
  const s = book();
  Object.assign(s, { version: 9, accounts: [], expenses: [{ id: 'E1', date: TODAY, cat: 'Tea/Food', desc: 'Tea', amount: 200, mode: 'Cash', status: 'ok' }], capital: [{ id: 'C1', date: TODAY, who: 'P-MOMI', kind: 'introduced', amount: 9000, mode: 'UPI', status: 'ok' }] });
  Object.assign(s.settings, { opening: 5000, openingMode: 'Bank', openingDate: TODAY, bank: 'Federal Bank, A/c 11223344556677, IFSC FDRL0001234', upi: 'marcx@fbl' });
  const out = migrate(s);
  assert.equal(out.version, DATA_VERSION);
  const c = createEngine(out);
  assert.equal(c.closing(), 5000 + 9000 - 200);
  assert.deepEqual(c.accountBalances(), { Cash: -200, Bank: 14000 });
  const bank = out.accounts.find((a) => a.kind === 'bank');
  assert.deepEqual([bank.name, bank.last4, bank.opening], ['Federal Bank', '6677', 5000]);
  assert.equal(out.expenses[0].acct, 'A-CASH');
  assert.equal(out.capital[0].acct, 'A-UPI', 'UPI money is held in the bank account behind it');
  assert.equal(Math.round(c.balanceCheck().difference), 0);
  assert.equal(out.settings.payrollFrom >= '2027-01', true);
});

test('money now: balance per account, today in and out, below zero is a red alert', () => {
  const s = book();
  const sbi = saveAccount(s, { kind: 'bank', name: 'SBI', last4: '5678', opening: 30000, openingDate: TODAY });
  Object.assign(s.accounts[0], { opening: 25000, counted: true });
  addExpense(s, { date: TODAY, cat: 'Rent', amount: 5000, acct: sbi, mode: 'UPI', byAdmin: true });
  let m = createEngine(s).money();
  assert.equal(m.total, 50000);
  assert.deepEqual(m.accounts.map((a) => [a.label, a.balance]), [['Cash in hand', 25000], ['Bank account', 0], ['SBI ••5678', 25000]]);
  assert.deepEqual([m.todayIn, m.todayOut], [0, 5000]);
  addExpense(s, { date: TODAY, cat: 'Office', amount: 26000, acct: 'A-CASH', byAdmin: true });
  const c = createEngine(s);
  assert.equal(c.money().below[0].name, 'Cash in hand');
  const alert = c.alerts().find((a) => a.lvl === 'crit');
  assert.match(alert.t, /can't be below zero/);
  assert.match(alert.go, /banking\?acct=A-CASH/);
  assert.equal(Math.round(c.balanceCheck().difference), 0);
});

test('an opening counted on a later day keeps that day right, whatever was entered before it', () => {
  const s = book({ openingDate: day(-20) });
  addExpense(s, { date: day(-10), cat: 'Rent', amount: 4000, acct: 'A-CASH', byAdmin: true });
  Object.assign(s.accounts[0], { opening: 10000, openingDate: day(-5), counted: true });
  addExpense(s, { date: day(-2), cat: 'Rent', amount: 1000, acct: 'A-CASH', byAdmin: true });
  const c = createEngine(s);
  const st = c.accountStatement('A-CASH');
  assert.equal(st.closing, 9000, '10,000 counted, then 1,000 spent');
  assert.equal(st.rows[0].src, 'Opening');
  assert.equal(st.rows[0].inn, 14000);
  assert.equal(c.accountStatement('A-CASH', day(-5)).opening, 10000);
  assert.equal(Math.round(c.balanceCheck().difference), 0);
});

test('moves between accounts change both, never the total or the profit', () => {
  const s = book();
  Object.assign(s.accounts[0], { opening: 20000, counted: true });
  const before = createEngine(s).monthPL(createEngine(s).curPeriod()).final;
  addTransfer(s, { from: 'A-CASH', to: 'A-BANK', amount: 15000, date: TODAY }, { name: 'Hawas' });
  const c = createEngine(s);
  assert.deepEqual(c.accountBalances(), { Cash: 5000, Bank: 15000 });
  assert.equal(c.closing(), 20000);
  assert.deepEqual([c.money().todayIn, c.money().todayOut], [0, 0]);
  assert.equal(c.monthPL(c.curPeriod()).final, before);
  assert.throws(() => addTransfer(s, { from: 'A-CASH', to: 'A-CASH', amount: 1, date: TODAY }), /two different/);
});

test('wrong account: the entry moves, a receipt split over bills moves as a whole', () => {
  const s = book();
  addCapitalEntry(s, { who: 'P-MOMI', kind: 'introduced', amount: 100000, date: TODAY, acct: 'A-CASH' });
  createPurchase(s, { date: TODAY, staff: 'ST1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9000000002' }, lines: [1, 2].map((n) => ({ brand: 'LG', model: `M${n}`, cat: 'AC', serial: `S${n}`, price: 10000, cond: 'Used' })), payNow: 20000, acct: 'A-CASH' }, 'USR1');
  s.units.forEach((u) => createSale(s, { date: TODAY, buyer: { name: 'Dealer', phone: '9000000003', type: 'dealer' }, tax: 'bos', lines: [{ unit: u.id, price: 15000 }], byAdmin: true }, 'USR1'));
  const k = s.contacts.find((x) => x.name === 'Dealer').id;
  const id = recordDealerReceipt(s, { contact: k, amount: 30000, date: TODAY, acct: 'A-CASH' });
  assert.equal(createEngine(s).accountBalances().Cash, 110000);
  moveToAccount(s, { kind: 'pay', id: s.pay.find((p) => p.rcpt === id).id, acct: 'A-UPI', reason: 'It came by UPI' });
  const c = createEngine(s);
  assert.deepEqual(c.accountBalances(), { Cash: 80000, Bank: 30000 });
  assert.equal(s.receipts[0].mode, 'UPI');
  assert.equal(c.contacts, undefined);
});

test('accounts: last 4 digits only, UPI needs a bank, an account with money cannot be closed', () => {
  const s = book();
  assert.throws(() => saveAccount(s, { kind: 'bank', name: 'SBI', last4: '12345678', opening: 0, openingDate: TODAY }), /last 4 digits/);
  assert.throws(() => saveAccount(s, { kind: 'upi', name: 'GPay', bank: 'A-CASH' }), /bank account this UPI/);
  assert.throws(() => closeAccount(s, { id: 'A-BANK', balance: 0 }), /UPI still pays/);
  assert.throws(() => closeAccount(s, { id: 'A-CASH', balance: 500 }), /still has money/);
  assert.deepEqual(payVia(s, { acct: 'A-CASH', mode: 'UPI' }), { acct: 'A-CASH', mode: 'Cash' });
  assert.deepEqual(payVia(s, { mode: 'Cheque' }), { acct: 'A-BANK', mode: 'Cheque' });
});

test('the office manager sees the true balances, but not whose capital it is', async () => {
  const { redactFor } = await import('../server/policy.js');
  const s = createEmptyData({ company: 'T', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: '2026-12-06' }, { name: 'Hawas', username: 'h', pass: 'x' });
  s.investors = [{ id: 'V1', name: 'Shabeer', kind: 'investor', terms: [] }];
  s.capital = [
    { id: 'C1', who: 'V1', kind: 'introduced', date: '2026-12-07', amount: 500000, mode: 'Bank', acct: 'A-BANK', status: 'ok', remark: 'Shabeer first part' },
    { id: 'C2', who: 'V1', kind: 'profit_credit', date: '2026-12-08', amount: 9000, status: 'ok' },
    { id: 'C3', who: 'V1', kind: 'profit_paid', date: '2026-12-09', amount: 4000, mode: 'Bank', acct: 'A-BANK', status: 'ok' },
  ];
  const seen = redactFor(s, { id: 'U5', role: 'ops', active: true });
  assert.equal(createEngine(seen).money().total, createEngine(s).money().total);
  assert.equal(createEngine(seen).balanceCheck().difference, createEngine(s).balanceCheck().difference);
  assert.ok(!JSON.stringify(seen).includes('Shabeer'));
  assert.deepEqual(seen.capital.map((x) => x.id), ['C1', 'C3']);
});
