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
const NAME = { money: 'Money now', stock: 'Items in stock', value: 'Stock value', dealers: 'Dealers owe us', sellers: 'We owe sellers', credit: 'Credit given', profit: 'Total profit' };

/** → { money: true|false, lines: [{ label, was, now }] } — only what changes. */
export function effects(before, after, engineBefore) {
  const a = figures(before, engineBefore);
  const b = figures(after);
  const lines = Object.keys(NAME)
    .filter((k) => a[k] !== b[k])
    .map((k) => ({ key: k, label: NAME[k], was: k === 'stock' ? String(a[k]) : inr(a[k]), now: k === 'stock' ? String(b[k]) : inr(b[k]) }));
  return { money: a.money !== b.money, lines };
}
