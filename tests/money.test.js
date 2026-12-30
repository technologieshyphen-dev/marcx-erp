import test from 'node:test';
import assert from 'node:assert/strict';
import { addCapitalEntry, addExpense, addTransfer, createPurchase, createSale, recordDealerReceipt } from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { moveToAccount, payVia, poolOpening, saveBankNote, setPoolOpening } from '../src/lib/money.js';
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
  assert.equal(c.money().total, 13800);
  const bank = out.accounts.find((a) => a.kind === 'bank');
  assert.deepEqual([bank.name, bank.last4, bank.opening], ['Federal Bank', '6677', 5000]);
  assert.equal(out.expenses[0].acct, 'A-CASH');
  assert.equal(out.capital[0].acct, 'A-UPI', 'UPI money is held in the bank account behind it');
  assert.equal(Math.round(c.balanceCheck().difference), 0);
  assert.equal(out.settings.payrollFrom >= '2027-01', true);
});

test('money now is one pool: cash below zero is no warning, only the total below zero is', () => {
  const s = book();
  setPoolOpening(s, { amount: '55,000', date: TODAY });
  assert.deepEqual(poolOpening(s), { amount: 55000, date: TODAY, entered: true });
  addExpense(s, { date: TODAY, cat: 'Rent', amount: 5000, acct: 'A-BANK', mode: 'UPI', byAdmin: true });
  addExpense(s, { date: TODAY, cat: 'Office', amount: 26000, acct: 'A-BANK', byAdmin: true });
  let c = createEngine(s);
  let m = c.money();
  assert.deepEqual([m.total, m.todayIn, m.todayOut, m.below], [24000, 0, 31000, false]);
  assert.equal('accounts' in m, false, 'no balance for cash or bank');
  assert.deepEqual(m.today.filter((x) => x.n).map((x) => [x.how, x.out]), [['Bank', 26000], ['UPI', 5000]]);
  assert.ok(!c.alerts().some((a) => a.lvl === 'crit'), 'the bank label alone is below zero: nobody is warned');
  addExpense(s, { date: TODAY, cat: 'Office', amount: 24500, acct: 'A-CASH', byAdmin: true });
  c = createEngine(s);
  assert.equal(c.money().below, true);
  assert.match(c.alerts().find((a) => a.lvl === 'crit').t, /Money now is below zero/);
  assert.equal(Math.round(c.balanceCheck().difference), 0);
  // the note of the real bank balance changes nothing
  saveBankNote(s, { amount: '12,345.50', date: TODAY }, 'Hawas');
  saveBankNote(s, { amount: 12000, date: TODAY }, 'Hawas');
  assert.deepEqual(s.settings.bankNotes.map((x) => x.amount), [12000]);
  assert.equal(createEngine(s).money().total, -500);
  assert.throws(() => saveBankNote(s, { amount: '', date: TODAY }), /balance of the bank/);
});

test('an opening counted on a later day keeps that day right, whatever was entered before it', () => {
  const s = book({ openingDate: day(-20) });
  addExpense(s, { date: day(-10), cat: 'Rent', amount: 4000, acct: 'A-CASH', byAdmin: true });
  Object.assign(s.accounts[0], { opening: 10000, openingDate: day(-5), counted: true });
  addExpense(s, { date: day(-2), cat: 'Rent', amount: 1000, acct: 'A-CASH', byAdmin: true });
  const c = createEngine(s);
  const st = c.accountStatement();
  assert.equal(st.closing, 9000, '10,000 counted, then 1,000 spent');
  assert.deepEqual([st.opening, st.inn, st.out], [14000, 0, 5000], 'what was there on the first day is no money that came in');
  assert.equal(c.accountStatement('', day(-5)).opening, 10000);
  assert.equal(Math.round(c.balanceCheck().difference), 0);
});

test('cash put into the bank is a note: Money now and the profit stay', () => {
  const s = book();
  Object.assign(s.accounts[0], { opening: 20000, counted: true });
  const before = createEngine(s).monthPL(createEngine(s).curPeriod()).final;
  addTransfer(s, { from: 'A-CASH', to: 'A-BANK', amount: 15000, date: TODAY }, { name: 'Hawas' });
  const c = createEngine(s);
  assert.deepEqual([c.accountStatement().inn, c.accountStatement('Bank').rows.length, c.accountStatement('Bank').inn, c.accountStatement('Bank').closing], [0, 1, 0, null], 'the label has rows, but no balance');
  assert.equal(c.closing(), 20000);
  assert.deepEqual([c.money().todayIn, c.money().todayOut], [0, 0]);
  assert.equal(c.monthPL(c.curPeriod()).final, before);
  assert.throws(() => addTransfer(s, { from: 'A-CASH', to: 'A-CASH', amount: 1, date: TODAY }), /two different/);
});

