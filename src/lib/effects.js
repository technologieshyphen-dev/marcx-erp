// What a change does to the money of the business, worked out before it is saved: for the popup that asks "Are you sure?".
import { createEngine } from './engine.js';
import { inr } from './format.js';

const IN_STOCK = ['in_stock', 'at_dealer', 'incoming', 'damaged'];
/** The figures of the Home page, as a list. */
export function figures(state, eng = createEngine(state)) {
  const t = eng.totalProfit();
  const has = Object.fromEntries(t.has.map((h) => [h.id, h.amount]));
  return {
    money: Math.round(has.money || 0),
    stock: (state.units || []).filter((u) => IN_STOCK.includes(u.status)).length,
    value: Math.round(has.stock || 0),
    dealers: Math.round(has.dealers || 0),
    sellers: Math.round(-(has.sellers || 0)),
    credit: Math.round(has.credit || 0),
    profit: Math.round(t.profit),
  };
}
const NAME = { stock: 'Items in stock', value: 'Stock value', dealers: 'All dealers owe us', sellers: 'We owe all sellers', credit: 'All credit given', profit: 'Total profit' };
const MOST = 8;

const sumBy = (list, key, val) => list.reduce((m, x) => m.set(key(x), (m.get(key(x)) || 0) + val(x)), new Map());
/** Two maps of amounts → the ones that differ: [{ key, was, now }]. `was` is undefined for a new one. */
const differ = (a, b) => [...new Set([...a.keys(), ...b.keys()])].map((key) => ({ key, was: a.get(key), now: b.get(key) })).filter((x) => Math.abs((x.was || 0) - (x.now || 0)) > 0.5);
const advances = (state) => sumBy((state.pay || []).filter((p) => p.kind === 'in' && !p.doc && !p.type && p.status !== 'cancelled' && p.contact), (p) => p.contact, (p) => p.amount);
const openCredit = (state) => new Map((state.credits || []).filter((x) => x.status !== 'cancelled').map((x) => [x.id, x.amount - (x.returns || []).reduce((t, r) => t + r.amount, 0)]));

/**
 * What a save changes. `past`: this login may see the sums of the company (else only the bills it can see).
 * → { money: true|false, now: { was, now }, lines: [{ key, label, was, now }] } — only what changes, the closest first:
 *   the bill, the person, then the totals.
 */
export function effects(before, after, engineBefore, { past = true } = {}) {
  const ea = engineBefore || createEngine(before);
  const eb = createEngine(after);
  const lines = [];
  const add = (group, list) => lines.push(...list.slice(0, MOST), ...(list.length > MOST ? [{ key: `${group}-more`, label: `and ${list.length - MOST} more`, was: '', now: '' }] : []));
  const row = (key, label, was, now) => ({ key, label, was: was === undefined ? 'new' : inr(was), now: inr(now || 0) });

  const sales = (eng) => new Map(eng.sales().map((s) => [s.id, eng.saleDue(s)]));
  const buys = (eng) => new Map(eng.purchases().map((p) => [p.id, eng.pbDue(p)]));
  add('sale', differ(sales(ea), sales(eb)).map((x) => row(`sale:${x.key}`, `${(eb.SL(x.key) ? eb : ea).billNo(x.key)}, still to get`, x.was, x.now)));
  add('buy', differ(buys(ea), buys(eb)).map((x) => row(`buy:${x.key}`, `${(eb.P(x.key) ? eb : ea).billNo(x.key)}, still to pay`, x.was, x.now)));
  // more was paid than the bill is worth now: after a return or a lower price
  const back = (eng) => new Map(eng.sales().map((s) => [s.id, eng.saleState(s).refundDue]));
  const owed = (eng) => new Map(eng.purchases().map((p) => [p.id, Math.max(0, eng.pbPaid(p) - eng.pbNet(p))]));
  add('back', differ(back(ea), back(eb)).map((x) => row(`back:${x.key}`, `${(eb.SL(x.key) ? eb : ea).billNo(x.key)}, to give back to the buyer`, x.was || 0, x.now)));
  add('owed', differ(owed(ea), owed(eb)).map((x) => row(`owed:${x.key}`, `${(eb.P(x.key) ? eb : ea).billNo(x.key)}, the seller gives back`, x.was || 0, x.now)));
  if (!past) return { money: false, mine: true, lines };

  const name = (id) => eb.C(id)?.name || ea.C(id)?.name || '';
  const owes = (list) => new Map(list.map((x) => [x.k.id, x.due]));
  add('dealer', differ(owes(ea.dealersOwe()), owes(eb.dealersOwe())).map((x) => row(`dealer:${x.key}`, `${name(x.key)} owes us`, x.was || 0, x.now)));
  add('seller', differ(owes(ea.weOwe()), owes(eb.weOwe())).map((x) => row(`seller:${x.key}`, `We owe ${name(x.key)}`, x.was || 0, x.now)));
  add('advance', differ(advances(before), advances(after)).map((x) => row(`advance:${x.key}`, `Advance of ${name(x.key)}`, x.was || 0, x.now)));
  const credits = (id) => (after.credits || []).find((x) => x.id === id) || (before.credits || []).find((x) => x.id === id);
  add('credit', differ(openCredit(before), openCredit(after)).map((x) => row(`credit:${x.key}`, `Credit of ${credits(x.key)?.to || ''}`, x.was, x.now)));
  const capital = (eng, state) => new Map((state.investors || []).map((p) => [p.id, eng.capBalance(p.id)]));
  add('capital', differ(capital(ea, before), capital(eb, after)).map((x) => row(`capital:${x.key}`, `Account of ${eb.person(x.key)?.name || ''}`, x.was || 0, x.now)));

  const a = figures(before, ea);
  const b = figures(after, eb);
  for (const k of Object.keys(NAME)) if (a[k] !== b[k]) lines.push({ key: k, label: NAME[k], was: k === 'stock' ? String(a[k]) : inr(a[k]), now: k === 'stock' ? String(b[k]) : inr(b[k]) });
  return { money: a.money !== b.money, now: { was: inr(a.money), now: inr(b.money) }, lines };
}
