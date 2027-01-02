// The one daily price list. Every item (SKU) has one line: retail price from–to and wholesale price from–to.
//   · "retail" and "wholesale" are the upper price, "retailMin" and "wholesaleMin" the lower one; one price = both the same
//   · which of the two is higher is the owner's business, nothing here compares them
//   · the retail price is also the purchase price: what we pay somebody we buy from
//   · the owner changes it (Prices page, Excel or the linked Google Sheet), everybody else only reads it
//   · each login gets the price the owner chose for it (Users & roles, "Price shown"): retail, wholesale or both
//   · the purchase bill compares the agreed price with it, a sale takes its price from it
import { addItem } from './actions.js';
import { CATEGORIES, categoryNamed, categoryOf } from './catalog.js';
import { TODAY, indiaDate, inr } from './format.js';
import { BRAND_CODES, SKU_KINDS, brandOf, findBySku, findItem, kindOfCode, makeSku, modelName, skuProblem, suggestSku, toShort } from './sku.js';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const byId = (list, id) => (list || []).find((r) => r.id === id);
/** What an item is sold for: the columns of the Prices page, of Excel and of the Google Sheet. */
export const SELL_FIELDS = ['retailMin', 'retail', 'wholesaleMin', 'wholesale'];
export const PRICE_FIELDS = SELL_FIELDS;
export const PRICE_LABELS = { retailMin: 'Retail min', retail: 'Retail max', wholesaleMin: 'Wholesale min', wholesale: 'Wholesale max' };
/** [lower, upper] of one kind of price. */
const PAIRS = [['retailMin', 'retail'], ['wholesaleMin', 'wholesale']];
/** "₹35,500 – ₹36,500", one price "₹40,000", nothing entered "". */
export const rangeText = (low, high) => (+high > 0 ? (+low > 0 && +low !== +high ? `${inr(low)} – ${inr(high)}` : inr(high)) : '');
/** Changed days that are kept on each line. Every single change is in the audit log and in the backups as well. */
export const KEEP_DAYS = 200;

export const priceId = (item) => `PL-${item}`;
const live = (r) => r.status !== 'cancelled' && !r.hidden;
/** Lines made before the one list existed: for a team, a condition or one person. They still count where they are more exact. */
const special = (r) => !!(r.team || r.staff || r.cond);

/** The line of an item in the daily list, or null. */
export const dayPrice = (e, item) => (e.priceList || []).find((r) => r.item === item && live(r) && !special(r)) || null;

/** All prices of an item: { retailMin, retail, wholesaleMin, wholesale, rec }. 0 = not entered. */
export function pricesFor(e, { item, cond = '', team = '' }) {
  const rows = (e.priceList || []).filter((r) => r.item === item && live(r));
  const base = rows.find((r) => !special(r)) || null;
  const sell = rows.filter((r) => special(r) && !r.staff && +r.retail > 0 && (!r.cond || r.cond === cond));
  const p = priceOf(base);
  const old = priceOf(sell.find((r) => r.team === team) || sell[0]);
  return { ...p, ...(p.retail ? {} : { retail: old.retail, retailMin: old.retailMin }), rec: base };
}

const clean = (v) => {
  const n = Math.round((+String(v ?? '').replace(/[₹,\s]/g, '') || 0) * 100) / 100;
  assert(n >= 0, 'A price cannot be below zero');
  return n;
};
/** The four prices of a line. A line of before the ranges has one retail and one wholesale price: from and up to are the same. */
function priceOf(r) {
  const p = Object.fromEntries(PRICE_FIELDS.map((k) => [k, +r?.[k] || 0]));
  return { ...p, retailMin: p.retailMin || p.retail, wholesaleMin: p.wholesaleMin || p.wholesale };
}
export const samePrices = (a, b) => ((x, y) => PRICE_FIELDS.every((k) => x[k] === y[k]))(priceOf(a), priceOf(b));
/** Only one of a pair is entered: it is the price, from and up to. From above up to is a mistake. */
function pairs(p, name = '') {
  const now = { ...p };
  for (const [low, high] of PAIRS) {
    if (now[low] && !now[high]) now[high] = now[low];
    if (now[high] && !now[low]) now[low] = now[high];
    assert(now[low] <= now[high], `${name}${PRICE_LABELS[low]} ${inr(now[low])} is more than ${PRICE_LABELS[high]} ${inr(now[high])}`);
  }
  return now;
}

