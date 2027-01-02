// The reports of one month (6th → 5th) or of any days: the same lists on the screen, in the Excel file and in the PDF.
import { discountsGiven } from './actions.js';
import { attendanceOf } from './attendance.js';
import { CAPITAL_KINDS } from './capital.js';
import { stateOn } from './asof.js';
import { createEngine } from './engine.js';
import { TODAY, fmtDate } from './format.js';
import { MOVE_TYPES } from './moves.js';
import { shownIn } from './names.js';
import { periodName, periodRange } from './periods.js';

const r2 = (n) => Math.round((+n || 0) * 100) / 100;
const byDate = (a, b) => a.date.localeCompare(b.date);
const sum = (list, f) => list.reduce((a, x) => a + (+f(x) || 0), 0);

/** Every report the owner can switch on or off for the monthly file. */
export const REPORTS = {
  profit: 'Monthly profit',
  total: 'Total profit till that day',
  sales: 'Sales, bill by bill',
  items: 'Sold items with profit',
  purchases: 'Purchases',
  stock: 'Stock at the end',
  expenses: 'Expenses by category',
  payroll: 'Payroll',
  receipts: 'Money from dealers',
  dealers: 'Dealers owe us',
  discounts: 'Discounts given',
  payments: 'Money paid to sellers',
  sellers: 'We owe sellers',
  credit: 'Credit given and returned',
  capital: 'Investments, withdrawals, drawings',
  cash: 'Cash and bank book',
  gst: 'GST summary',
  staff: 'Staff profit report',
  attendance: 'Attendance',
};
/** Reports of a chosen month in Settings; everything when nothing is chosen. */
export const chosenReports = (settings) => (settings?.reports?.list?.length ? settings.reports.list.filter((id) => REPORTS[id]) : Object.keys(REPORTS));

/** The days of a month, or the chosen days. → { from, to, name, period } */
export function reportRange(S, when) {
  if (typeof when !== 'string') return { ...when, period: '', name: `${fmtDate(when.from)} to ${fmtDate(when.to)}` };
  const { start, end } = periodRange(when, S.settings.periodRules);
  return { from: start, to: end, period: when, name: periodName(when) };
}

/**
 * @param S the whole book, `when` '2026-12' or { from, to }
 * @returns [{ id, title, sub, head, rows, foot, right }]  right: numbers of the money columns
 */
