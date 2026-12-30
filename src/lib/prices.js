// The one daily price list. Every item (SKU) has one line: buying rate from–to, wholesale price, retail price.
//   · the owner changes it (Prices page, Excel or the linked Google Sheet), everybody else only reads it
//   · each login gets the price Hawas chose for it (Users & roles, "Price shown"): retail, wholesale or both
//   · the purchase bill compares the agreed price with it, a sale takes its price from it
import { addItem } from './actions.js';
import { CATEGORIES, categoryNamed, categoryOf } from './catalog.js';
import { TODAY, indiaDate } from './format.js';
import { brandOf, findBySku, findItem, kindOfCode, makeSku, skuProblem, suggestSku } from './sku.js';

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

/** Not active: no longer offered on a new purchase bill and not in the price list of the staff. Stock, bills and history stay. */
export function setActive(e, { item, active }) {
  const it = byId(e.items, item);
  assert(it, 'Item not found');
  if (active) delete it.off;
  else it.off = true;
  return it.id;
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
/** The columns of the template, of the download and of the Google Sheet. The last two are only for reading. */
export const PRICE_COLUMNS = ['SKU', 'Category', 'Brand', 'Model / spec', 'Variant', 'Buy min', 'Buy max', 'Wholesale price', 'Retail price', 'Active (Yes/No)', 'Notes'];
const READ_ONLY = ['Stock in hand', 'Updated on'];
const HEAD = [
  ['sku', /^(sku|short ?code|code|item code)$/],
  ['cat', /^category$/],
  ['brand', /^brand$/],
  ['model', /^(model|model ?\/ ?spec|spec|name|item)$/],
  ['variant', /^variant$/],
  ['min', /^(min|buying ?min|buy ?min|buy from|buying rate ?min|buying rate from|from)$/],
  ['max', /^(max|buying ?max|buy ?max|buy up ?to|buying rate ?max|buying rate up to|up to)$/],
  ['wholesale', /^(wholesale|wholesale ?price|whole ?sale( selling)? ?price|dealer ?price)$/],
  ['retail', /^(retail|retail ?price|retail selling price|selling ?price)$/],
  ['active', /^active( ?yes ?\/ ?no)?$/],
  ['notes', /^(notes?|remarks?)$/],
];
export const headKey = (h) => HEAD.find(([, re]) => re.test(String(h || '').trim().toLowerCase().replace(/[₹()]/g, ' ').replace(/\s+/g, ' ').trim()))?.[0] || '';
/** A column this app writes itself, now or before. Every other column of a Google Sheet belongs to the owner. */
export const ownColumn = (h) => !!headKey(h) || /^(stock in hand|updated on|by)$/i.test(String(h || '').trim());
const isExample = (r) => /^example\b/i.test(String(r.notes ?? '').trim());
/** Table with a header row → rows { row, sku, cat, brand, model, variant, min, max, wholesale, retail, active, notes }. A column that is missing stays undefined. */
export function readPriceTable(table) {
  const at = (table || []).findIndex((r) => (r || []).some((c) => headKey(c) === 'sku'));
  assert(at >= 0, 'The file has no column “SKU”. Press “Download template” and use the same columns');
  const keys = table[at].map(headKey);
  const text = (v) => String(v ?? '').trim();
  return table
    .slice(at + 1)
    .map((r, i) => ({ row: at + i + 2, ...Object.fromEntries(keys.map((k, n) => [k, r?.[n]]).filter(([k]) => k)) }))
    .map((r) => ({ ...r, sku: text(r.sku), cat: text(r.cat), brand: text(r.brand), model: text(r.model), variant: text(r.variant) }))
    .filter((r) => (r.sku || r.brand || r.model || PRICE_FIELDS.some((k) => text(r[k]))) && !isExample(r));
}
const yesNo = (v) => {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return undefined;
  if (/^(yes|y|true|1|active|aam|aama)$/.test(t)) return true;
  if (/^(no|n|false|0|illa|illai|not active)$/.test(t)) return false;
  throw new Error(`Active is Yes or No, not “${v}”`);
};
const cell = (v, label) => {
  const t = String(v ?? '').replace(/[₹,\s]/g, '');
  if (!t) return undefined;
  assert(/^-?\d+(\.\d+)?$/.test(t), `${label} “${v}” is not a number`);
  return clean(t);
};
const COLUMN = { min: 'Buy min', max: 'Buy max', wholesale: 'Wholesale price', retail: 'Retail price' };

/**
 * The preview of an import. Changes nothing.
 * → { added: [{ row, sku, cat, brand, model, variant, prices, active, notes }], changed: [{ row, item, sku, name, back, changes: [{ label, was, now }], … }], same, errors: [{ row, sku, text }] }
 */
export function checkImport(e, rows) {
  const own = e.settings.brandCodes;
  const out = { added: [], changed: [], same: 0, errors: [] };
  const seen = new Map();
  for (const r of rows) {
    try {
      const guess = { cat: categoryNamed(r.cat)?.key, brand: r.brand, model: r.model, variant: r.variant };
      if (!r.sku) {
        const s = guess.cat && r.brand && r.model ? suggestSku(guess, own) : null;
        throw new Error(`The SKU is missing${s?.sku && !s.need ? `. It could be ${s.sku}` : ''}`);
      }
      assert(!r.cat || guess.cat, `The category “${r.cat}” is not known (${CATEGORIES.map((c) => c.key).join(', ')})`);
      const sku = r.sku.toUpperCase();
      const found = findBySku(e.items, r.sku) || (skuProblem(sku) ? undefined : findItem(e.items, { ...guess, sku }, own));
      const key = found?.id || sku;
      assert(!seen.has(key), `This SKU is in the file twice (row ${seen.get(key)} too)`);
      seen.set(key, r.row);
      const prices = Object.fromEntries(PRICE_FIELDS.map((k) => [k, cell(r[k], COLUMN[k])]).filter(([, v]) => v !== undefined));
      const active = yesNo(r.active);
      const rec = found && dayPrice(e, found.id);
      const was = priceOf(rec);
      const now = { ...was, ...prices };
      if (now.min && !now.max) now.max = now.min;
      assert(!now.max || now.min <= now.max, `Buy min ${now.min} is more than Buy max ${now.max}`);
      assert(!now.wholesale || !now.retail || now.retail >= now.wholesale, `Retail price ${now.retail} is lower than the wholesale price ${now.wholesale}`);
      const notes = String(r.notes ?? '').trim();
      if (found) {
        const changes = PRICE_FIELDS.filter((k) => now[k] !== was[k]).map((k) => ({ label: COLUMN[k], was: was[k], now: now[k] }));
        if (active !== undefined && active === !!found.off) changes.push({ label: 'Active', was: found.off ? 'No' : 'Yes', now: active ? 'Yes' : 'No' });
        if (notes && notes !== (rec?.notes || '') && (rec || PRICE_FIELDS.some((k) => now[k]))) changes.push({ label: 'Notes', was: rec?.notes || '', now: notes });
        if (found.deleted) changes.push({ label: 'Deleted before', was: '', now: 'back in the list' });
        if (changes.length) out.changed.push({ row: r.row, item: found.id, sku: found.sku, name: `${found.brand} ${found.model}`, changes, prices: now, active, notes });
        else out.same++;
        continue;
      }
      const cat = guess.cat || kindOfCode(sku.split('-')[1]);
      const brand = r.brand || brandOf(sku.split('-')[0], own, e.items);
      const bad = skuProblem(sku, { cat, brand }, own);
      assert(!bad, bad);
      assert(brand, 'This is a new SKU: fill the brand');
      assert(r.model, 'This is a new SKU: fill Model / spec');
      out.added.push({ row: r.row, sku, cat, brand, model: r.model, variant: r.variant, name: `${brand} ${r.model}${r.variant ? ` ${r.variant}` : ''}`, prices: now, active, notes });
    } catch (err) {
      out.errors.push({ row: r.row, sku: r.sku, text: err.message });
    }
  }
  return out;
}
/** "Confirm import": saves what the preview showed. Lines with a mistake are left out. */
export function applyImport(e, plan, by) {
  const save = (item, x) => {
    const has = PRICE_FIELDS.some((k) => x.prices[k]);
    if (has || (x.notes && dayPrice(e, item))) setPrice(e, { item, ...x.prices, ...(x.notes ? { note: x.notes } : {}) }, by);
    if (x.active !== undefined) setActive(e, { item, active: x.active });
  };
  for (const x of plan.changed) {
    const it = byId(e.items, x.item);
    if (it.deleted) Object.assign(it, { deleted: false, deletedReason: '', deletedAt: '' });
    save(x.item, x);
  }
  for (const x of plan.added) save(addItem(e, { cat: x.cat, brand: x.brand, model: x.model, variant: x.variant, sku: x.sku }), x);
  return { updated: plan.changed.length, added: plan.added.length, same: plan.same, errors: plan.errors.map((x) => `Row ${x.row || '?'}${x.sku ? ` (${x.sku})` : ''}: ${x.text}`) };
}
export const importPrices = (e, rows, by) => applyImport(e, checkImport(e, rows), by);

/** The item of a line of the Google Sheet: an old one by its SKU, or a new one made from category, brand and model. */
function itemOfRow(e, r) {
  const own = e.settings.brandCodes;
  const cat = categoryNamed(r.cat);
  const found = findItem(e.items, { sku: r.sku, cat: cat?.key, brand: r.brand, model: r.model, variant: r.variant }, own);
  if (found) {
    if (found.deleted) Object.assign(found, { deleted: false, deletedReason: '', deletedAt: '' });
    return { id: found.id, isNew: false };
  }
  assert(r.brand && r.model, `${r.sku || 'Row'} is new: fill Category, Brand and Model too`);
  assert(cat || !r.cat, `${r.sku}: the category “${r.cat}” is not known (${CATEGORIES.map((c) => c.key).join(', ')})`);
  assert(cat, `${r.sku || `${r.brand} ${r.model}`} is new: fill the category too`);
  return { id: addItem(e, { cat: cat.key, brand: r.brand, model: r.model, variant: r.variant, sku: r.sku || makeSku({ cat: cat.key, brand: r.brand, model: r.model, variant: r.variant }, own) }), isNew: true };
}
/**
 * The list as a table for Excel and the Google Sheet: every item, with or without stock.
 * `shown`: 'both' | 'retail' | 'wholesale', the prices this person may see. `owner: false` leaves out what only the owner needs.
 */
export function priceTable(e, { shown = 'both', owner = true, rows = priceRows(e) } = {}) {
  const head = [...PRICE_COLUMNS, ...READ_ONLY];
  const drop = new Set([shown === 'retail' && 'Wholesale price', shown === 'wholesale' && 'Retail price', !owner && 'Active (Yes/No)'].filter(Boolean));
  const cut = (r) => r.filter((_, i) => !drop.has(head[i]));
  const split = (i) => (i.variant && i.model.toLowerCase().endsWith(i.variant.toLowerCase()) ? [i.model.slice(0, -i.variant.length).trim(), i.model.slice(-i.variant.length)] : [i.model, '']);
  return [cut(head), ...rows.map((r) => cut([r.item.sku, categoryOf(r.item.cat).key, r.item.brand, ...split(r.item), r.min || '', r.max || '', r.wholesale || '', r.retail || '', r.item.off ? 'No' : 'Yes', r.rec?.notes || '', r.stock, r.rec?.from || '']))];
}
/** "Download template": the columns, one example (it is never imported) and a guide. → sheets for downloadXlsx */
export function priceTemplate(brands) {
  const kinds = CATEGORIES.map((c) => [c.key, c.label]);
  return [
    { name: 'Prices', rows: [PRICE_COLUMNS, ['DAI-AC-1.5T-3S', 'AC', 'Daikin', '1.5 ton', '3 star', 24000, 26000, 28000, 31000, 'Yes', 'EXAMPLE, delete this row']] },
    {
      name: 'Guide',
      rows: [
        ['Column', 'What to write'],
        ['SKU', 'BRAND-CATEGORY-MODEL-VARIANT in capital letters, e.g. APL-IPH-17-256. An SKU that is in the ERP gets the new prices, an SKU that is not there becomes a new item'],
        ['Category', kinds.map(([k]) => k).join(', ')],
        ['Brand', 'Daikin, Sony, Apple …'],
        ['Model / spec', '1.5 ton, 65 inch S25M2, iPhone 17 …'],
        ['Variant', '3 star, 256GB … It can stay empty'],
        ['Buy min, Buy max', 'The buying rate from – up to. Only numbers'],
        ['Wholesale price', 'Selling price to dealers'],
        ['Retail price', 'Selling price to customers. Not lower than the wholesale price'],
        ['Active (Yes/No)', 'No: the item is not offered any more. Empty: it stays as it is'],
        ['Notes', 'If you want'],
        ['', ''],
        ['Empty cells', 'An empty cell changes nothing. The old price stays'],
        ['Then', 'Prices page → Import. You see everything first, and nothing is saved until you press Confirm import'],
      ],
    },
    { name: 'SKU codes', rows: [['Brand', 'Code'], ...brands.map((b) => [b.brand, b.code])] },
  ];
}

/**
 * Puts the Google Sheet and the list here together. `base`: what both sides had after the last sync { SKU: [min, max, wholesale, retail, active, notes] }.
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
  const priced = Object.entries(base || {}).filter(([, v]) => v.slice(0, 4).some(Boolean));
  const gone = priced.filter(([sku]) => !PRICE_FIELDS.some((k) => +String(listed.get(sku)?.[k] ?? '').replace(/[₹,\s]/g, '') > 0));
  assert(priced.length < 6 || gone.length <= priced.length / 2, `The sheet has no prices for ${gone.length} of ${priced.length} items. Nothing was changed here. Undo it in the sheet (Ctrl+Z), then sync again`);

  for (const [name, r] of listed) {
    try {
      const { id, isNew } = itemOfRow(e, r);
      const it = byId(e.items, id);
      const sku = key(it.sku);
      const old = base?.[sku] || (it.codes || []).map((x) => base?.[key(x)]).find(Boolean);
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
      let changed = Object.keys(take).length > 0 && setPrice(e, { item: id, ...take }, by).changed;
      // Active and Notes: changed only in the sheet → taken; changed here → goes into the sheet
      const rec = dayPrice(e, id);
      let yes;
      try {
        yes = yesNo(r.active);
      } catch (err) {
        out.errors.push(`Row ${r.row}: ${err.message}`);
      }
      for (const [k, there, now, set] of [
        ['active', yes, !it.off, (v) => setActive(e, { item: id, active: v })],
        ['notes', r.notes === undefined ? undefined : String(r.notes ?? '').trim(), rec?.notes || '', (v) => rec && setPrice(e, { item: id, note: v }, by)],
      ]) {
        const was = old?.[k === 'active' ? 4 : 5];
        if (there === undefined || there === now) next.push(now);
        else if (was !== undefined && was === now) {
          set(there);
          changed = true;
          next.push(there);
        } else {
          out.toSheet++;
          out.writeSheet = true;
          next.push(now);
        }
      }
      if (changed) out.fromSheet++;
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
    out.base[sku] = [...PRICE_FIELDS.map((k) => r[k]), !r.item.off, r.rec?.notes || ''];
    out.toSheet++;
    out.writeSheet = true;
  }
  return out;
}

// ---- the sale -------------------------------------------------------------------------------------------------------------
/**
 * What the list says for a unit. The owner and the admins sell from the wholesale price; everybody else at the price
 * Hawas chose for the login (`shown`): retail, or wholesale. With both, the retail price counts.
 */
export function listPrice(e, unit, { admin = false, team = '', shown = 'retail' } = {}) {
  const p = pricesFor(e, { item: unit?.item, cond: unit?.cond, team });
  const kind = admin ? (p.wholesale ? 'wholesale' : 'retail') : shown === 'wholesale' ? 'wholesale' : 'retail';
  return { price: p[kind], kind, wholesale: p.wholesale, retail: p.retail };
}
/** Lines of a sale whose price is not the one of the list: [{ unit, serial, name, list, price }] (prices as the buyer pays them). */
export function offList(e, lines, who = {}) {
  return lines
    .map((l) => {
      const u = byId(e.units, l.unit);
      const { price: list, kind } = u ? listPrice(e, u, who) : { price: 0 };
      return list > 0 && +l.price > 0 && Math.abs(+l.price - list) >= 1.5 ? { unit: u.id, serial: u.serial, name: `${u.brand} ${u.model}`, list, kind, price: +l.price } : null;
    })
    .filter(Boolean);
}
export const pricedToday = (r) => r.rec?.from === TODAY;
