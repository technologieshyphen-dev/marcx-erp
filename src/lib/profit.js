// Total profit till today, profit of each sold item, profit of each staff member, share of each outside investor.
//
//   Total profit = what the company has now (B) − money put in now (A)
//   and the other way round: profit before the books began + the profit of every month since.
// Both ways must give the same number; a difference means that an entry is wrong.
import { TODAY, daysBetween } from './format.js';
import { shiftPeriod } from './periods.js';
import { billName } from './series.js';

const sum = (list, f) => list.reduce((a, x) => a + (f ? f(x) : x), 0);
const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
export const WEEK_RE = /^(\d{4}-\d{2})-W(\d)$/;

export function attachProfit(e, api) {
  const NOW = () => e.asOf || TODAY;
  const signedCash = { introduced: 1, withdrawn: -1, drawings: -1, profit_paid: -1 };

  // ---- total profit -------------------------------------------------------------------------------------------
  /** GST on the margin of all sales that is not paid to the government yet. */
  const marginGstDue = () => {
    const owed = sum(api.bookMonths(), (m) => api.monthPL(m).marginGst);
    const paid = sum((e.expenses || []).filter((x) => x.cat === 'GST payment'), (x) => x.amount - (+x.gstPart || 0));
    return Math.max(0, owed - paid);
  };

  function totalProfit() {
    const b = api.balanceCheck();
    const p = b.parts;
    const groups = api.capitalGroups();
    const A = api.putIn();
    const has = [
      { id: 'money', label: 'Money now', amount: p.cash },
      { id: 'credit', label: 'Credit given, still to come back', amount: p.credit },
      { id: 'dealers', label: 'Dealers owe us', amount: p.receivables },
      { id: 'stock', label: 'Stock at purchase price', amount: p.stock },
      { id: 'sellers', label: 'Still to pay sellers', amount: -p.payables },
    ];
    // Lines the owner's own formula does not know. They are shown only when there is something in them.
    const more = [
      { id: 'ordered', label: 'Paid to sellers, goods not received yet', amount: p.paidNotReceived },
      { id: 'sellerRefund', label: 'Sellers must pay us back', amount: p.sellerOwes },
      { id: 'kuri', label: 'Kuri and other payments that are not a business expense', amount: p.kuri },
      { id: 'advances', label: 'Advance received from dealers', amount: -p.advancesReceived },
      { id: 'gstCollected', label: 'GST collected on full-price bills, to pay to the government', amount: -p.gstCollected },
    ].filter((x) => Math.abs(x.amount) >= 0.5);
    const B = sum([...has, ...more], (x) => x.amount);
    const profit = B - A;

    // The second way: opening + every month.
    const cur = api.curPeriod();
    const months = api.bookMonths().map((m) => ({ m, final: api.monthPL(m).final, closed: (e.closings || []).some((c) => c.id === m && c.status === 'closed') }));
    const opening = b.opening;
    const before = opening + sum(months.filter((x) => x.m < cur), (x) => x.final);
    const thisMonth = sum(months.filter((x) => x.m === cur), (x) => x.final);
    const later = sum(months.filter((x) => x.m > cur), (x) => x.final);
    const byMonths = before + thisMonth + later;
    const flow = (kind) => sum(api.capitalEntries().filter((x) => x.kind === kind), (x) => +x.amount || 0);
    const gstDue = marginGstDue();
    return {
      date: NOW(),
      A,
      groups,
      B,
      has,
      more,
      profit,
      opening,
      months,
      before,
      thisMonth,
      later,
      byMonths,
      difference: Math.round(profit - byMonths),
      drawings: flow('drawings'),
      withdrawn: flow('withdrawn'),
      profitPaid: flow('profit_paid'),
      gstDue,
      afterGst: profit - gstDue,
    };
  }

  // ---- profit of each sold item -------------------------------------------------------------------------------
  /**
   * Sale price − purchase price, item by item, for a month or { from, to }: a sale adds, a return takes it away again
   * in the month of the return, a price reduction is spread over the items of its bill.
   * The total is always the company's "Profit from sales" of the same days.
   */
  function profitRows(when) {
    const inP = typeof when === 'object' ? (x) => x.date >= when.from && x.date <= when.to : (x) => api.pOf(x) === when;
    const ex = (s, v) => (s.tax === 'full' ? (v * 100) / 118 : v);
    const rows = [];
    const row = (type, s, l, date, sale, cost, id = '') => {
      const u = api.U(l.unit);
      const pb = api.P(u?.pb);
      rows.push({ type, date, sale: s, note: id, unit: l.unit, u, pb, staff: pb?.staff || '', price: sale, cost, profit: sale - cost });
    };
    api.sales().filter(inP).forEach((s) => s.lines.forEach((l) => row('sale', s, l, s.date, ex(s, l.price), api.unitCost(api.U(l.unit)))));
    (e.notes || [])
      .filter((n) => n.status !== 'cancelled' && inP(n))
      .forEach((n) => {
        const s = api.SL(n.invoice);
        if (!s || s.status === 'cancelled') return;
        const back = n.kind === 'credit' ? n.units || [] : [];
        const lines = back.length ? s.lines.filter((l) => back.includes(l.unit)) : s.lines;
        const all = sum(lines, (l) => l.price) || 1;
        const sign = n.kind === 'credit' ? -1 : 1;
        lines.forEach((l) => row(back.length ? 'return' : 'note', s, l, n.date, (sign * ex(s, n.amount) * l.price) / all, back.length ? -api.unitCost(api.U(l.unit)) : 0, n.id));
      });
    return rows.sort((a, b) => a.date.localeCompare(b.date) || String(a.sale.id).localeCompare(String(b.sale.id)));
  }

  /** The monthly purchase target of a staff member in a month (0 = none). */
  const targetOf = (st, period) => +api.salaryAt(st, period).target || 0;
  const DAYS_ALL = { from: '0000-01-01', to: '9999-12-31' };
  /** What every staff member bought, what of it is sold with which profit, and what is still to sell. */
  function staffProfit(when, { cat = '' } = {}) {
    const inP = typeof when === 'object' ? (x) => x.date >= when.from && x.date <= when.to : (x) => api.pOf(x) === when;
    const isCat = (u) => !cat || u?.cat === cat;
    const upto = typeof when === 'object' ? when.to : api.pRange(when).end;
    const rows = profitRows(when).filter((r) => isCat(r.u));
    const bills = api.purchases();
    const list = (e.staff || []).map((st) => {
      const mine = bills.filter((b) => b.staff === st.id);
      const units = mine.filter(inP).flatMap((b) => b.lines.map((id) => ({ u: api.U(id), pb: b }))).filter((x) => x.u && isCat(x.u));
      const kept = units.filter((x) => x.u.status !== 'sent_back');
      const toSell = mine
        .filter((b) => b.date <= upto)
        .flatMap((b) => b.lines.map((id) => ({ u: api.U(id), pb: b })))
        .filter((x) => x.u && isCat(x.u) && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(x.u.status))
        .map((x) => ({ ...x, days: Math.max(0, daysBetween(x.pb.receivedOn || x.pb.date, NOW())) }));
      const own = rows.filter((r) => r.staff === st.id);
      const target = typeof when === 'string' ? targetOf(st, when) : 0;
      const bought = kept.length;
      return {
        st,
        units: kept,
        sentBack: units.length - kept.length,
        bought,
        boughtVal: sum(kept, (x) => +x.u.price || 0),
        rows: own,
        sold: own.filter((r) => r.type === 'sale').length - own.filter((r) => r.type === 'return').length,
        saleVal: sum(own, (r) => r.price),
        profit: sum(own, (r) => r.profit),
        toSell,
        toSellVal: sum(toSell, (x) => +x.u.price || 0),
        target,
        left: Math.max(0, target - bought),
        above: target ? Math.max(0, bought - target) : 0,
        pct: target ? Math.round((bought / target) * 100) : null,
      };
    });
    // items whose purchase bill has no staff
    const known = new Set((e.staff || []).map((s) => s.id));
    const lost = rows.filter((r) => !known.has(r.staff));
    const total = {
      bought: sum(list, (r) => r.bought),
      boughtVal: sum(list, (r) => r.boughtVal),
      sold: sum(list, (r) => r.sold) + lost.filter((r) => r.type === 'sale').length - lost.filter((r) => r.type === 'return').length,
      saleVal: sum(rows, (r) => r.price),
      profit: sum(rows, (r) => r.profit),
      toSell: sum(list, (r) => r.toSell.length),
      toSellVal: sum(list, (r) => r.toSellVal),
    };
    const pl = typeof when === 'object' ? api.rangePL(when.from, when.to) : api.monthPL(when);
    return { list, lost, total, company: pl.gross, same: !!cat || Math.abs(pl.gross - total.profit) < 1 };
  }

  // ---- 6-month incentive --------------------------------------------------------------------------------------
  function incentive() {
    const plan = e.settings.incentive;
    if (!plan?.from || !plan?.to || !plan.levels?.length) return null;
    const levels = [...plan.levels].sort((a, b) => a.amount - b.amount);
    const rows = profitRows({ from: plan.from, to: plan.to });
    const list = api.activeStaff().map((st) => {
      const profit = sum(rows.filter((r) => r.staff === st.id), (r) => r.profit);
      const reached = levels.filter((l) => profit >= l.amount).pop() || null;
      const next = levels.find((l) => profit < l.amount) || null;
      return { st, profit, reached, next, more: next ? next.amount - profit : 0, pct: Math.max(0, Math.min(100, (profit / levels.at(-1).amount) * 100)) };
    });
    return { ...plan, levels, list: list.sort((a, b) => b.profit - a.profit) };
  }

  // ---- outside investors: their part of the profit --------------------------------------------------------------
  /** The periods of an investor inside one month: the month itself, or its weeks (the last one can be shorter). */
  function shareKeys(who, period) {
    const { start, end } = api.pRange(period);
    if (api.termsAt(api.person(who), period)?.every !== 'week') return [{ key: period, from: start, to: end }];
    const out = [];
    for (let i = 0, at = start; at <= end; i++, at = addDays(at, 7)) out.push({ key: `${period}-W${i + 1}`, from: at, to: addDays(at, 6) < end ? addDays(at, 6) : end });
    return out;
  }
  const typed = (v) => v != null && v !== '';
  const pc = (n) => Math.round(n * 100) / 100;
  const monthOfKey = (key) => WEEK_RE.exec(key)?.[1] || key;
  const fundPart = (pb, who) => {
    const f = (pb?.fund || []).find((x) => x.who === who);
    return f && pb.total ? Math.min(1, (+f.amount || 0) / pb.total) : 0;
  };
  /** Purchases marked "paid from this investor's money". */
  const fundedBy = (who) => api.purchases().filter((pb) => fundPart(pb, who) > 0);

  /** The profit made with an investor's money in some days, before any %: from the marked items, else by capital × days. */
  function moneyProfit(who, at, rec, method) {
    const whole = method === 'pct_profit';
    if (!whole && method !== 'capital_days' && fundedBy(who).length) {
      const pl = api.rangePL(at.from, at.to);
      const other = pl.opex + pl.sal;
      const items = profitRows({ from: at.from, to: at.to })
        .filter((r) => fundPart(r.pb, who) > 0)
        .map((r) => {
          const part = fundPart(r.pb, who);
          const own = r.type === 'sale' ? ((r.sale.exp + r.sale.comm) * r.price) / (sum(r.sale.lines, (l) => l.price) || 1) : 0;
          const fair = r.type === 'sale' && pl.turnover > 0 ? (other * r.price) / pl.turnover : 0;
          return { date: r.date, type: r.type, bill: billName(r.sale), sale: r.sale.id, pb: r.pb.id, name: api.uname(r.u), serial: r.u?.serial || '', part, price: r.price * part, cost: r.cost * part, own: own * part, fair: fair * part, profit: (r.profit - own - fair) * part };
        });
      const auto = Math.round(sum(items, (i) => i.own + i.fair));
      const expenses = typed(rec?.expenses) ? +rec.expenses : auto;
      const gross = sum(items, (i) => i.price - i.cost);
      return { profit: Math.round(gross - expenses), gross, items, expenses, autoExpenses: auto, method: 'items', words: `of the profit of ${items.filter((i) => i.type === 'sale').length} item(s) bought with their money` };
    }
    const net = Math.round(api.rangePL(at.from, at.to).final);
    if (whole) return { profit: net, net, part: 1, items: [], expenses: null, method, words: 'of the whole profit of these days' };
    // Nothing is marked: the part of the period's profit their capital earned.
    const days = { start: at.from, end: at.to };
    const mine = api.capitalDays(who, days).total;
    const pool = sum([...api.partners(), ...api.investors()], (q) => api.capitalDays(q.id, days).total);
    const part = pool ? mine / pool : 0;
    return { profit: Math.round(net * part), net, part, items: [], expenses: null, method: 'capital_days', words: `× profit ${net.toLocaleString('en-IN')} × capital-days ${(part * 100).toFixed(2)}% of all capital (no items are marked)` };
  }
  /** The money an investor had in the company in these days, on average. */
  const moneyIn = (who, at) => {
    const { total, steps } = api.capitalDays(who, { start: at.from, end: at.to });
    const n = sum(steps, (x) => x.days);
    return n ? Math.round(total / n) : 0;
  };

  /**
   * The share of one investor in one of his periods, with the working.
   * By hand: the owner types the amount or the %, the other one is worked out from the profit made with their money.
   * With a fixed %: that % of it. `ofMoney` is the share in % of the money they put in.
   */
  function shareOf(who, key) {
    const p = api.person(who);
    const period = monthOfKey(key);
    const at = shareKeys(who, period).find((k) => k.key === key) || { key, from: api.pRange(period).start, to: api.pRange(period).end };
    const rec = (e.shares || []).find((x) => x.who === who && x.key === key && x.status !== 'cancelled') || null;
    const paid = rec ? sum(api.capitalEntries().filter((x) => x.share === rec.id && x.kind === 'profit_paid'), (x) => +x.amount || 0) : 0;
    const money = moneyIn(who, at);
    const base = { ...at, period, who, p, rec, closed: rec?.status === 'closed', ended: at.to < NOW(), paid, money };
    const done = (r) => ({ ...base, ofMoney: money > 0 ? pc((r.share / money) * 100) : null, ...r, toPay: base.closed ? Math.max(0, r.share - paid) : 0 });
    if (base.closed) return done({ share: +rec.amount || 0, pct: rec.pct, how: rec.how, profit: rec.profit ?? null, items: rec.items || [], expenses: rec.expenses ?? null, method: rec.method });
    const t = api.termsAt(p, period);
    const m = moneyProfit(who, at, rec, t?.method);
    const { words: rule, ...work } = m;
    if (typed(rec?.fixed) || typed(rec?.handPct)) {
      const byPct = !typed(rec.fixed);
      const ofPut = byPct && rec.pctOf === 'money';
      const share = byPct ? Math.max(0, Math.round(((ofPut ? money : m.profit) * rec.handPct) / 100)) : Math.round(+rec.fixed);
      const pct = byPct && !ofPut ? +rec.handPct : m.profit > 0 ? pc((share / m.profit) * 100) : null;
      const ofMoney = ofPut ? +rec.handPct : money > 0 ? pc((share / money) * 100) : null;
      const words = pct != null ? `${pct}% of the profit from their money` : ofMoney != null && `${ofMoney}% of the money they put in`;
      return done({ ...work, share, pct, ofMoney, basis: m.method, how: ['Entered by hand', words, rec.note].filter(Boolean).join(' · '), method: 'hand' });
    }
    if (!t || t.method === 'hand') return done({ ...work, share: 0, pct: null, basis: m.method, how: 'Not written yet', method: 'hand', waiting: true });
    const pct = +t.pct || 0;
    return done({ ...work, share: Math.max(0, Math.round(((m.net != null && m.part < 1 ? m.net * m.part : m.profit) * pct) / 100)), pct, how: `${pct}% ${rule}` });
  }
  const sharesOf = (who, period) => shareKeys(who, period).filter((k) => k.from <= NOW()).map((k) => shareOf(who, k.key));
  /** Shares that were written or closed for an outside investor. Nothing is worked out for the others. */
  const writtenShares = (who) => shareHistory(who).filter((x) => x.closed || (x.rec?.fixed ?? x.rec?.handPct ?? '') !== '');
  /** Everything one investor ever got or gets: newest first. */
  const shareHistory = (who) =>
    api
      .months()
      .filter((m) => api.termsAt(api.person(who), m) || (e.shares || []).some((x) => x.who === who && monthOfKey(x.key) === m) || (api.groupOf(api.person(who)) === 'investor' && moneyIn(who, { from: api.pRange(m).start, to: api.pRange(m).end }) > 0))
      .flatMap((m) => sharesOf(who, m))
      .reverse();

  /** Profit of the partners, month by month, with what is paid of it. */
  const partnerShares = (who) =>
    api
      .months()
      .map((m) => ({ period: m, r: api.monthProfit(m) }))
      .map(({ period, r }) => ({ period, closed: !!r.closed, ...(r.partners.find((x) => x.p.id === who) || { share: 0, pct: 0 }) }))
      .reverse();

  return { totalProfit, marginGstDue, profitRows, staffProfit, targetOf, incentive, shareKeys, shareOf, sharesOf, shareHistory, writtenShares, fundedBy, fundPart, partnerShares, monthOfKey, previousPeriod: () => shiftPeriod(api.curPeriod(), -1), DAYS_ALL, signedCash };
}