/** Saves the prices of one item. Fields that are not given stay as they are. → { id, changed, was, now } */
export function setPrice(e, { item, note, ...t }, by = '', at = new Date().toISOString()) {
  const it = byId(e.items, item);
  assert(it, 'Pick the item (SKU) first');
  const old = dayPrice(e, item);
  const was = priceOf(old);
  const now = pairs(Object.fromEntries(PRICE_FIELDS.map((k) => [k, t[k] === undefined ? was[k] : clean(t[k])])), `${it.sku}: `);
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
export const priceDays = (rec) => (rec ? [{ ...priceOf(rec), from: rec.from, by: rec.by, at: rec.updatedAt }, ...[...(rec.history || [])].reverse().map((h) => ({ ...h, ...priceOf(h) }))] : []);

// ---- Excel and Google Sheet ---------------------------------------------------------------------------------------------
/** The columns of the template, of the download and of the Google Sheet. The last two are only for reading. */
export const PRICE_COLUMNS = ['SKU', 'Category', 'Brand', 'Model / spec', 'Variant', 'Retail min', 'Retail max', 'Wholesale min', 'Wholesale max', 'Active (Yes/No)', 'Notes'];
const READ_ONLY = ['Stock in hand', 'Updated on'];
const HEAD = [
  ['sku', /^(sku|short ?code|code|item code)$/],
  ['cat', /^category$/],
  ['brand', /^brand$/],
  ['model', /^(model|model ?\/ ?spec|spec|name|item)$/],
  ['variant', /^variant$/],
  ['retailMin', /^retail( price)? ?(min|from)$/],
  ['retail', /^retail( price)? ?(max|up ?to)$/],
  ['wholesaleMin', /^whole ?sale( price)? ?(min|from)$/],
  ['wholesale', /^whole ?sale( price)? ?(max|up ?to)$/],
  // files of before the ranges have one price
  ['wholesaleOne', /^(wholesale|wholesale ?price|whole ?sale( selling)? ?price|dealer ?price)$/],
  ['retailOne', /^(retail|retail ?price|retail selling price|selling ?price)$/],
  ['active', /^active( ?yes ?\/ ?no)?$/],
  ['notes', /^(notes?|remarks?)$/],
];
export const headKey = (h) => HEAD.find(([, re]) => re.test(String(h || '').trim().toLowerCase().replace(/[₹()]/g, ' ').replace(/\s+/g, ' ').trim()))?.[0] || '';
/** A column this app writes itself, now or before. Every other column of a Google Sheet belongs to the owner. */
export const ownColumn = (h) => !!headKey(h) || /^(stock in hand|updated on|by)$/i.test(String(h || '').trim());
const EXAMPLE = { sku: 'DAI-1.5/5', retailMin: 35500, retail: 36500, wholesaleMin: 40000, wholesale: 40000 };
/** The grey line of the template, as it was. Somebody who wrote real prices over it and left the note is asked, not ignored. */
const isExample = (r) => noteIsExample(r) && (/^example, delete/i.test(String(r.notes).trim()) || ([EXAMPLE.sku, 'DAI-AC-1.5T-5S'].includes(r.sku) && SELL_FIELDS.every((k) => +r[k] === EXAMPLE[k])));
const noteIsExample = (r) => /^example\b/i.test(String(r.notes ?? '').trim());
/** Table with a header row (lines of explanation may stand above it) → rows { row, sku, cat, brand, model, variant, retailMin, retail, wholesaleMin, wholesale, active, notes }. A column that is missing stays undefined. */
export function readPriceTable(table) {
  const at = (table || []).findIndex((r) => (r || []).some((c) => headKey(c) === 'sku'));
  assert(at >= 0, 'The file has no column “SKU”. Press “Download template” and use the same columns');
  const keys = table[at].map(headKey);
  const text = (v) => String(v ?? '').trim();
  return table
    .slice(at + 1)
    .map((r, i) => ({ row: at + i + 2, ...Object.fromEntries(keys.map((k, n) => [k, r?.[n]]).filter(([k]) => k)) }))
    .map(({ retailOne: r1, wholesaleOne: w1, ...r }) => ({ ...(r1 === undefined ? {} : { retailMin: r1, retail: r1 }), ...(w1 === undefined ? {} : { wholesaleMin: w1, wholesale: w1 }), ...r }))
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
const COLUMN = { ...PRICE_LABELS, min: 'Buy min', max: 'Buy max' };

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
      assert(!noteIsExample(r), `The note says “${String(r.notes).trim()}”. Is this a real line? Then empty the note`);
      const guess = { cat: categoryNamed(r.cat)?.key, brand: r.brand, model: r.model, variant: r.variant };
      if (!r.sku) {
        const s = guess.cat && r.brand && r.model ? suggestSku(guess, own, e.items) : null;
        throw new Error(`The SKU is missing${s?.sku && !s.need ? `. It could be ${s.sku}` : ''}`);
      }
      assert(!r.cat || guess.cat, `The category “${r.cat}” is not known (${CATEGORIES.map((c) => c.key).join(', ')})`);
      // a file of before has the long SKUs (DAI-AC-1.5T-5S): accepted until the old codes end
      const sku = TODAY <= (e.settings.shortSkus?.till || '9999') ? toShort(r.sku, {}, own, e.items) : r.sku.toUpperCase();
      const found = findBySku(e.items, r.sku) || (skuProblem(sku) ? undefined : findItem(e.items, { ...guess, sku }, own));
      const key = found?.id || sku;
      assert(!seen.has(key), `This SKU is in the file twice (row ${seen.get(key)} too)`);
      seen.set(key, r.row);
      const prices = Object.fromEntries(PRICE_FIELDS.map((k) => [k, cell(r[k], COLUMN[k])]).filter(([, v]) => v !== undefined));
      const active = yesNo(r.active);
      const rec = found && dayPrice(e, found.id);
      const was = priceOf(rec);
      const now = pairs({ ...was, ...prices });
      const notes = String(r.notes ?? '').trim();
      if (found) {
        const changes = PRICE_FIELDS.filter((k) => now[k] !== was[k]).map((k) => ({ label: COLUMN[k], was: was[k], now: now[k] }));
        if (active !== undefined && active === !!found.off) changes.push({ label: 'Active', was: found.off ? 'No' : 'Yes', now: active ? 'Yes' : 'No' });
        if (notes && notes !== (rec?.notes || '') && (rec || PRICE_FIELDS.some((k) => now[k]))) changes.push({ label: 'Notes', was: rec?.notes || '', now: notes });
        if (found.deleted) changes.push({ label: 'Deleted before', was: '', now: 'back in the list' });
        if (changes.length) out.changed.push({ row: r.row, item: found.id, sku: found.sku, file: r.sku, name: `${found.brand} ${found.model}`, changes, prices: now, active, notes });
        else out.same++;
        continue;
      }
      const cat = guess.cat || kindOfCode(sku.split('-')[1]) || (/^APL-IPH/.test(sku) ? 'iPhone' : '');
      assert(cat, 'This is a new SKU: fill the category');
      const brand = r.brand || brandOf(sku.split('-')[0], own, e.items);
      const bad = skuProblem(sku, { cat, brand }, own);
      assert(!bad, bad);
      assert(brand, 'This is a new SKU: fill the brand');
      assert(r.model, 'This is a new SKU: fill Model / spec');
      out.added.push({ row: r.row, sku, cat, brand, model: r.model, variant: r.variant, name: `${brand} ${modelName({ cat, brand, model: r.model, variant: r.variant }, sku, own)}`, prices: now, active, notes });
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
  return { id: addItem(e, { cat: cat.key, brand: r.brand, model: r.model, variant: r.variant, sku: r.sku ? toShort(r.sku, r, own, e.items) : makeSku({ cat: cat.key, brand: r.brand, model: r.model, variant: r.variant }, own, e.items) }), isNew: true };
}
/**
 * The list as a table for Excel and the Google Sheet: every item, with or without stock. No buying rate.
 * `shown`: 'both' | 'retail' | 'wholesale', the prices this person may see. `owner: false` leaves out what only the owner needs.
 */
export function priceTable(e, { shown = 'both', owner = true, rows = priceRows(e) } = {}) {
  const head = [...PRICE_COLUMNS, ...READ_ONLY];
  const drop = (h) => (shown === 'retail' && /^wholesale/i.test(h)) || (shown === 'wholesale' && /^retail/i.test(h)) || (!owner && /^active/i.test(h));
  const cut = (r) => r.filter((_, i) => !drop(head[i]));
  const split = (i) => (i.variant && i.model.toLowerCase().endsWith(i.variant.toLowerCase()) ? [i.model.slice(0, -i.variant.length).trim(), i.model.slice(-i.variant.length)] : [i.model, i.variant || '']);
  return [cut(head), ...rows.map((r) => cut([r.item.sku, categoryOf(r.item.cat).label, r.item.brand, ...split(r.item), ...SELL_FIELDS.map((k) => r[k] || ''), r.item.off ? 'No' : 'Yes', r.rec?.notes || '', r.stock, r.rec?.from || '']))];
}
/** Lines of an import with another price, and lines where only the note or “Active” is new. */
export const splitChanges = (changed) => {
  const words = PRICE_FIELDS.map((k) => COLUMN[k]);
  const priced = changed.filter((x) => x.changes.some((c) => words.includes(c.label)));
  return { priced, rest: changed.filter((x) => !priced.includes(x)) };
};
/**
 * "Download template": the owner's own file (30 December 2026) with the brands of today: two lines of explanation, the columns,
 * a grey example that is never imported, yellow cells to fill, and the "SKU guide". → sheets for downloadXlsx
 */
export function priceTemplate(brands) {
  const cats = ['iPhone', 'iPad', 'MacBook', 'Watch', 'Android', 'Laptop', 'TV', 'AC', 'Fridge', 'WM'].map(categoryOf);
  const kinds = cats.map((c) => [SKU_KINDS[c.key].code, c.label, SKU_KINDS[c.key].pattern]);
  const title = (t) => [t];
  const usual = Object.keys(BRAND_CODES);
  const place = (b) => (usual.includes(b.brand) ? usual.indexOf(b.brand) : 999);
  const guide = [
    title('SKU format: BRAND-MODEL   (example DAI-1.5/3)'),
    ['Capital letters, numbers, dot, hyphen and slash. No spaces. Colour and condition are NOT in the SKU.'],
    ['The category code stands after the brand only when the brand has more than one kind of item, and always for LG and Apple (LG-AC-1/3, APL-IPH17-256).'],
    [],
    title('Category codes'),
    ['Code', 'Category', 'Pattern'],
    ...kinds,
    [],
    title('Brand codes'),
    ['Code', 'Brand'],
    ...[...brands].sort((a, b) => place(a) - place(b)).map((b) => [b.code, b.brand]),
    [],
    title('Examples'),
    ['SKU', 'Item'],
    ['APL-IPH17-256', 'iPhone 17 256GB'],
    ['APL-IPH16PM-512', 'iPhone 16 Pro Max 512GB'],
    ['APL-MAC-AIR13-M4-16-512', 'MacBook Air 13 M4 16GB 512GB'],
    ['APL-MAC-NEO', 'MacBook Neo'],
    ['SAM-S25U-12-256', 'Samsung S25 Ultra 12/256'],
    ['DEL-INSP15-I5-16-512', 'Dell Inspiron 15 i5 16/512'],
    ['SNY-65-S25M2', 'Sony 65 inch S25M2'],
    ['DAI-1.5/5', 'Daikin 1.5 ton 5 star'],
    ['BLU-2/3', 'Blue Star 2 ton 3 star'],
    ['LG-FRG-260L-DD', 'LG 260 L double door'],
    ['LG-TV-43-UR75', 'LG 43 inch UR75'],
  ];
  const rowsWith = (test) => guide.map((r, i) => (test(r, i) ? i + 1 : 0)).filter(Boolean);
  return [
    {
      name: 'Prices',
      rows: [
        ['MARCX prices – bulk add / update. Fill from row 5. Row 4 is an example (grey): replace or delete it before import.'],
        ["Yellow cells = you fill. SKU format: see the 'SKU guide' tab. One price only? Put the same number in min and max. Same SKU again = prices updated, not a new item. Empty cell = old price kept. ₹, numbers only."],
        PRICE_COLUMNS,
        [EXAMPLE.sku, 'Air conditioner', 'Daikin', '1.5 ton 5 star inverter', '1.5T 5S', ...SELL_FIELDS.map((k) => EXAMPLE[k]), 'Yes', 'Example row – delete'],
      ],
      style: {
        heads: [3],
        titles: [1],
        notes: [2],
        grey: [4],
        fill: { from: 5, to: 504, cols: PRICE_COLUMNS.length },
        numbers: [6, 7, 8, 9],
        lists: [[2, cats.map((c) => c.label)], [10, ['Yes', 'No']]],
        widths: [22, 16, 14, 26, 12, 12, 12, 14, 14, 14, 30],
      },
    },
    { name: 'SKU guide', rows: guide, style: { heads: rowsWith((r) => r[0] === 'Code' || (r[0] === 'SKU' && r[1] === 'Item')), titles: rowsWith((r, i) => r.length === 1 && i !== 1 && i !== 2), notes: [2, 3], widths: [24, 44, 44] } },
  ];
}

/**
 * Puts the Google Sheet and the list here together. `base`: what both sides had after the last sync { SKU: { retailMin, retail, …, active, notes } }.
 * A price changed on one side goes to the other side. Changed on both sides and different: the owner chooses (`choose`: { 'SKU|field': 'sheet' | 'erp' }).
 * Changes `e`. → { fromSheet, toSheet, added, conflicts, errors, base, writeSheet }
 */
export function mergeSheet(e, rows, was = null, choose = {}, by = 'Google Sheet') {
  // a sheet of before the ranges: [min, max, wholesale, retail, active, notes]
  const base = was && Object.fromEntries(Object.entries(was).map(([sku, v]) => [sku, Array.isArray(v) ? { min: v[0], max: v[1], wholesaleMin: v[2], wholesale: v[2], retailMin: v[3], retail: v[3], active: v[4], notes: v[5] } : v]));
  const key = (sku) => String(sku).trim().toUpperCase();
  const out = { fromSheet: 0, toSheet: 0, added: 0, conflicts: [], errors: [], base: {}, writeSheet: false };
  const listed = new Map();
  for (const r of rows) {
    const sku = key(r.sku || '');
    if (sku && listed.has(sku)) out.errors.push(`${r.sku} is in the sheet twice, the first line counts`);
    else listed.set(sku || `row ${r.row}`, r);
  }
  // somebody emptied the sheet or its price columns: that is a mistake, not a new price list
  const priced = Object.entries(base || {}).filter(([, v]) => SELL_FIELDS.some((k) => v[k]));
  const gone = priced.filter(([sku]) => !SELL_FIELDS.some((k) => +String(listed.get(sku)?.[k] ?? '').replace(/[₹,\s]/g, '') > 0));
  assert(priced.length < 6 || gone.length <= priced.length / 2, `The sheet has no prices for ${gone.length} of ${priced.length} items. Nothing was changed here. Undo it in the sheet (Ctrl+Z), then sync again`);

  for (const [name, r] of listed) {
    try {
      const { id, isNew } = itemOfRow(e, r);
      const it = byId(e.items, id);
      const sku = key(it.sku);
      const old = base?.[sku] || (it.codes || []).map((x) => base?.[key(x)]).find(Boolean);
      const here = priceOf(dayPrice(e, id));
      const take = {};
      const next = {};
      // one price in the sheet is from and up to
      const line = pairs(Object.fromEntries(PRICE_FIELDS.map((k) => [k, r[k] === undefined ? 0 : clean(r[k])])));
      PRICE_FIELDS.forEach((k) => {
        const there = r[k] === undefined ? here[k] : line[k];
        const was = old ? old[k] : undefined;
        if (there === here[k]) return void (next[k] = there);
        const pick = choose[`${sku}|${k}`];
        if (pick === 'sheet' || (!pick && (here[k] === was || (was === undefined && !here[k])))) {
          take[k] = there;
          return void (next[k] = there);
        }
        if (pick === 'erp' || there === was || (was === undefined && !there)) {
          out.toSheet++;
          out.writeSheet = true;
          return void (next[k] = here[k]);
        }
        out.conflicts.push({ sku: it.sku, name: `${it.brand} ${it.model}`, field: k, sheet: there, erp: here[k] });
        return void (next[k] = was ?? 0);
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
        const was = old?.[k];
        if (there === undefined || there === now) next[k] = now;
        else if (was !== undefined && was === now) {
          set(there);
          changed = true;
          next[k] = there;
        } else {
          out.toSheet++;
          out.writeSheet = true;
          next[k] = now;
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
    out.base[sku] = { ...priceOf(r), active: !r.item.off, notes: r.rec?.notes || '' };
    out.toSheet++;
    out.writeSheet = true;
  }
  return out;
}

// ---- the sale -------------------------------------------------------------------------------------------------------------
/**
 * What the list says for a unit. The owner and the admins sell from the wholesale price; everybody else at the price
 * The owner chose for the login (`shown`): retail, or wholesale. With both, the retail price counts.
 * → { price, low, kind, … }: a sale begins with `price`, the upper one, and may go down to `low` without asking.
 */
export function listPrice(e, unit, { admin = false, team = '', shown = 'retail' } = {}) {
  const p = pricesFor(e, { item: unit?.item, cond: unit?.cond, team });
  const kind = admin ? (p.wholesale ? 'wholesale' : 'retail') : shown === 'wholesale' ? 'wholesale' : 'retail';
  return { price: p[kind], low: p[`${kind}Min`], kind, wholesale: p.wholesale, wholesaleMin: p.wholesaleMin, retail: p.retail, retailMin: p.retailMin };
}
/**
 * Lines of a sale whose price is outside of the list: [{ unit, serial, name, list, low, price, kind }] (prices as the buyer pays them).
 * `every`: each price that is not the one the list fills in, also between from and up to (for the audit log).
 */
export function offList(e, lines, who = {}, every = false) {
  return lines
    .map((l) => {
      const u = byId(e.units, l.unit);
      const { price: list, low, kind } = u ? listPrice(e, u, who) : { price: 0 };
      const price = +l.price;
      return list > 0 && price > 0 && (price <= (every ? list : low) - 1.5 || price >= list + 1.5) ? { unit: u.id, serial: u.serial, name: `${u.brand} ${u.model}`, list, low, kind, price } : null;
    })
    .filter(Boolean);
}
export const pricedToday = (r) => r.rec?.from === TODAY;
