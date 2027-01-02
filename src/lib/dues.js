// Who owes whom, item by item: every line says what it is for (bill or old balance, item, date, amount).
import { TODAY, daysBetween } from './format.js';
import { billName, buyName } from './series.js';

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const r2 = (v) => Math.round((+v || 0) * 100) / 100;
/** The place of an extra charge (debit note) among the items of a bill. */
export const EXTRA = '+';
/** Money goes over the items in the order of the bill; an item the dealer disputes (on hold) is paid last. */
export const payOrder = (items) => [...items.filter((x) => !x.hold), ...items.filter((x) => x.hold)];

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
  const split = new Map();
  /**
   * What is paid and due on every item of a sale bill, and what each payment was for.
   * Money that names its items stays on them. Other money (from before items were counted, or paid with the bill) fills the
   * items in the order of the bill. Together it is always the same as on the bill.
   * → { items: [{ unit, name: 'MX-435', what, price, cut, paid, due, hold }], of: Map(payment id → { unit: amount }) }
   */
  function splitOf(s) {
    const known = split.get(s.id);
    if (known?.s === s) return known;
    const notes = api.notesOf(s.id);
    const items = s.lines
      .filter((l) => !api.isReturned(s, l))
      .map((l) => ({ unit: l.unit, name: api.mx(l.unit) || uname(l.unit), what: uname(l.unit), price: l.price, cut: 0, paid: 0, hold: !!l.hold }));
    const more = sum(notes.filter((n) => n.kind === 'debit'), (n) => n.amount);
    if (more > 0) items.push({ unit: EXTRA, name: 'Extra charge', what: notes.filter((n) => n.kind === 'debit').map((n) => n.reason).join(', '), price: more, cut: 0, paid: 0, hold: false });
    const open = (x) => Math.max(0, x.price - x.cut - x.paid);
    const own = (n) => items.find((x) => x.unit === n.item);
    const cuts = notes.filter((n) => n.kind === 'credit' && !n.units?.length);
    for (const n of cuts) if (own(n)) own(n).cut += Math.min(n.amount, own(n).price - own(n).cut);
    const pays = (e.pay || []).filter((p) => p.doc === s.id).map((p, i) => ({ p, i })).sort((a, b) => String(a.p.date).localeCompare(String(b.p.date)) || a.i - b.i).map((x) => x.p);
    const of = new Map();
    const give = (p, x, amount) => {
      const take = r2(Math.min(amount, open(x)));
      if (take <= 0) return 0;
      x.paid = r2(x.paid + take);
      const got = of.get(p.id) || of.set(p.id, {}).get(p.id);
      got[x.unit] = r2((got[x.unit] || 0) + take);
      return take;
    };
    const free = new Map();
    for (const p of pays) {
      let left = api.paySign(p) * p.amount;
      if (left <= 0) continue;
      const named = p.items ? Object.entries(p.items) : (p.units || []).map((u) => [u, Infinity]);
      for (const [unit, v] of named) {
        const x = items.find((y) => y.unit === unit);
        if (x) left = r2(left - give(p, x, Math.min(left, v)));
      }
      free.set(p, left);
    }
    // a price cut on the whole bill: from the last item upwards, where nothing was paid yet
    let common = sum(cuts.filter((n) => !own(n)), (n) => n.amount);
    for (const x of [...items].reverse()) {
      const take = Math.min(common, open(x));
      x.cut += take;
      common -= take;
    }
    for (const [p, v] of free) {
      let left = v;
      for (const x of payOrder(items)) if (left > 0) left = r2(left - give(p, x, left));
    }
    // money given back counts against the last items
    let back = Math.max(0, r2(sum(items, (x) => x.paid) - Math.max(0, api.docPaid(s.id))));
    for (const x of [...items].reverse()) {
      const take = Math.min(back, x.paid);
      x.paid = r2(x.paid - take);
      back = r2(back - take);
    }
    const out = { s, items: items.map((x) => ({ ...x, cut: r2(x.cut), due: r2(open(x)) })), of };
    split.set(s.id, out);
    return out;
  }
  const saleItems = (s) => splitOf(s).items;
  /** What one payment gave to each item: [{ unit, name: 'MX-435', what, amount }]. Empty for an advance or an old balance. */
  const payItems = (p) => {
    const s = api.SL(p.doc);
    if (!s) return [];
    const { of, items } = splitOf(s);
    return Object.entries(of.get(p.id) || {}).map(([unit, amount]) => ({ unit, name: items.find((x) => x.unit === unit)?.name || api.mx(unit), what: items.find((x) => x.unit === unit)?.what || uname(unit), amount }));
  };
  const saleLine = (s) => ({ kind: 'bill', doc: s.id, key: s.id, bill: billName(s), what: s.lines.filter((l) => !api.isReturned(s, l)).map((l) => uname(l.unit)).join(', '), items: saleItems(s), serials: s.lines.map((l) => api.U(l.unit)?.serial).filter(Boolean), date: s.date, total: api.saleNet(s), paid: api.docPaid(s.id), due: api.saleDue(s), hold: api.holdOf(s) });
  const billLine = (p) => ({ kind: 'bill', doc: p.id, key: p.id, bill: buyName(p), what: p.lines.map(uname).join(', '), items: p.lines.map((u) => ({ unit: u, name: api.mx(u), what: uname(u), price: +api.U(u)?.price || 0 })), date: p.date, total: api.pbNet(p), paid: api.pbPaid(p), due: api.pbDue(p) });
  /** What a payment was set against, in words: "MRC-441 · MX-437 Lloyd 1.5 ton", "Old balance · Fridge (MRC-354)", "Advance". */
  const paidFor = (p) => {
    if (!p.doc) return 'Advance';
    if (String(p.doc).startsWith('OPEN:')) {
      const l = p.line && openLinesOf(p.doc.slice(5)).find((x) => x.line === p.line);
      return l ? `Old balance · ${l.what}${l.bill !== 'Old balance' ? ` (${l.bill})` : ''}` : 'Old balance';
    }
    const s = api.SL(p.doc);
    const named = (units) => units.map((u) => `${api.mx(u)} ${uname(u)}`.trim()).join(', ');
    if (s) return [billName(s), named(p.type ? s.lines.map((l) => l.unit) : payItems(p).map((x) => x.unit).filter((u) => u !== EXTRA))].filter(Boolean).join(' · ');
    const pb = api.P(p.doc);
    return pb ? [buyName(pb), pb.lines.length > 1 ? named(pb.lines) : pb.lines.map(uname).join(', ')].filter(Boolean).join(' · ') : p.doc;
  };
  const withDays = (l) => ({ ...l, days: Math.max(0, daysBetween(l.date, NOW())) });
  const byDate = (a, b) => (a.kind === 'old' ? 0 : 1) - (b.kind === 'old' ? 0 : 1) || a.date.localeCompare(b.date) || a.bill.localeCompare(b.bill);

  /** Every bill and old-balance line of a dealer. all: the paid ones too (to correct a receipt). */
  const dealerLines = (id, { all = false } = {}) =>
    [...(+api.C(id).opening > 0 ? openLinesOf(id) : []), ...api.sales().filter((s) => s.contact === id).map(saleLine)]
      .filter((l) => all || l.due > 0.5)
      .map(withDays)
      .sort(byDate);
  /**
   * The same lines item by item, for "He paid": a bill with several items gives one line for each of them
   * (key "MX-451#<unit>"). `group` is the bill it belongs to.
   */
  const payLines = (id, opts) =>
    dealerLines(id, opts).flatMap((l) => {
      if (l.kind !== 'bill') return [{ ...l, group: l.key, name: l.what || l.bill }];
      const many = l.items.length > 1;
      return l.items.map((x) => ({ ...l, items: undefined, group: l.key, key: many ? `${l.doc}#${x.unit}` : l.key, unit: x.unit, name: x.name, what: x.what, total: r2(x.price - x.cut), paid: x.paid, due: many ? x.due : l.due, hold: x.hold ? x.due : 0 }));
    });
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
  return { openLinesOf, paidFor, saleItems, payItems, dealerLines, payLines, sellerLines, dealersOwe, weOwe };
}
