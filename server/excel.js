// Builds an Excel workbook (one sheet per register) from the ERP data, so the books can be opened in
// Excel / Google Sheets. Nested lists (invoice lines, payers, salary history…) get their own sheet.
import ExcelJS from 'exceljs';
import { maskId } from '../src/lib/kyc.js';

export const EXCEL_NAME = 'MARCX ERP Data.xlsx';

const TITLES = {
  users: 'Users', contacts: 'Contacts', investors: 'Investors', contracts: 'Investments', withdrawals: 'Withdrawals',
  staff: 'Staff', items: 'Items & SKU', units: 'Stock units', purchases: 'Purchases', sales: 'Sales', pay: 'Payments',
  notes: 'Credit & debit notes', proformas: 'Proformas', receipts: 'Dealer receipts', expenses: 'Expenses', income: 'Other income', credits: 'Credits',
  leaves: 'Leave', advances: 'Salary advances', salPay: 'Salary payments', salarySheets: 'Salary sheets', letters: 'HR letters', purchaseReturns: 'Purchase returns',
  accounts: 'Money accounts', transfers: 'Money moved', bankChecks: 'Bank checks',
  capital: 'Partner & investor ledger', shares: 'Investor profit shares', attendance: 'Attendance', closings: 'Closed months', priceList: 'Price list', docs: 'Files on purchases', jobs: 'Repair job cards', followups: 'Follow-ups', changes: 'Approvals', mails: 'E-mails sent', waLog: 'WhatsApp sent', bin: 'Recycle bin', audit: 'Audit log',
};
const ORDER = Object.keys(TITLES);
const HIDDEN = { users: ['pass', 'invite', 'sessions', 'out', 'devices', 'passkeys', 'keys', 'hasPass', 'since', 'aiSince'], docs: ['fileId'], receipts: ['shot'], changes: ['args', 'before', 'after'], staff: ['photo'], bin: ['rows', 'links', 'line'], bankChecks: ['lines', 'notes'], mails: ['html', 'text'] };

const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Flattens one record: nested objects become "a.b" columns; lists of objects are returned separately. */
function flatten(record, hidden = []) {
  const row = {};
  const children = {};
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (!prefix && hidden.includes(k)) continue;
      if (Array.isArray(v)) {
        if (v.some(isPlain)) children[key] = v;
        else row[key] = v.join(', ');
      } else if (isPlain(v)) walk(v, key);
      else row[key] = v;
    }
  };
  walk(record, '');
  return { row, children };
}

function addSheet(wb, title, rows, firstCols = ['id']) {
  const used = new Set(wb.worksheets.map((w) => w.name));
  let name = title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' ');
  for (let i = 2; used.has(name); i++) name = `${title.slice(0, 28)} ${i}`;
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  const cols = [];
  for (const c of firstCols) if (rows.some((r) => c in r)) cols.push(c);
  for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  if (!cols.length) cols.push('(empty)');
  ws.columns = cols.map((c) => ({
    header: c,
    key: c,
    width: Math.min(48, Math.max(10, c.length + 2, ...rows.slice(0, 200).map((r) => String(r[c] ?? '').length + 2))),
  }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3A6B' } };
  for (const r of rows) {
    const out = {};
    for (const c of cols) {
      const v = r[c];
      out[c] = typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v ?? '';
    }
    ws.addRow(out);
  }
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

export async function buildWorkbook(state, { company = '', rev = 0 } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MARCX ERP';
  wb.created = new Date();
  const info = wb.addWorksheet('Read me');
  info.columns = [{ width: 28 }, { width: 70 }];
  info.addRows([
    ['MARCX ERP — data export', ''],
    ['Company', company],
    ['Updated', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
    ['Revision', rev],
    ['Note', 'Updated automatically after every change in MARCX ERP. Edits made here are NOT read back into the app — use the app to change data.'],
  ]);
  info.getColumn(1).font = { bold: true };

  const settings = state.settings || {};
  const settingRows = Object.entries(settings).map(([k, v]) => ({ setting: k, value: typeof v === 'object' ? JSON.stringify(v) : v }));
  const collections = [...ORDER.filter((k) => Array.isArray(state[k])), ...Object.keys(state).filter((k) => Array.isArray(state[k]) && !ORDER.includes(k))];
  for (const key of collections) {
    const rows = [];
    const child = {};
    for (const stored of state[key]) {
      // ID numbers leave the app only as their last 4 characters.
      const rec = key === 'contacts' && (stored.pan || stored.idno) ? { ...stored, pan: maskId(stored.pan), idno: maskId(stored.idno) } : stored;
      const { row, children } = flatten(rec, HIDDEN[key]);
      rows.push(row);
      for (const [field, list] of Object.entries(children)) {
        (child[field] ||= []).push(...list.map((x, i) => ({ [`${key}_id`]: rec.id, line: i + 1, ...flatten(isPlain(x) ? x : { value: x }).row })));
      }
    }
    addSheet(wb, TITLES[key] || key, rows);
    for (const [field, list] of Object.entries(child)) addSheet(wb, `${TITLES[key] || key} - ${field}`, list, [`${key}_id`, 'line']);
  }
  addSheet(wb, 'Settings', settingRows, ['setting']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A workbook from ready sheets [{ name, rows: [[header…], [values…]] }] (monthly registers). */
export async function sheetsWorkbook(sheets) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MARCX ERP';
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '), { views: [{ state: 'frozen', ySplit: 1 }] });
    sh.rows.forEach((r) => ws.addRow(r));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B3A6B' } };
    ws.columns.forEach((col) => {
      let w = 8;
      col.eachCell({ includeEmpty: false }, (c) => (w = Math.max(w, Math.min(50, String(c.value ?? '').length + 2))));
      col.width = w;
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
