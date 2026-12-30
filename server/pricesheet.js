// The daily price list as a Google Sheet in the company's Drive ("MARCX ERP Data" folder).
// The app makes the sheet itself, so the permission it has (its own files only) is enough. A price changed in the
// sheet comes into the ERP, a price changed in the ERP goes into the sheet. When both changed, the owner chooses.
//   "system" document → priceSheet: { id, link, at, base, conflicts, errors, error }   (base: what both sides had last time)
import ExcelJS from 'exceljs';
import { SELL_FIELDS, headKey, mergeSheet, ownColumn, priceTable, readPriceTable } from '../src/lib/prices.js';
import { sheetRows } from '../src/lib/xlsx.js';

const NAME = 'MARCX daily prices';
const fail = (status, message) => Object.assign(new Error(message), { status });
const readSystem = async (r) => (await r.storage.read('system')) || {};
async function save(r, change) {
  const s = await readSystem(r);
  const next = change(s.priceSheet || null);
  if (next) s.priceSheet = next;
  else delete s.priceSheet;
  await r.storage.write('system', s);
  return next;
}

async function toExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Prices', { views: [{ state: 'frozen', ySplit: 1 }] });
  rows.forEach((x) => ws.addRow(x));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3A6B' } };
  [26, 18, 14, 26, 14, 13, 13, 15, 15, 15, 26, 13, 13].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  rows[0].forEach((h, i) => SELL_FIELDS.includes(headKey(h)) && (ws.getColumn(i + 1).numFmt = '#,##0'));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function fromExcel(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return sheetRows(wb.worksheets[0]);
}
/** The ERP's list in the sheet's own order; columns the owner added himself stay, at the right. */
function rebuild(state, table) {
  const fresh = priceTable(state);
  const at = table.findIndex((x) => x.some((c) => headKey(c) === 'sku'));
  if (at < 0) return fresh;
  const head = table[at];
  const col = head.findIndex((c) => headKey(c) === 'sku');
  const more = head.map((h, i) => (String(h || '').trim() && !ownColumn(h) ? i : -1)).filter((i) => i >= 0);
  const key = (x) => String(x || '').trim().toUpperCase();
  const old = new Map(table.slice(at + 1).filter((x) => key(x[col])).map((x, i) => [key(x[col]), { i, more: more.map((n) => x[n] ?? '') }]));
  // a line that still has the old code of an item belongs to its new SKU
  const names = new Map((state.items || []).map((i) => [key(i.sku), [i.sku, ...(i.codes || [])].map(key)]));
  const was = (x) => (names.get(key(x[0])) || [key(x[0])]).map((k) => old.get(k)).find(Boolean);
  const place = (x) => was(x)?.i ?? 1e9;
  return [[...fresh[0], ...more.map((i) => head[i])], ...fresh.slice(1).map((x) => [...x, ...(was(x)?.more || [])]).sort((a, b) => place(a) - place(b))];
}
const view = (p, extra = {}) => ({ link: p?.link || '', at: p?.at || '', conflicts: p?.conflicts || [], errors: p?.errors || [], error: p?.error || '', ...extra });

export const sheetStatus = async (r) => view((await readSystem(r)).priceSheet);

export async function makePriceSheet(r, user) {
  const now = (await readSystem(r)).priceSheet;
  if (now?.id) throw fail(409, 'The Google Sheet is there already');
  const { state } = await r.loadState();
  const f = await r.storage.makeSheet(NAME, await toExcel(priceTable(state)));
  const { base } = mergeSheet(structuredClone(state), readPriceTable(priceTable(state)));
  const at = new Date().toISOString();
  const p = await save(r, () => ({ id: f.id, link: f.link, made: at, at, seen: f.changed, base, conflicts: [], errors: [], error: '' }));
  await r.mutate(user.name, (s) => {
    s.settings.priceSheet = { on: true, at, by: user.name };
    s.audit.unshift({ id: `L${Date.now().toString(36)}ps`, at, user: user.name, action: 'Made the Google Sheet of the prices', ref: NAME, detail: `${Object.keys(base).length} items` });
  });
  return view(p);
}
export async function unlinkPriceSheet(r, user) {
  await save(r, () => null);
  await r.mutate(user.name, (s) => {
    delete s.settings.priceSheet;
    s.audit.unshift({ id: `L${Date.now().toString(36)}pu`, at: new Date().toISOString(), user: user.name, action: 'Stopped the link to the price sheet', ref: NAME, detail: 'The sheet stays in Google Drive' });
  });
  return view(null);
}

