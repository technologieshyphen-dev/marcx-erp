// The one daily price list. Every item (SKU) has one line: buying rate from–to, wholesale price, retail price.
//   · the owner changes it (Prices page, Excel or the linked Google Sheet), everybody else only reads it
//   · the wholesale price is sent only to the owner, the admins and the logins that were allowed to see it
//   · the purchase bill compares the agreed price with it, a sale takes its price from it
import { addItem } from './actions.js';
import { CATEGORIES, categoryOf, findBySku, makeSku } from './catalog.js';
import { TODAY, indiaDate } from './format.js';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const byId = (list, id) => (list || []).find((r) => r.id === id);
export const PRICE_FIELDS = ['min', 'max', 'wholesale', 'retail'];
export const PRICE_LABELS = { min: 'Buying rate from', max: 'Buying rate up to', wholesale: 'Wholesale price', retail: 'Retail price' };
/** Changed days that are kept on each line. Every single change is in the audit log and in the backups as well. */
export const KEEP_DAYS = 200;

export const priceId = (item) => `PL-${item}`;
const live = (r) => r.status !== 'cancelled' && !r.hidden;
/** Lines made before the one list existed: for a team, a condition or one person. They still count where they are more exact. */
const special = (r) => !!(r.team || r.staff || r.cond);

/** The line of an item in the daily list, or null. */
export const dayPrice = (e, item) => (e.priceList || []).find((r) => r.item === item && live(r) && !special(r)) || null;

/** All prices of an item for one person: { min, max, wholesale, retail, rec }. 0 = not entered. */
export function pricesFor(e, { item, cond = '', team = '', staffId = '' }) {
  const rows = (e.priceList || []).filter((r) => r.item === item && live(r));
  const pick = (list) => list.find((r) => r.cond && r.cond === cond) || list.find((r) => !r.cond);
  const base = rows.find((r) => !special(r)) || null;
  const own = (staffId && pick(rows.filter((r) => r.staff === staffId))) || (team && pick(rows.filter((r) => !r.staff && r.team === team))) || null;
  const buy = own && +own.max > 0 ? own : base && +base.max > 0 ? base : null;
  const sell = rows.filter((r) => special(r) && !r.staff && +r.retail > 0 && (!r.cond || r.cond === cond));
  return {
    min: +buy?.min || 0,
    max: +buy?.max || 0,
    buy,
    wholesale: +base?.wholesale || 0,
    retail: +base?.retail || +(sell.find((r) => r.team === team) || sell[0])?.retail || 0,
    rec: base,
  };
}

const clean = (v) => {
  const n = Math.round((+String(v ?? '').replace(/[₹,\s]/g, '') || 0) * 100) / 100;
  assert(n >= 0, 'A price cannot be below zero');
  return n;
};
const priceOf = (r) => Object.fromEntries(PRICE_FIELDS.map((k) => [k, +r?.[k] || 0]));
export const samePrices = (a, b) => PRICE_FIELDS.every((k) => (+a?.[k] || 0) === (+b?.[k] || 0));

/** Saves the prices of one item. Fields that are not given stay as they are. → { id, changed, was, now } */
export function setPrice(e, { item, note, ...t }, by = '', at = new Date().toISOString()) {
  const it = byId(e.items, item);
  assert(it, 'Pick the item (SKU) first');
  const old = dayPrice(e, item);
  const was = priceOf(old);
  const now = Object.fromEntries(PRICE_FIELDS.map((k) => [k, t[k] === undefined ? was[k] : clean(t[k])]));
  if (now.min && !now.max) now.max = now.min;
  assert(!now.max || now.min <= now.max, `${it.sku}: “from” cannot be more than “up to”`);
  const text = note === undefined ? old?.notes || '' : String(note || '').trim();
  if (old && samePrices(was, now) && text === (old.notes || '')) return { id: old.id, changed: false, was, now };
  assert(old || PRICE_FIELDS.some((k) => now[k]), 'Enter at least one price');
  const day = indiaDate(new Date(at));
  const rec = { item, sku: it.sku, name: `${it.brand} ${it.model}`, team: '', staff: '', cond: '', ...now, notes: text, from: day, by, updatedAt: at };
  if (!old) {
    (e.priceList ||= []).push({ id: priceId(item), ...rec });
    return { id: priceId(item), changed: true, was: null, now };
  }
  // one line for each day: what was changed twice on one day keeps the last price of that day
  if (old.from !== day && !samePrices(was, now)) old.history = [...(old.history || []), { ...was, from: old.from, by: old.by, at: old.updatedAt }].slice(-KEEP_DAYS);
  Object.assign(old, rec);
  return { id: old.id, changed: true, was, now };
}

