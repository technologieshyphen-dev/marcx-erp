// Partners' and investors' capital accounts, monthly profit sharing and the balance check.
// Plain Indian partnership terms: capital introduced, capital withdrawn, drawings, profit share
// credited, profit paid out, loss debited. Money is pooled, so an investor whose share depends on
// capital is paid on capital × days (capital-days) for the month.
import { TODAY, daysBetween } from './format.js';

export const CAPITAL_KINDS = {
  introduced: { label: 'Capital introduced', sign: 1, cash: 'in' },
  withdrawn: { label: 'Capital withdrawn', sign: -1, cash: 'out' },
  drawings: { label: 'Drawings', sign: -1, cash: 'out' },
  profit_credit: { label: 'Profit share credited', sign: 1, cash: null },
  loss_debit: { label: 'Loss share debited', sign: -1, cash: null },
  profit_paid: { label: 'Profit paid out', sign: -1, cash: 'out' },
};
/** Kinds that change the capital used for capital-days (credited profit is not capital until it is left in). */
const CAPITAL_ONLY = new Set(['introduced', 'withdrawn', 'drawings']);

const sum = (list, f) => list.reduce((a, x) => a + (f ? f(x) : x), 0);
const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/**
 * @param {object} e   the (filtered) state the engine uses
 * @param {object} api engine functions already built (monthPL, months, pRange, curPeriod, …)
 */
