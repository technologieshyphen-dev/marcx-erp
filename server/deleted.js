// "MARCX deleted records": a Google Sheet in the company's Drive with a copy of everything that is deleted or cancelled,
// one tab for each kind of record. The row is written first. If it cannot be written, nothing is deleted.
//   "system" document  → deletedSheet: { id, link }
//   "deletedlog"       → { rows: [...] }  the same rows, so a sheet that somebody threw away can be made again
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { docLabel } from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { fmtDate, fmtDateTime, inr } from '../src/lib/format.js';
import { removalCopies } from '../src/lib/remove.js';
import { howLabel } from '../src/lib/money.js';
import { oldBuyNo } from '../src/lib/series.js';

const NAME = 'MARCX deleted records';
const LOG = 'deletedlog';
const KEEP = 4000;
const CELL = 30_000; // a cell of a sheet holds 32,767 letters
const TABS = {
  purchases: 'Purchases', units: 'Stock', sales: 'Sales', pay: 'Payments', receipts: 'Receipts', expenses: 'Expenses', income: 'Other income', contacts: 'Contacts', proformas: 'Proformas', notes: 'Credit and debit notes', purchaseReturns: 'Purchase returns',
  salPay: 'Salary payments', advances: 'Salary advances', transfers: 'Moves between accounts', credits: 'Credit given', creditReturns: 'Credit came back', docs: 'Files', capital: 'Investor entries', investors: 'Investors', jobs: 'Repairs', leaves: 'Leaves', items: 'Items', users: 'Logins',
};
const HEAD = ['Copy no', 'What', 'When', 'Who', 'Asked by', 'Reason', 'Number', 'Old number', 'Date of the entry', 'Name', 'Mobile', 'Amount', 'Items', 'Payments', 'Documents', 'Entered by', 'Entered on', 'All details', 'Full copy'];
const WIDTH = [16, 18, 20, 14, 14, 30, 18, 18, 14, 24, 14, 12, 44, 40, 34, 14, 20, 60, 40];
const httpError = (status, message) => Object.assign(new Error(message), { status });
const readSystem = async (r) => (await r.storage.read('system')) || {};

