import { CAPITAL_KINDS, attachCapital } from './capital.js';
import { TODAY, daysBetween, inr } from './format.js';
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
export function createEngine(e) {
  // Cancelled payment records stay in the book (never deleted) but count for nothing.
  e = {
    ...e,
    pay: (e.pay || []).filter((p) => p.status !== 'cancelled'),
    // Expenses waiting for approval or voided are not in the books.
    expenses: (e.expenses || []).filter((x) => !x.status || x.status === 'ok'),
  };
  let t = e.settings.periodRules || DEFAULT_PERIOD_RULES;
  let n = (e, n = 'date') => periodOfRecord(e, t, n);
  let r = (e) => periodOf(e, t);
  let i = () => r(TODAY);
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
    return (
      t.price * net -
      C(u(t.unit)) -
      (e.exp + e.comm) * r -
      (T(e.id) -
        y(
          w(e.id).filter((e) => e.units?.length),
          (e) => e.amount
        )) *
        r *
        net +
      E(e.id) * r * net
    );
  };
  let ie = () => e.sales.filter(v);
  let ae = () => e.purchases.filter(v);
  let oe = (e) => Math.max(0, daysBetween(e.date, TODAY) - (l(e.contact).days || 15));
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
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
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
  let he = () => periodsBetween(e.settings.openingDate, TODAY, t);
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
  function ye(t, i) {
    let a = `${t.id}|${i}`;
    if (M.has(a)) {
      return M.get(a);
    }
    let o = t.joined ? r(t.joined) : r(e.settings.openingDate);
    let s = r(e.settings.openingDate) > o ? r(e.settings.openingDate) : o;
    if (i < s || (t.left && i > r(t.left))) {
      let e = {
        st: t,
        p: i,
        inactive: true,
        carryOut: 0,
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
    };
    let l = ae().filter((e) => e.staff === t.id && n(e) === i);
    let f = y(l, (e) => e.lines.length);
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
    let g = Math.round(h * c.rate + (Math.max(0, m) * (c.profitPct || 0)) / 100 + (c.bonus || 0));
    let _ = y(
      (e.leaves || []).filter((e) => e.staff === t.id && n(e) === i),
      (e) => +e.days || 0
    );
    let v = Math.max(0, _ - (e.settings.paidLeave ?? 1));
    let b = Math.round(v * ((c.basic + c.allow) / 30));
    let x = c.basic + c.allow + (c.other || 0) + g;
    let S = y(
      (e.advances || []).filter((e) => e.staff === t.id && n(e) === i),
      (e) => e.amount
    );
    let C = shiftPeriod(i, -1);
    let w = i > s ? ye(t, C).carryOut || 0 : t.openingAdvance || 0;
    let T = x - b;
    let E = S + w;
    let D = Math.max(0, T - E);
    let O = Math.max(0, E - T);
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
      leaveDays: _,
      unpaidLeave: v,
      leaveDed: b,
      gross: x,
      adv: S,
      carryIn: w,
      deduct: E,
      net: D,
      carryOut: O,
      paid: k,
      balance: Math.max(0, D - k),
      status: D === 0 ? 'Nothing due' : k >= D ? 'Paid' : k > 0 ? 'Part paid' : 'Unpaid',
    };
    M.set(a, A);
    return A;
  }
  let be = (e) =>
    ge()
      .map((t) => ye(t, e))
      .filter((e) => !e.inactive);
  let xe = (e) => (e === 'Cash' ? 'Cash' : 'Bank');
  function Se() {
    let t = [];
    let i = (e, n, i, a, o, s, c, l = {}) =>
      t.push({
        date: e,
        desc: n,
        inn: i,
        out: a,
        src: o,
        ref: s || '',
        mode: c || '',
        acct: xe(c),
        p: l.p || r(e),
        ...l,
      });
    if (e.settings.opening) {
      i(
        e.settings.openingDate,
        'Opening balance',
        e.settings.opening,
        0,
        'Opening',
        '',
        e.settings.openingMode || 'Bank'
      );
    }
    (e.capital || [])
      .filter((x) => x.status !== 'cancelled' && CAPITAL_KINDS[x.kind]?.cash)
      .forEach((x) => {
        let k = CAPITAL_KINDS[x.kind];
        let who = c(e.investors, x.who);
        i(
          x.date,
          `${k.label} · ${who?.name || '—'}${x.remark ? ` · ${x.remark}` : ''}`,
          k.cash === 'in' ? +x.amount : 0,
          k.cash === 'out' ? +x.amount : 0,
          who?.kind === 'partner' ? 'Partner' : 'Investor',
          x.id,
          x.mode || 'Bank'
        );
      });
    (e.jobs || [])
      .filter((j) => j.status === 'Done' && +j.cost > 0)
      .forEach((j) => i(j.doneOn || j.date, `Repair · ${j.id} · ${u(j.unit)?.serial || ''}${j.shop ? ` · ${j.shop}` : ''}`, 0, +j.cost, 'Stock', j.id, j.mode || 'Cash'));
    // Sale expenses (delivery, packing) and commission written on an invoice are paid out.
    ie().forEach((s) => {
      if (+s.exp > 0) i(s.date, `Sale expenses · ${s.id}`, 0, +s.exp, 'Sale', s.id, s.expMode || 'Cash');
      if (+s.comm > 0) i(s.date, `Commission · ${s.id}`, 0, +s.comm, 'Sale', s.id, s.commMode || s.expMode || 'Cash');
    });
    e.pay.forEach((e) => {
      if (e.type === 'realloc') {
        return;
      }
      if (e.type === 'refund') {
        i(e.date, `Refund to buyer · ${l(e.contact || f(e.doc)?.contact).name}`, 0, e.amount, 'Sale', e.doc, e.mode);
      } else if (e.type === 'sellerRefund') {
        i(e.date, `Refund from seller · ${l(d(e.doc)?.contact).name}`, e.amount, 0, 'Purchase', e.doc, e.mode);
      } else if (e.kind === 'out') {
        let t = d(e.doc);
        i(e.date, `Paid to seller · ${l(t?.contact).name}`, 0, e.amount, 'Purchase', e.doc, e.mode);
      } else {
        i(
          e.date,
          `Received · ${l(e.contact || f(e.doc)?.contact).name}${e.doc ? '' : ' (advance)'}`,
          e.amount,
          0,
          'Sale',
          e.doc || e.rcpt,
          e.mode
        );
      }
    });
    e.expenses.forEach((e) =>
      i(e.date, `${e.cat} · ${e.desc}`, 0, e.amount, 'Expense', e.id, e.mode, {
        p: n(e),
      })
    );
    e.credits.forEach((e) => {
      i(e.date, `Credit given · ${e.to}`, 0, e.amount, 'Credit', e.id, e.mode);
      e.returns.forEach((t) => i(t.date, `Credit returned · ${e.to}`, t.amount, 0, 'Credit', e.id, t.mode));
    });
    e.advances.forEach((e) =>
      i(e.date, `Salary advance · ${g(e.staff)}`, 0, e.amount, 'Payroll', e.id, e.mode, {
        p: n(e),
      })
    );
    (e.salPay || []).forEach((e) =>
      i(e.date, `Salary ${s(e.period)} · ${g(e.staff)}`, 0, e.amount, 'Payroll', e.id, e.mode, {
        p: e.period,
      })
    );
    t.sort((e, t) => e.date.localeCompare(t.date));
    let a = 0;
    let o = {};
    t.forEach((e) => {
      a += e.inn - e.out;
      e.bal = a;
      o[e.acct] = (o[e.acct] || 0) + e.inn - e.out;
      e.acctBal = o[e.acct];
    });
    return t;
  }
  let Ce = (e) => {
    let t = Se().filter((t) => !e || t.date <= e);
    return t.length ? t[t.length - 1].bal : 0;
  };
  let we = () => {
    let e = {
      Cash: 0,
      Bank: 0,
    };
    Se().forEach((t) => (e[t.acct] = (e[t.acct] || 0) + t.inn - t.out));
    return e;
  };
  function Te(t) {
    let r = ie().filter((e) => n(e) === t);
    let o = (e.notes || []).filter(
      (e) => e.status !== 'cancelled' && n(e) === t && f(e.invoice) && v(f(e.invoice))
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
      e.expenses.filter((e) => n(e) === t && !e.exclude),
      (e) => e.amount - (+e.gstPart || 0)
    );
    // GST on the margin (margin-scheme and Normal bills) of this period, after notes: still inside the profit.
    let marginGst = y(r.filter((e) => e.tax !== 'full'), ue) + y(o.filter((e) => f(e.invoice)?.tax !== 'full'), (e) => noteGst(e).tax);
    let b = t <= i() ? y(be(t), (e) => e.gross - e.leaveDed) : 0;
    let x = a(t);
    let S =
      t === i() ? Math.round((b * (daysBetween(x.start, TODAY) + 1)) / (daysBetween(x.start, x.end) + 1)) : b;
    let w = ae().filter((e) => n(e) === t);
    let T = y(r, ue);
    let E = y(r, (e) => ce(e).margin);
    let D = y(
      e.pay.filter((e) => e.kind === 'in' && e.type !== 'realloc' && e.type !== 'sellerRefund' && n(e) === t),
      (e) => e.amount
    );
    let k = y(
      e.pay.filter((e) => e.kind === 'out' && e.type !== 'refund' && n(e) === t),
      (e) => e.amount
    );
    let liveCap = (e.capital || []).filter((x) => x.status !== 'cancelled' && n(x) === t);
    let A = y(
      liveCap.filter((x) => x.kind === 'introduced'),
      (x) => +x.amount
    );
    let j = y(
      liveCap.filter((x) => ['withdrawn', 'drawings', 'profit_paid'].includes(x.kind)),
      (x) => +x.amount
    );
    let ee = y(
      e.expenses.filter((e) => n(e) === t && e.cat === 'Delivery'),
      (e) => e.amount
    );
    return {
      m: t,
      p: t,
      range: a(t),
      count: y(r, (e) => e.lines.length),
      invoices: r.length,
      turnover: m,
      costs: h,
      gross: m - h,
      sexp: g,
      opex: _,
      sal: S,
      delivery: ee,
      final: m - h - g - _ - S,
      bought: y(w, (e) => e.lines.length),
      boughtVal: y(w, (e) => e.total),
      gst: T,
      marginGst,
      afterGst: m - h - g - _ - S - marginGst,
      margin: E,
      marginPct: m ? ((m - h) / m) * 100 : 0,
      recv: D,
      paidSellers: k,
      invested: A,
      withdrawn: j,
      credit: l,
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
    let t = d(e.pb);
    return daysBetween(t.receivedOn || t.date, TODAY);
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
            type: e.kind === 'credit' ? (e.units?.length ? 'Sales return' : 'Credit note') : 'Debit note',
            ref: e.id,
            debit: e.kind === 'debit' ? e.amount : 0,
            credit: e.kind === 'credit' ? e.amount : 0,
          })
        );
      });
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
        ? y(c, (e) => daysBetween(d(e.u.pb).receivedOn || d(e.u.pb).date, e.s.date)) / c.length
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
        t: '3 periods of loss in a row',
        d: u.map((e) => `${s(e.m)} ${inr(e.final)}`).join(' · '),
        go: '/',
      });
    }
    c.filter((e) => e.final < 0)
      .slice(-3)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Loss in ${o(e.m)}${e.m === n ? ' (so far)' : ''}`,
          d: `Final profit ${inr(e.final)}`,
          go: '/reports',
        })
      );
    let d = je();
    if (Math.abs(d.difference) > 1) {
      t.push({
        lvl: 'warn',
        t: 'Books do not tally',
        d: `Balance check difference ${inr(d.difference)} — open Reports → Balance check`,
        go: '/reports?f=balance',
      });
    }
    ae()
      .filter((e) => e.status === 'ordered' && x(e) > 0 && daysBetween(e.date, TODAY) > e_settings.recvDays)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Paid but not received · ${e.id}`,
          d: `${l(e.contact).name} · paid ${inr(x(e))} · ${daysBetween(e.date, TODAY)} days`,
          go: '/purchases?f=incoming',
        })
      );
    e.units
      .filter((e) => e.status === 'at_dealer' && daysBetween(e.sentOn, TODAY) > e_settings.pendDays)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Price pending ${daysBetween(e.sentOn, TODAY)} days · ${e.id}`,
          d: `${m(e)} at ${l(e.dealer).name}`,
          go: '/stock?f=at_dealer',
        })
      );
    ie()
      .filter((e) => ee(e) > 0 && oe(e) > 0)
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Dealer payment overdue · ${l(e.contact).name}`,
          d: `${e.id} due ${inr(ee(e))} · ${oe(e)} days late`,
          go: '/receipts',
        })
      );
    ae()
      .filter(
        (e) => e.status === 'received' && ne(e) > 0 && daysBetween(e.date, TODAY) > e_settings.sellerDays
      )
      .forEach((e) =>
        t.push({
          lvl: 'warn',
          t: `Customer unpaid ${inr(ne(e))} · ${e.id}`,
          d: `${l(e.contact).name}, ${daysBetween(e.date, TODAY)} days after purchase`,
          go: '/purchases?f=due',
        })
      );
    De()
      .filter((e) => e.status === 'in_stock' && ke(e) > e_settings.stockDays)
      .forEach((e) =>
        t.push({
          lvl: 'info',
          t: `In stock ${ke(e)} days · ${e.id}`,
          d: m(e),
          go: '/stock',
        })
      );
    let noBill = unitsWithoutBill();
    if (noBill.length) {
      t.push({
        lvl: 'warn',
        t: `${noBill.length} unit${noBill.length === 1 ? '' : 's'} in stock without the original bill`,
        d: `Collect from the sellers: ${noBill
          .slice(0, 4)
          .map((x) => x.serial)
          .join(', ')}${noBill.length > 4 ? ' …' : ''}`,
        go: '/bills',
      });
    }
    let dueF = (e.followups || []).filter((f) => f.status === 'open' && f.due <= TODAY);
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
      .filter((j) => ['Pending', 'At shop'].includes(j.status) && daysBetween(j.date, TODAY) > 7)
      .forEach((j) =>
        t.push({ lvl: 'info', t: `Repair open ${daysBetween(j.date, TODAY)} days · ${j.id}`, d: `${m(u(j.unit) || {})} · ${j.shop || j.status}`, go: '/stock?f=repair' })
      );
    if (Se().length && Ce() < e_settings.minCash) {
      t.push({
        lvl: 'warn',
        t: 'Low cash',
        d: `Closing ${inr(Ce())} is below ${inr(e_settings.minCash)}`,
        go: '/banking',
      });
    }
    let f2 = (id) => c2(e.sales, id);
    let f = a(n);
    let p = daysBetween(f.start, TODAY) + 1;
    if (daysBetween(TODAY, f.end) <= 3) {
      t.push({
        lvl: 'info',
        t: `Salary due on ${+f.end.slice(8)} ${s(shiftPeriod(n, 1)).slice(0, 3)} — ${o(n)} closes`,
        d: `Net pay ${inr(y(be(n), (e) => e.balance))} to pay`,
        go: '/payroll',
      });
    }
    let h = shiftPeriod(n, -1);
    let g = y(be(h), (e) => e.balance);
    if (g > 0 && p <= 10) {
      t.push({
        lvl: 'warn',
        t: `Salary for ${o(h)} not fully paid`,
        d: `${inr(g)} balance`,
        go: '/payroll',
      });
    }
    if (p === 1 || p === 25 || p === 20) {
      let e = be(n).filter((e) => e.items < e.sal.target);
      if (e.length) {
        t.push({
          lvl: 'info',
          t: `Staff target status · day ${p} of ${s(n)}`,
          d: e.map((e) => `${e.st.name} ${e.items}/${e.sal.target}`).join(' · '),
          go: '/performance',
        });
      }
    }
    if (!e_settings.address || !e_settings.phone) {
      t.push({
        lvl: 'warn',
        t: `Company ${[!e_settings.address && 'address', !e_settings.phone && 'phone'].filter(Boolean).join(' and ')} not entered`,
        d: 'It is printed on every bill. Enter it in Settings → Company.',
        go: '/settings#company',
      });
    }
    if (!e_settings.gstin) {
      t.push({
        lvl: 'warn',
        t: 'Company GSTIN not entered',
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
          t: `Full credit note but the unit is still "sold" · ${x.id}`,
          d: `${inv.id} · did the goods come back? Then change it to a sales return.`,
          go: `/sales?open=${encodeURIComponent(inv.id)}`,
        });
      });
    ie()
      .filter((x) => !x.eway && x.status !== 'delivered' && O(x) > (+e_settings.ewayAbove || 50000))
      .forEach((x) =>
        t.push({ lvl: 'info', t: `E-way bill needed · ${x.id}`, d: `Goods worth ${inr(O(x))} — make the e-way bill before they move`, go: `/sales?open=${encodeURIComponent(x.id)}` })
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
    if (docsOf(unit.pb, unit.id).some((d) => d.type === 'bill')) return 'received';
    return unit.billStatus === 'none' ? 'none' : 'pending';
  };
  let kycOf = (contact) => (e.docs || []).filter((d) => d.contact === contact && d.status !== 'removed' && ['aadhaar_front', 'aadhaar_back', 'pan', 'other_id'].includes(d.type));
  /** Units still with us whose original bill is not collected — the one count used on every screen. */
  let unitsWithoutBill = () => De().concat(e.units.filter((x) => ['incoming', 'damaged'].includes(x.status))).filter((x) => billStatusOf(x) === 'pending');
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
            let key = x.sku || `${x.brand} ${x.model}`;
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
      let key = x.sku || `${x.brand} ${x.model}`;
      stock[key] = (stock[key] || 0) + 1;
    });
    return Object.values(rows)
      .map((r) => ({ ...r, avgDays: r.sold ? r.days / r.sold : 0, marginPct: r.revenue ? (r.profit / r.revenue) * 100 : 0, inStock: stock[r.key] || 0 }))
      .sort((a, b) => b.sold - a.sold || a.avgDays - b.avgDays);
  };
  let api = {
    RULES: t,
    pOf: n,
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
    live: v,
    docPaid: b,
    pbPaid: x,
    unitPaid: S,
    unitCost: C,
    repairCost,
    docsOf,
    billStatusOf,
    originalBill,
    kycOf,
    unitsWithoutBill,
    stockAgeing,
    fastMovers,
    saleTotal: O,
    saleNet: k,
    saleCost: A,
    saleProfit: j,
    saleDue: ee,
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
    payroll: be,
    payrollLine: ye,
    salaryAt: _e,
    activeStaff: ge,
    cashEntries: Se,
    closing: Ce,
    /** False in a new book, where no money has been entered yet. */
    hasMoney: () => Se().length > 0,
    accountBalances: we,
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
  return Object.assign(api, attachCapital(e, api));
}