export function attachCapital(e, api) {
  const entries = () => (e.capital || []).filter((x) => x.status !== 'cancelled');
  const people = () => e.investors || [];
  const partners = () => people().filter((p) => p.kind === 'partner');
  const investors = () => people().filter((p) => p.kind !== 'partner');
  const person = (id) => people().find((p) => p.id === id) || { id, name: '—', kind: 'investor', terms: [] };
  const signed = (x) => (CAPITAL_KINDS[x.kind]?.sign || 0) * (+x.amount || 0);

  /** Profit split (partner id → %) in force for a period. */
  const splitAt = (period) =>
    (e.settings.profitSplits || [])
      .filter((s) => s.from <= period)
      .sort((a, b) => a.from.localeCompare(b.from))
      .pop()?.shares || {};
  /** An investor's agreed profit share in force for a period. */
  const termsAt = (p, period) =>
    (p.terms || [])
      .filter((t) => t.from <= period)
      .sort((a, b) => a.from.localeCompare(b.from))
      .pop() || null;

  const balance = (who, upto = '9999-12-31') => sum(entries().filter((x) => x.who === who && x.date <= upto), signed);
  const capitalOn = (who, date) => sum(entries().filter((x) => x.who === who && CAPITAL_ONLY.has(x.kind) && x.date <= date), signed);

  /** Running statement for one partner / investor. */
  function ledger(who, from = '', to = '9999-12-31') {
    const all = entries()
      .filter((x) => x.who === who)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    let bal = sum(all.filter((x) => x.date < from), signed);
    const opening = bal;
    const rows = all
      .filter((x) => x.date >= from && x.date <= to)
      .map((x) => {
        bal += signed(x);
        return { ...x, label: x.opening ? 'Balance before the books began' : CAPITAL_KINDS[x.kind]?.label || x.kind, credit: signed(x) > 0 ? +x.amount : 0, debit: signed(x) < 0 ? +x.amount : 0, bal };
      });
    const by = (k) => sum(all.filter((x) => x.kind === k), (x) => +x.amount);
    return {
      opening,
      rows,
      closing: bal,
      introduced: by('introduced'),
      withdrawn: by('withdrawn'),
      drawings: by('drawings'),
      credited: by('profit_credit'),
      debited: by('loss_debit'),
      paid: by('profit_paid'),
    };
  }

  /** capital × days for one person in a period, with the steps shown on screen. */
  function capitalDays(who, period) {
    const { start, end } = api.pRange(period);
    const stop = end < TODAY || period < api.curPeriod() ? end : TODAY < start ? start : TODAY;
    const changes = [...new Set(entries().filter((x) => x.who === who && CAPITAL_ONLY.has(x.kind) && x.date > start && x.date <= stop).map((x) => x.date))].sort();
    const steps = [];
    let at = start;
    for (const d of [...changes, addDays(stop, 1)]) {
      const days = daysBetween(at, d);
      if (days > 0) {
        const cap = Math.max(0, capitalOn(who, at));
        steps.push({ from: at, to: addDays(d, -1), days, capital: cap, capDays: cap * days });
      }
      at = d;
    }
    return { total: sum(steps, (s) => s.capDays), steps };
  }

  /**
   * Monthly P&L (6th → 5th period) and who gets what:
   * net profit − outside investors' shares = partners' profit, split by the % in Settings.
   */
  function monthProfit(period) {
    const pl = api.monthPL(period);
    const cats = {};
    (e.expenses || [])
      .filter((x) => !x.exclude && api.pOf(x) === period)
      .forEach((x) => (cats[x.cat] = (cats[x.cat] || 0) + x.amount - (+x.gstPart || 0)));
    const net = Math.round(pl.final);
    const everyone = [...partners(), ...investors()];
    const capDays = Object.fromEntries(everyone.map((p) => [p.id, capitalDays(p.id, period)]));
    const poolCapDays = sum(Object.values(capDays), (c) => c.total);
    const invRows = investors()
      .map((p) => {
        const t = termsAt(p, period);
        if (!t) return { p, terms: null, share: 0, how: 'No profit share agreed for this month' };
        let share = 0;
        let how = '';
        if (t.method === 'pct_profit') {
          share = net > 0 ? (net * t.pct) / 100 : 0;
          how = `${t.pct}% of net profit ${net > 0 ? '' : '(no share in a loss month)'}`;
        } else {
          const part = poolCapDays ? capDays[p.id].total / poolCapDays : 0;
          share = net > 0 ? (net * part * t.pct) / 100 : 0;
          how = `${t.pct}% × net profit × capital-days ${Math.round(capDays[p.id].total).toLocaleString('en-IN')} ÷ ${Math.round(poolCapDays).toLocaleString('en-IN')} (${(part * 100).toFixed(2)}% of the pool)`;
        }
        return { p, terms: t, share: Math.round(share), how };
      })
      .filter((r) => r.terms || balance(r.p.id) !== 0);
    const investorTotal = sum(invRows, (r) => r.share);
    const partnersProfit = net - investorTotal;
    const split = splitAt(period);
    const splitTotal = sum(Object.values(split)) || 100;
    const partnerRows = partners().map((p) => {
      const pct = split[p.id] || 0;
      const share = Math.round((partnersProfit * pct) / splitTotal);
      const { start, end } = api.pRange(period);
      const drawings = sum(entries().filter((x) => x.who === p.id && (x.kind === 'drawings' || x.kind === 'withdrawn') && x.date >= start && x.date <= end), (x) => +x.amount);
      return { p, pct, share, drawings, balance: balance(p.id, end) };
    });
    const closing = (e.closings || []).find((c) => c.id === period);
    return {
      period,
      pl,
      expensesByCat: Object.entries(cats).sort((a, b) => b[1] - a[1]),
      turnover: pl.turnover,
      cogs: pl.costs,
      saleExp: pl.sexp,
      office: pl.opex,
      otherIncome: pl.oinc,
      salaries: pl.sal,
      net,
      marginGst: pl.marginGst,
      afterGst: Math.round(pl.afterGst),
      capDays,
      poolCapDays,
      investors: invRows,
      investorTotal,
      partnersProfit,
      partners: partnerRows,
      closed: closing?.status === 'closed' ? closing : null,
      closing,
    };
  }

  /**
   * Balance check: what the business has − what it owes = partners' + investors' capital + retained profit.
   * Any difference is shown in red so it can be found and fixed.
   */
  function balanceCheck() {
    const acc = api.accountBalances();
    const cash = acc.Cash || 0;
    const bank = acc.Bank || 0;
    const owned = (e.units || []).filter((u) => ['in_stock', 'at_dealer', 'damaged'].includes(u.status));
    const stock = sum(owned, (u) => (+u.price || 0) + api.repairCost(u.id));
    let paidNotReceived = 0;
    let payables = 0;
    let sellerOwes = 0;
    api.purchases().forEach((pb) => {
      const paid = api.pbPaid(pb);
      if (pb.status === 'ordered') paidNotReceived += paid;
      else {
        const d = api.pbNet(pb) - paid;
        if (d > 0) payables += d;
        else sellerOwes += -d;
      }
    });
    let receivables = 0;
    let overpaid = 0;
    api.sales().forEach((s) => {
      const st = api.saleState(s);
      receivables += st.due;
      overpaid += st.refundDue;
    });
    const contactOpening = sum(e.contacts || [], (c) => +c.opening || 0);
    receivables += api.openDueAll();
    payables += api.openOweAll();
    // Entered as an opening balance: no money moved for these, they are part of what the business began with.
    const oldCapital = sum(entries().filter((x) => x.opening), signed);
    const oldCredit = sum((e.credits || []).filter((c) => c.opening), (c) => +c.amount || 0);
    const advancesReceived = overpaid + sum(e.pay.filter((p) => p.kind === 'in' && !p.doc && !p.type), (p) => p.amount);
    const credit = sum(e.credits || [], (c) => c.amount - sum(c.returns || [], (r) => r.amount));
    const kuri = sum((e.expenses || []).filter((x) => x.exclude), (x) => x.amount);
    const months = api.months();
    const plAll = months.map((m) => api.monthPL(m));
    const salaryCost = sum(plAll, (m) => m.sal);
    const salaryPaid = sum(e.salPay || [], (x) => x.amount) + sum(e.advances || [], (x) => x.amount);
    // Advances given before the books began are part of the opening position, not a debt of ours.
    const oldAdvance = sum(e.staff || [], (x) => +x.openingAdvance || 0);
    const salaryDue = salaryCost - salaryPaid - oldAdvance;
    const capOf = (list) => sum(list, (p) => balance(p.id));
    // The office manager gets this money without names (see server/policy.js).
    const partnersCap = capOf(partners()) + sum(entries().filter((x) => !x.who), signed);
    const investorsCap = capOf(investors());
    const profitAll = sum(plAll, (m) => m.final);
    const posted = sum(entries().filter((x) => x.kind === 'profit_credit'), (x) => +x.amount) - sum(entries().filter((x) => x.kind === 'loss_debit'), (x) => +x.amount);
    const retained = profitAll - posted;
    const opening = api.openingMoney() + contactOpening + oldAdvance + oldCredit - oldCapital;
    const assets = [
      ['Cash in hand', cash],
      ['Bank', bank],
      ['Stock at cost (in stock, at dealers, damaged)', stock],
      ['Paid to sellers, goods not received yet', paidNotReceived],
      ['Receivable from buyers / dealers', receivables],
      ['Refund due from sellers', sellerOwes],
      ['Credit given (Kadam)', credit],
      ['Salary advances (paid ahead)', Math.max(0, -salaryDue)],
      ['Non-business payments (Kuri etc.)', kuri],
    ];
    const liabilities = [
      ['Payable to sellers', payables],
      ['Advances received from buyers / dealers', advancesReceived],
      ['Salaries payable', Math.max(0, salaryDue)],
      ['GST collected on full-price GST bills, to be paid', api.gstCollectedDue()],
    ];
    const equity = [
      ["Partners' capital accounts", partnersCap],
      ["Investors' capital accounts", investorsCap],
      ['Retained profit (not yet shared)', retained],
      ['Opening balance before go-live', opening],
    ];
    const totalAssets = sum(assets, (r) => r[1]);
    const totalLiab = sum(liabilities, (r) => r[1]);
    const totalEquity = sum(equity, (r) => r[1]);
    return {
      assets,
      liabilities,
      equity,
      totalAssets,
      totalLiab,
      netAssets: totalAssets - totalLiab,
      totalEquity,
      difference: Math.round(totalAssets - totalLiab - totalEquity),
      cash: cash + bank,
      stock,
      receivables,
      payables,
      credit,
      partnersCap,
      investorsCap,
      retained,
    };
  }

  return { partners, investors, person, splitAt, termsAt, capBalance: balance, capitalOn, capLedger: ledger, capitalDays, monthProfit, balanceCheck, capitalEntries: entries };
}