let running = null;
/** One sync at a time in one server. → status with `done` */
export function syncPrices(r, opts = {}) {
  running = (running || Promise.resolve()).catch(() => null).then(() => sync(r, opts));
  return running;
}
async function sync(r, { choose = {}, force = false, by = 'Google Sheet' } = {}) {
  const p = (await readSystem(r)).priceSheet;
  if (!p?.id) return view(null);
  try {
    const info = await r.storage.sheetInfo(p.id).catch((e) => {
      throw e.status === 404 ? fail(404, 'The Google Sheet is not there any more. Press “Stop the link”, then make a new one') : e;
    });
    if (info.trashed) throw fail(410, 'The Google Sheet is in the bin of Google Drive. Take it out of the bin, or press “Stop the link” and make a new one');
    const table = await fromExcel(await r.storage.readSheet(p.id));
    const rows = readPriceTable(table);
    // Worked out on a copy first; only real changes are saved.
    const { state } = await r.loadState();
    let out = mergeSheet(structuredClone(state), rows, p.base, choose);
    if (out.fromSheet || out.added)
      out = await r.mutate(force ? by : 'Google Sheet', (s) => {
        const m = mergeSheet(s, rows, p.base, choose);
        s.audit.unshift({ id: `L${Date.now().toString(36)}pg`, at: new Date().toISOString(), user: force ? by : 'System', action: 'Prices from the Google Sheet', ref: NAME, detail: `${m.fromSheet} changed${m.added ? ` · ${m.added} new items` : ''}` });
        return m;
      });
    // a sheet that still has the columns of before (one retail price, buying rate) is written new once
    const heads = (table.find((x) => x.some((c) => headKey(c) === 'sku')) || []).map(headKey);
    if (SELL_FIELDS.some((k) => !heads.includes(k))) out.writeSheet = true;
    let seen = info.changed;
    if (out.writeSheet) {
      const { state: now } = await r.loadState();
      // a price both sides changed keeps the sheet's number there until the owner has chosen
      const wait = new Map(out.conflicts.map((c) => [`${c.sku.toUpperCase()}|${c.field}`, c.sheet]));
      const copy = structuredClone(now);
      const all = rebuild(copy, table);
      const book = all.map((x, i) => (i ? x.map((v, n) => wait.get(`${String(x[0]).toUpperCase()}|${headKey(all[0][n])}`) ?? v) : x));
      const again = await r.storage.sheetInfo(p.id);
      // somebody typed in the sheet just now: the next sync does it
      if (again.changed === info.changed) seen = (await r.storage.writeSheet(p.id, await toExcel(book))).changed || again.changed;
      else out.base = p.base;
    }
    const at = new Date().toISOString();
    const next = await save(r, (x) => ({ ...(x || p), at, seen, base: out.base, conflicts: out.conflicts, errors: out.errors, error: '' }));
    return view(next, { changed: !!(out.fromSheet || out.added), done: { fromSheet: out.fromSheet, toSheet: out.writeSheet ? out.toSheet : 0, added: out.added } });
  } catch (e) {
    console.error('[prices]', e.message);
    const next = await save(r, (x) => x && { ...x, error: e.message, tried: new Date().toISOString() });
    if (force) throw e.status ? e : fail(502, e.message);
    return view(next);
  }
}

let lastLook = 0;
/** While somebody works in the app: every few minutes a look whether the sheet was changed. After a price change here: at once. */
export async function kickPriceSync(r, { now = false } = {}) {
  if (!now && Date.now() - lastLook < 3 * 60_000) return;
  lastLook = Date.now();
  const p = (await readSystem(r)).priceSheet;
  if (!p?.id) return;
  if (!now) {
    const info = await r.storage.sheetInfo(p.id).catch(() => null);
    if (!info || info.trashed || info.changed === p.seen) return;
  }
  await syncPrices(r);
}
