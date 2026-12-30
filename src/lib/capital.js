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
  // from one capital account to another: no cash moves, the two entries belong together (`pair`)
  moved_in: { label: 'Moved in from another account', sign: 1, cash: null },
  moved_out: { label: 'Moved to another account', sign: -1, cash: null },
};
/** Kinds that change the capital used for capital-days (credited profit is not capital until it is left in). */
const CAPITAL_ONLY = new Set(['introduced', 'withdrawn', 'drawings', 'moved_in', 'moved_out']);
/** Money really put in and taken out. Profit only written to an account (credited, debited) is not in it. */
const POSTED = new Set(['profit_credit', 'loss_debit']);

/** The four kinds of capital account. Only partners share the final profit; only outside investors get a share of their own. */
export const GROUPS = {
  partner: { label: 'Partners', one: 'Partner', hint: 'They share the final profit by %' },
  investor: { label: 'Outside investors', one: 'Outside investor', hint: 'They get a share of the profit made with their money: typed by hand, or a fixed %' },
  separate: { label: 'Separate accounts', one: 'Separate account', hint: 'Can be taken back any time. No profit share' },
  company: { label: 'Company money', one: 'Company money', hint: 'Belongs to the company. No profit share' },
};
/** Usual rates of an outside investor (any other % can be typed). */
export const INVESTOR_RATES = [12, 13, 14, 16, 18];
/** What the money would earn a year: shown side by side on the investor's page. */
export const YEAR_RATES = [10, 12, 16, 18];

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
  const NOW = () => e.asOf || TODAY;
  const entries = () => (e.capital || []).filter((x) => x.status !== 'cancelled');
  const people = () => e.investors || [];
  const partners = () => people().filter((p) => p.kind === 'partner');
  const investors = () => people().filter((p) => p.kind !== 'partner');
  const plain = (n) => String(n || '').toLowerCase().split('(')[0].trim();
  /** Which partner this account is a part of ("Momi card" → Momi), or ''. */
  const ownerOf = (p) => (p.kind === 'partner' ? '' : p.of !== undefined ? p.of : p.group ? '' : partners().find((q) => plain(p.name) === `${plain(q.name)} card`)?.id || '');
  /** partner · investor · separate · company. Chosen by the owner; until then it is read from the name. */
  const groupOf = (p) => (p.kind === 'partner' || ownerOf(p) ? 'partner' : p.group || (/\bcompany\b|\bkuri\b/i.test(p.name) ? 'company' : /^extra\b/i.test(p.name) ? 'separate' : 'investor'));
  /** The account itself and the accounts that belong to it. */
  const withParts = (id) => [id, ...people().filter((p) => ownerOf(p) === id).map((p) => p.id)];
  const outside = () => people().filter((p) => groupOf(p) === 'investor');
  /** Money put in less money taken out (withdrawals, drawings, profit paid), without profit that is only credited. */
  const putIn = (ids) => sum(entries().filter((x) => (!ids || ids.includes(x.who)) && !POSTED.has(x.kind)), signed);
  /** Each group with its accounts; a partner's own part-accounts are counted with the partner. */
  const capitalGroups = () => {
    const rows = people()
      .filter((p) => !ownerOf(p))
      .map((p) => {
        const ids = withParts(p.id);
        return { p, group: groupOf(p), ids, parts: ids.slice(1).map((id) => ({ p: person(id), putIn: putIn([id]), balance: balance(id) })), putIn: putIn(ids), balance: sum(ids, (id) => balance(id)) };
      });
    const list = Object.entries(GROUPS).map(([id, g]) => {
      const mine = rows.filter((r) => r.group === id);
      return { id, ...g, rows: mine, putIn: sum(mine, (r) => r.putIn), balance: sum(mine, (r) => r.balance) };
    });
    // entries without a name (the office manager's copy of the book)
    const noName = putIn() - sum(list, (g) => g.putIn);
    return { list, putIn: putIn(), balance: sum(list, (g) => g.balance), noName };
  };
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

  /** Running statement for one account, or for several accounts of one person together. */
  function ledger(who, from = '', to = '9999-12-31') {
    const ids = Array.isArray(who) ? who : [who];
    const all = entries()
      .filter((x) => ids.includes(x.who))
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

  /**
   * The balance of an account (or of several together) on every day from–to, for "what would this money earn".
   * → { days, total: Σ balance × 1 day, average, steps: [{ from, to, days, balance }], since: the day the first money came }
   */
  function balanceDays(who, from, to) {
    const ids = Array.isArray(who) ? who : [who];
    const mine = entries().filter((x) => ids.includes(x.who)).sort((a, b) => a.date.localeCompare(b.date));
    const first = mine.find((x) => ['introduced', 'moved_in'].includes(x.kind));
    const steps = [];
    if (from && to && from <= to) {
      const turns = [...new Set(mine.map((x) => x.date).filter((d) => d > from && d <= to))];
      let at = from;
      for (const d of [...turns, addDays(to, 1)]) {
        const days = daysBetween(at, d);
        // money that came in on a day counts from that day, money that went out no longer
        if (days > 0) steps.push({ from: at, to: addDays(d, -1), days, balance: Math.max(0, sum(mine.filter((x) => x.date <= at), signed)) });
        at = d;
      }
    }
    const days = sum(steps, (x) => x.days);
    const total = sum(steps, (x) => x.days * x.balance);
    return { days, total, average: days ? total / days : 0, steps, since: first?.date || '', old: !!first?.opening };
  }
  /** What a balance earns in these days at a yearly rate. */
  const earnsAt = (bd, rate) => (bd.total * rate) / 100 / 365;
  /** Profit and commission paid to a partner or investor as an expense of the business. */
  const paidTo = (who) => {
    const ids = Array.isArray(who) ? who : [who];
    return (e.expenses || []).filter((x) => x.who && ids.includes(x.who) && (!x.status || x.status === 'ok')).sort((a, b) => a.date.localeCompare(b.date));
  };

  /** capital × days for one person in a period (or { start, end }), with the steps shown on screen. */
  function capitalDays(who, period) {
    const { start, end } = typeof period === 'string' ? api.pRange(period) : period;
    const stop = end < NOW() ? end : NOW() < start ? start : NOW();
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
        const byHand = (e.shares || []).some((x) => x.who === p.id && api.monthOfKey(x.key) === period && x.status !== 'cancelled' && (x.status === 'closed' || (x.fixed ?? x.handPct ?? '') !== ''));
        if (!t && !byHand) return { p, terms: null, share: 0, how: 'Written by hand, nothing written yet', parts: [] };
        if (byHand || ['items', 'hand'].includes(t.method)) {
          const parts = api.sharesOf(p.id, period);
          return { p, terms: t, share: sum(parts, (x) => x.share), how: parts.length === 1 ? parts[0].how : `${parts.length} weeks, see the working`, parts };
        }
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
        return { p, terms: t, share: Math.round(share), how, parts: [] };
      })
      .filter((r) => r.terms || r.parts.length || (groupOf(r.p) === 'investor' && balance(r.p.id) !== 0));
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
    // A closed month keeps the shares it was closed with, and shows what is paid of them.
    if (closing?.status === 'closed')
      partnerRows.forEach((r) => {
        r.share = closing.figures?.shares?.[r.p.id] ?? r.share;
        r.paid = sum(entries().filter((x) => x.kind === 'profit_paid' && x.who === r.p.id && x.forMonth === period), (x) => +x.amount);
        r.toPay = Math.max(0, r.share - r.paid);
      });
    return {
      period,
      pl,
      gross: pl.gross,
      expenses: pl.sexp + pl.opex + pl.sal - pl.oinc,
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
    const plAll = api.bookMonths().map((m) => api.monthPL(m));
    const capOf = (list) => sum(list, (p) => balance(p.id));
    // The office manager gets this money without names (see server/policy.js).
    const partnersCap = capOf(partners()) + sum(entries().filter((x) => !x.who), signed);
    const investorsCap = capOf(investors());
    const profitAll = sum(plAll, (m) => m.final);
    const posted = sum(entries().filter((x) => x.kind === 'profit_credit'), (x) => +x.amount) - sum(entries().filter((x) => x.kind === 'loss_debit'), (x) => +x.amount);
    const retained = profitAll - posted;
    const opening = api.openingMoney() + contactOpening + oldCredit - oldCapital;
    const assets = [
      ['Cash in hand', cash],
      ['Bank', bank],
      ['Stock at cost (in stock, at dealers, damaged)', stock],
      ['Paid to sellers, goods not received yet', paidNotReceived],
      ['Receivable from buyers / dealers', receivables],
      ['Refund due from sellers', sellerOwes],
      ['Credit given (Kadam)', credit],
      ['Non-business payments (Kuri etc.)', kuri],
    ];
    const liabilities = [
      ['Payable to sellers', payables],
      ['Advances received from buyers / dealers', advancesReceived],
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
      opening,
      profitAll,
      parts: { cash, bank, stock, paidNotReceived, receivables, sellerOwes, credit, kuri, payables, advancesReceived, gstCollected: api.gstCollectedDue() },
    };
  }

  return { balanceDays, earnsAt, paidTo, partners, investors, outside, groupOf, ownerOf, withParts, putIn, capitalGroups, person, splitAt, termsAt, capBalance: balance, capitalOn, capLedger: ledger, capitalDays, monthProfit, balanceCheck, capitalEntries: entries };
}
