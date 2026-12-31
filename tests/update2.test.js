// Update 2 (28 December 2026): total profit, partners and investors, item-wise dues, MRC numbers, Live, attendance, payroll, reports.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { stateOn } from '../src/lib/asof.js';
import { askLeave, attendanceOf, closeAttendance, correctAttendance, dayOf, decideLeave, loadHolidays, markAttendance, workDays } from '../src/lib/attendance.js';
import { requestChange } from '../src/lib/approvals.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays, inr } from '../src/lib/format.js';
import { dateProblem, needsApproval } from '../src/lib/live.js';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { REPORTS, buildReports, compareMonths } from '../src/lib/monthreport.js';
import { applyOpening, openingRows } from '../src/lib/opening.js';
import { periodRange } from '../src/lib/periods.js';
import { removeMany, restoreBin, returnKey } from '../src/lib/remove.js';
import { advanceCandidates, moveAdvances, salaryPaid } from '../src/lib/salary.js';
import { billName, nextSaleName, setSaleSeries, startSaleSeries } from '../src/lib/series.js';
import { diffState } from '../src/sync/diff.js';
import { renameText, shiftsFor } from '../src/sync/renumber.js';
import { startDriveMock } from './drive-mock.js';
import { OWNER, decemberBook } from './fixtures/book.js';
import { startApi } from './helpers.js';

const PLAN = { opening: { cash: 210000, credit: 60000, dealers: 120000, owe: 30000, invested: 330000 }, staff: [['OFFICE', 5, 4, 9000], ['Asha', 4, 3, 21000], ['Binu', 3, 2, 8500], ['Cyril', 2, 2, -1500]], stock: 180000, dealersDue: 45000, sellersDue: 38000, invest: 90000, expenses: 52000, lent: 25000 };
const END = '2026-12-28';
const eng = (S, day = END) => createEngine(stateOn(S, day));

// ---- total profit -------------------------------------------------------------------------------------------------
test('total profit: B − A equals the opening plus every month, on every day', () => {
  const { S } = decemberBook(PLAN);
  const t = eng(S).totalProfit();
  assert.equal(t.opening, 30000); // 210000 + 60000 + 120000 − 30000 − 330000
  assert.equal(t.A, 420000);
  assert.deepEqual(Object.fromEntries(t.has.map((x) => [x.id, x.amount])), { money: 210000 + 90000 - 52000 - (180000 - 8000) + 75000 + 37000, credit: 60000, dealers: 45000, stock: 180000, sellers: -38000 });
  assert.equal(t.more.length, 0);
  assert.equal(t.thisMonth, 37000 - 52000);
  assert.equal(t.profit, 30000 + 37000 - 52000);
  assert.equal(t.byMonths, t.profit);
  assert.equal(t.difference, 0);
  for (let d = '2026-12-06'; d <= END; d = addDays(d, 1)) assert.equal(eng(S, d).totalProfit().difference, 0, d);
});

test('total profit: drawings, profit paid and moves between capital accounts do not change it', () => {
  const { S, person } = decemberBook(PLAN);
  const was = eng(S).totalProfit().profit;
  const momi = S.investors.find((p) => p.kind === 'partner');
  A.addCapitalEntry(S, { who: momi.id, kind: 'drawings', amount: 4000, date: '2026-12-27', mode: 'Cash' });
  A.moveCapital(S, { from: person.id, to: momi.id, amount: 1500, date: '2026-12-27' });
  const t = eng(S).totalProfit();
  assert.equal(t.profit, was);
  assert.equal(t.drawings, 4000);
  assert.equal(t.difference, 0);
  // the two sides of a move are voided together
  A.voidCapital(S, { id: S.capital.at(-1).id, reason: 'Wrong account' });
  assert.equal(eng(S).capBalance(momi.id), -4000);
});

test('a wrong credit return is taken away alone; the total profit stays; it can come back from the bin', () => {
  const { S } = decemberBook(PLAN);
  const was = eng(S).totalProfit();
  const c = S.credits.find((x) => x.to === 'Hawaz');
  const legacy = { ...c, returns: c.returns.map(({ id, ...r }) => r) }; // entries of before this update have no id
  S.credits[S.credits.indexOf(c)] = legacy;
  const done = removeMany(S, { items: [{ collection: 'creditReturns', id: returnKey(legacy, 0) }], reason: 'Not come back yet' }, OWNER);
  assert.equal(done.length, 1);
  assert.equal(S.credits.find((x) => x.to === 'Hawaz').returns.length, 0);
  const now = eng(S).totalProfit();
  assert.equal(now.profit, was.profit);
  assert.equal(now.has[1].amount, was.has[1].amount + 25000);
  assert.equal(now.has[0].amount, was.has[0].amount - 25000);
  restoreBin(S, S.bin[0].id);
  assert.equal(eng(S).totalProfit().has[0].amount, was.has[0].amount);
  removeMany(S, { items: [{ collection: 'credits', id: c.id }], reason: 'Entered twice' }, OWNER);
  assert.ok(!S.credits.some((x) => x.id === c.id));
  assert.equal(eng(S).totalProfit().difference, 0);
});

test('expense → partner drawing: the cash stays, the profit goes up by it', () => {
  const { S } = decemberBook(PLAN);
  const was = eng(S).totalProfit();
  const x = S.expenses.find((e) => e.desc === 'Different costs');
  const p = S.investors.find((q) => q.kind === 'partner');
  const id = A.expenseToDrawing(S, { id: x.id, who: p.id, reason: 'It was private' });
  const now = eng(S).totalProfit();
  assert.equal(now.has[0].amount, was.has[0].amount);
  assert.equal(now.profit, was.profit + 26000);
  assert.equal(now.difference, 0);
  const cap = S.capital.find((c) => c.id === id);
  assert.deepEqual([cap.kind, cap.amount, cap.date, cap.acct], ['drawings', 26000, x.date, x.acct]);
});

// ---- staff profit -------------------------------------------------------------------------------------------------
test('staff profit report: every person, and the total is the company’s profit from sales', () => {
  const { S, staffIds } = decemberBook(PLAN);
  const r = eng(S).staffProfit('2026-12');
  const of = (id) => r.list.find((x) => x.st.id === id);
  assert.deepEqual(staffIds.map((id) => [of(id).bought, of(id).sold, of(id).profit]), [[6, 4, 9000], [4, 3, 21000], [3, 2, 8500], [2, 2, -1500]]);
  assert.deepEqual([r.total.bought, r.total.sold, r.total.profit, r.company, r.same], [15, 11, 37000, 37000, true]);
  assert.equal(of(staffIds[1]).toSell.length, 1);
  // a return takes the profit away again
  const sale = S.sales[4];
  const line = sale.lines[0];
  A.createSalesReturn(S, { invoice: sale.id, units: [line.unit], reason: 'Not working', date: '2026-12-28' });
  const back = eng(S).staffProfit('2026-12');
  assert.equal(back.list.find((x) => x.st.id === staffIds[1]).profit, 14000);
  assert.equal(back.total.profit, back.company);
  assert.equal(eng(S).staffProfit({ from: '2026-12-28', to: '2026-12-28' }).total.profit, -7000, 'on the day of the return');
});