/** "Add new item" on the Prices page: the item goes into Items (models) too, so it can be bought and searched at once. */
export function addPricedItem(e, t, by) {
  const item = addItem(e, { cat: t.cat, brand: t.brand, model: t.model, sku: t.sku });
  if (PRICE_FIELDS.some((k) => +t[k] > 0)) setPrice(e, { item, ...Object.fromEntries(PRICE_FIELDS.map((k) => [k, t[k]])) }, by);
  return item;
}

/** Every item of the list, with or without stock and with or without a price. */
export function priceRows(e) {
  const stock = {};
  for (const u of e.units || []) if (['in_stock', 'at_dealer'].includes(u.status)) stock[u.item] = (stock[u.item] || 0) + 1;
  const by = new Map((e.priceList || []).filter((r) => live(r) && !special(r)).map((r) => [r.item, r]));
  return (e.items || [])
    .filter((i) => !i.deleted)
    .map((i) => ({ id: i.id, item: i, rec: by.get(i.id) || null, ...priceOf(by.get(i.id)), stock: stock[i.id] || 0 }))
    .sort((a, b) => CATEGORIES.findIndex((c) => c.key === a.item.cat) - CATEGORIES.findIndex((c) => c.key === b.item.cat) || `${a.item.brand} ${a.item.model}`.localeCompare(`${b.item.brand} ${b.item.model}`, undefined, { numeric: true }));
}

/** The price of an item day by day, newest first. */
export const priceDays = (rec) => (rec ? [{ ...priceOf(rec), from: rec.from, by: rec.by, at: rec.updatedAt }, ...[...(rec.history || [])].reverse()] : []);

