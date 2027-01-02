import { CAPITAL_KINDS, attachCapital } from './capital.js';
import { leaveCut } from './attendance.js';
import { attachDues } from './dues.js';
import { holds, holdsNow, pfState } from './holds.js';
import { attachProfit } from './profit.js';
import { addDays, TODAY, companyPhone, daysBetween, inr, byNo } from './format.js';
import { HOW, accountForMode, allAccounts, holder, howLabel } from './money.js';
import { codesOf } from './sku.js';
import { attachMoves } from './moves.js';
import {
  DEFAULT_PERIOD_RULES,
  periodName,
  periodOf,
  periodOfRecord,
  periodRange,
  periodShort,
  periodsBetween,
  shiftPeriod,
} from './periods.js';
import { itemNo } from './names.js';
import { billName, buyName } from './series.js';
export function createEngine(e) {
  // "As on" a past day: stateOn() (asof.js) hands over the book as it stood then, and every date question asks for that day.
  let NOW = () => e.asOf || TODAY;
  // Cancelled payment records stay in the book (never deleted) but count for nothing.
  e = {
    ...e,
    pay: (e.pay || []).filter((p) => p.status !== 'cancelled'),
    // Expenses waiting for approval or voided are not in the books.
    expenses: (e.expenses || []).filter((x) => !x.status || x.status === 'ok'),
    income: (e.income || []).filter((x) => x.status !== 'cancelled'),
    credits: (e.credits || []).filter((x) => x.status !== 'cancelled'),
  };
  let heldUnits = null; // worked out once, when somebody asks
  let t = e.settings.periodRules || DEFAULT_PERIOD_RULES;
  let n = (e, n = 'date') => periodOfRecord(e, t, n);
  let r = (e) => periodOf(e, t);
  let i = () => r(NOW());
  let a = (e) => periodRange(e, t);
  let o = periodName;
  let s = periodShort;
  let c = (e, t) => (e || []).find((e) => e.id === t);
  let l = (t) =>
    c(e.contacts, t) || {
      name: '—',
      phone: '',
      types: [],
    };
  let u = (t) => c(e.units, t);
  let d = (t) => c(e.purchases, t);
  let f = (t) => c(e.sales, t);
  let p = (t) => c(e.items, t);
  let m = (e) => (e ? `${e.brand} ${e.model}` : '');
  let h = (e) => (e && (p(e.item)?.sku || e.sku)) || '';
  let g = (t) => (c(e.staff, t) || {}).name || '—';
  let _ = (t) => (c(e.users, t) || {}).name || t || '—';
  let v = (e) => e.status !== 'cancelled';
  let y = (e, t) => e.reduce((e, n) => e + (t ? t(n) : n), 0);
  // Refunds (money paid back to a buyer / received back from a seller) count against the document.
  let paySign = (p) => (p.type === 'refund' || p.type === 'sellerRefund' ? -1 : 1);
  let b = (t) =>
    y(
      e.pay.filter((e) => e.doc === t),
      (e) => paySign(e) * e.amount
    );
  let pReturns = (id) => (e.purchaseReturns || []).filter((r) => r.pb === id && r.status !== 'cancelled');
  let pbNet = (pb) => (pb ? pb.total - y(pReturns(pb.id), (r) => r.amount) : 0);
  let x = (e) => b(e.id);
  let S = (e) => {
    let t = d(e.pb);
    return t && t.total ? (x(t) * e.price) / t.total : 0;
  };
  // Repair job cards that are done add their cost to the unit, so profit stays right.
  let repairMap = {};
  (e.jobs || []).forEach((j) => {
    if (j.status === 'Done' && +j.cost > 0) repairMap[j.unit] = (repairMap[j.unit] || 0) + +j.cost;
  });
  let repairCost = (id) => repairMap[id] || 0;
  let C = (t) => (t ? (e.settings.costBasis === 'paid' && S(t) > 0 ? S(t) : t.price || 0) + repairCost(t.id) : 0);
  let w = (t) => (e.notes || []).filter((e) => e.invoice === t && e.status !== 'cancelled');
  let T = (e) =>
    y(
      w(e).filter((e) => e.kind === 'credit'),
      (e) => e.amount
    );
  let E = (e) =>
    y(
      w(e).filter((e) => e.kind === 'debit'),
      (e) => e.amount
    );
  let D = (e, t) => w(e.id).some((e) => e.kind === 'credit' && (e.units || []).includes(t.unit));
  let O = (e) => y(e.lines, (e) => e.price);
  let k = (e) => O(e) - T(e.id) + E(e.id);
  let A = (e) =>
    y(
      e.lines.filter((t) => !D(e, t)),
      (e) => C(u(e.unit))
    );
  // What a dealer or seller owed (or was owed) when the books began: contact.opening, + they owe us, − we owe them.
  // Payments against it carry doc "OPEN:<contact id>" (see openDoc in actions.js).
  let openPaid = (id) => y(e.pay.filter((p) => p.doc === `OPEN:${id}`), (p) => paySign(p) * p.amount);
  let openDue = (id) => (+l(id).opening > 0 ? Math.max(0, +l(id).opening - openPaid(id)) : 0);
  let openOwe = (id) => (+l(id).opening < 0 ? Math.max(0, -l(id).opening - openPaid(id)) : 0);
  let withOpening = () => (e.contacts || []).filter((k) => +k.opening);
  let openDueAll = () => y(withOpening(), (k) => openDue(k.id));
  let openOweAll = () => y(withOpening(), (k) => openOwe(k.id));
  // GST charged on top of a full-price GST bill is the government's money: it is in what the buyer owes,
  // but never in our sales value or profit.
  let gstCollected = (e) => (e.tax === 'full' ? (k(e) * 18) / 118 : 0);
  let j = (e) => k(e) - gstCollected(e) - A(e) - e.exp - e.comm;
  let ee = (e) => (v(e) ? Math.max(0, k(e) - b(e.id)) : 0);
  let te = (e) =>
    y(
      e.lines.filter((t) => t.hold && !D(e, t)),
      (e) => e.price
    );
  let ne = (e) => (v(e) ? Math.max(0, pbNet(e) - x(e)) : 0);
  let re = (e, t) => {
    if (D(e, t)) {
      return 0;
    }
    let n = O(e) || 1;
    let r = t.price / n;
    let net = e.tax === 'full' ? 100 / 118 : 1;
    // a discount that names its item lowers the profit of that item only; the others are spread over the bill
    let cuts = w(e.id).filter((x) => x.kind === 'credit' && !x.units?.length);
    let mine = y(cuts.filter((x) => x.item === t.unit), (x) => x.amount);
    let common = y(cuts.filter((x) => !x.item), (x) => x.amount);
    return (t.price - mine) * net - C(u(t.unit)) - (e.exp + e.comm) * r - common * r * net + E(e.id) * r * net;
  };
  let ie = () => e.sales.filter(v);
  let ae = () => e.purchases.filter(v);
  let oe = (e) => Math.max(0, daysBetween(e.date, NOW()) - (l(e.contact).days || 15));
  let se = (t) => {
    let n = l(t).state;
    return !!n && n !== e.settings.state;
  };
  /** Place of supply is fixed on the bill when it is made (older bills: the buyer's state). */
  let posOf = (s) => s.pos || l(s.contact).state || e.settings.state;
  let saleInter = (s) => posOf(s) !== e.settings.state;
  // Rule 32(5): the margin is sale price − purchase price. Repair cost is not part of the purchase price.
  let buyPrice = (x) => +x?.price || 0;
  let ce = (e) => {
    let t = y(e.lines, (e) => buyPrice(u(e.unit)));
    let n = Math.max(0, O(e) - t);
    return {
      purchase: t,
      margin: n,
      tax: (n * 18) / 118,
    };
  };
  let le = (e) => {
    let t = O(e);
    let n = t / 1.18;
    return {
      taxable: n,
      tax: t - n,
    };
  };
  // A Normal bill prints no tax, but GST on its margin is counted like any margin-scheme bill.
  let ue = (e) => (e.tax === 'full' ? le(e).tax : ce(e).tax);
  let de = (e) => e.tax !== 'bos';
  let fe = () => 'Company';
  let personName = (id) => (c(e.investors, id) || {}).name || '—';
  let pe = (e) => {
    let t = x(e);
    return {
      recv: e.status === 'received',
      pay: pbNet(e) <= 0.5 ? (t > 0.5 ? 'Refund due' : 'Returned') : t >= pbNet(e) - 0.5 ? 'Paid' : t > 0 ? 'Part paid' : 'Unpaid',
    };
  };
  /** One source of truth for an invoice's delivery stage and payment state (uses the net value after notes). */
  let saleState = (s) => {
    let net = k(s);
    let received = b(s.id);
    let stage = s.status === 'cancelled' ? 'cancelled' : s.status === 'delivered' ? 'delivered' : s.status === 'shipped' ? 'shipped' : 'confirmed';
    let pay =
      stage === 'cancelled'
        ? 'Cancelled'
        : net <= 0.5
          ? received > 0.5
            ? 'Refund due'
            : 'Fully credited'
          : received >= net - 0.5
            ? 'Paid'
            : received > 0.5
              ? 'Part paid'
              : 'Unpaid';
    return { stage, pay, net, received, due: Math.max(0, net - received), refundDue: Math.max(0, received - net) };
  };
  let me = (e) => saleState(e).pay;
  /** Margin-scheme figures on the net value (after credit/debit notes and returns). */
  let gstMarginNet = (s) => {
    let cost = y(s.lines.filter((t) => !D(s, t)), (t) => buyPrice(u(t.unit)));
    let margin = Math.max(0, k(s) - cost);
    return { purchase: cost, margin, tax: (margin * 18) / 118 };
  };
  /** GST of a bill after its notes and returns, whatever its type. */
  let gstNet = (s) => (s.tax === 'full' ? gstCollected(s) : gstMarginNet(s).tax);
  /** Tax collected on full-price GST bills and not paid to the government yet. */
  let gstCollectedDue = () => y(ie(), gstCollected) - y(e.expenses, (x) => +x.gstPart || 0);
  /**
   * GST effect of one credit/debit note (or sales return). Margin scheme: only the margin can move,
   * never below zero, so tax on a margin invoice can never go negative.
   */
  let noteGst = (note) => {
    let s = f(note.invoice);
    if (!s) return { taxable: 0, tax: 0 };
    let sign = note.kind === 'credit' ? -1 : 1;
    if (s.tax === 'full') {
      let tax = (note.amount * 18) / 118;
      return { taxable: (sign * note.amount * 100) / 118, tax: sign * tax };
    }
    let all = (e.notes || [])
      .filter((n) => n.invoice === s.id && n.status !== 'cancelled')
      .sort((a, b) => a.date.localeCompare(b.date) || byNo(a.id, b.id));
    let at = all.findIndex((n) => n.id === note.id);
    let marginAfter = (upto) => {
      let used = all.slice(0, upto);
      let value = O(s) + y(used, (n) => (n.kind === 'credit' ? -n.amount : n.amount));
      let back = new Set(used.filter((n) => n.kind === 'credit').flatMap((n) => n.units || []));
      let cost = y(s.lines.filter((l) => !back.has(l.unit)), (l) => buyPrice(u(l.unit)));
      return Math.max(0, value - cost);
    };
    let delta = at < 0 ? 0 : marginAfter(at + 1) - marginAfter(at);
    return { taxable: (delta * 100) / 118, tax: (delta * 18) / 118 };
  };
  let he = () => periodsBetween(e.settings.openingDate, NOW(), t);
  /** The months of the books, and any later or earlier month an entry was put into by hand ("counts for January"). */
  let bookMonths = () => {
    let list = new Set(he());
    for (let c of ['sales', 'notes', 'expenses', 'income', 'advances']) (e[c] || []).forEach((x) => x.periodOverride && x.status !== 'cancelled' && list.add(x.periodOverride));
    return [...list].sort();
  };
  let ge = () => e.staff.filter((e) => !e.office);
  let _e = (e, t) =>
    (e.history || [])
      .filter((e) => e.from <= t)
      .sort((e, t) => e.from.localeCompare(t.from))
      .pop() || {
      basic: e.basic || 0,
      allow: e.allow || 0,
      other: 0,
      target: e.target || 0,
      rate: e.rate || 0,
      profitPct: 0,
      bonus: 0,
    };
  let ve = (t, n) => (e.salPay || []).filter((e) => e.staff === t && e.period === n);
  let M = new Map();
  /** The salary sheet row of one person for one period (a draft, or approved with every figure fixed). */
  let sheetOf = (staff, period) => (e.salarySheets || []).find((x) => x.staff === staff && x.period === period);
  /** Live payroll starts here; earlier periods count only when their salaries were added (December from Excel). */
  let payrollFrom = e.settings.payrollFrom || '';
  let OFF = { Sunday: 0, Monday: 1, Friday: 5, Saturday: 6 };
  /** Days of a period without the weekly day off. */
  let workingDays = (period) => {
    let { start, end } = a(period);
    let off = OFF[e.settings.weeklyOff ?? 'Sunday'];
    let n2 = 0;
    for (let d2 = new Date(`${start}T00:00:00Z`); d2.toISOString().slice(0, 10) <= end; d2.setUTCDate(d2.getUTCDate() + 1)) if (d2.getUTCDay() !== off) n2++;
    return n2;
  };
  function ye(t, i) {
    let a = `${t.id}|${i}`;
    if (M.has(a)) {
      return M.get(a);
    }
    let o = t.joined ? r(t.joined) : r(e.settings.openingDate);
    let s = r(e.settings.openingDate) > o ? r(e.settings.openingDate) : o;
    let sh = sheetOf(t.id, i);
    let advGiven = y(
      (e.advances || []).filter((e) => e.staff === t.id && n(e) === i),
      (e) => e.amount
    );
    if (i < s || (t.left && i > r(t.left)) || (i < payrollFrom && !sh)) {
      // Before live payroll starts nothing is earned here, but an advance given now is still taken off later.
      let before = i > s ? ye(t, shiftPeriod(i, -1)).carryOut || 0 : i === s ? t.openingAdvance || 0 : 0;
      let e = {
        st: t,
        p: i,
        inactive: true,
        carryOut: i >= s ? before + advGiven : 0,
      };
      M.set(a, e);
      return e;
    }
    let c = {
      target: 0,
      rate: 0,
      profitPct: 0,
      bonus: 0,
      other: 0,
      ..._e(t, i),
      ...(sh ? Object.fromEntries(['basic', 'allow', 'other'].filter((k2) => sh[k2] != null).map((k2) => [k2, +sh[k2] || 0])) : {}),
    };
    let l = ae().filter((e) => e.staff === t.id && n(e) === i);
    let f = y(l, (e) => e.lines.filter((id) => u(id)?.status !== 'sent_back').length); // sent back to the seller: not bought
    let p = y(l, (e) => e.total);
    let m = y(
      ie().filter((e) => n(e) === i),
      (e) =>
        y(
          e.lines.filter((e) => d(u(e.unit)?.pb)?.staff === t.id),
          (t) => re(e, t)
        )
    );
    let h = Math.max(0, f - c.target);
    let incAuto = Math.round(h * c.rate + (Math.max(0, m) * (c.profitPct || 0)) / 100 + (c.bonus || 0));
    let g = sh?.inc ?? incAuto;
    // Leave, absent days and late half days (attendance.js). A number typed on the sheet goes before it.
    let cut = leaveCut(e, t, i, (x) => n(x) === i);
    let _ = sh?.leave ?? cut.total;
    let v = sh?.leave != null ? Math.max(0, _ - (e.settings.paidLeave ?? 1)) : cut.unpaid;
    let b = sh?.leaveDed ?? Math.round(v * ((c.basic + c.allow) / 30));
    let plus = +sh?.plus || 0;
    let minus = +sh?.minus || 0;
    let x = c.basic + c.allow + (c.other || 0) + g + plus;
    let S = advGiven;
    let C = shiftPeriod(i, -1);
    let w = i > s ? ye(t, C).carryOut || 0 : t.openingAdvance || 0;
    let T = x - b - minus;
    let E = S + w;
    let advDed = Math.max(0, Math.min(sh?.advDed ?? E, Math.max(0, T)));
    let D = Math.max(0, T - advDed);
    let O = Math.max(0, E - advDed);
    let work = sh?.workDays ?? workingDays(i);
    let k = y(ve(t.id, i), (e) => e.amount);
    let A = {
      st: t,
      p: i,
      sal: c,
      items: f,
      boughtVal: p,
      profitGen: m,
      extra: h,
      inc: g,
      incAuto,
      sheet: sh || null,
      state: sh?.status || 'draft', // draft → approved → paid
      workDays: work,
      present: sh?.present ?? Math.max(0, work - _),
      plus,
      plusNote: sh?.plusNote || '',
      minus,
      minusNote: sh?.minusNote || '',
      earned: T, // what this period costs the company
      advDue: E, // advance to be taken back, before this salary
      leaveDays: _,
      unpaidLeave: v,
      absent: cut.absent,
      lateHalf: cut.half,
      owes: O, // more advance than salary: taken from the next salary first
      leaveDed: b,
      gross: x,
      adv: S,
      carryIn: w,
      deduct: advDed,
      net: D,
      carryOut: O,
      paid: k,
      balance: Math.max(0, D - k),
      status: D === 0 ? 'Nothing due' : k >= D - 0.5 ? 'Paid' : k > 0 ? 'Part paid' : 'Unpaid',
    };
    M.set(a, A);
    return A;
  }
  /**
   * One person's account: salary earned (+), advances and salary paid (−). A positive balance is owed to them.
   */
  function staffLedger(id, from = '', to = '9999-12-31') {
    let st = c(e.staff, id);
    if (!st) return { opening: 0, rows: [], closing: 0 };
    let rows = [];
    if (+st.openingAdvance) rows.push({ date: e.settings.openingDate, type: 'Advance before the books began', plus: 0, minus: +st.openingAdvance, ref: '' });
    he().forEach((p2) => {
      let l2 = ye(st, p2);
      if (l2.inactive) return;
      let end = a(p2).end;
      let running = p2 === i() && l2.state !== 'approved';
      if (running) return; // the running period is added when its sheet is approved or the period is over
      let parts = [`basic + allowance ${inr(l2.sal.basic + l2.sal.allow + (l2.sal.other || 0))}`, l2.inc && `incentive ${inr(l2.inc)}`, l2.plus && `added ${inr(l2.plus)}`, l2.leaveDed && `leave −${inr(l2.leaveDed)}`, l2.minus && `deducted −${inr(l2.minus)}`];
      rows.push({ date: end > NOW() ? NOW() : end, type: `Salary ${o(p2)}`, note: parts.filter(Boolean).join(' · '), plus: l2.earned, minus: 0, ref: p2, period: p2 });
    });
    (e.advances || []).filter((x) => x.staff === id).forEach((x) => rows.push({ date: x.date, type: 'Advance', note: x.note || '', plus: 0, minus: x.amount, ref: x.id, acct: howLabel(acctRec(x.acct, x.mode)?.kind, x.mode) }));
    (e.salPay || []).filter((x) => x.staff === id).forEach((x) => rows.push({ date: x.date, type: `Salary paid · ${o(x.period)}`, note: '', plus: 0, minus: x.amount, ref: x.id, acct: howLabel(acctRec(x.acct, x.mode)?.kind, x.mode) }));
    rows.sort((q, w2) => q.date.localeCompare(w2.date) || w2.plus - q.plus);
    let opening = y(rows.filter((x) => x.date < from), (x) => x.plus - x.minus);
    let bal = opening;
    let list = rows.filter((x) => x.date >= from && x.date <= to).map((x) => ({ ...x, bal: (bal += x.plus - x.minus) }));
    return { opening, rows: list, closing: bal, earned: y(list, (x) => x.plus), paid: y(list, (x) => x.minus) };
  }
  let be = (e) =>
    ge()
      .map((t) => ye(t, e))
      .filter((e) => !e.inactive);
  /** The account a record's money went through: the chosen one, else the usual one for that way of paying. */
  let acctRec = (id, mode) => c(e.accounts, id) || accountForMode(e, mode || 'Cash');
  let cashRows = null;
  function Se() {
    if (cashRows) return cashRows;
    let t = [];
    // k: [kind, id] of the record, so a wrong account can be corrected from the statement (see money.js)
    let i = (e2, n, i, a, o, s, c, l = {}) => {
      let { acct, ...more } = l;
      let used = acctRec(acct, c);
      let box = holder(e, used?.id);
      t.push({
        date: e2,
        desc: n,
        inn: i,
        out: a,
        src: o,
        ref: s || '',
        mode: c || '',
        acctId: box?.id || (c === 'Cash' ? 'cash' : 'bank'),
        acct: howLabel(used?.kind, c), // Cash, Bank or UPI
        p: l.p || r(e2),
        ...more,
      });
    };
    (e.capital || [])
      .filter((x) => x.status !== 'cancelled' && !x.opening && CAPITAL_KINDS[x.kind]?.cash)
      .forEach((x) => {
        let k = CAPITAL_KINDS[x.kind];
        let who = c(e.investors, x.who);
        i(
          x.date,
          who ? `${k.label} · ${who.name}${x.remark ? ` · ${x.remark}` : ''}` : `Partner / investor money ${k.cash}`,
          k.cash === 'in' ? +x.amount : 0,
          k.cash === 'out' ? +x.amount : 0,
          who?.kind === 'partner' ? 'Partner' : 'Investor',
          x.id,
          x.mode || 'Bank',
          { acct: x.acct, k: x.who ? ['capital', x.id] : null }
        );
      });
    (e.jobs || [])
      .filter((j) => j.status === 'Done' && +j.cost > 0)
      .forEach((j) => i(j.doneOn || j.date, `Repair · ${j.id} · ${api.mx(j.unit)}${j.shop ? ` · ${j.shop}` : ''}`, 0, +j.cost, 'Stock', j.id, j.mode || 'Cash', { acct: j.acct, k: ['job', j.id] }));
    // Sale expenses (delivery, packing) and commission written on an invoice are paid out.
    ie().forEach((s) => {
      if (+s.exp > 0) i(s.date, `Sale expenses · ${s.id}`, 0, +s.exp, 'Sale', s.id, s.expMode || 'Cash', { acct: s.expAcct, k: ['saleExp', s.id] });
      if (+s.comm > 0) i(s.date, `Commission · ${s.id}`, 0, +s.comm, 'Sale', s.id, s.commMode || s.expMode || 'Cash', { acct: s.expAcct, k: ['saleExp', s.id] });
    });
    let m2 = (x) => ({ acct: x.acct, k: ['pay', x.id], utr: x.utr || x.ref || '', rcpt: x.rcpt });
    e.pay.forEach((e) => {
      if (e.type === 'realloc') {
        return;
      }
      if (e.type === 'refund') {
        i(e.date, `Refund to buyer · ${l(e.contact || f(e.doc)?.contact).name}`, 0, e.amount, 'Sale', e.doc, e.mode, m2(e));
      } else if (e.type === 'sellerRefund') {
        i(e.date, `Refund from seller · ${l(d(e.doc)?.contact).name}`, e.amount, 0, 'Purchase', e.doc, e.mode, m2(e));
      } else if (e.kind === 'out') {
        let t = d(e.doc);
        let open = String(e.doc).startsWith('OPEN:');
        i(e.date, `Paid to seller · ${l(e.contact || t?.contact).name}${open ? ' · old balance' : ''}`, 0, e.amount, 'Purchase', open ? e.id : e.doc, e.mode, m2(e));
      } else {
        i(
          e.date,
          `Received · ${l(e.contact || f(e.doc)?.contact).name}${e.doc ? '' : ' (advance)'}`,
          e.amount,
          0,
          'Sale',
          String(e.doc || '').startsWith('OPEN:') ? e.rcpt : e.doc || e.rcpt,
          e.mode,
          m2(e)
        );
      }
    });
    e.expenses.forEach((e) =>
      i(e.date, String(e.desc || '').startsWith(e.cat) ? e.desc : `${e.cat} · ${e.desc}`, 0, e.amount, 'Expense', e.id, e.mode, {
        p: n(e),
        acct: e.acct,
        k: ['expense', e.id],
      })
    );
    e.income.forEach((e) => i(e.date, `${e.cat}${e.desc && e.desc !== e.cat ? ` · ${e.desc}` : ''}`, e.amount, 0, 'Income', e.id, e.mode, { p: n(e), acct: e.acct, k: ['income', e.id], utr: e.ref || '' }));
    e.credits.forEach((e) => {
      if (!e.opening) i(e.date, `Credit given · ${e.to}`, 0, e.amount, 'Credit', e.id, e.mode, { acct: e.acct, k: ['credit', e.id] });
      e.returns.forEach((t) => i(t.date, `Credit returned · ${e.to}`, t.amount, 0, 'Credit', e.id, t.mode, { acct: t.acct, k: ['creditBack', e.id], line: t }));
    });
    e.advances.forEach((e) =>
      i(e.date, e.staff ? `Salary advance · ${g(e.staff)}` : 'Salary advances', 0, e.amount, 'Payroll', e.id, e.mode, {
        p: n(e),
        acct: e.acct,
        k: ['advance', e.id],
      })
    );
    (e.salPay || []).forEach((e) =>
      i(e.date, e.staff ? `Salary ${s(e.period)} · ${g(e.staff)}` : `Salaries ${s(e.period)}`, 0, e.amount, 'Payroll', e.id, e.mode, {
        acct: e.acct,
        k: ['salary', e.id],
      })
    );
    // Cash put into the bank or taken out of it: Money now stays the same, only the labels move.
    let where = (x) => (x?.kind === 'cash' ? 'cash' : 'the bank');
    (e.transfers || [])
      .filter((x) => x.status !== 'cancelled')
      .forEach((x) => {
        let [a, b] = [c(e.accounts, x.from), c(e.accounts, x.to)];
        let l = { k: ['transfer', x.id], utr: x.ref || '' };
        i(x.date, `Moved to ${where(b)}${x.note ? ` · ${x.note}` : ''}`, 0, +x.amount, 'Transfer', x.id, a?.kind === 'cash' ? 'Cash' : 'Bank', { ...l, acct: x.from });
        i(x.date, `Moved from ${where(a)}${x.note ? ` · ${x.note}` : ''}`, +x.amount, 0, 'Transfer', x.id, b?.kind === 'cash' ? 'Cash' : 'Bank', { ...l, acct: x.to });
      });
    // Opening balances. The amount was counted on the account's own date; entries before that date are already
    // inside it, so they are taken off here and the account still shows exactly what was counted on that day.
    allAccounts(e)
      .filter((x) => x.kind !== 'upi')
      .forEach((x) => {
        let from = x.openingDate || e.settings.openingDate;
        let mine = t.filter((z) => z.acctId === x.id);
        let before = mine.filter((z) => z.date < from);
        let amount = (+x.opening || 0) - before.reduce((q, z) => q + z.inn - z.out, 0);
        if (Math.abs(amount) < 0.005) return;
        let first = before.reduce((q, z) => (z.date < q ? z.date : q), from);
        i(first, before.length ? `Opening balance (so that it was ${inr(+x.opening || 0)} on ${from.split('-').reverse().join('-')})` : 'Opening balance', Math.max(0, amount), Math.max(0, -amount), 'Opening', '', '', { acct: x.id });
        t.at(-1).first = true;
      });
    t.sort((e, t) => e.date.localeCompare(t.date) || (t.first ? 1 : 0) - (e.first ? 1 : 0));
    let a = 0;
    t.forEach((e) => {
      a += e.inn - e.out;
      e.bal = a; // Money now after this entry
    });
    cashRows = t;
    return t;
  }
  /** What there was when the books began (used by the balance check). */
  let openingMoney = () => y(Se().filter((x) => x.src === 'Opening'), (x) => x.inn - x.out);
  let own = (x) => x.src === 'Transfer' || x.src === 'Opening';
  /** In and out for each way of paying: [{ how, inn, out, n }], without what we moved ourselves. */
  let byHow = (rows) =>
    HOW.map((how) => {
      let mine = rows.filter((x) => x.acct === how && !own(x));
      return { how, inn: y(mine, (x) => x.inn), out: y(mine, (x) => x.out), n: mine.length };
    });
  /** Money now: one balance of the business, with today's money in and out. */
  let money = () => {
    let rows = Se();
    let today = rows.filter((x) => x.date === NOW() && !own(x));
    let total = rows.length ? rows.at(-1).bal : 0;
    return { total, todayIn: y(today, (x) => x.inn), todayOut: y(today, (x) => x.out), today: byHow(today), below: total < -0.5, entries: rows.length };
  };
  /** What came in and went out from–to, by the way of paying. */
  let moneyBy = (from = '', to = '9999-12-31') => byHow(Se().filter((x) => x.date >= from && x.date <= to));
  /**
   * The money book for some dates: opening, rows with Money now after each entry, closing. What there was on the first day
   * is the opening, never money that came in. `how`: only the entries with this label (Cash, Bank, UPI); then there is no
   * opening and no closing, because no balance is kept for a label.
   */
  let accountStatement = (how = '', from = '', to = '9999-12-31') => {
    let all = Se();
    let first = (x) => x.src === 'Opening';
    let list = all.filter((x) => !first(x) && x.date >= from && x.date <= to && (!how || x.acct === how));
    let real = list.filter((x) => x.src !== 'Transfer');
    let upTo = (test) => y(all.filter(test), (x) => x.inn - x.out);
    return { opening: how ? null : upTo((x) => x.date < from || (first(x) && x.date <= to)), rows: list, inn: y(real, (x) => x.inn), out: y(real, (x) => x.out), closing: how ? null : upTo((x) => x.date <= to) };
  };
  let Ce = (e) => {
    let t = Se().filter((t) => !e || t.date <= e);
    return t.length ? t[t.length - 1].bal : 0;
  };
  let dayMonth = (d) => r(d);
  // t: a month '2026-12', or any days { from, to } (a week of an outside investor, a chosen range).
  function Te(t) {
    let days = typeof t === 'object' ? t : null;
    let inP = days ? (e) => e.date >= days.from && e.date <= days.to : (e) => n(e) === t;
    let r = ie().filter(inP);
    let o = (e.notes || []).filter(
      (e) => e.status !== 'cancelled' && inP(e) && f(e.invoice) && v(f(e.invoice))
    );
    let exGst = (inv, v) => (inv?.tax === 'full' ? (v * 100) / 118 : v);
    let s = y(r, (e) => exGst(e, O(e)));
    let c = y(r, (e) => y(e.lines, (e) => C(u(e.unit))));
    let l = y(
      o.filter((e) => e.kind === 'credit'),
      (e) => exGst(f(e.invoice), e.amount)
    );
    let d = y(
      o.filter((e) => e.kind === 'debit'),
      (e) => exGst(f(e.invoice), e.amount)
    );
    let p = y(
      o.filter((e) => e.kind === 'credit'),
      (e) => y(e.units || [], (e) => C(u(e)))
    );
    let m = s - l + d;
    let h = c - p;
    let g = y(r, (e) => e.exp + e.comm);
    let _ = y(
      e.expenses.filter((e) => inP(e) && !e.exclude),
      (e) => e.amount - (+e.gstPart || 0)
    );
    // Bank interest, cashback …: not a sale, but it is profit of this period.
    let oinc = y(e.income.filter(inP), (e) => e.amount);
    // GST on the margin (margin-scheme and Normal bills) of this period, after notes: still inside the profit.
    let marginGst = y(r.filter((e) => e.tax !== 'full'), ue) + y(o.filter((e) => f(e.invoice)?.tax !== 'full'), (e) => noteGst(e).tax);
    let x = days ? { start: days.from, end: days.to } : a(t);
    // Salary is a cost on the day it is paid: a salary payment by its date, an advance by its date (or the month it was put into).
    let S = y((e.salPay || []).filter((z) => (days ? inP(z) : dayMonth(z.date) === t)), (z) => z.amount) + y((e.advances || []).filter(inP), (z) => z.amount);
    let w = ae().filter(inP);
    let T = y(r, ue);
    let E = y(r, (e) => ce(e).margin);
    let D = y(
      e.pay.filter((e) => e.kind === 'in' && e.type !== 'realloc' && e.type !== 'sellerRefund' && inP(e)),
      (e) => e.amount
    );
    let k = y(
      e.pay.filter((e) => e.kind === 'out' && e.type !== 'refund' && inP(e)),
      (e) => e.amount
    );
    let liveCap = (e.capital || []).filter((x) => x.status !== 'cancelled' && inP(x));
    let A = y(
      liveCap.filter((x) => x.kind === 'introduced'),
      (x) => +x.amount
    );
    let j = y(
      liveCap.filter((x) => ['withdrawn', 'drawings', 'profit_paid'].includes(x.kind)),
      (x) => +x.amount
    );
    let ee = y(
      e.expenses.filter((e) => inP(e) && e.cat === 'Delivery'),
      (e) => e.amount
    );
    return {
      m: t,
      p: t,
      range: x,
      count: y(r, (e) => e.lines.length),
      invoices: r.length,
      turnover: m,
      costs: h,
      gross: m - h,
      sexp: g,
      opex: _,
      oinc,
      sal: S,
      delivery: ee,
      final: m - h - g - _ - S + oinc,
      bought: y(w, (e) => e.lines.length),
      boughtVal: y(w, (e) => e.total),
      gst: T,
      marginGst,
      afterGst: m - h - g - _ - S + oinc - marginGst,
      margin: E,
      marginPct: m ? ((m - h) / m) * 100 : 0,
      recv: D,
      paidSellers: k,
      invested: A,
      withdrawn: j,
      credit: l,
      /** Price reductions after the bill, without goods coming back: already taken off the sales above. */
      discounts: y(o.filter((x) => x.kind === 'credit' && !x.units?.length), (x) => exGst(f(x.invoice), x.amount)),
      debit: d,
      gstBills: y(r.filter(de), O),
      normalBills: y(
        r.filter((e) => !de(e)),
        O
      ),
      taxedSales: y(r.filter(de), O),
      untaxedSales: y(
        r.filter((e) => !de(e)),
        O
      ),
    };
  }
  let Ee = (t) =>
    Array.from(
      {
        length: 12,
      },
      (e, n) => `${t}-${String(n + 1).padStart(2, '0')}`
    )
      .filter((t) => t >= r(e.settings.openingDate) && t <= i())
      .map(Te);
  let De = () => e.units.filter((e) => e.status === 'in_stock' || e.status === 'at_dealer');
  let Oe = () => e.units.filter((e) => e.status === 'incoming');
  let ke = (e) => {
    // a login that sells sees items of others without their purchase bill
    let t = d(e.pb);
    return t ? daysBetween(t.receivedOn || t.date, NOW()) : 0;
  };
  function Ae(t) {
    let n = l(t);
    let r = [];
    if (n.opening) {
      r.push({
        date: e.settings.openingDate,
        type: 'Opening',
        ref: '',
        debit: n.opening > 0 ? n.opening : 0,
        credit: n.opening < 0 ? -n.opening : 0,
      });
    }
    ie()
      .filter((e) => e.contact === t)
      .forEach((e) => {
        r.push({
          date: e.date,
          type: 'Invoice',
          ref: e.id,
          debit: O(e),
          credit: 0,
          hold: te(e),
        });
        w(e.id).forEach((e) =>
          r.push({
            date: e.date,
            type: e.kind === 'credit' ? (e.units?.length ? 'Sales return' : e.discount ? 'Discount' : 'Credit note') : 'Debit note',
            ref: e.id,
            debit: e.kind === 'debit' ? e.amount : 0,
            credit: e.kind === 'credit' ? e.amount : 0,
          })
        );
      });
    e.pay
      .filter((p) => p.kind === 'out' && p.doc === `OPEN:${t}`)
      .forEach((p) => r.push({ date: p.date, type: 'Old balance paid', ref: p.id, debit: p.amount, credit: 0, mode: p.mode }));
    let i = {};
    e.pay
      .filter((e) => e.type === 'refund' && (e.contact === t || f(e.doc)?.contact === t))
      .forEach((e) =>
        r.push({ date: e.date, type: 'Refund paid', ref: e.id, debit: e.amount, credit: 0, mode: e.mode })
      );
    e.pay
      .filter((e) => e.kind === 'in' && !e.type && (e.contact === t || f(e.doc)?.contact === t))
      .forEach((e) => {
        let t = e.rcpt || e.id;
        i[t] ||= {
          date: e.date,
          type: 'Receipt',
          ref: t,
          debit: 0,
          credit: 0,
          mode: e.mode,
          payers: e.payers,
        };
        i[t].credit += e.amount;
      });
    r.push(...Object.values(i));
    r.sort((e, t) => e.date.localeCompare(t.date) || (e.type === 'Invoice' ? -1 : 1));
    let a = 0;
    r.forEach((e) => {
      a += e.debit - e.credit;
      e.bal = a;
    });
    let o = y(
      ie().filter((e) => e.contact === t),
      te
    );
    let s = y(
      e.pay.filter((e) => e.kind === 'in' && !e.doc && e.contact === t),
      (e) => e.amount
    );
    // Money held on fully paid invoices that were later credited is also the party's advance.
    s += y(
      ie().filter((e) => e.contact === t),
      (e) => saleState(e).refundDue
    );
    return {
      rows: r,
      balance: a,
      hold: o,
      advance: s,
    };
  }
  let je = () => {
    let b = api.balanceCheck();
    return { ...b, recv: b.receivables, payable: b.payables, pl: b.retained, A: b.partnersCap + b.investorsCap, B: b.netAssets };
  };
  function Fe(t) {
    let r = (e) => (t ? (typeof t == 'string' ? n(e) === t : e.date >= t.from && e.date <= t.to) : true);
    return e.staff.map((e) => {
      let n = ae().filter((t) => t.staff === e.id && r(t));
      let i = n.flatMap((e) => e.lines.map(u)).filter(Boolean);
      let a = i.filter((e) => e.status === 'sold');
      let o = i.filter((e) => e.status !== 'sold' && e.status !== 'returned');
      let s = (e) => {
        let t = f(e.sale);
        let n = t?.lines.find((t) => t.unit === e.id);
        return t && n
          ? {
              s: t,
              l: n,
              profit: re(t, n),
            }
          : null;
      };
      let c = a
        .map((e) => ({
          u: e,
          ...s(e),
        }))
        .filter((e) => e.s);
      let l = y(c, (e) => e.profit);
      let p = c.length
        ? y(c, (e) => (d(e.u.pb) ? daysBetween(d(e.u.pb).receivedOn || d(e.u.pb).date, e.s.date) : 0)) / c.length
        : 0;
      let m = c.length ? (y(c, (e) => e.profit) / (y(c, (e) => e.l.price) || 1)) * 100 : 0;
      let h = typeof t == 'string' ? _e(e, t) : null;
      let g = typeof t == 'string' && !e.office ? ye(e, t) : null;
      return {
        st: e,
        bills: n,
        units: i,
        bought: i.length,
        boughtVal: y(n, (e) => e.total),
        sold: c.length,
        soldList: c,
        unsold: o.length,
        unsoldList: o,
        unsoldVal: y(o, C),
        profit: l,
        daysToSell: p,
        marginPct: m,
        target: h?.target ?? null,
        incentive: g && !g.inactive ? g.inc : null,
      };
    });
  }
  function Ie() {
    let t = [];
    let c2 = (list, id) => (list || []).find((x) => x.id === id);
    let kycOn = (id) => (e.docs || []).some((x) => x.contact === id && x.kyc !== false && ['aadhaar_front', 'aadhaar_back', 'pan', 'other_id'].includes(x.type) && x.status !== 'removed');
    let n = i();
    let e_settings = e.settings;
    let c = he().map(Te);
    let u = c.filter((e) => e.m < n).slice(-3);
    if (u.length === 3 && u.every((e) => e.final < 0)) {
      t.push({
        lvl: 'crit',
        t: '3 months of loss in a row',
        d: `${u.map((e) => `${s(e.m)} ${inr(e.final)}`).join(' · ')}. Open Profit: look at the biggest expenses and the sales with a small profit.`,
        go: '/profit',
      });
    }
    c.filter((e) => e.final < 0)
      .slice(-3)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Loss in ${o(e.m)}${e.m === n ? ' (so far)' : ''}`,
          d: `Profit ${inr(e.final)}. Open Profit and look at the expenses and the sales with a small profit.`,
          go: '/profit',
        })
      );
    let d = je();
    if (Math.abs(d.difference) > 1) {
      t.push({
        lvl: 'warn',
        t: 'The two ways of the total profit do not agree',
        d: `Difference ${inr(d.difference)}. Open Total profit till today and pick earlier dates until it is gone.`,
        go: '/profit?t=total',
      });
    }
    ae()
      .filter((e) => e.status === 'ordered' && x(e) > 0 && daysBetween(e.date, NOW()) > e_settings.recvDays)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Paid but not received · ${buyName(e)}`,
          d: `${l(e.contact).name} · paid ${inr(x(e))} · ${daysBetween(e.date, NOW())} days. Call the seller, or press “Goods received” if it came.`,
          go: `/purchases?open=${encodeURIComponent(e.id)}`,
        })
      );
    e.units
      .filter((e) => e.status === 'at_dealer' && daysBetween(e.sentOn, NOW()) > e_settings.pendDays)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Price pending ${daysBetween(e.sentOn, NOW())} days · ${e.id}`,
          d: `${m(e)} at ${l(e.dealer).name}. Ask for the price, then make the bill or take it back.`,
          go: '/stock?f=at_dealer',
        })
      );
    // Proformas: one day before the hold ends, on the last day, and when it is over.
    let tomorrow = addDays(NOW(), 1);
    (e.proformas || [])
      .filter((p) => (holdsNow(p, NOW()) && p.validUntil && p.validUntil <= tomorrow) || (pfState(p, NOW()) === 'expired' && daysBetween(p.validUntil, NOW()) <= 3))
      .forEach((p) => {
        let over = p.validUntil < NOW();
        t.push({
          lvl: over ? 'info' : 'warn',
          t: `${p.id} ${over ? 'has expired' : p.validUntil === NOW() ? 'expires today' : 'expires tomorrow'}`,
          d: `${l(p.contact).name}. ${over ? 'The items are free again. Open it to extend the date.' : 'After that the items are free again. Extend the date or make the bill.'}`,
          go: `/sales?f=proforma&open=${encodeURIComponent(p.id)}`,
        });
      });
    ie()
      .filter((e) => ee(e) > 0 && oe(e) > 0)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Dealer payment overdue · ${l(e.contact).name}`,
          d: `${billName(e)} due ${inr(ee(e))} · ${oe(e)} days late. Send a reminder or enter the payment.`,
          go: `/party/${encodeURIComponent(e.contact)}`,
        })
      );
    ae()
      .filter(
        (e) => e.status === 'received' && ne(e) > 0 && daysBetween(e.date, NOW()) > e_settings.sellerDays
      )
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Seller not paid ${inr(ne(e))} · ${buyName(e)}`,
          d: `${l(e.contact).name}, ${daysBetween(e.date, NOW())} days after purchase. Open the bill and press “Pay”.`,
          go: `/purchases?open=${encodeURIComponent(e.id)}`,
        })
      );
    De()
      .filter((e) => e.status === 'in_stock' && ke(e) > e_settings.stockDays)
      .forEach((e) =>
        t.push({
          lvl: 'info',
          t: `In stock ${ke(e)} days · ${api.mx(e)}`,
          d: `${m(e)}. Offer it to another dealer or lower the price.`,
          go: `/stock?unit=${encodeURIComponent(e.id)}`,
        })
      );
    let noBill = unitsWithoutBill();
    if (noBill.length) {
      t.push({
        lvl: 'warn',
        t: `Seller’s bill not added on ${noBill.length} item${noBill.length === 1 ? '' : 's'} in stock`,
        d: `Collect from the sellers: ${noBill
          .slice(0, 4)
          .map((x) => api.mx(x))
          .join(', ')}${noBill.length > 4 ? ' …' : ''}`,
        go: '/bills',
      });
    }
    let noSn = serialPending();
    if (noSn.length) {
      t.push({
        lvl: 'warn',
        t: `${noSn.length} item${noSn.length === 1 ? '' : 's'} without a serial number`,
        d: `Look for the sticker and add it: ${noSn.slice(0, 4).map((x) => `${api.mx(x)} ${m(x)}`).join(', ')}${noSn.length > 4 ? ' …' : ''}`,
        go: '/stock?f=noserial',
      });
    }
    let dueF = (e.followups || []).filter((f) => f.status === 'open' && f.due <= NOW());
    if (dueF.length) {
      t.push({
        lvl: 'warn',
        t: `${dueF.length} follow-up${dueF.length === 1 ? '' : 's'} due`,
        d: dueF
          .slice(0, 3)
          .map((f) => `${l(f.party).name} · ${f.note}`)
          .join(' · '),
        go: '/followups',
      });
    }
    (e.jobs || [])
      .filter((j) => ['Pending', 'At shop'].includes(j.status) && daysBetween(j.date, NOW()) > 7)
      .forEach((j) =>
        t.push({ lvl: 'info', t: `Repair open ${daysBetween(j.date, NOW())} days · ${j.id}`, d: `${api.uname(api.U(j.unit))} · ${j.shop || j.status}`, go: '/stock?f=repair' })
      );
    if (money().below)
      t.push({
        lvl: 'crit',
        t: `Money now is below zero: − ${inr(-money().total)}`,
        d: 'More went out than there was. Probably money received is not entered, or a payment is entered twice.',
        go: '/banking',
      });
    // only for those who compare with the statement of the bank
    if ((e.bankChecks || []).length) {
      let days = daysBetween([...e.bankChecks].sort((a, b) => b.at.localeCompare(a.at))[0].at.slice(0, 10), NOW());
      if (days > 31) t.push({ lvl: 'info', t: `Not checked with the bank for ${days} days`, d: 'Download the statement from net banking and upload it: Cash & Bank → Bank check.', go: '/banking?view=check' });
    }
    if (Se().length && !money().below && Ce() < e_settings.minCash) {
      t.push({
        lvl: 'warn',
        t: 'Money now is low',
        d: `${inr(Ce())} is below ${inr(e_settings.minCash)}. Collect from the dealers who are due.`,
        go: '/receipts',
      });
    }
    let f2 = (id) => c2(e.sales, id);
    let f = a(n);
    let p = daysBetween(f.start, NOW()) + 1;
    if (daysBetween(NOW(), f.end) <= 3) {
      t.push({
        lvl: 'info',
        t: `Salary due on ${+f.end.slice(8)} ${s(shiftPeriod(n, 1)).slice(0, 3)} — ${o(n)} closes`,
        d: `Net pay ${inr(y(be(n), (e) => e.balance))}. Check the sheet, approve it, then press “Pay all”.`,
        go: '/payroll',
      });
    }
    let h = shiftPeriod(n, -1);
    let g = y(be(h), (e) => e.balance);
    if (g > 0 && p <= 10) {
      t.push({
        lvl: 'warn',
        t: `Salary for ${o(h)} not fully paid`,
        d: `${inr(g)} balance. Open Payroll and press “Pay all”.`,
        go: '/payroll',
      });
    }
    if (p === 1 || p === 25 || p === 20) {
      let e = be(n).filter((e) => e.items < e.sal.target);
      if (e.length) {
        t.push({
          lvl: 'info',
          t: `Purchase target, day ${p} of ${s(n)}`,
          d: e.map((e) => `${e.st.name} ${e.items}/${e.sal.target}`).join(' · '),
          go: '/staff-profit',
        });
      }
    }
    let noPhone = !companyPhone(e_settings);
    if (!e_settings.address || noPhone) {
      t.push({
        lvl: 'warn',
        t: `Company ${[!e_settings.address && 'address', noPhone && 'phone'].filter(Boolean).join(' and ')} not entered`,
        d: e_settings.phone && noPhone ? 'The number there is the one of the demo, so it is not printed. Enter the real one in Settings → Company.' : 'It is printed on every bill. Enter it in Settings → Company.',
        go: '/settings#company',
      });
    }
    if (!e_settings.gstin) {
      t.push({
        lvl: 'warn',
        t: 'GST number of the company not entered',
        d: 'GST bills cannot be made until it is in Settings → Company.',
        go: '/settings#company',
      });
    }
    (e.notes || [])
      .filter((x) => x.kind === 'credit' && !x.units?.length && x.status !== 'cancelled' && !x.checkedPrice)
      .forEach((x) => {
        let inv = f2(x.invoice);
        if (!inv || !v(inv) || k(inv) > 0.5 || !inv.lines.some((l) => !D(inv, l))) return;
        t.push({
          lvl: 'warn',
          t: `The whole bill was reduced, but the item is still “sold” · ${x.id}`,
          d: `${billName(inv)}: did the goods come back? Then change it to a sales return.`,
          go: `/sales?open=${encodeURIComponent(inv.id)}`,
        });
      });
    ie()
      .filter((x) => !x.eway && x.status !== 'delivered' && O(x) > (+e_settings.ewayAbove || 50000))
      .forEach((x) =>
        t.push({ lvl: 'info', t: `E-way bill needed · ${billName(x)}`, d: `Goods worth ${inr(O(x))} — make the e-way bill before they move`, go: `/sales?open=${encodeURIComponent(x.id)}` })
      );
    let noKyc = ae().filter((x) => x.kycSkip && !x.kycSkip.addedLater && !kycOn(x.contact));
    if (noKyc.length) {
      t.push({ lvl: 'warn', t: `${noKyc.length} purchase${noKyc.length === 1 ? '' : 's'} without seller ID`, d: noKyc.slice(0, 3).map((x) => `${x.id} · ${l(x.contact).name}`).join(' · '), go: '/bills?f=kyc' });
    }
    let waiting = (e.changes || []).filter((x) => x.status === 'pending');
    if (waiting.length) {
      t.push({ lvl: 'warn', t: `${waiting.length} approval${waiting.length === 1 ? '' : 's'} waiting`, d: waiting.slice(0, 3).map((x) => `${x.label} · ${x.ref || x.id}`).join(' · '), go: '/approvals' });
    }
    return t;
  }
  function Le(t, n) {
    t = (t || '').toLowerCase().trim();
    let r = e.units
      .map((e) => ({
        u: e,
        pb: d(e.pb),
      }))
      .filter(
        (e) =>
          e.pb &&
          v(e.pb) &&
          e.u.price != null && // another team's price is hidden from staff
          ((n && e.u.item === n) || (!n && t && `${m(e.u)} ${e.u.cat} ${h(e.u)}`.toLowerCase().includes(t)))
      )
      .sort((e, t) => t.pb.date.localeCompare(e.pb.date))
      .slice(0, 10);
    let i = r
      .map((e) => e.u)
      .filter((e) => e.sale)
      .map((e) => ({
        u: e,
        s: f(e.sale),
      }))
      .filter((e) => e.s)
      .sort((e, t) => t.s.date.localeCompare(e.s.date))[0];
    return {
      rows: r,
      lastSell: i
        ? {
            price: i.s.lines.find((e) => e.unit === i.u.id)?.price,
            date: i.s.date,
            to: l(i.s.contact).name,
          }
        : null,
    };
  }
  // ---- v3: documents, bill status, locations, ageing ----
  let docsOf = (pb, unit) =>
    (e.docs || []).filter((d) => d.status !== 'removed' && d.pb === pb && (unit === undefined || !d.unit || d.unit === unit));
  let billStatusOf = (unit) => {
    if (!unit) return 'pending';
    // the seller's own shop bill, or the warranty card with it
    if (docsOf(unit.pb, unit.id).some((d) => ['bill', 'warranty'].includes(d.type))) return 'received';
    return unit.billStatus === 'none' ? 'none' : 'pending';
  };
  let kycOf = (contact) => (e.docs || []).filter((d) => d.contact === contact && d.status !== 'removed' && ['aadhaar_front', 'aadhaar_back', 'pan', 'other_id'].includes(d.type));
  /** Units still with us whose original bill is not collected — the one count used on every screen. */
  let unitsWithoutBill = () => De().concat(e.units.filter((x) => ['incoming', 'damaged'].includes(x.status))).filter((x) => billStatusOf(x) === 'pending');
  /** Units still with us that have only a temporary number (MX-26-0001). */
  let serialPending = () => e.units.filter((x) => x.noSerial && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(x.status));
  let originalBill = (unit) => docsOf(unit.pb, unit.id).find((d) => d.type === 'bill')?.original || null;
  let AGE_BUCKETS = [
    ['0–7 days', 0, 7],
    ['8–15 days', 8, 15],
    ['16–30 days', 16, 30],
    ['30+ days', 31, Infinity],
  ];
  let stockAgeing = () => {
    let list = e.units.filter((x) => ['in_stock', 'at_dealer', 'damaged'].includes(x.status));
    return AGE_BUCKETS.map(([label, lo, hi]) => {
      let units = list.filter((x) => {
        let a = ke(x);
        return a >= lo && a <= hi;
      });
      return { label, lo, hi, units, count: units.length, value: y(units, C) };
    });
  };
  /** Which models sell fastest (and at what margin) over the last `days`. */
  let fastMovers = (days = 90) => {
    let from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    let rows = {};
    ie()
      .filter((s) => s.date >= from)
      .forEach((s) =>
        s.lines
          .filter((l) => !D(s, l))
          .forEach((l) => {
            let x = u(l.unit);
            if (!x) return;
            let key = h(x) || `${x.brand} ${x.model}`;
            let r = (rows[key] ||= { key, name: `${x.brand} ${x.model}`, cat: x.cat, sold: 0, revenue: 0, profit: 0, days: 0 });
            let pb = d(x.pb);
            r.sold += 1;
            r.revenue += l.price;
            r.profit += re(s, l);
            r.days += pb ? Math.max(0, daysBetween(pb.receivedOn || pb.date, s.date)) : 0;
          })
      );
    let stock = {};
    De().forEach((x) => {
      let key = h(x) || `${x.brand} ${x.model}`;
      stock[key] = (stock[key] || 0) + 1;
    });
    return Object.values(rows)
      .map((r) => ({ ...r, avgDays: r.sold ? r.days / r.sold : 0, marginPct: r.revenue ? (r.profit / r.revenue) * 100 : 0, inStock: stock[r.key] || 0 }))
      .sort((a, b) => b.sold - a.sold || a.avgDays - b.avgDays);
  };
  let api = {
    RULES: t,
    pOf: n,
    /** Salary advances of one person in a salary month. */
    advancesIn: (id, period) => (e.advances || []).filter((x) => x.staff === id && x.status !== 'cancelled' && n(x) === period).sort((a, b) => a.date.localeCompare(b.date)),
    pDate: r,
    curPeriod: i,
    pRange: a,
    pName: o,
    pShort: s,
    byId: c,
    C: l,
    U: u,
    P: d,
    SL: f,
    item: p,
    uname: m,
    skuOf: h,
    staffName: g,
    userName: _,
    /** The number people know a bill by: MRC-386 (sale) or MX-442 (purchase) for the bills that carry the sheet's number. */
    /** The number of one item for its whole life: that of its purchase bill, MX-443 (MX-460-2 when the bill has more items). */
    mx: (x) => itemNo(e, typeof x === 'string' ? u(x) : x),
    /** Serial as people read it. An item without one has only an inside code, which is never shown. */
    sn: (x) => (!x ? '' : x.noSerial ? 'No serial yet' : x.serial || ''),
    /** "MX-435 · SN123", "MX-450 · No serial yet": how an item is named in a list or a question. */
    tag: (x) => ((x = typeof x === 'string' ? u(x) : x) ? [itemNo(e, x), x.noSerial ? 'No serial yet' : x.serial].filter(Boolean).join(' · ') : ''),
    billNo: (id) => (f(id) ? billName(f(id)) : d(id) ? buyName(d(id)) : id || ''),
    live: v,
    docPaid: b,
    pbPaid: x,
    unitPaid: S,
    unitCost: C,
    repairCost,
    docsOf,
    billStatusOf,
    originalBill,
    serialPending,
    /** '' or the number of the proforma that keeps this unit on hold. */
    onHold: (u) => (!['in_stock', 'at_dealer'].includes(u?.status) ? '' : e.reserved ? e.reserved[u.id] || '' : (heldUnits ||= holds(e)).byUnit.get(u.id) || ''),
    holdsNow: () => (heldUnits ||= holds(e)),
    kycOf,
    unitsWithoutBill,
    stockAgeing,
    fastMovers,
    saleTotal: O,
    saleNet: k,
    saleCost: A,
    saleProfit: j,
    saleDue: ee,
    openDue,
    openOwe,
    openDueAll,
    openOweAll,
    holdOf: te,
    pbDue: ne,
    notesOf: w,
    creditsOf: T,
    debitsOf: E,
    isReturned: D,
    overdueDays: oe,
    taxed: de,
    lineProfit: re,
    sales: ie,
    purchases: ae,
    isInterState: se,
    /** The SKU of a unit with the old codes of its item, for every search box. */
    skuWords: (x) => codesOf((x && p(x.item)) || x).join(' '),
    posOf,
    saleInter,
    gstNet,
    gstCollected,
    gstCollectedDue,
    gstMargin: ce,
    gstFull: le,
    gstOf: ue,
    contractLabel: fe,
    pbStatus: pe,
    salePay: me,
    saleState,
    gstMarginNet,
    noteGst,
    paySign,
    pbNet,
    purchaseReturnsOf: pReturns,
    months: he,
    bookMonths,
    rangePL: (from, to) => Te({ from, to }),
    today: NOW,
    payroll: be,
    payrollLine: ye,
    staffLedger,
    workingDays,
    salaryAt: _e,
    activeStaff: ge,
    cashEntries: Se,
    closing: Ce,
    /** False in a new book, where no money has been entered yet. */
    hasMoney: () => Se().length > 0,
    openingMoney,
    money,
    accountStatement,
    moneyBy,
    /** How a payment, expense … was paid: Cash, Bank or UPI. */
    acctOf: (x) => (x && (x.acct || x.mode) ? howLabel(acctRec(x.acct, x.mode)?.kind, x.mode) : ''),
    monthPL: Te,
    yearPL: Ee,
    stockUnits: De,
    incomingUnits: Oe,
    unitAge: ke,
    position: je,
    personName,
    staffPerf: Fe,
    alerts: Ie,
    priceHistory: Le,
    ledger: Ae,
  };
  Object.assign(api, attachCapital(e, api));
  Object.assign(api, attachDues(e, api));
  Object.assign(api, attachMoves(e, api));
  return Object.assign(api, attachProfit(e, api));
}