test('purchase target: old months keep theirs, extra ones are counted above the target; items sent back do not count', () => {
  const { S, staffIds } = decemberBook(PLAN);
  const st = S.staff.find((s) => s.id === staffIds[1]);
  A.saveStaff(S, { ...st, target: 3, effectiveFrom: '2026-12' });
  A.saveStaff(S, { ...st, target: 10, effectiveFrom: '2027-01' });
  const c = eng(S);
  const row = c.staffProfit('2026-12').list.find((x) => x.st.id === st.id);
  assert.deepEqual([row.target, row.left, row.above, row.pct], [3, 0, 1, 133]);
  assert.equal(c.targetOf(st, '2027-01'), 10);
  const u = row.toSell[0];
  A.createPurchaseReturn(S, { pb: u.pb.id, units: [u.u.id], reason: 'Damaged', date: '2026-12-28' });
  assert.equal(eng(S).staffProfit('2026-12').list.find((x) => x.st.id === st.id).bought, 3);
});

test('incentive tracker: level reached and what is missing for the next one', () => {
  const { S, staffIds } = decemberBook(PLAN);
  S.settings.incentive = { from: '2026-12-06', to: '2027-05-05', levels: [{ amount: 20000, reward: 'Trip' }, { amount: 30000, reward: 'Family trip' }] };
  const r = eng(S).incentive().list.find((x) => x.st.id === staffIds[1]);
  assert.deepEqual([r.profit, r.reached.reward, r.next.reward, r.more], [21000, 'Trip', 'Family trip', 9000]);
});

// ---- partners, investors --------------------------------------------------------------------------------------------
test('groups: “<partner> card” belongs to the partner, company money and separate accounts get no share', () => {
  const { S, person } = decemberBook(PLAN);
  const momi = S.investors.find((p) => /momi/i.test(p.name));
  const add = (name) => A.savePerson(S, { name, kind: 'investor' });
  const [card, extra, comp] = [add('Momi card'), add('Extra Momi'), add('Company Kuri investment')];
  A.addCapitalEntry(S, { who: momi.id, kind: 'introduced', amount: 50000, date: '2026-12-20', mode: 'Cash' });
  A.addCapitalEntry(S, { who: card, kind: 'withdrawn', amount: 1, date: '2026-12-20', mode: 'Cash' }); // below zero is possible here
  assert.throws(() => A.addCapitalEntry(S, { who: extra, kind: 'withdrawn', amount: 1, date: '2026-12-20', mode: 'Cash' }), /balance is only/);
  const c = eng(S);
  assert.deepEqual([card, extra, comp, person.id].map((id) => c.groupOf(c.person(id))), ['partner', 'separate', 'company', 'investor']);
  const g = c.capitalGroups();
  assert.equal(g.list.find((x) => x.id === 'partner').rows.find((r) => r.p.id === momi.id).putIn, 49999);
  assert.equal(g.putIn, c.totalProfit().A);
  A.savePerson(S, { ...S.investors.find((p) => p.id === extra), of: momi.id });
  assert.equal(eng(S).groupOf(eng(S).person(extra)), 'partner');
  assert.throws(() => A.savePerson(S, { name: 'X', kind: 'investor', email: 'no' }), /E-mail/);
});

test('outside investor by hand: the amount or the % is typed, the other one is worked out', () => {
  const { S, person, staffIds } = decemberBook(PLAN);
  const pb = S.purchases.find((p) => p.staff === staffIds[1]);
  A.setFund(S, { id: pb.id, fund: [{ who: person.id, amount: pb.total / 2 }], reason: 'Half is his money' });
  const key = '2026-12';
  const at = () => createEngine(S).shareOf(person.id, key);
  // nothing to set up: an investor without a fixed % is written by hand
  assert.deepEqual([at().waiting, at().share, at().pct, at().gross], [true, 0, null, 3500]);
  assert.equal(createEngine(S).monthProfit(key).investorTotal, 0);
  assert.equal(createEngine(S).shareHistory(person.id).length, createEngine(S).months().length);
  A.setInvestorTerms(S, { id: person.id, from: key, method: 'hand', every: 'month' }, 'Hawas');
  assert.throws(() => A.closeShare(S, { who: person.id, key }, 'Hawas', createEngine({ ...S })), /type the profit share first|ends on/);
  // the amount: no note needed, the % shows
  A.setShare(S, { who: person.id, key, expenses: 500, fixed: 450 });
  assert.deepEqual([at().share, at().pct, at().profit, at().waiting], [450, 15, 3000, undefined]);
  assert.equal(at().ofMoney, Math.round((450 / at().money) * 10000) / 100);
  assert.equal(createEngine(S).monthProfit(key).investorTotal, 450);
  // the %: the amount follows the profit
  A.setShare(S, { who: person.id, key, expenses: 500, pct: 12.5 });
  assert.deepEqual([at().share, at().pct], [375, 12.5]);
  A.setShare(S, { who: person.id, key, expenses: 1500, pct: 12.5 });
  assert.equal(at().share, 250);
  assert.throws(() => A.setShare(S, { who: person.id, key, pct: 101 }), /between 0 and 100/);
  assert.throws(() => A.setShare(S, { who: person.id, key, fixed: -5 }), /below zero/);
  // a loss: the amount can still be typed, there is no % of a loss
  A.setShare(S, { who: person.id, key, expenses: 9000, fixed: 200 });
  assert.deepEqual([at().share, at().pct], [200, null]);
  assert.match(at().how, /^Entered by hand · [\d.]+% of the money they put in$/);
  // or a % of the money he put in: works in a month with a loss too
  A.setShare(S, { who: person.id, key, expenses: 9000, pct: 2, pctOf: 'money' });
  assert.deepEqual([at().share, at().pct, at().ofMoney], [Math.round(at().money * 0.02), null, 2]);
  // empty again
  A.setShare(S, { who: person.id, key });
  assert.equal(at().waiting, true);
});