// ---- Excel and Google Sheet ---------------------------------------------------------------------------------------------
export const PRICE_COLUMNS = ['SKU', 'Category', 'Brand', 'Model', 'Buying min', 'Buying max', 'Wholesale', 'Retail', 'Updated on', 'By'];
const HEAD = [
  ['sku', /^(sku|short ?code|code|item code)$/],
  ['cat', /^category$/],
  ['brand', /^brand$/],
  ['model', /^(model|model ?\/ ?spec|spec|name|item)$/],
  ['min', /^(min|buying ?min|buy ?min|buy from|buying rate ?min|buying rate from|from)$/],
  ['max', /^(max|buying ?max|buy ?max|buy up ?to|buying rate ?max|buying rate up to|up to)$/],
  ['wholesale', /^(wholesale|wholesale ?price|whole ?sale( selling)? ?price|dealer ?price)$/],
  ['retail', /^(retail|retail ?price|retail selling price|selling ?price)$/],
];
const headKey = (h) => HEAD.find(([, re]) => re.test(String(h || '').trim().toLowerCase().replace(/[₹()]/g, '').replace(/\s+/g, ' ').trim()))?.[0] || '';
/** Table with a header row → rows { sku, cat, brand, model, min, max, wholesale, retail }. A column that is missing stays undefined. */
export function readPriceTable(table) {
  const at = (table || []).findIndex((r) => (r || []).some((c) => headKey(c) === 'sku'));
  assert(at >= 0, 'The file has no column “SKU”. Download the list first and use the same columns');
  const keys = table[at].map(headKey);
  return table
    .slice(at + 1)
    .map((r, i) => ({ row: at + i + 2, ...Object.fromEntries(keys.map((k, n) => [k, r?.[n]]).filter(([k]) => k)) }))
    .filter((r) => String(r.sku ?? '').trim() || (String(r.brand ?? '').trim() && String(r.model ?? '').trim()))
    .map((r) => ({ ...r, sku: String(r.sku ?? '').trim(), cat: String(r.cat ?? '').trim(), brand: String(r.brand ?? '').trim(), model: String(r.model ?? '').trim() }));
}
/** The item of a row: an old one by its SKU, or a new one made from category, brand and model. */
function itemOfRow(e, r) {
  const found = r.sku && findBySku(e.items, r.sku);
  if (found) {
    if (found.deleted) Object.assign(found, { deleted: false, deletedReason: '', deletedAt: '' });
    return { id: found.id, isNew: false };
  }
  assert(r.brand && r.model, `${r.sku || 'Row'} is new: fill Category, Brand and Model too`);
  const cat = CATEGORIES.find((c) => [c.key, c.label].some((x) => x.toLowerCase() === r.cat.toLowerCase()));
  assert(cat || !r.cat, `${r.sku}: the category “${r.cat}” is not known (${CATEGORIES.map((c) => c.key).join(', ')})`);
  assert(cat, `${r.sku || `${r.brand} ${r.model}`} is new: fill the category too`);
  const sku = r.sku || makeSku({ cat: cat.key, brand: r.brand, model: r.model }, e.settings.brandCodes);
  const twin = findBySku(e.items, sku);
  return twin ? { id: twin.id, isNew: false } : { id: addItem(e, { cat: cat.key, brand: r.brand, model: r.model, sku }), isNew: true };
}
/** Excel → list. An item that is there already is updated by its SKU, never added twice. → { updated, added, same, errors } */
export function importPrices(e, rows, by) {
  const out = { updated: 0, added: 0, same: 0, errors: [] };
  const seen = new Set();
  for (const r of rows) {
    try {
      const { id, isNew } = itemOfRow(e, r);
      assert(!seen.has(id), 'is in the file twice, the first line was taken');
      seen.add(id);
      const given = Object.fromEntries(PRICE_FIELDS.filter((k) => r[k] !== undefined && String(r[k]).trim() !== '').map((k) => [k, r[k]]));
      const done = Object.keys(given).length ? setPrice(e, { item: id, ...given }, by) : { changed: false };
      if (isNew) out.added++;
      else if (done.changed) out.updated++;
      else out.same++;
    } catch (err) {
      out.errors.push(`Row ${r.row || '?'}${r.sku ? ` (${r.sku})` : ''}: ${err.message}`);
    }
  }
  return out;
}
/** The list as a table for Excel and the Google Sheet. `wholesale: false` leaves that column out. */
export function priceTable(e, { wholesale = true, rows = priceRows(e) } = {}) {
  const drop = wholesale ? -1 : PRICE_COLUMNS.indexOf('Wholesale');
  const cut = (r) => r.filter((_, i) => i !== drop);
  return [cut(PRICE_COLUMNS), ...rows.map((r) => cut([r.item.sku, categoryOf(r.item.cat).key, r.item.brand, r.item.model, r.min || '', r.max || '', r.wholesale || '', r.retail || '', r.rec?.from || '', r.rec?.by || '']))];
}

/**
 * Puts the Google Sheet and the list here together. `base`: what both sides had after the last sync { SKU: [min,max,wholesale,retail] }.
 * A price changed on one side goes to the other side. Changed on both sides and different: the owner chooses (`choose`: { 'SKU|field': 'sheet' | 'erp' }).
 * Changes `e`. → { fromSheet, toSheet, added, conflicts, errors, base, writeSheet }
 */
