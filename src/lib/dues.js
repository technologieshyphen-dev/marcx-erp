// Who owes whom, item by item: every line says what it is for (bill or old balance, item, date, amount).
import { TODAY, daysBetween } from './format.js';
import { billName, sheetNo } from './series.js';

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

/** The lines of an old balance (from before the books began). Without lines of its own it is one line with its note. */
export function openingLines(k) {
  const total = Math.abs(+k?.opening || 0);
  if (!total) return [];
  const lines = (k.openingLines || []).filter((l) => +l.amount > 0);
  const left = Math.round((total - sum(lines, (l) => +l.amount)) * 100) / 100;
  if (!lines.length) return [{ id: '', what: k.openingNote || '', bill: '', date: '', amount: total }];
  return left > 0.5 ? [...lines, { id: '', what: 'Rest of the old balance', bill: '', date: '', amount: left }] : lines;
}

export function attachDues(e, api) {
  const NOW = () => e.asOf || TODAY;
  const uname = (id) => {
    const u = api.U(id);
    return u ? `${u.brand} ${u.model}` : '';
  };
  /** Old-balance lines with what is still open on each. Money that names no line pays the first ones first. */
  function openLinesOf(id) {
    const k = api.C(id);
    const lines = openingLines(k).map((l) => ({ ...l, paid: 0 }));
    if (!lines.length) return [];
    const pays = (e.pay || []).filter((p) => p.doc === `OPEN:${id}`);
    let free = 0;
    for (const p of pays) {
      const v = api.paySign(p) * p.amount;
      const l = p.line && lines.find((x) => x.id === p.line);
      const take = l ? Math.min(v, l.amount - l.paid) : 0;
      if (l) l.paid += take;
      free += v - take;
    }
    for (const l of lines) {
      const take = Math.min(free, l.amount - l.paid);
      l.paid += take;
      free -= take;
    }
    return lines.map((l) => ({ kind: 'old', doc: `OPEN:${id}`, line: l.id, key: l.id ? `OPEN:${id}#${l.id}` : `OPEN:${id}`, bill: l.bill || 'Old balance', what: l.what || (l.bill ? '' : 'From before the books began'), date: l.date || e.settings.openingDate, own: l.date || '', total: l.amount, paid: l.paid, due: Math.max(0, l.amount - l.paid) }));
  }
  const saleLine = (s) => ({ kind: 'bill', doc: s.id, key: s.id, bill: billName(s), what: s.lines.filter((l) => !api.isReturned(s, l)).map((l) => uname(l.unit)).join(', '), serials: s.lines.map((l) => api.U(l.unit)?.serial).filter(Boolean), date: s.date, total: api.saleNet(s), paid: api.docPaid(s.id), due: api.saleDue(s), hold: api.holdOf(s) });
  const billLine = (p) => {
    const n = sheetNo(p);
    return { kind: 'bill', doc: p.id, key: p.id, bill: n ? `${n.prefix}-${n.no}` : p.id, what: p.lines.map(uname).join(', '), date: p.date, total: api.pbNet(p), paid: api.pbPaid(p), due: api.pbDue(p) };
  };
  /** What a payment was set against, in words: "MRC-386 · Sony Bravia", "Old balance · Fridge (MRC-354)", "Advance". */
  const paidFor = (p) => {
    if (!p.doc) return 'Advance';
    if (String(p.doc).startsWith('OPEN:')) {
      const l = p.line && openLinesOf(p.doc.slice(5)).find((x) => x.line === p.line);
      return l ? `Old balance · ${l.what}${l.bill !== 'Old balance' ? ` (${l.bill})` : ''}` : 'Old balance';
    }
    const s = api.SL(p.doc);
    if (s) return [billName(s), (p.units?.length ? p.units : s.lines.map((l) => l.unit)).map(uname).join(', ')].filter(Boolean).join(' · ');
    const pb = api.P(p.doc);
    return pb ? [pb.id, pb.lines.map(uname).join(', ')].filter(Boolean).join(' · ') : p.doc;
  };
  const withDays = (l) => ({ ...l, days: Math.max(0, daysBetween(l.date, NOW())) });
  const byDate = (a, b) => (a.kind === 'old' ? 0 : 1) - (b.kind === 'old' ? 0 : 1) || a.date.localeCompare(b.date) || a.bill.localeCompare(b.bill);

  /** Every bill and old-balance line of a dealer. all: the paid ones too (to correct a receipt). */
  const dealerLines = (id, { all = false } = {}) =>
    [...(+api.C(id).opening > 0 ? openLinesOf(id) : []), ...api.sales().filter((s) => s.contact === id).map(saleLine)]
      .filter((l) => all || l.due > 0.5)
      .map(withDays)
      .sort(byDate);
  const sellerLines = (id) =>
    [...(+api.C(id).opening < 0 ? openLinesOf(id) : []), ...api.purchases().filter((p) => p.contact === id && p.status !== 'ordered').map(billLine)]
      .filter((l) => l.due > 0.5)
      .map(withDays)
      .sort(byDate);

  const people = (linesOf) =>
    (e.contacts || [])
      .map((k) => {
        const lines = linesOf(k.id);
        return { k, lines, due: sum(lines, (l) => l.due), oldest: Math.max(0, ...lines.map((l) => l.days)) };
      })
      .filter((x) => x.lines.length)
      .sort((a, b) => b.due - a.due);
  /** "Dealers owe us" / "We owe sellers": one row per person, each with its lines. */
  const dealersOwe = () => people((id) => dealerLines(id));
  const weOwe = () => people((id) => sellerLines(id));
  return { openLinesOf, paidFor, dealerLines, sellerLines, dealersOwe, weOwe };
}