const HIDE = new Set(['pass', 'invite', 'sessions', 'out', 'devices', 'passkeys', 'history', 'versions']);
/** Every filled field of a record as "field: value", with names in place of ids. */
function details(state, c, rec) {
  const name = (list, id) => (state[list] || []).find((x) => x.id === id)?.name;
  const show = (k, v) => {
    if (k === 'contact' || k === 'dealer' || k === 'party') return c.C(v)?.name || v;
    if (k === 'staff' || k === 'spentBy') return c.staffName(v) || v;
    if (k === 'who') return name('investors', v) || v;
    if (['enteredBy', 'by'].includes(k)) return c.userName(v) || v;
    if (k === 'acct') return howLabel((state.accounts || []).find((x) => x.id === v)?.kind, rec.mode);
    if (typeof v === 'object') return JSON.stringify(v, (key, x) => (HIDE.has(key) ? undefined : x)).slice(0, 600);
    return String(v);
  };
  return Object.entries(rec)
    .filter(([k, v]) => !HIDE.has(k) && v !== '' && v != null && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${show(k, v)}`)
    .join('\n')
    .slice(0, CELL);
}
/** One row of the sheet. */
function rowOf(state, c, copy, { id, at, user, askedBy, reason, what }) {
  const { record: x, rows } = copy;
  const of = (list) => rows.filter((r) => r.collection === list).map((r) => r.record);
  const contact = copy.collection === 'contacts' ? x : c.C(x.contact || c.P(x.pb || x.doc)?.contact || c.SL(x.sale || x.doc || x.invoice)?.contact);
  const seller = copy.collection === 'purchases' ? x : null;
  const items = of('units').map((u) => `${c.uname(u)} · ${u.serial || 'no serial'} · ${u.cond || ''} · ${inr(u.price)}${u.status ? ` · ${String(u.status).replace('_', ' ')}` : ''}`);
  const pays = [...of('pay'), ...(copy.collection === 'receipts' ? [x] : [])].map((p) => [p.id, fmtDate(p.date), inr(p.amount), c.acctOf(p), p.utr || p.ref || '', p.status === 'cancelled' ? 'cancelled' : ''].filter(Boolean).join(' · '));
  const docs = of('docs').map((d) => `${docLabel(d)}${d.name ? ` (${d.name})` : ''}${d.byName ? ` · by ${d.byName}` : ''}`);
  const json = JSON.stringify(rows, (k, v) => (['pass', 'invite', 'sessions', 'out', 'devices', 'passkeys'].includes(k) ? undefined : v));
  const person = copy.collection === 'investors' ? x : (state.investors || []).find((p) => p.id === x.who);
  return {
    id,
    at,
    tab: TABS[copy.collection] || copy.collection,
    cells: [
      id,
      what || (copy.how === 'cancel' ? 'Cancelled' : 'Deleted'),
      fmtDateTime(at),
      user,
      askedBy || '',
      reason,
      copy.ref,
      seller ? oldBuyNo(seller) : '',
      x.date ? fmtDate(x.date) : '',
      contact?.name && contact.name !== '—' ? contact.name : person?.name || (x.staff ? c.staffName(x.staff) : '') || copy.party || '',
      contact?.phone || person?.phone || x.phone || '',
      Math.round((+copy.amount || 0) * 100) / 100,
      items.join('\n').slice(0, CELL),
      pays.join('\n').slice(0, CELL),
      docs.join('\n').slice(0, CELL),
      x.enteredBy ? c.userName(x.enteredBy) || x.enteredBy : x.by && copy.collection !== 'followups' ? c.userName(x.by) || x.by : '',
      x.enteredAt ? fmtDateTime(x.enteredAt) : '',
      details(state, c, x),
      ...(json.match(new RegExp(`[\\s\\S]{1,${CELL}}`, 'g')) || ['']),
    ],
  };
}

const head = (ws) => {
  ws.addRow(HEAD);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3A6B' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  WIDTH.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.getColumn(12).numFmt = '#,##0.00';
};
const idsIn = (wb) => new Set(wb.worksheets.flatMap((ws) => ws.getColumn(1).values.map((v) => String(v?.text ?? v ?? ''))));
function put(wb, rows) {
  for (const x of rows) {
    const ws = wb.getWorksheet(x.tab) || (() => { const w = wb.addWorksheet(x.tab); head(w); return w; })();
    const row = ws.addRow(x.cells);
    row.alignment = { vertical: 'top', wrapText: false };
  }
}
async function open(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}
const bytes = async (wb) => Buffer.from(await wb.xlsx.writeBuffer());

/** The rows go into the sheet; it is read again afterwards, so "written" is really written. → link */
async function intoSheet(r, rows) {
  const sys = await readSystem(r);
  let sheet = sys.deletedSheet || null;
  const info = sheet?.id
    ? await r.storage.sheetInfo(sheet.id).catch((e) => {
        if (e.status === 404 || e.code === 'ENOENT') return null;
        throw e;
      })
    : null;
  const log = (await r.storage.read(LOG))?.rows || [];
  if (!info || info.trashed) {
    // the first time, or the sheet was thrown away: a new one with everything that is known
    const wb = new ExcelJS.Workbook();
    put(wb, log.length ? log : rows);
    if (!wb.worksheets.length) head(wb.addWorksheet(TABS.purchases)); // nothing deleted yet
    const f = await r.storage.makeSheet(NAME, await bytes(wb), 'deleted-records');
    sheet = { id: f.id, link: f.link };
    const now = await readSystem(r);
    await r.storage.write('system', { ...now, deletedSheet: sheet });
  } else {
    const wb = await open(await r.storage.readSheet(sheet.id));
    const have = idsIn(wb);
    // rows of the last minutes that another delete, made at the same moment, may have written over
    const fresh = log.filter((x) => !have.has(x.id) && (rows.some((y) => y.id === x.id) || Date.now() - Date.parse(x.at) < 15 * 60_000));
    put(wb, fresh);
    await r.storage.writeSheet(sheet.id, await bytes(wb));
  }
  const check = idsIn(await open(await r.storage.readSheet(sheet.id)));
  if (rows.some((x) => !check.has(x.id))) throw new Error('the row is not in the sheet');
  return sheet.link;
}

/**
 * Before a delete: a row for every record. groups: [{ items, reason, askedBy, what }]
 * → { ids, link, undo(message) } or throws; then nothing may be deleted.
 */
export async function keepCopies(r, state, user, groups) {
  const at = new Date().toISOString();
  const stamp = `${at.slice(2, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
  const c = createEngine(state);
  let n = 0;
  const rows = groups.flatMap((g) => removalCopies(state, g.items).map((copy) => rowOf(state, c, copy, { id: `D${stamp}-${++n}`, at, user: user.name, askedBy: g.askedBy, reason: String(g.reason || '').trim() })));
  if (!rows.length) return { ids: [], link: '', undo: async () => {} };
  try {
    const before = (await r.storage.read(LOG))?.rows || [];
    // what is in the recycle bin from the time before this sheet goes in too, once
    const old = before.length ? [] : oldBin(state, c);
    await r.storage.write(LOG, { rows: [...before, ...old, ...rows].slice(-KEEP) });
    const link = await intoSheet(r, rows);
    return { ids: rows.map((x) => x.id), link, undo: (message) => note(r, rows, `NOT deleted: ${message}`) };
  } catch (e) {
    console.error('[deleted]', e.message);
    const now = (await r.storage.read(LOG).catch(() => null))?.rows;
    if (now) await r.storage.write(LOG, { rows: now.filter((x) => !rows.some((y) => y.id === x.id)) }).catch(() => null);
    throw httpError(502, `Nothing was deleted: the copy could not be written into the Google Sheet “${NAME}” (${e.message}). Please try again`);
  }
}
const oldBin = (state, c) =>
  (state.bin || []).map((b, i) => rowOf(state, c, { collection: b.kind, how: 'delete', ref: b.ref, party: b.party, amount: b.amount, record: b.rows[0]?.record || b.back?.line || {}, rows: b.rows }, { id: `B${b.id}-${i + 1}`, at: b.at, user: b.byName, askedBy: b.askedBy, reason: b.reason }));

/** The delete did not work after all: the row says so. */
async function note(r, rows, text) {
  try {
    const { deletedSheet: sheet } = await readSystem(r);
    const wb = await open(await r.storage.readSheet(sheet.id));
    const mine = new Set(rows.map((x) => x.id));
    wb.worksheets.forEach((ws) => ws.eachRow((row) => mine.has(String(row.getCell(1).value)) && (row.getCell(2).value = text.slice(0, 200))));
    await r.storage.writeSheet(sheet.id, await bytes(wb));
    const log = (await r.storage.read(LOG))?.rows || [];
    log.forEach((x) => mine.has(x.id) && (x.cells[1] = text.slice(0, 200)));
    await r.storage.write(LOG, { rows: log });
  } catch (e) {
    console.error('[deleted]', e.message);
  }
}

/** The sheet before the first delete (button on the Deleted page): with what waits in the recycle bin. */
export async function makeDeletedSheet(r, state) {
  const log = (await r.storage.read(LOG))?.rows || [];
  const rows = log.length ? log : oldBin(state, createEngine(state));
  try {
    if (!log.length && rows.length) await r.storage.write(LOG, { rows: rows.slice(-KEEP) });
    await intoSheet(r, rows.slice(-KEEP));
  } catch (e) {
    console.error('[deleted]', e.message);
    throw httpError(502, `The Google Sheet “${NAME}” could not be made (${e.message}). Please try again`);
  }
  return deletedSheet(r);
}

/** For the Deleted page: where the sheet is. */
export async function deletedSheet(r) {
  const { deletedSheet: s } = await readSystem(r);
  return { name: NAME, link: s?.link || '', rows: ((await r.storage.read(LOG))?.rows || []).length };
}