test('outside investor by hand: weeks are closed with the amount that was typed, and keep their %', () => {
  const { S, person, staffIds } = decemberBook(PLAN);
  const pb = S.purchases.find((p) => p.staff === staffIds[1]);
  A.setFund(S, { id: pb.id, fund: [{ who: person.id, amount: pb.total }], reason: 'All his money' });
  A.setInvestorTerms(S, { id: person.id, from: '2026-12', method: 'hand', every: 'week' }, 'Hawas');
  const sale = S.sales.find((s) => s.lines[0].unit === pb.lines[0]);
  const wk = eng(S).shareKeys(person.id, '2026-12').find((k) => sale.date >= k.from && sale.date <= k.to);
  assert.throws(() => A.closeShare(S, { who: person.id, key: wk.key }, 'Hawas'), /type the profit share first/);
  A.setShare(S, { who: person.id, key: wk.key, expenses: 0, fixed: 700 });
  A.closeShare(S, { who: person.id, key: wk.key }, 'Hawas');
  const x = createEngine(S).shareOf(person.id, wk.key);
  assert.deepEqual([x.closed, x.share, x.pct, x.toPay], [true, 700, 10, 700]);
  assert.match(S.capital.at(-1).remark, /Entered by hand · 10% of the profit from their money/);
  assert.equal(x.method, 'hand');
  // zero is an answer too
  const other = eng(S).shareKeys(person.id, '2026-12').find((k) => k.key !== wk.key && k.to < '2026-12-28');
  A.setShare(S, { who: person.id, key: other.key, fixed: 0 });
  assert.equal(A.closeShare(S, { who: person.id, key: other.key }, 'Hawas'), '');
});

test('outside investor: share of the profit of the items bought with his money, closed, paid, opened again', () => {
  const { S, person, staffIds } = decemberBook(PLAN);
  A.setInvestorTerms(S, { id: person.id, from: '2026-12', method: 'items', pct: 14, every: 'month' }, 'Hawas');
  // nothing marked: capital × days of the month's profit, and this month is a loss
  assert.equal(eng(S).shareOf(person.id, '2026-12').method, 'capital_days');
  const pb = S.purchases.find((p) => p.staff === staffIds[1]);
  assert.throws(() => A.setFund(S, { id: pb.id, fund: [{ who: person.id, amount: pb.total + 10 }], reason: 'Paid by him' }), /more than the bill/);
  A.setFund(S, { id: pb.id, fund: [{ who: person.id, amount: pb.total / 2 }], reason: 'Half is his money' });
  const x = eng(S).shareOf(person.id, '2026-12');
  assert.equal(x.items.length, 1);
  const pl = eng(S).monthPL('2026-12');
  const sale = S.sales.find((s) => s.lines[0].unit === pb.lines[0]);
  const fair = (52000 * sale.lines[0].price) / pl.turnover / 2;
  assert.equal(x.gross, 3500);
  assert.equal(x.autoExpenses, Math.round(fair));
  assert.equal(x.share, Math.max(0, Math.round(((3500 - Math.round(fair)) * 14) / 100)));
  A.setShare(S, { who: person.id, key: '2026-12', expenses: 500 });
  assert.equal(eng(S).shareOf(person.id, '2026-12').share, 420);
  assert.equal(eng(S).monthProfit('2026-12').investorTotal, 420);
  assert.throws(() => A.setShare(S, { who: person.id, key: '2026-12', fixed: 1000 }), /note/);
  // weeks of a month: 5, and together the whole month
  A.setInvestorTerms(S, { id: person.id, from: '2026-12', method: 'items', pct: 14, every: 'week' }, 'Hawas');
  const keys = eng(S).shareKeys(person.id, '2026-12');
  assert.deepEqual([keys.length, keys[0].from, keys[0].to, keys[4].to], [5, '2026-12-06', '2026-12-12', '2027-01-05']);
  const wk = keys.find((k) => sale.date >= k.from && sale.date <= k.to);
  const live = eng(S).shareOf(person.id, wk.key);
  assert.ok(live.items.length === 1);
  const before = createEngine(S).totalProfit().profit;
  A.setShare(S, { who: person.id, key: wk.key, expenses: 100 });
  A.closeShare(S, { who: person.id, key: wk.key }, 'Hawas');
  const rec = S.shares.find((r) => r.key === wk.key);
  assert.equal(rec.amount, Math.round((3400 * 14) / 100));
  assert.equal(createEngine(S).totalProfit().profit, before, 'writing a share to an account is no cost');
  assert.throws(() => A.setShare(S, { who: person.id, key: wk.key, expenses: 1 }), /closed already/);
  const id = A.payShare(S, { id: rec.id, mode: 'Cash' });
  assert.equal(createEngine(S).shareOf(person.id, wk.key).toPay, 0);
  assert.equal(createEngine(S).totalProfit().profit, before);
  assert.throws(() => A.reopenShare(S, { id: rec.id, reason: 'Wrong number' }), /paid already/);
  A.voidCapital(S, { id, reason: 'Not paid yet' });
  assert.equal(createEngine(S).shareOf(person.id, wk.key).toPay, rec.amount);
  A.reopenShare(S, { id: rec.id, reason: 'Wrong number' });
  assert.equal(createEngine(S).shareOf(person.id, wk.key).closed, false);
  assert.equal(createEngine(S).totalProfit().difference, 0);
});

// ---- who owes what --------------------------------------------------------------------------------------------------
test('old balance item by item, and a receipt set against the chosen line', () => {
  const { S, alpha } = decemberBook(PLAN);
  assert.throws(() => A.setOpeningLines(S, { contact: alpha.id, lines: [{ what: 'TV', amount: 130000 }] }), /old balance is/);
  A.setOpeningLines(S, { contact: alpha.id, lines: [{ what: 'Bravia S25', bill: 'mrc-1', date: '2026-11-22', amount: 30000 }, { what: 'Fridge', amount: 15000 }] });
  const lines = eng(S).dealerLines(alpha.id);
  const old = lines.filter((l) => l.kind === 'old');
  assert.equal(lines.reduce((a, l) => a + l.due, 0), 45000);
  assert.ok(old.length >= 1 && old.at(-1).what === 'Rest of the old balance', 'what is not split stays as one line');
  assert.equal(eng(S).dealersOwe().reduce((a, x) => a + x.due, 0), eng(S).balanceCheck().receivables);
  assert.equal(eng(S).weOwe().reduce((a, x) => a + x.due, 0), eng(S).balanceCheck().payables);
  const open = eng(S).openLinesOf(alpha.id).filter((l) => l.due > 0).at(-1);
  const id = A.recordDealerReceipt(S, { contact: alpha.id, amount: 10000, date: '2026-12-28', mode: 'Cash', alloc: 'manual', manual: { [open.key]: 10000 } });
  assert.equal(S.pay.find((p) => p.rcpt === id).line || '', open.line);
  assert.equal(eng(S).openLinesOf(alpha.id).find((l) => l.line === open.line).due, open.due - 10000);
  // corrected: the same money goes to another line of the dealer, also one that was open only because of this receipt
  const all = eng(S).dealerLines(alpha.id, { all: true });
  assert.ok(all.length > eng(S).dealerLines(alpha.id).length);
});