export function buildReports(S, when, only = Object.keys(REPORTS)) {
  const { from, to, period, name } = reportRange(S, when);
  const c = createEngine(stateOn(S, to));
  const key = period || { from, to };
  const inR = (x) => (period ? c.pOf(x) === period : x.date >= from && x.date <= to);
  const live = (x) => x.status !== 'cancelled';
  const upto = to < TODAY ? to : TODAY;
  const make = {
    profit() {
      const pl = period ? c.monthPL(period) : c.rangePL(from, to);
      const m = period ? c.monthProfit(period) : null;
      const cats = {};
      S.expenses.filter((x) => (!x.status || x.status === 'ok') && !x.exclude && inR(x)).forEach((x) => (cats[x.cat] = (cats[x.cat] || 0) + x.amount - (+x.gstPart || 0)));
      const rows = [
        ['Sales, after returns and reductions', r2(pl.turnover)],
        ['Cost of the items sold', r2(-pl.costs)],
        ['Profit from sales', r2(pl.gross)],
        ...(pl.discounts ? [['Discounts given (already taken off above)', r2(pl.discounts)]] : []),
        ['Delivery and commission written on the bills', r2(-pl.sexp)],
        ...Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => [`Expense: ${k}`, r2(-v)]),
        ['Salaries and advances paid', r2(-pl.sal)],
        ...(pl.oinc ? [['Other income (bank interest …)', r2(pl.oinc)]] : []),
        ['Profit after expenses', r2(pl.final)],
        ...(m ? [...m.investors.filter((r) => r.share).map((r) => [`Share of ${r.p.name} (outside investor)`, r2(-r.share)]), ['Profit for partners', r2(m.partnersProfit)], ...m.partners.map((r) => [`${r.p.name} ${r.pct}%`, r2(r.share)])] : []),
        ['GST on the margin of these sales, still inside the profit', r2(pl.marginGst)],
      ];
      return { head: ['Line', 'Amount'], rows, right: [1], strong: ['Profit from sales', 'Profit after expenses', 'Profit for partners'] };
    },
    total() {
      const t = c.totalProfit();
      const rows = [
        ...t.groups.list.filter((g) => g.rows.length).map((g) => [`Money put in: ${g.label}`, r2(g.putIn)]),
        ...(Math.abs(t.groups.noName) > 0.5 ? [['Money put in: without a name', r2(t.groups.noName)]] : []),
        ['A · Money put in now', r2(t.A)],
        ...[...t.has, ...t.more].map((x) => [x.label, r2(x.amount)]),
        ['B · What the company has now', r2(t.B)],
        ['Total profit (B − A)', r2(t.profit)],
        ['Profit till the books began (opening)', r2(t.opening)],
        ...t.months.map((x) => [`Profit of ${periodName(x.m)}`, r2(x.final)]),
        ['Opening + every month', r2(t.byMonths)],
        ['Difference between the two ways (must be 0)', t.difference],
        ['GST on margin still to pay', r2(-t.gstDue)],
        ['Total profit after GST', r2(t.afterGst)],
        ['For information: partner drawings', r2(t.drawings)],
        ['For information: profit paid out', r2(t.profitPaid)],
      ];
      return { sub: `As on ${fmtDate(t.date)}`, head: ['Line', 'Amount'], rows, right: [1], strong: ['A · Money put in now', 'B · What the company has now', 'Total profit (B − A)', 'Opening + every month', 'Total profit after GST'] };
    },
    sales() {
      const list = c.sales().filter(inR).sort(byDate);
      const rows = list.map((s) => [c.billNo(s.id), s.date, c.C(s.contact).name, s.lines.map((l) => c.uname(c.U(l.unit))).join(' | '), r2(c.saleNet(s)), r2(c.docPaid(s.id)), r2(c.saleDue(s)), s.staff ? c.staffName(s.staff) : c.enteredBy(s)]);
      return { head: ['Bill', 'Date', 'Dealer / buyer', 'Items', 'Amount', 'Received', 'Still due', 'Sold by'], rows, right: [4, 5, 6], foot: [`${rows.length} bills`, '', '', '', r2(sum(rows, (r) => r[4])), r2(sum(rows, (r) => r[5])), r2(sum(rows, (r) => r[6])), ''] };
    },
    items() {
      const rows = c.profitRows(key).map((r) => [r.date, c.billNo(r.sale.id), c.uname(r.u), c.tag(r.u), r.pb ? c.staffName(r.pb.staff) : '', r2(r.cost), r2(r.price), r2(r.profit), r.type === 'return' ? 'Came back' : r.type === 'note' ? 'Price changed' : '']);
      return { head: ['Date', 'Bill', 'Item', 'Serial', 'Bought by', 'Bought for', 'Sold for', 'Profit', 'Note'], rows, right: [5, 6, 7], foot: ['Total', '', '', '', '', r2(sum(rows, (r) => r[5])), r2(sum(rows, (r) => r[6])), r2(sum(rows, (r) => r[7])), ''] };
    },
    purchases() {
      const rows = c.purchases().filter(inR).sort(byDate).map((p) => [c.billNo(p.id), p.date, c.C(p.contact).name, p.lines.map((u) => c.uname(c.U(u))).join(' | '), c.staffName(p.staff), r2(c.pbNet(p)), r2(c.pbPaid(p)), r2(c.pbDue(p))]);
      return { head: ['Bill', 'Date', 'Seller', 'Items', 'Bought by', 'Amount', 'Paid', 'Still to pay'], rows, right: [5, 6, 7], foot: [`${rows.length} bills`, '', '', '', '', r2(sum(rows, (r) => r[5])), r2(sum(rows, (r) => r[6])), r2(sum(rows, (r) => r[7]))] };
    },
    discounts() {
      const rows = discountsGiven(S).filter(inR).sort(byDate).map((n) => [n.date, c.C(c.SL(n.invoice)?.contact).name, c.billNo(n.invoice), r2(n.amount), n.reason, n.by || c.enteredBy(n), n.id]);
      return { head: ['Date', 'Dealer', 'Bill', 'Amount', 'Reason', 'Approved by', 'Number'], rows, right: [3], foot: ['Total', '', '', r2(sum(rows, (r) => r[3])), '', '', ''] };
    },
    stock() {
      const where = { in_stock: 'In stock', at_dealer: 'At dealer', damaged: 'Damaged' };
      const rows = c.billNo && stateOn(S, to).units.filter((u) => where[u.status]).map((u) => [c.uname(u), c.tag(u), u.cat, where[u.status], c.P(u.pb)?.date || '', c.P(u.pb) ? c.unitAge(u) : '', c.P(u.pb) ? c.staffName(c.P(u.pb).staff) : '', r2(c.unitCost(u))]);
      return { sub: `As on ${fmtDate(upto)}`, head: ['Item', 'Serial', 'Kind', 'Where', 'Bought on', 'Days', 'Bought by', 'Purchase price'], rows, right: [5, 7], foot: [`${rows.length} items`, '', '', '', '', '', '', r2(sum(rows, (r) => r[7]))] };
    },
    expenses() {
      const list = S.expenses.filter((x) => (!x.status || x.status === 'ok') && inR(x));
      const pl = period ? c.monthPL(period) : c.rangePL(from, to);
      const cats = [...new Set(list.map((x) => x.cat))].sort();
      const rows = cats.flatMap((cat) => {
        const mine = list.filter((x) => x.cat === cat).sort((a, b) => a.date.localeCompare(b.date));
        return [...mine.map((x) => [cat, x.date, x.desc, c.acctOf(x), x.spentBy ? c.staffName(x.spentBy) : '', r2(x.amount), x.exclude ? 'not in the profit' : '']), [`Total ${cat}`, '', '', '', '', r2(sum(mine, (x) => x.amount)), '']];
      });
      if (pl.sexp) rows.push(['Delivery and commission written on the sale bills', '', '', '', '', r2(pl.sexp), 'from the sale bills']);
      if (pl.sal) rows.push(['Salaries', '', '', '', '', r2(pl.sal), 'salary and advances paid']);
      return { head: ['Category', 'Date', 'For', 'Paid from', 'Spent by', 'Amount', 'Note'], rows, right: [5], strong: [...cats.map((x) => `Total ${x}`), 'Salaries'], foot: ['All expenses of the profit', '', '', '', '', r2(pl.opex + pl.sexp + pl.sal), ''] };
    },
    payroll() {
      const periods = period ? [period] : c.months().filter((m) => c.pRange(m).end >= from && c.pRange(m).start <= to);
      const rows = periods.flatMap((m) => c.activeStaff().map((st) => [st, c.payrollLine(st, m)]).filter(([, l]) => !l.inactive || l.carryOut > 0.5).map(([st, l]) => (l.inactive ? [periodName(m), st.name, '', '', '', r2(l.carryOut), '', '', '', r2(l.carryOut)] : [periodName(m), st.name, r2(l.sal.basic + l.sal.allow + (l.sal.other || 0)), r2(l.inc + l.plus), r2(l.leaveDed + l.minus), r2(l.adv), r2(l.carryIn), r2(l.paid), r2(l.balance), r2(l.carryOut)])));
      return { head: ['Month', 'Staff', 'Monthly salary', 'Incentive / added', 'Leave / deducted', 'Advances given', 'Brought from last month', 'Salary paid', 'Still to pay', 'Owes us'], rows, right: [2, 3, 4, 5, 6, 7, 8, 9], foot: ['Total', '', ...[2, 3, 4, 5, 6, 7, 8, 9].map((i) => r2(sum(rows, (r) => r[i])))] };
    },
    receipts() {
      const rows = (S.receipts || []).filter((x) => live(x) && inR(x)).sort(byDate).map((x) => [x.id, x.date, c.C(x.contact).name, S.pay.filter((p) => p.rcpt === x.id && live(p)).map((p) => (p.doc ? (String(p.doc).startsWith('OPEN:') ? 'Old balance' : c.billNo(p.doc)) : 'Advance')).join(', '), c.acctOf(x), x.utr || '', r2(x.amount)]);
      return { head: ['Receipt', 'Date', 'Dealer', 'For', 'Into', 'Bank / UPI number', 'Amount'], rows, right: [6], foot: [`${rows.length} receipts`, '', '', '', '', '', r2(sum(rows, (r) => r[6]))] };
    },
    dealers: () => dues(c.dealersOwe(), 'Dealer'),
    payments() {
      const rows = S.pay.filter((p) => p.kind === 'out' && p.type !== 'refund' && live(p) && inR(p)).sort(byDate).map((p) => [p.id, p.date, c.C(p.contact || c.P(p.doc)?.contact).name, String(p.doc).startsWith('OPEN:') ? 'Old balance' : c.billNo(p.doc), c.acctOf(p), p.ref || '', r2(p.amount)]);
      return { head: ['No.', 'Date', 'Seller', 'For', 'From', 'Bank / UPI number', 'Amount'], rows, right: [6], foot: [`${rows.length} payments`, '', '', '', '', '', r2(sum(rows, (r) => r[6]))] };
    },
    sellers: () => dues(c.weOwe(), 'Seller'),
    credit() {
      const list = (S.credits || []).filter(live);
      const rows = [
        ...list.filter((x) => !x.opening && inR(x)).map((x) => [x.date, x.to, 'Given', x.note || '', c.acctOf(x), r2(x.amount), '']),
        ...list.flatMap((x) => x.returns.filter((y) => (period ? c.pDate(y.date) === period : y.date >= from && y.date <= to)).map((y) => [y.date, x.to, 'Came back', y.note || x.note || '', c.acctOf(y), '', r2(y.amount)])),
      ].sort((a, b) => a[0].localeCompare(b[0]));
      const open = c.balanceCheck().credit;
      return { head: ['Date', 'Name', 'What', 'Note', 'Account', 'Given', 'Came back'], rows: [...rows, ['', `Still to come back on ${fmtDate(upto)}`, '', '', '', r2(open), '']], right: [5, 6], strong: [], foot: ['Total', '', '', '', '', r2(sum(rows, (r) => r[5])), r2(sum(rows, (r) => r[6]))] };
    },
    capital() {
      const rows = (S.capital || []).filter((x) => live(x) && !x.opening && inR(x)).sort((a, b) => a.date.localeCompare(b.date)).map((x) => [x.id, x.date, x.who ? c.person(x.who).name : '', CAPITAL_KINDS[x.kind]?.label || x.kind, x.remark || '', CAPITAL_KINDS[x.kind]?.sign > 0 ? r2(x.amount) : '', CAPITAL_KINDS[x.kind]?.sign < 0 ? r2(x.amount) : '']);
      return { head: ['Entry', 'Date', 'Name', 'What', 'Remark', 'Plus', 'Minus'], rows, right: [5, 6], foot: [`${rows.length} entries`, '', '', '', '', r2(sum(rows, (r) => r[5])), r2(sum(rows, (r) => r[6]))] };
    },
    cash() {
      const st = c.accountStatement('', from, to);
      const rows = [['', '', 'Opening', '', '', '', r2(st.opening)], ...st.rows.map((r) => [r.date, r.acct, r.desc, r.ref || '', r.inn ? r2(r.inn) : '', r.out ? r2(r.out) : '', r2(r.bal)])];
      const by = c.moneyBy(from, to).filter((x) => x.n);
      rows.push(...by.map((x) => [`Paid by ${x.how}`, '', `${x.n} entries`, '', r2(x.inn), r2(x.out), '']));
      return { sub: 'One balance for cash and bank together. “How” only says how it was paid', head: ['Date', 'How', 'What', 'No.', 'In', 'Out', 'Money'], rows, right: [4, 5, 6], strong: by.map((x) => `Paid by ${x.how}`), foot: ['Total', '', '', '', r2(st.inn), r2(st.out), r2(st.closing)] };
    },
    gst() {
      const list = c.sales().filter(inR).sort(byDate);
      const rows = list.map((s) => [c.billNo(s.id), s.date, c.C(s.contact).name, s.tax === 'full' ? 'GST on full price' : s.tax === 'margin' ? 'GST on margin' : 'Normal bill (GST on margin counted)', r2(c.saleNet(s)), r2(s.tax === 'full' ? 0 : c.gstMarginNet(s).margin), r2(c.gstNet(s))]);
      return { sub: 'GST = 18 ÷ 118 of the margin (sale price − purchase price)', head: ['Bill', 'Date', 'Buyer', 'Kind', 'Amount', 'Margin', 'GST to pay'], rows, right: [4, 5, 6], foot: [`${rows.length} bills`, '', '', '', r2(sum(rows, (r) => r[4])), r2(sum(rows, (r) => r[5])), r2(sum(rows, (r) => r[6]))] };
    },
    staff() {
      const p = c.staffProfit(key);
      const list = p.list.filter((r) => r.bought || r.sold || r.rows.length || r.toSell.length);
      const rows = list.map((r) => [r.st.name, r.target || '', r.bought, r.target ? r.left : '', r2(r.boughtVal), r.sold, r2(r.saleVal), r2(r.profit), r.toSell.length, r2(r.toSellVal)]);
      return { sub: 'Profit = sale price − purchase price, counted for the person who bought the item, in the month of the sale', head: ['Staff', 'Target', 'Bought', 'Still to buy', 'Bought for', 'Sold', 'Sold for', 'Profit', 'To sell', 'To sell, price'], rows, right: [1, 2, 3, 4, 5, 6, 7, 8, 9], foot: ['Total', '', p.total.bought, '', r2(p.total.boughtVal), p.total.sold, r2(p.total.saleVal), r2(p.total.profit), p.total.toSell, r2(p.total.toSellVal)] };
    },
    attendance() {
      if (!period) return { head: ['Staff'], rows: [], right: [] };
      const rows = c.activeStaff().map((st) => [st, attendanceOf(S, st, period)]).filter(([, a]) => a.present + a.half + a.absent + a.leave > 0).map(([st, a]) => [st.name, a.present, a.half, a.leave, a.absent, a.holidays, a.off]);
      return { head: ['Staff', 'Present', 'Half days', 'Leave', 'Absent', 'Holidays', 'Weekly off'], rows, right: [1, 2, 3, 4, 5, 6] };
    },
  };
  function dues(list, who) {
    const rows = list.flatMap((x) => [...x.lines.map((l) => [x.k.name, l.bill, l.what, l.own === '' ? '' : l.date, l.days, r2(l.due)]), [`Total ${x.k.name}`, '', '', '', '', r2(x.due)]]);
    return { sub: `As on ${fmtDate(upto)}`, head: [who, 'Bill', 'Item', 'Date', 'Days', 'Amount'], rows, right: [4, 5], strong: list.map((x) => `Total ${x.k.name}`), foot: [`${list.length} people`, '', '', '', '', r2(sum(list, (x) => x.due))] };
  }
  // every number is written as it is called today (R-26, INV-12), also in the saved PDF and Excel file
  const say = (v) => (typeof v === 'string' ? shownIn(S, v) : Array.isArray(v) ? v.map(say) : v);
  return only.filter((id) => make[id]).map((id) => {
    const r = make[id]();
    return { id, title: REPORTS[id], sub: name, ...r, rows: say(r.rows) };
  });
}

