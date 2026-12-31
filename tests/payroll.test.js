import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { periodOf, shiftPeriod } from '../src/lib/periods.js';
import { createEmptyData } from '../src/lib/setup.js';

const hawas = { id: 'USR1', name: 'Hawas', role: 'owner' };
const ca = { id: 'U9', name: 'CA', role: 'accountant' };
const P = periodOf(TODAY);
const book = (openingDate = TODAY) => {
  const s = createEmptyData({ company: 'Test', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate }, { name: 'Hawas', username: 'hawas', pass: 'x' });
  s.accounts[1].opening = 200000;
  s.accounts[1].counted = true;
  s.settings.payrollFrom = P;
  return s;
};
const staff = (s, more = {}) => A.saveStaff(s, { name: 'Nimisha', phone: '9847000009', joined: '2026-01-10', basic: 15000, allow: 3000, target: 1, rate: 500, effectiveFrom: '2026-01', ...more });
const tally = (s) => assert.equal(Math.round(createEngine(s).balanceCheck().difference), 0, 'the books tally');

test('salary sheet: attendance, incentive, advance → draft, approved (fixed), paid', () => {
  const s = book();
  const id = staff(s);
  const st = s.staff.find((x) => x.id === id);
  const line = () => createEngine(s).payrollLine(st, P);
  assert.equal(line().net, 18000);
  A.setAttendance(s, { staff: id, date: TODAY, days: 1 });
  assert.deepEqual([line().leaveDays, line().leaveDed, line().present], [1, 0, line().workDays - 1], 'one free day');
  A.saveSalarySheet(s, { staff: id, period: P, leave: 3, inc: 2500, plus: 700, plusNote: 'Onam bonus', minus: 200, minusNote: 'Phone bill' }, ca);
  assert.deepEqual([line().leaveDed, line().inc, line().incAuto, line().net], [1200, 2500, 0, 18000 + 2500 + 700 - 1200 - 200]);
  A.addAdvance(s, { staff: id, amount: 5000, date: TODAY, acct: 'A-CASH' });
  assert.equal(line().net, 14800);
  A.saveSalarySheet(s, { staff: id, period: P, leave: 3, inc: 2500, plus: 700, plusNote: 'Onam bonus', minus: 200, minusNote: 'Phone bill', advDed: 2000 }, ca);
  assert.deepEqual([line().net, line().carryOut], [17800, 3000], 'the rest of the advance is taken next month');
  assert.throws(() => A.saveSalarySheet(s, { staff: id, period: P, plus: 5 }, ca), /remark/);
  assert.throws(() => A.saveSalarySheet(s, { staff: id, period: P, advDed: 9000 }, ca), /Only ₹5,000 advance/);
  assert.throws(() => A.paySalary(s, { staff: id, period: P, date: TODAY }), /Approve/);
  assert.throws(() => A.approveSalaries(s, { period: P, staff: [id] }, ca), /Only the owner or an admin/);
  A.approveSalaries(s, { period: P, staff: [id] }, hawas);
  A.addAdvance(s, { staff: id, amount: 1000, date: TODAY, acct: 'A-CASH' });
  assert.equal(line().net, 17800, 'approved figures do not move');
  assert.throws(() => A.setAttendance(s, { staff: id, date: TODAY, days: 0.5 }), /approved already/);
  A.payAllSalaries(s, { period: P, staff: [id], date: TODAY, acct: 'A-BANK' }, hawas);
  assert.deepEqual([line().status, line().balance], ['Paid', 0]);
  assert.equal(s.audit[0].action, 'Paid salary');
  const eng = createEngine(s);
  assert.equal(eng.money().total, 200000 - 6000 - 17800);
  assert.equal(eng.monthPL(P).sal, 6000 + 17800, 'what was paid in the period is its cost: the advances and the salary');
  tally(s);
  assert.throws(() => A.reopenSalary(s, { period: P, staff: id, reason: 'Typed wrong' }, hawas), /already paid/);
  const l = eng.staffLedger(id);
  assert.equal(l.closing, 19800 - 6000 - 17800, 'what is still to be taken back');
});

test('December from Excel: approved, posted as expense of the period, money out, live payroll starts later', () => {
  const s = book();
  s.settings.payrollFrom = shiftPeriod(P, 1);
  const id = staff(s);
  assert.equal(createEngine(s).payroll(P).length, 0, 'nothing before live payroll starts');
  assert.equal(createEngine(s).monthPL(P).sal, 0);
  const rows = [
    { name: 'nimisha', basic: '15,000', allow: 3000, days: 26, leave: 2, inc: 1500, advance: 2000, net: 16900, paidDate: TODAY, paidFrom: 'bank' },
    { name: 'New Person', basic: 12000, allow: 0, days: 26, leave: 0, inc: 0, advance: 0, net: '', paidDate: TODAY, paidFrom: 'Cash in hand' },
  ];
  let c = A.checkSalaryRows(s, P, rows);
  assert.deepEqual(c.map((r) => [r.staff === id, r.isNew, r.net, r.leaveDed, r.diff, r.missingAdvance, r.bad.length]), [[true, false, 16900, 600, 0, 2000, 0], [false, true, 12000, 0, 0, 0, 0]]);
  assert.match(A.checkSalaryRows(s, P, [{ ...rows[0], paidFrom: 'Axis' }])[0].bad[0], /write Cash, Bank or UPI/);
  assert.throws(() => A.importSalaries(s, { period: P, rows }, ca), /Only the owner or an admin/);
  A.importSalaries(s, { period: P, rows }, hawas);
  const eng = createEngine(s);
  assert.deepEqual(eng.payroll(P).map((l) => [l.st.name, l.net, l.paid, l.status]), [['Nimisha', 16900, 16900, 'Paid'], ['New Person', 12000, 12000, 'Paid']]);
  assert.equal(eng.monthPL(P).sal, 16900 + 12000, 'what was paid in this month; the advance was given before the books began');
  assert.equal(eng.money().total, 200000 - 16900 - 12000);
  assert.deepEqual(eng.moneyBy().filter((x) => x.n).map((x) => [x.how, x.out]), [['Cash', 12000], ['Bank', 16900]]);
  tally(s);
  assert.match(A.checkSalaryRows(s, P, rows)[0].bad.join(), /already paid/);
  // the next period is live again and starts clean
  assert.equal(eng.payrollLine(s.staff.find((x) => x.id === id), shiftPeriod(P, 1)).carryIn, 0);
  // the same with the advance paid out in this period
  const s2 = book();
  s2.settings.payrollFrom = shiftPeriod(P, 1);
  staff(s2);
  A.importSalaries(s2, { period: P, rows: [rows[0]], advances: 'post' }, hawas);
  assert.equal(createEngine(s2).money().total, 200000 - 16900 - 2000);
  tally(s2);
});

test('an advance given before live payroll starts is taken off the first live salary', () => {
  const s = book();
  s.settings.payrollFrom = shiftPeriod(P, 1);
  const id = staff(s);
  A.addAdvance(s, { staff: id, amount: 4000, date: TODAY, acct: 'A-CASH' });
  const eng = createEngine(s);
  const next = eng.payrollLine(s.staff.find((x) => x.id === id), shiftPeriod(P, 1));
  assert.deepEqual([next.carryIn, next.net], [4000, 14000]);
  tally(s);
});