// ---- bill numbers -----------------------------------------------------------------------------------------------------
test('MRC numbers go on after the sheet’s last one, one series for all bills, never twice', () => {
  const { S, alpha, staffIds } = decemberBook(PLAN);
  S.sales[0].remark = 'Sheet: mrc-386';
  S.sales[1].notes = 'Sheet: MRC 390';
  S.purchases.at(-1).remark = 'sheet mrc-401 bought'; // not sold yet: its number is taken too
  assert.equal(billName(S.sales[0]), 'MRC-386');
  assert.equal(startSaleSeries(S), 'MRC-402');
  assert.equal(startSaleSeries(S), '', 'only once');
  assert.equal(nextSaleName(S), 'MRC-402');
  const unit = S.units.find((u) => u.status === 'in_stock');
  const sell = (tax) => A.createSale(S, { date: '2026-12-28', tax, byAdmin: true, floorReason: 'Test price', staff: staffIds[1], buyer: { use: alpha.id, type: 'dealer' }, lines: [{ unit: unit.id, price: 90000 }] }, 'Hawas');
  const a = sell('bos');
  assert.equal(a, 'MRC-402');
  A.cancelSale(S, a, 'Wrong buyer');
  assert.equal(sell('bos'), 'MRC-403', 'a cancelled number is not used again');
  assert.equal(S.sales.find((s) => s.id === a).status, 'cancelled');
  assert.throws(() => setSaleSeries(S, { prefix: 'MRC', next: 403 }), /used already/);
  assert.throws(() => setSaleSeries(S, { prefix: 'PB', next: 1000 }), /another kind/);
  setSaleSeries(S, { prefix: 'MRC', next: 450 });
  assert.equal(nextSaleName(S), 'MRC-450');
  // two people at the same moment
  const sh = shiftsFor({ MRC: 403 }, { MRC: 404 }, { MRC: 405 });
  assert.equal(renameText('Refund for MRC-404 (was MRC-386, PB/26-27/0404)', sh), 'Refund for MRC-406 (was MRC-386, PB/26-27/0404)');
});

// ---- Live ---------------------------------------------------------------------------------------------------------------
test('Live: today only, and a saved entry is not changed without approval', () => {
  const live = { live: { on: true } };
  const old = { id: 'E1', date: '2026-12-10' };
  assert.equal(dateProblem({}, OWNER, 'expenses', old, { today: '2026-12-29' }), '');
  assert.match(dateProblem(live, OWNER, 'expenses', old, { today: '2026-12-29' }), /always dated today/);
  assert.equal(dateProblem({ ...live, importUntil: '2999-01-01' }, OWNER, 'expenses', old, { today: '2026-12-29' }), '');
  assert.ok(dateProblem({ ...live, importUntil: '2999-01-01' }, { role: 'admin' }, 'expenses', old, { today: '2026-12-29' }));
  assert.equal(dateProblem(live, OWNER, 'capital', { id: 'C', date: '2026-12-10', kind: 'profit_credit', closing: '2026-12' }, { today: '2026-12-29' }), '');
  assert.ok(dateProblem(live, OWNER, 'capital', { id: 'C', date: '2026-12-10', kind: 'profit_paid', share: 'S' }, { today: '2026-12-29' }));
  assert.equal(dateProblem(live, OWNER, 'pay', { date: '2026-12-28' }, { today: '2026-12-29', hour: 0 }), '', 'just after midnight');
  const x = { id: 'E1', amount: 100, date: '2026-12-10', cat: 'Rent' };
  assert.ok(needsApproval('expenses', x, { ...x, amount: 200 }));
  assert.equal(needsApproval('expenses', x, { ...x, remarks: 'typed later' }), '');
  const s = { id: 'MRC-1', status: 'confirmed', lines: [{ unit: 'U', price: 5 }] };
  assert.equal(needsApproval('sales', s, { ...s, status: 'delivered', deliveredOn: '2026-12-29' }), '');
  assert.ok(needsApproval('sales', s, { ...s, lines: [{ unit: 'U', price: 6 }] }));
  const p = { id: 'PR1', kind: 'in', doc: '', amount: 500, date: '2026-12-10' };
  assert.equal(needsApproval('pay', p, { ...p, doc: 'MRC-1' }), '', 'an advance used on a bill');
  assert.ok(needsApproval('pay', p, { ...p, amount: 900 }));
  const c = { id: 'CR1', amount: 10, to: 'A', returns: [{ date: 'd', amount: 1 }] };
  assert.equal(needsApproval('credits', c, { ...c, returns: [...c.returns, { date: 'e', amount: 2 }] }), '');
  assert.ok(needsApproval('credits', c, { ...c, returns: [] }));
});

test('the opening position is locked when it is final', () => {
  const { S } = decemberBook(PLAN);
  const rows = openingRows(S);
  S.settings.openingFinal = { at: 'now', by: 'Hawas' };
  assert.throws(() => applyOpening(S, { date: '2026-12-06', rows }, OWNER), /is final/);
  assert.throws(() => A.voidCapital(S, { id: S.capital.find((x) => x.opening).id, reason: 'Try it' }), /is final/);
  assert.throws(() => removeMany(S, { items: [{ collection: 'credits', id: S.credits.find((x) => x.opening).id }], reason: 'Try it' }, OWNER), /is final/);
  applyOpening(S, { date: '2026-12-06', rows, approved: true }, OWNER);
  assert.equal(eng(S).totalProfit().opening, 30000);
});

// ---- attendance, leave, payroll --------------------------------------------------------------------------------------
const at = (time) => new Date(`${TODAY}T${time}:00+05:30`);
test('attendance: present, half day after 11, checked out at 6 by the system, corrected by the owner', () => {
  const { S, staffIds } = decemberBook(PLAN);
  const [, asha, binu, cyril] = staffIds;
  S.settings.weeklyOff = 'none';
  markAttendance(S, { staff: asha, action: 'in' }, at('10:20'));
  assert.throws(() => markAttendance(S, { staff: asha, action: 'in' }, at('10:25')), /already/);
  markAttendance(S, { staff: asha, action: 'out' }, at('17:40'));
  markAttendance(S, { staff: binu, action: 'in' }, at('11:05'));
  assert.throws(() => markAttendance(S, { staff: cyril, action: 'out' }, at('17:00')), /Check in first/);
  assert.throws(() => markAttendance(S, { staff: cyril, action: 'in' }, at('18:30')), /office closed/);
  const st = (id) => S.staff.find((x) => x.id === id);
  assert.deepEqual([dayOf(S, st(asha), TODAY, at('19:00')).mark, dayOf(S, st(asha), TODAY, at('19:00')).out], ['present', '17:40']);
  const b = dayOf(S, st(binu), TODAY, at('19:00'));
  assert.deepEqual([b.mark, b.out, b.auto, b.cut], ['half', '18:00', true, 0.5]);
  assert.equal(dayOf(S, st(cyril), TODAY, at('12:00')).mark, 'open');
  assert.equal(dayOf(S, st(cyril), TODAY, at('19:00')).mark, 'none', 'nothing is cut before the owner switches it on');
  S.settings.attendance = { countFrom: TODAY };
  assert.equal(dayOf(S, st(cyril), TODAY, at('19:00')).mark, 'absent');
  S.attendance.push({ id: 'X', staff: cyril, date: addDays(TODAY, -1), in: '10:00' });
  assert.equal(closeAttendance(S), 1);
  assert.equal(S.attendance.at(-1).out, '18:00');
  correctAttendance(S, { staff: binu, date: TODAY, in: '10:00', out: '18:00', mark: 'present', reason: 'Was at the bank' }, OWNER);
  assert.equal(dayOf(S, st(binu), TODAY, at('19:00')).cut, 0);
  assert.equal(S.attendance.find((x) => x.staff === binu).history.length, 1);
});