test('paid another way: the label changes, a receipt split over bills changes as a whole', () => {
  const s = book();
  addCapitalEntry(s, { who: 'P-MOMI', kind: 'introduced', amount: 100000, date: TODAY, acct: 'A-CASH' });
  createPurchase(s, { date: TODAY, staff: 'ST1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9000000002' }, lines: [1, 2].map((n) => ({ brand: 'LG', model: `${n} ton 5 star`, cat: 'AC', serial: `S${n}`, price: 10000, cond: 'Used' })), payNow: 20000, acct: 'A-CASH' }, 'USR1');
  s.units.forEach((u) => createSale(s, { date: TODAY, buyer: { name: 'Dealer', phone: '9000000003', type: 'dealer' }, tax: 'bos', lines: [{ unit: u.id, price: 15000 }], byAdmin: true }, 'USR1'));
  const k = s.contacts.find((x) => x.name === 'Dealer').id;
  const id = recordDealerReceipt(s, { contact: k, amount: 30000, date: TODAY, acct: 'A-CASH' });
  assert.equal(createEngine(s).money().total, 110000);
  moveToAccount(s, { kind: 'pay', id: s.pay.find((p) => p.rcpt === id).id, acct: 'A-UPI', reason: 'It came by UPI' });
  const c = createEngine(s);
  assert.equal(c.money().total, 110000);
  assert.deepEqual(c.moneyBy().filter((x) => x.how === 'UPI').map((x) => x.inn), [30000]);
  assert.equal(s.receipts[0].mode, 'UPI');
  const labels = (how, kindOf = 'A-BANK') => (moveToAccount(s, { kind: 'pay', id: s.pay.find((p) => p.rcpt === id).id, acct: kindOf, mode: how, reason: 'Seen in the bank' }), createEngine(s).moneyBy().filter((x) => x.inn % 100000 === 30000).map((x) => x.how));
  assert.deepEqual([labels('Bank'), labels('UPI'), labels('Cash', 'A-CASH'), labels('UPI', 'A-UPI')].map((x) => x.at(-1)), ['Bank', 'UPI', 'Cash', 'UPI'], 'each label can be chosen, also from UPI to Bank');
  assert.equal(c.contacts, undefined);
});

test('what is saved with an entry', () => {
  const s = book();
  assert.deepEqual(payVia(s, { acct: 'A-CASH', mode: 'UPI' }), { acct: 'A-CASH', mode: 'Cash' });
  assert.deepEqual(payVia(s, { mode: 'Cheque' }), { acct: 'A-BANK', mode: 'Cheque' });
});

test('the office manager sees neither the balances nor whose capital it is', async () => {
  const { redactFor } = await import('../server/policy.js');
  const s = createEmptyData({ company: 'T', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: '2026-12-06' }, { name: 'Hawas', username: 'h', pass: 'x' });
  s.investors = [{ id: 'V1', name: 'Shabeer', kind: 'investor', terms: [] }];
  s.capital = [
    { id: 'C1', who: 'V1', kind: 'introduced', date: '2026-12-07', amount: 500000, mode: 'Bank', acct: 'A-BANK', status: 'ok', remark: 'Shabeer first part' },
    { id: 'C2', who: 'V1', kind: 'profit_credit', date: '2026-12-08', amount: 9000, status: 'ok' },
    { id: 'C3', who: 'V1', kind: 'profit_paid', date: '2026-12-09', amount: 4000, mode: 'Bank', acct: 'A-BANK', status: 'ok' },
  ];
  const seen = redactFor(s, { id: 'U5', role: 'ops', active: true });
  assert.ok(createEngine(s).money().total > 0);
  assert.ok(!JSON.stringify(seen).includes('Shabeer'));
  assert.deepEqual(seen.capital, []);
  assert.ok(seen.accounts.every((a) => !('opening' in a)));
});
