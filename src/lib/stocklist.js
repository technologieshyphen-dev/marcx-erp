// The items (SKUs) with what is in stock of them: for the SKU search box on the bills and for the Stock room list.
import { CATEGORIES, categoryOf } from './catalog.js';
import { tempName } from './series.js';
import { codesOf } from './sku.js';

/** Still ours and on hand (also when a dealer has it on approval). */
export const HERE = ['in_stock', 'at_dealer'];
const compact = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const nameOf = (x) => `${x?.brand || ''} ${x?.model || ''}`.trim();
const catRank = (cat) => CATEGORIES.findIndex((c) => c.key === cat);

/** Used, New box, … of these units: "Used 2 · New box 1", or only "Used" when there is one kind. */
export function condText(units) {
  const n = {};
  for (const u of units) if (u.cond) n[u.cond] = (n[u.cond] || 0) + 1;
  const list = Object.entries(n).sort((a, b) => b[1] - a[1]);
  return list.length === 1 ? list[0][0] : list.map(([k, v]) => `${k} ${v}`).join(' · ');
}

/** Every word is somewhere in the text; "vol13" also finds VOL1/3. In "voltas 1 ton" the 1 is not the 1 of 1.5. */
export function wordsIn(q0, text) {
  const q = tempName(String(q0 || '').toUpperCase());
  const t = String(text || '').toLowerCase();
  const c = compact(text);
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w, i) => {
    if (i < words.length - 1 && /^\d+(\.\d+)?$/.test(w)) return new RegExp(`(^|[^\\d.])${w.replace('.', '\\.')}(?![\\d.])`).test(t);
    return t.includes(w) || (compact(w).length > 1 && c.includes(compact(w)));
  });
}

/** One line for each SKU of the item list: { id, item, sku, name, cat, stock, conds }. `mark`: this login knows only whether there is one, not how many. */
export function skuRows(S) {
  const here = new Map();
  for (const u of S.units || []) if (HERE.includes(u.status)) here.set(u.item, [...(here.get(u.item) || []), u]);
  return (S.items || [])
    .filter((i) => !i.deleted && !i.off)
    .map((item) => {
      const units = here.get(item.id) || [];
      if (S.inStock) return { id: item.id, item, sku: item.sku || '', old: item.codes || [], name: nameOf(item), cat: categoryOf(item.cat).label, stock: S.inStock[item.id] ? 1 : 0, mark: true, conds: '', units: [] };
      return { id: item.id, item, sku: item.sku || '', old: item.codes || [], name: nameOf(item), cat: categoryOf(item.cat).label, stock: units.length, conds: condText(units), units };
    });
}

/** The SKUs somebody used last: first the ones of this login, then the newest of all bills. */
export function recentSkus(S, user, limit = 5) {
  const unit = new Map((S.units || []).map((u) => [u.id, u]));
  const at = (r) => r.enteredAt || r.date || '';
  const own = (r) => (r.enteredBy === user?.id || (user?.staffId && r.staff === user.staffId) ? 1 : 0);
  const bills = [...(S.purchases || []), ...(S.sales || [])].filter((r) => r.status !== 'cancelled').sort((a, b) => own(b) - own(a) || at(b).localeCompare(at(a)));
  const live = new Set((S.items || []).filter((i) => !i.deleted).map((i) => i.id));
  const out = [];
  for (const b of bills) {
    for (const l of b.lines || []) {
      const id = unit.get(l?.unit || l)?.item;
      if (id && live.has(id) && !out.includes(id)) out.push(id);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** The list under the box → { last: rows used last, rows: the others }. The code itself comes before the name. */
export function searchSkus(rows, q, recent = []) {
  const t = String(q || '').trim();
  const place = (r) => (recent.includes(r.id) ? recent.indexOf(r.id) : 99);
  if (!t) {
    const last = recent.map((id) => rows.find((r) => r.id === id)).filter(Boolean);
    return { last, rows: rows.filter((r) => !last.includes(r)).sort((a, b) => (b.stock > 0) - (a.stock > 0) || catRank(a.item.cat) - catRank(b.item.cat) || a.sku.localeCompare(b.sku, undefined, { numeric: true })) };
  }
  const c = compact(t);
  const rank = (r) => ([r.sku, ...(r.old || [])].some((x) => compact(x) === c) ? 0 : compact(r.sku).startsWith(c) ? 1 : compact(r.sku).includes(c) ? 2 : `${r.name} `.toLowerCase().includes(`${t.toLowerCase()} `) ? 3 : 4);
  return { last: [], rows: rows.filter((r) => wordsIn(t, `${r.sku} ${r.name} ${r.cat} ${(r.old || []).join(' ')}`)).sort((a, b) => rank(a) - rank(b) || place(a) - place(b) || b.stock - a.stock || a.sku.localeCompare(b.sku, undefined, { numeric: true })) };
}

/** Units put together by SKU: [{ key, item, sku, name, cat, units, conds }], in the order of the item list. */
export function groupBySku(S, units) {
  const items = new Map((S.items || []).map((i) => [i.id, i]));
  const groups = new Map();
  for (const u of units) {
    const item = items.get(u.item);
    const key = item?.id || u.sku || nameOf(u);
    if (!groups.has(key)) groups.set(key, { key, item: item || { id: '', sku: u.sku, cat: u.cat, brand: u.brand, model: u.model }, units: [] });
    groups.get(key).units.push(u);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, sku: g.item.sku || '', words: codesOf(g.item).join(' '), name: nameOf(g.item) || nameOf(g.units[0]), cat: categoryOf(g.item.cat).label, conds: condText(g.units) }))
    .sort((a, b) => catRank(a.item.cat) - catRank(b.item.cat) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
/** "12 days", or "3–40 days" for several units. */
export const daysText = (days) => {
  if (!days.length) return '';
  const lo = Math.min(...days);
  const hi = Math.max(...days);
  if (!hi) return 'since today';
  return lo === hi ? `${lo} ${lo === 1 ? 'day' : 'days'}` : `${lo}–${hi} days`;
};
/** The steps of the filter "Days in stock". */
export const DAY_STEPS = [['7', 'Up to 7 days', 0, 7], ['15', '8 to 15 days', 8, 15], ['30', '16 to 30 days', 16, 30], ['more', 'More than 30 days', 31, 1e6]];