test('holidays and leave: Sundays and holidays are not counted, a request waits, paid and unpaid leave', () => {
  const { S, staffIds } = decemberBook(PLAN);
  const asha = S.staff.find((x) => x.id === staffIds[1]);
  assert.equal(loadHolidays(S, 2027), 28);
  assert.throws(() => loadHolidays(S, 2027), /already/);
  assert.deepEqual(workDays(S.settings, '2027-01-24', '2027-01-27'), ['2027-01-25', '2027-01-27'], 'without Sunday and Republic Day');
  A.saveStaff(S, { ...asha, basic: 15000, effectiveFrom: '2027-01' });
  S.settings.leaveTypes = [{ id: 'Casual', name: 'Casual leave', paid: true, days: 2 }, { id: 'Unpaid', name: 'Unpaid leave', paid: false, days: '' }];
  const g = askLeave(S, { staff: asha.id, from: '2027-01-11', to: '2027-01-13', type: 'Casual' });
  assert.throws(() => askLeave(S, { staff: asha.id, from: '2027-01-13', type: 'Casual' }), /already/);
  const line = () => createEngine({ ...S, asOf: '2027-02-05' }).payrollLine(asha, '2027-01');
  assert.equal(line().leaveDed, 0, 'a request that waits takes nothing off');
  decideLeave(S, { group: g, approve: true }, OWNER);
  assert.deepEqual([line().leaveDays, line().unpaidLeave, line().leaveDed], [3, 1, 500], 'two days a year are paid, the third is not');
  const h = askLeave(S, { staff: asha.id, from: '2027-01-20', half: true, type: 'Unpaid' });
  decideLeave(S, { group: h, approve: true }, OWNER);
  assert.equal(line().leaveDed, 750);
  // over the end of the salary month: one entry for each month
  askLeave(S, { staff: asha.id, from: '2027-02-04', to: '2027-02-09', type: 'Casual' });
  assert.deepEqual(S.leaves.filter((l) => l.status === 'asked').map((l) => [l.date, l.days]), [['2027-02-04', 2], ['2027-02-06', 3]]);
  assert.equal(attendanceOf(S, asha, '2027-01').holidays, 1);
});

test('more advance than salary: nothing to pay, the rest is owed next month (12,000 and 12,500)', () => {
  const { S, staffIds } = decemberBook(PLAN);
  const b = S.staff.find((x) => x.id === staffIds[2]);
  A.saveStaff(S, { ...b, basic: 12000, effectiveFrom: '2026-12' });
  S.settings.payrollFrom = '2026-12';
  A.addAdvance(S, { staff: b.id, amount: 12500, date: '2026-12-20', mode: 'Cash' });
  const on = (d) => createEngine({ ...S, asOf: d });
  const dec = on('2027-01-05').payrollLine(b, '2026-12');
  assert.deepEqual([dec.net, dec.owes], [0, 500]);
  const jan = on('2027-01-20').payrollLine(b, '2027-01');
  assert.deepEqual([jan.carryIn, jan.net], [500, 11500]);
  assert.equal(on('2027-01-05').totalProfit().difference, 0);
  assert.equal(on('2027-01-05').monthPL('2026-12').sal, 12500, 'a cost on the day it is paid, not day by day');
  assert.equal(on('2026-12-19').monthPL('2026-12').sal, 12500);
});

test('one time: salary advances under Expenses move into Payroll; “Salary paid” closes the month', () => {
  const { S, staffIds } = decemberBook(PLAN);
  const a = S.staff.find((x) => x.id === staffIds[1]);
  A.saveStaff(S, { ...a, basic: 10000, effectiveFrom: '2026-12' });
  const x = A.addExpense(S, { date: '2026-12-18', cat: 'Other', desc: 'Asha advance', amount: 3000, byAdmin: true, mode: 'Cash' });
  A.addExpense(S, { date: '2026-12-18', cat: 'Tea/Food', desc: 'Tea', amount: 100, byAdmin: true, mode: 'Cash' });
  const was = eng(S).totalProfit();
  const list = advanceCandidates(S);
  assert.deepEqual(list.map((r) => [r.x.id, r.staff]), [[x, a.id]]);
  moveAdvances(S, { items: list.map((r) => ({ expense: r.x.id, staff: r.staff })), reason: 'From the owner' }, OWNER);
  const now = eng(S).totalProfit();
  assert.equal(now.has[0].amount, was.has[0].amount, 'the cash is the same');
  assert.equal(now.difference, 0);
  assert.equal(S.advances.length, 1);
  assert.equal(eng(S, END).payrollLine(a, '2026-12').adv, 3000);
  const full = createEngine({ ...S, asOf: '2027-01-05' });
  assert.equal(full.payrollLine(a, '2026-12').net, 7000);
  const out = salaryPaid(S, { staff: a.id, period: '2026-12', date: '2026-12-28', mode: 'Cash' }, OWNER);
  assert.deepEqual([out.paid, out.owes], [7000, 0]);
  assert.equal(S.salarySheets[0].status, 'approved');
  assert.equal(createEngine(S).payrollLine(a, '2026-12').status, 'Paid');
  assert.equal(eng(S).monthPL('2026-12').sal, 10000);
  assert.equal(eng(S).totalProfit().difference, 0);
});

