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
  let b = (t) =>
    y(
      e.pay.filter((e) => e.doc === t),
      (e) => e.amount
    );
  let x = (e) => b(e.id);
  let S = (e) => {
    let t = d(e.pb);
    return t && t.total ? (x(t) * e.price) / t.total : 0;
  };
  let C = (t) => (t ? (e.settings.costBasis === 'paid' && S(t) > 0 ? S(t) : t.price) : 0);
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
  let j = (e) => k(e) - A(e) - e.exp - e.comm;
  let ee = (e) => (v(e) ? Math.max(0, k(e) - b(e.id)) : 0);
  let te = (e) =>
    y(
      e.lines.filter((t) => t.hold && !D(e, t)),
      (e) => e.price
    );
  let ne = (e) => (v(e) ? Math.max(0, e.total - x(e)) : 0);
  let re = (e, t) => {
    if (D(e, t)) {
      return 0;
    }
    let n = O(e) || 1;
    let r = t.price / n;
    return (
      t.price -
      C(u(t.unit)) -
      (e.exp + e.comm) * r -
      (T(e.id) -
        y(
          w(e.id).filter((e) => e.units?.length),
          (e) => e.amount
        )) *
        r +
      E(e.id) * r
    );
  };
  let ie = () => e.sales.filter(v);
  let ae = () => e.purchases.filter(v);
  let oe = (e) => Math.max(0, daysBetween(e.date, TODAY) - (l(e.contact).days || 15));
  let se = (t) => {
    let n = l(t).state;
    return !!n && n !== e.settings.state;
  };
  let ce = (e) => {
    let t = y(e.lines, (e) => C(u(e.unit)));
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
  let ue = (e) => (e.tax === 'margin' ? ce(e).tax : e.tax === 'full' ? le(e).tax : 0);
  let de = (e) => e.tax !== 'bos';
  let fe = (t) => {
    let n = c(e.contracts, t);
    return n ? `${c(e.investors, n.inv)?.name} · ${n.type}` : 'Company';
  };
  let pe = (e) => {
    let t = x(e);
    return {
      recv: e.status === 'received',
      pay: t >= e.total ? 'Paid' : t > 0 ? 'Part paid' : 'Unpaid',
    };
  };
  let me = (e) => {
    let t = b(e.id);
    return t >= k(e) ? 'Paid' : t > 0 ? 'Part paid' : 'Unpaid';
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
    e.contracts.forEach((e) =>
      i(
        e.date,
        `Investment · ${fe(e.id)}${e.remark ? ` · ${e.remark}` : ''}`,
        e.amount,
        0,
        'Investor',
        e.id,
        e.mode || 'Bank'
      )
    );
    e.withdrawals.forEach((e) =>
      i(
        e.date,
        (e.kind === 'profit' ? 'Profit paid · ' : 'Withdrawal · ') +
          fe(e.contract) +
          (e.remark ? ` · ${e.remark}` : ''),
        0,
        e.amount,
        'Investor',
        e.contract,
        e.mode
      )
    );
    e.pay.forEach((e) => {
      if (e.kind === 'out') {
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
    let s = y(r, O);
    let c = y(r, (e) => y(e.lines, (e) => C(u(e.unit))));
    let l = y(
      o.filter((e) => e.kind === 'credit'),
      (e) => e.amount
    );
    let d = y(
      o.filter((e) => e.kind === 'debit'),
      (e) => e.amount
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
      (e) => e.amount
    );
    let b = t <= i() ? y(be(t), (e) => e.gross - e.leaveDed) : 0;
    let x = a(t);
    let S =
      t === i() ? Math.round((b * (daysBetween(x.start, TODAY) + 1)) / (daysBetween(x.start, x.end) + 1)) : b;
    let w = ae().filter((e) => n(e) === t);
    let T = y(r, ue);
    let E = y(r, (e) => ce(e).margin);
    let D = y(
      e.pay.filter((e) => e.kind === 'in' && n(e) === t),
      (e) => e.amount
    );
    let k = y(
      e.pay.filter((e) => e.kind === 'out' && n(e) === t),
      (e) => e.amount
    );
    let A = y(
      e.contracts.filter((e) => n(e) === t),
      (e) => e.amount
    );
    let j = y(
      e.withdrawals.filter((e) => n(e) === t),
      (e) => e.amount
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
      margin: E,
      marginPct: m ? ((m - h) / m) * 100 : 0,
      recv: D,
      paidSellers: k,
      invested: A,
      withdrawn: j,
      credit: l,
      debit: d,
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
      .filter((e) => e.kind === 'in' && (e.contact === t || f(e.doc)?.contact === t))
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
    return {
      rows: r,
      balance: a,
      hold: o,
      advance: s,
    };
  }
  function je() {
    let t = y(e.contracts, (e) => e.amount);
    let n = y(
      e.withdrawals.filter((e) => e.kind === 'capital'),
      (e) => e.amount
    );
    let r = y(
      e.withdrawals.filter((e) => e.kind === 'profit'),
      (e) => e.amount
    );
    let i = t - n - r;
    let a = Ce();
    let o = y(e.credits, (e) => e.amount - y(e.returns, (e) => e.amount));
    let s = y(De(), C);
    let c = y(Oe(), S);
    let l =
      y(ie(), ee) -
      y(
        e.pay.filter((e) => e.kind === 'in' && !e.doc),
        (e) => e.amount
      );
    let u = y(ae(), ne);
    let d = a + o + s + c + l - u;
    return {
      capIn: t,
      capOut: n,
      profPaid: r,
      A: i,
      cash: a,
      credit: o,
      stock: s,
      transit: c,
      recv: l,
      payable: u,
      B: d,
      pl: d - i,
    };
  }
  let Me = (t, n = '', r = '9999') => {
    let i = e.contracts.filter((e) => e.inv === t);
    let a = y(
      i.filter((e) => e.date >= n && e.date <= r),
      (e) => e.amount
    );
    let o = y(
      e.withdrawals.filter((e) => i.some((t) => t.id === e.contract) && e.date >= n && e.date <= r),
      (e) => e.amount
    );
    return {
      invested: a,
      withdrawn: o,
      balance: a - o,
    };
  };
  function Ne() {
    let t = {};
    e.contracts.forEach(
      (e) =>
        (t[e.id] = {
          earned: 0,
          loss: 0,
          carry: 0,
          lines: [],
        })
    );
    ie()
      .slice()
      .sort((e, t) => e.date.localeCompare(t.date))
      .forEach((n) =>
        n.lines.forEach((r) => {
          let i = d(u(r.unit)?.pb);
          if (!i?.fund) {
            return;
          }
          let a = c(e.contracts, i.fund);
          if (!a) {
            return;
          }
          let o = t[a.id];
          let s = re(n, r);
          if (s >= 0) {
            let e = s;
            if (o.carry > 0) {
              let t = Math.min(o.carry, e);
              o.carry -= t;
              e -= t;
              o.lines.push({
                s: n,
                l: r,
                fp: s,
                inv: 0,
                note: `Recovered past loss ${inr(t)} first (R5)`,
              });
            }
            let t = (e * a.share) / 100;
            o.earned += t;
            if (e > 0) {
              o.lines.push({
                s: n,
                l: r,
                fp: e,
                inv: t,
                note: `${a.share}% of profit`,
              });
            }
          } else {
            o.loss += -s;
            o.carry += -s;
            o.lines.push({
              s: n,
              l: r,
              fp: s,
              inv: s,
              note:
                a.type === 'Mudarabah'
                  ? 'Loss reduces capital (Mudarabah)'
                  : 'Loss by capital ratio (Musharakah)',
            });
          }
        })
      );
    return t;
  }
  function Pe(t) {
    let n = Ne()[t.id];
    let r = y(
      e.withdrawals.filter((e) => e.contract === t.id && e.kind !== 'profit'),
      (e) => e.amount
    );
    let i = y(
      e.withdrawals.filter((e) => e.contract === t.id && e.kind === 'profit'),
      (e) => e.amount
    );
    let a = y(
      e.units.filter((e) => e.status !== 'sold' && e.status !== 'returned' && d(e.pb)?.fund === t.id),
      S
    );
    return {
      ...n,
      wCap: r,
      wPro: i,
      inStock: a,
      bal: t.amount - r - n.loss + n.earned - i,
    };
  }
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
    if (d.pl < 0) {
      t.push({
        lvl: 'warn',
        t: 'Company position in loss',
        d: `B − A = ${inr(d.pl)}`,
        go: '/investors',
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
    if (Ce() < e_settings.minCash) {
      t.push({
        lvl: 'warn',
        t: 'Low cash',
        d: `Closing ${inr(Ce())} is below ${inr(e_settings.minCash)}`,
        go: '/banking',
      });
    }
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
    if (!e_settings.gstin) {
      t.push({
        lvl: 'info',
        t: 'Company GSTIN not entered',
        d: 'Confirm GST registration and margin-scheme use with your CA.',
        go: '/settings',
      });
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
  return {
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
    gstMargin: ce,
    gstFull: le,
    gstOf: ue,
    contractLabel: fe,
    pbStatus: pe,
    salePay: me,
    months: he,
    payroll: be,
    payrollLine: ye,
    salaryAt: _e,
    activeStaff: ge,
    cashEntries: Se,
    closing: Ce,
    accountBalances: we,
    monthPL: Te,
    yearPL: Ee,
    stockUnits: De,
    incomingUnits: Oe,
    unitAge: ke,
    position: je,
    allocations: Ne,
    statement: Pe,
    staffPerf: Fe,
    alerts: Ie,
    priceHistory: Le,
    ledger: Ae,
    investorBalance: Me,
  };
}