/** Two months side by side: the same lines, and the difference. */
export function compareMonths(S, a, b) {
  const line = (m) => {
    const c = createEngine(stateOn(S, reportRange(S, m).to));
    const pl = c.monthPL(m);
    const p = c.monthProfit(m);
    return { Bills: pl.invoices, 'Items sold': pl.count, Sales: pl.turnover, 'Cost of the items sold': pl.costs, 'Profit from sales': pl.gross, 'Delivery and commission': pl.sexp, 'Other expenses': pl.opex, Salaries: pl.sal, 'Other income': pl.oinc, 'Profit after expenses': pl.final, 'Outside investors’ share': p.investorTotal, 'Profit for partners': p.partnersProfit, 'Items bought': pl.bought, 'Bought for': pl.boughtVal, 'Money from dealers': pl.recv, 'Paid to sellers': pl.paidSellers, 'GST on margin': pl.marginGst, 'Dealers owe us at the end': c.balanceCheck().receivables, 'We owe sellers at the end': c.balanceCheck().payables, 'Cash and bank at the end': c.closing(), 'Stock at the end': c.balanceCheck().stock, 'Total profit at the end': c.totalProfit().profit };
  };
  const [x, y] = [line(a), line(b)];
  return Object.keys(x).map((k) => ({ label: k, a: x[k], b: y[k], diff: y[k] - x[k], count: ['Bills', 'Items sold', 'Items bought'].includes(k) }));
}

/** Sheets for an Excel file: a title sheet, then one sheet for each report. */
export const reportSheets = (list) =>
  list.map((r) => ({ name: r.title, rows: [r.head, ...r.rows, ...(r.foot ? [r.foot] : [])] }));
export { MOVE_TYPES };