// ---- reports ------------------------------------------------------------------------------------------------------------
test('month report: every report, the totals agree with the engine, days can be chosen, two months side by side', () => {
  const { S } = decemberBook(PLAN);
  const list = buildReports(S, '2026-12');
  assert.deepEqual(list.map((r) => r.id), Object.keys(REPORTS));
  const get = (id) => list.find((r) => r.id === id);
  const c = createEngine(S);
  assert.equal(get('items').foot[7], 37000);
  assert.equal(get('staff').foot[7], 37000);
  assert.equal(get('dealers').foot[5], 45000);
  assert.equal(get('sellers').foot[5], 38000);
  assert.equal(get('stock').foot[7], 180000);
  assert.equal(get('cash').foot[6], Math.round(c.closing()));
  assert.equal(get('total').rows.find((r) => /^Difference/.test(r[0]))[1], 0);
  assert.equal(get('expenses').foot[5], 52000);
  for (const r of list) for (const row of r.rows) assert.equal(row.length, r.head.length, r.id);
  const some = buildReports(S, { from: '2026-12-06', to: '2026-12-10' }, ['sales', 'cash']);
  assert.equal(some.length, 2);
  assert.equal(some[1].foot[6], Math.round(eng(S, '2026-12-10').closing()));
  const cmp = compareMonths(S, '2026-12', '2026-12');
  assert.ok(cmp.every((r) => r.diff === 0));
});

test('all transactions: the money of a day is the money of the accounts, bills move none', () => {
  const { S } = decemberBook(PLAN);
  const c = createEngine(S);
  const m = c.moves();
  const money = m.reduce((a, r) => a + r.inn - r.out, 0);
  assert.equal(Math.round(money), Math.round(c.closing()));
  assert.ok(m.filter((r) => ['sale', 'purchase'].includes(r.type)).every((r) => !r.inn && !r.out && r.bill > 0));
  assert.equal(c.moves({ from: '2026-12-28', to: '2026-12-28' }).filter((r) => r.type === 'creditBack').length, 1);
});