export function mergeSheet(e, rows, base = null, choose = {}, by = 'Google Sheet') {
  const key = (sku) => String(sku).trim().toUpperCase();
  const out = { fromSheet: 0, toSheet: 0, added: 0, conflicts: [], errors: [], base: {}, writeSheet: false };
  const listed = new Map();
  for (const r of rows) {
    const sku = key(r.sku || '');
    if (sku && listed.has(sku)) out.errors.push(`${r.sku} is in the sheet twice, the first line counts`);
    else listed.set(sku || `row ${r.row}`, r);
  }
  // somebody emptied the sheet or its price columns: that is a mistake, not a new price list
  const priced = Object.entries(base || {}).filter(([, v]) => v.some(Boolean));
  const gone = priced.filter(([sku]) => !PRICE_FIELDS.some((k) => +String(listed.get(sku)?.[k] ?? '').replace(/[₹,\s]/g, '') > 0));
  assert(priced.length < 6 || gone.length <= priced.length / 2, `The sheet has no prices for ${gone.length} of ${priced.length} items. Nothing was changed here. Undo it in the sheet (Ctrl+Z), then sync again`);

  for (const [name, r] of listed) {
    try {
      const { id, isNew } = itemOfRow(e, r);
      const it = byId(e.items, id);
      const sku = key(it.sku);
      const old = base?.[sku];
      const here = priceOf(dayPrice(e, id));
      const take = {};
      const next = [];
      PRICE_FIELDS.forEach((k, i) => {
        const there = r[k] === undefined ? here[k] : clean(r[k]);
        const was = old ? old[i] : undefined;
        if (there === here[k]) return next.push(there);
        const pick = choose[`${sku}|${k}`];
        if (pick === 'sheet' || (!pick && (here[k] === was || (was === undefined && !here[k])))) {
          take[k] = there;
          return next.push(there);
        }
        if (pick === 'erp' || there === was || (was === undefined && !there)) {
          out.toSheet++;
          out.writeSheet = true;
          return next.push(here[k]);
        }
        out.conflicts.push({ sku: it.sku, name: `${it.brand} ${it.model}`, field: k, sheet: there, erp: here[k] });
        return next.push(was ?? 0);
      });
      if (Object.keys(take).length && setPrice(e, { item: id, ...take }, by).changed) out.fromSheet++;
      if (isNew) {
        out.added++;
        out.writeSheet ||= !r.sku;
      }
      out.base[sku] = next;
      if (name !== sku) out.writeSheet = true;
    } catch (err) {
      out.errors.push(`Row ${r.row}: ${err.message}`);
      if (base?.[name]) out.base[name] = base[name];
    }
  }
  // items that are only here go into the sheet
  for (const r of priceRows(e)) {
    const sku = key(r.item.sku);
    if (out.base[sku] || listed.has(sku)) continue;
    out.base[sku] = PRICE_FIELDS.map((k) => r[k]);
    out.toSheet++;
    out.writeSheet = true;
  }
  return out;
}

// ---- the sale -------------------------------------------------------------------------------------------------------------
/** What the list says for a unit: the owner and the admins sell from the wholesale price, everybody else at the retail price. */
export function listPrice(e, unit, { admin = false, team = '' } = {}) {
  const p = pricesFor(e, { item: unit?.item, cond: unit?.cond, team });
  return { price: admin ? p.wholesale || p.retail : p.retail, wholesale: p.wholesale, retail: p.retail };
}
/** Lines of a sale whose price is not the one of the list: [{ unit, serial, name, list, price }] (prices as the buyer pays them). */
export function offList(e, lines, who = {}) {
  return lines
    .map((l) => {
      const u = byId(e.units, l.unit);
      const list = u ? listPrice(e, u, who).price : 0;
      return list > 0 && +l.price > 0 && Math.abs(+l.price - list) >= 1.5 ? { unit: u.id, serial: u.serial, name: `${u.brand} ${u.model}`, list, price: +l.price } : null;
    })
    .filter(Boolean);
}
export const pricedToday = (r) => r.rec?.from === TODAY;