// ---- the same through the server ----------------------------------------------------------------------------------------
const PW = 'Strong#Pass1';
let drive;
let api;
const tok = {};
const data = async (t = tok.hawas) => (await api.call('GET', '/data', undefined, t)).body.state;
const send = async (t, base, change) => {
  const next = structuredClone(base);
  change(next);
  const { ops, meta } = diffState(base, next);
  return api.call('POST', '/sync', { v: DATA_VERSION, ops, meta, batch: Math.random().toString(36) }, t);
};
const save = async (t, change) => {
  const res = await send(t, await data(t), change);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return data(t);
};
const code = () => drive.mails.filter((m) => m.code).at(-1).code;
const waitFor = async (fn) => {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return fn();
};
const body = (m) => Buffer.from(m.text).toString('utf8');
const decideLink = (m, a) => body(m).match(new RegExp(`/api(/decide/[^?\\s]+)\\?a=${a}`))[1];
const post = async (path, form) => {
  const res = await fetch(`${api.base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form) });
  return { status: res.status, html: await res.text() };
};
before(async () => {
  drive = await startDriveMock();
  process.env.CRON_SECRET = 'cron-secret-for-tests';
  api = await startApi(drive.env);
  const s = await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED', gstin: '32ABCDE1234F1Z5' }, owner: { name: 'Hawas', username: 'hawas', email: 'hawas@example.com', password: PW } });
  tok.hawas = s.body.token;
  const { hashPassword } = await import('../server/auth.js');
  const { S } = decemberBook(PLAN);
  await save(tok.hawas, (x) => {
    for (const [k, v] of Object.entries(S)) if (Array.isArray(v) && !['users', 'audit'].includes(k)) x[k] = structuredClone(v);
    Object.assign(x.settings, { openingDate: '2026-12-06', minProfit: 0 });
    x.n = { ...S.n };
    x.sales[0].remark = 'Sheet: mrc-386';
    const asha = x.staff.find((p) => p.name === 'Asha');
    const person = x.investors.find((p) => p.name === 'Outside Person');
    const u = (id, role, more) => ({ id, name: id, username: id.toLowerCase(), role, active: true, email: '', phone: '', pass: hashPassword(PW), ...more });
    x.users.push(u('Rifan', 'admin', { email: 'rifan@example.com' }), u('Asha', 'staff', { staffId: asha.id, team: 'retail' }), u('Person', 'investor', { investorId: person.id }), u('Clerk', 'ops', { adds: ['sales'] }));
  });
  for (const n of ['rifan', 'asha', 'person', 'clerk']) tok[n] = (await api.call('POST', '/auth/login', { login: n, password: PW })).body.token || (await twoStep(n));
});
async function twoStep(login) {
  const r = await api.call('POST', '/auth/login', { login, password: PW });
  return (await api.call('POST', '/auth/verify', { challenge: r.body.challenge, code: code() })).body.token;
}
after(async () => {
  await api.close();
  await drive.close();
});

test('API: bill numbers go on from the sheet by themselves, once; every entry carries who and when', async () => {
  let s = await data();
  assert.deepEqual([s.settings.saleNo.prefix, s.n.MRC], ['MRC', 386]);
  assert.equal(s.audit.filter((a) => /^Bill numbers go on from the sheet/.test(a.action)).length, 1);
  assert.equal(s.audit.filter((a) => /^Purchase numbers go on/.test(a.action)).length, 1);
  s = await save(tok.hawas, (x) => A.addExpense(x, { date: TODAY, cat: 'Office', desc: 'Pens', amount: 50, byAdmin: true, mode: 'Cash' }));
  const e = s.expenses.at(-1);
  assert.equal(e.enteredBy, 'USR1');
  assert.ok(Math.abs(Date.parse(e.enteredAt) - Date.now()) < 60_000);
});

test('API: staff see their own work only; selling is ticked by the owner for one login', async () => {
  let s = await data(tok.asha);
  const me = s.users.find((u) => u.id === 'Asha').staffId;
  assert.deepEqual(s.users.map((u) => u.id), ['Asha']);
  assert.deepEqual(s.staff.map((x) => x.id), [me]);
  assert.equal(s.purchases.length, 4);
  assert.ok(s.purchases.every((p) => p.staff === me && p.total > 0), 'her own bills, with what she paid');
  assert.equal(s.units.filter((u) => u.status === 'sold').length, 3, 'sold, but not to whom or for how much');
  for (const c of ['sales', 'notes', 'investors', 'capital', 'credits', 'expenses', 'shares', 'mails', 'receipts', 'audit', 'closings', 'jobs']) assert.deepEqual(s[c] || [], [], c);
  assert.ok(s.contacts.every((k) => !('opening' in k) && !('openingLines' in k)));
  assert.ok(!('months' in s.mine), 'no report about profit');
  assert.ok(!JSON.stringify(s).includes('Outside Person'));
  // a sale: only when the owner has ticked it, and only in her own name
  const all = await data();
  const unit = all.units.find((u) => u.status === 'in_stock');
  const sale = (staff) => (x) => A.createSale(x, { date: TODAY, tax: 'bos', staff, buyer: { name: 'Walk in', phone: '9847055555', type: 'customer' }, lines: [{ unit: unit.id, price: 99000 }] }, 'Asha');
  const no = await api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'create', collection: 'sales', id: 'MRC-500', record: { id: 'MRC-500', date: TODAY, tax: 'bos', staff: me, contact: s.contacts[0].id, lines: [{ unit: unit.id, price: 99000 }], status: 'confirmed' } }] }, tok.asha);
  assert.equal(no.status, 403, JSON.stringify(no.body));
  await api.seedUsers([{ id: 'Asha', record: { adds: ['purchases', 'sales'] } }]);
  assert.equal((await send(tok.asha, await data(tok.asha), sale('S1'))).status, 403);
  s = await save(tok.asha, sale(me));
  assert.equal(s.sales.length, 1);
  assert.equal(s.sales[0].id, 'MRC-387');
  assert.deepEqual(s.contacts.filter((k) => k.phone === '9847055555').length, 1, 'her own customer');
  await api.seedUsers([{ id: 'Asha', record: { adds: ['purchases'] } }]);
  assert.equal((await data(tok.asha)).sales.length, 0);
});

test('API: “Bought by” is the signed-in person; a login without the permission cannot add', async () => {
  const st = await data(tok.asha);
  const buy = (staff) => (x) => A.createPurchase(x, { date: TODAY, staff, goods: 'received', byAdmin: true, seller: { name: 'Seller Z', phone: '9847066666' }, lines: [{ cat: 'TV', brand: 'LG', model: '32 inch Z', serial: `Z${Math.random()}`, cond: 'Used', price: 5000 }], payNow: 0 }, 'x');
  assert.equal((await send(tok.asha, st, buy('S1'))).status, 403);
  const clerk = await data(tok.clerk);
  const res = await send(tok.clerk, clerk, buy('S1'));
  assert.equal(res.status, 403);
  assert.match(res.body.error, /cannot add purchases/);
});

test('API: attendance uses the server’s clock; staff cannot write it themselves', async () => {
  const me = (await data(tok.asha)).users.find((u) => u.id === 'Asha').staffId;
  assert.equal((await api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'create', collection: 'attendance', id: 'A1', record: { id: 'A1', staff: me, date: TODAY, in: '09:00' } }] }, tok.asha)).status, 403);
  assert.equal((await api.call('POST', '/attendance', { action: 'in' }, tok.hawas)).status, 400, 'a login without a staff member');
  await save(tok.hawas, (x) => (x.settings.attendance = { start: '10:00', grace: '11:00', close: '23:59', countFrom: '' }));
  const r = await api.call('POST', '/attendance', { action: 'in' }, tok.asha);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.record.in, /^\d\d:\d\d$/);
  const s = await data(tok.asha);
  assert.equal(s.attendance.length, 1);
  // leave: only as a request in her own name
  assert.equal((await send(tok.asha, s, (x) => x.leaves.push({ id: 'L9', staff: me, date: TODAY, days: 1, type: 'Casual' }))).status, 403);
  await save(tok.asha, (x) => askLeave(x, { staff: me, from: '2027-01-11', type: 'Casual' }));
  const g = (await data()).leaves.find((l) => l.status === 'asked').group;
  await save(tok.hawas, (x) => decideLeave(x, { group: g, approve: true }, OWNER));
  assert.equal((await data(tok.asha)).leaves[0].status, 'ok');
});

test('API: proof by e-mail to the investor, with the entry number; his login shows only his account', async () => {
  const before = drive.mails.length;
  let s = await save(tok.hawas, (x) => (x.investors.find((p) => p.name === 'Outside Person').email = 'person@example.com'));
  const p = s.investors.find((q) => q.name === 'Outside Person');
  s = await save(tok.hawas, (x) => (A.setInvestorTerms(x, { id: p.id, from: '2026-12', method: 'items', pct: 16 }, 'Hawas'), A.addCapitalEntry(x, { who: p.id, kind: 'introduced', amount: 12345, date: TODAY, mode: 'Cash' })));
  const cap = s.capital.at(-1);
  const m = await waitFor(() => drive.mails.slice(before).find((x) => x.to === 'person@example.com'));
  assert.ok(m, 'a mail was sent');
  assert.match(body(m), new RegExp(cap.id));
  assert.match(body(m), /12,345/);
  assert.match(body(m), /4,32,345/, 'the new total');
  await waitFor(async () => (await data()).mails?.length);
  assert.equal((await data()).mails.find((x) => x.ref === cap.id).ok, true);
  const own = await data(tok.person);
  assert.deepEqual(own.investors.map((i) => i.id), [p.id]);
  assert.ok(own.capital.every((x) => x.who === p.id));
  assert.equal(own.mine.kind, 'investor');
  assert.equal(own.mine.putIn, 432345);
  for (const c of ['sales', 'purchases', 'expenses', 'contacts', 'units', 'pay', 'staff']) assert.deepEqual(own[c], [], c);
  assert.equal((await send(tok.person, own, (x) => (x.investors[0].name = 'Me'))).status, 403);
});

test('API: Live — backup first, today only, edits wait for “Approve” in the mail, opening final, no reset', async () => {
  assert.equal((await api.call('POST', '/live', { on: true }, tok.rifan)).status, 403);
  const asked = await api.call('POST', '/codes', { purpose: 'live' }, tok.hawas);
  assert.equal((await api.call('POST', '/live', { on: true, challenge: asked.body.challenge, code: '000000' }, tok.hawas)).status, 401, 'a wrong code');
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com', 'only to the company mailbox');
  const on = await api.call('POST', '/live', { on: true, challenge: asked.body.challenge, code: code() }, tok.hawas);
  assert.equal(on.status, 200, JSON.stringify(on.body));
  let s = await data();
  assert.ok(s.settings.live.on && s.settings.openingFinal);
  assert.match(s.settings.live.backup, /before Live/);
  // nobody switches it off through the settings
  assert.equal((await send(tok.hawas, s, (x) => (x.settings.live = { on: false }))).status, 403);
  assert.equal((await send(tok.hawas, s, (x) => A.addExpense(x, { date: '2026-12-10', cat: 'Office', desc: 'Old', amount: 5, byAdmin: true, mode: 'Cash' }))).status, 403);
  const rent = s.expenses.find((x) => x.desc === 'Office rent');
  assert.equal((await send(tok.hawas, s, (x) => (x.expenses.find((e) => e.id === rent.id).amount = 1))).status, 403, 'also not the owner');
  const was = createEngine(s).totalProfit();
  let mails = drive.mails.length;
  s = await save(tok.hawas, (x) => requestChange(x, { action: 'editExpense', args: { id: rent.id, amount: 25000, reason: 'Typed wrong' }, ref: 'Office rent' }, { id: 'USR1', name: 'Hawas' }));
  assert.equal(s.expenses.find((x) => x.id === rent.id).amount, 26000, 'the old value stays');
  const m = await waitFor(() => drive.mails.slice(mails).find((x) => /decide/.test(x.text)));
  assert.match(body(m), /26,000 (→|=E2=86=92) ₹?25,000|26,000 → ₹25,000/);
  // not in the app by the same person
  const own = await api.call('POST', '/changes/decide', { ids: [s.changes[0].id], approve: true }, tok.hawas);
  assert.match(own.body.results[0].error, /approved in the e-mail/);
  const link = decideLink(m, 'approve');
  const page = await fetch(`${api.base}${link}?a=approve`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Nothing has changed yet/);
  assert.equal((await data()).expenses.find((x) => x.id === rent.id).amount, 26000, 'opening the link changes nothing');
  assert.equal((await post(link, { a: 'reject', comment: '' })).status, 400);
  const done = await post(link, { a: 'approve' });
  assert.equal(done.status, 200, done.html);
  s = await data();
  assert.equal(s.expenses.find((x) => x.id === rent.id).amount, 25000);
  assert.equal(s.changes[0].decidedBy, 'E-mail approval');
  assert.ok(s.audit.some((a) => /Approved · Edit expense/.test(a.action) && /₹26,000 → ₹25,000/.test(a.detail)), 'old → new in the audit log');
  assert.equal((await post(link, { a: 'approve' })).status, 409, 'a link works once');
  assert.equal((await post('/decide/abc.def', { a: 'approve' })).status, 410);
  assert.equal(createEngine(s).totalProfit().profit, was.profit + 1000);
  // rejected: nothing changes
  mails = drive.mails.length;
  await save(tok.hawas, (x) => requestChange(x, { action: 'editExpense', args: { id: rent.id, amount: 1, reason: 'Try again' }, ref: 'Office rent' }, { id: 'USR1', name: 'Hawas' }));
  const m2 = await waitFor(() => drive.mails.slice(mails).find((x) => /decide/.test(x.text)));
  assert.equal((await post(decideLink(m2, 'reject'), { a: 'reject', comment: 'No' })).status, 200);
  assert.equal((await data()).expenses.find((x) => x.id === rent.id).amount, 25000);
  // delete still asks for the e-mailed code; the book cannot be reset
  const c = await api.call('POST', '/codes', { purpose: 'remove' }, tok.hawas);
  const del = await api.call('POST', '/remove', { items: [{ collection: 'expenses', id: s.expenses.at(-1).id }], reason: 'Test entry', challenge: c.body.challenge, code: code() }, tok.hawas);
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal((await api.call('POST', '/reset', { confirm: 'RESET' }, tok.hawas)).status, 409);
  // the opening position: owner with a code, logged
  const rows = openingRows(s).map((r) => (r.type === 'money' ? { ...r, amount: 211000 } : r));
  assert.equal((await api.call('POST', '/opening', { date: '2026-12-06', rows, reason: 'Counted again' }, tok.hawas)).status, 400, 'no code');
  const oc = await api.call('POST', '/codes', { purpose: 'opening' }, tok.hawas);
  const op = await api.call('POST', '/opening', { date: '2026-12-06', rows, reason: 'Counted again', challenge: oc.body.challenge, code: code() }, tok.hawas);
  assert.deepEqual([op.body.before, op.body.after], [30000, 31000], JSON.stringify(op.body));
  assert.ok((await data()).audit.some((a) => /final opening position/.test(a.action) && /30,000 → ₹31,000/.test(a.detail)));
  // off again only with a code
  assert.equal((await api.call('POST', '/live', { on: false }, tok.hawas)).status, 400);
  const lc = await api.call('POST', '/codes', { purpose: 'live' }, tok.hawas);
  assert.equal((await api.call('POST', '/live', { on: false, challenge: lc.body.challenge, code: code() }, tok.hawas)).status, 200);
});

test('API: month report as PDF and Excel, saved to Drive with a backup and a mail; the list of saved reports', async () => {
  const get = async (kind, t = tok.hawas) => {
    const res = await fetch(`${api.base}/reports/file`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify({ period: '2026-12', kind }) });
    return { status: res.status, buf: Buffer.from(await res.arrayBuffer()), name: res.headers.get('content-disposition') };
  };
  const pdf = await get('pdf');
  assert.equal(pdf.buf.subarray(0, 4).toString(), '%PDF');
  assert.match(pdf.name, /December 2026 report\.pdf/);
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await get('xlsx')).buf);
  assert.equal(wb.worksheets.length, Object.keys(REPORTS).length);
  assert.equal((await get('pdf', tok.asha)).status, 403);
  const mails = drive.mails.length;
  const r = await api.call('POST', '/reports', { period: '2026-12' }, tok.hawas);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.entry.files.map((f) => f.name), ['MARCX 2026-12 December report.pdf', 'MARCX 2026-12 December report.xlsx', 'MARCX 2026-12 December full backup.json.zip']);
  assert.ok(drive.mails.slice(mails).some((m) => /December 2026 report saved to Drive/.test(m.subject)));
  assert.equal((await api.call('GET', '/reports', undefined, tok.hawas)).body.reports.length, 1);
  assert.ok((await api.call('GET', '/system', undefined, tok.hawas)).body.alerts.some((a) => /December 2026 report saved/.test(a.t)));
});

test('the month report is due on the day after the 5th, once', async () => {
  const { dueReport } = await import('../server/reports.js');
  const state = { settings: { openingDate: '2026-12-06' } };
  assert.equal(dueReport(state, {}, '2027-01-05'), '');
  assert.equal(dueReport(state, {}, '2027-01-06'), '2026-12');
  assert.equal(dueReport(state, { reports: [{ period: '2026-12', ok: true }] }, '2027-01-06'), '');
  assert.equal(dueReport(state, { reports: [{ period: '2026-12', ok: false }] }, '2027-01-09'), '2026-12', 'tried again after a failure');
  const saved = (at) => ({ reports: [{ period: '2026-12', ok: true, at }] });
  assert.equal(dueReport(state, saved('2026-12-29T09:00:00Z'), '2027-01-06'), '2026-12', 'saved by hand in the middle of the month: the whole month is still due');
  assert.equal(dueReport(state, saved('2027-01-05T10:00:00Z'), '2027-01-06'), '2026-12');
  assert.equal(dueReport(state, saved('2027-01-05T20:31:00Z'), '2027-01-06'), '', 'made in the night after the 5th');
  assert.equal(dueReport({ settings: { ...state.settings, reports: { after: 2 } } }, {}, '2027-01-07'), '');
  assert.equal(periodRange('2026-12').end, '2027-01-05');
  assert.equal(inr(-5), '-₹5');
});
