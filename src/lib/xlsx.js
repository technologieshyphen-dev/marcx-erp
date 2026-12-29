// Excel (.xlsx) export / import in the browser. ExcelJS is loaded only when someone exports.
import { indiaDate } from './format.js';
import { downloadCsv } from './hooks.js';

const loadExcel = () => import('exceljs/dist/exceljs.min.js').then((m) => m.default || m);

/** "₹41,000" → 41000, "−₹5,339" → -5339, "12.5%" → 12.5; anything else stays text. */
export function cellValue(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  const m = t.replace(/[₹,%]/g, '').replace(/^[−–]/, '-').replace(/^\+/, '');
  if (/^-?\d+(\.\d+)?$/.test(m) && !/^0\d/.test(m)) return Number(m);
  return t;
}

/** The words of a cell: parts that stand in different places are kept apart ("Dec 2026" + "31 d" → "Dec 2026 31 d"). */
function cellText(td) {
  let out = '';
  let last = null;
  const walk = (node) => {
    if (node.nodeType === 3) {
      if (last && last !== node.parentNode) out += ' ';
      out += node.data;
      last = node.parentNode;
    } else if (node.nodeType === 1 && !node.hasAttribute('data-noexport') && node.tagName !== 'svg') node.childNodes.forEach(walk);
  };
  td.childNodes.forEach(walk);
  return out;
}

/** Reads a rendered <table> (only the rows you see, i.e. after filters) into rows of values. */
export function tableRows(table) {
  if (!table) return [];
  const out = [];
  table.querySelectorAll('tr').forEach((tr) => {
    if (tr.hasAttribute('data-noexport')) return;
    const cells = [...tr.children].filter((td) => !td.hasAttribute('data-noexport')).map((td) => cellValue(cellText(td)));
    if (cells.some((c) => c !== '')) out.push(cells);
  });
  // drop columns that are empty in every row (action buttons)
  const keep = out[0]?.map((_, i) => out.some((r, n) => n > 0 && r[i] !== '' && r[i] != null)) || [];
  return out.map((r) => r.filter((_, i) => keep[i] || i === 0));
}

const safeSheet = (s) => String(s || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet';

/** sheets: [{ name, rows: [[header…], [values…], …] }] */
export async function downloadXlsx(fileName, sheets) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MARCX ERP';
  wb.created = new Date();
  const used = new Set();
  for (const sh of sheets) {
    let name = safeSheet(sh.name);
    for (let i = 2; used.has(name); i++) name = safeSheet(`${sh.name} ${i}`);
    used.add(name);
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    (sh.rows || []).forEach((r) => ws.addRow(r));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    ws.columns.forEach((col, i) => {
      let w = 8;
      col.eachCell({ includeEmpty: false }, (c) => (w = Math.max(w, Math.min(50, String(c.value ?? '').length + 2))));
      col.width = w;
      if ((sh.rows || []).slice(1).some((r) => typeof r[i] === 'number' && Math.abs(r[i]) >= 100)) col.numFmt = '#,##0.##';
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/** One sheet as a real Excel file. */
export const downloadExcel = (fileName, rows) => downloadXlsx(`${fileName}-${indiaDate()}`, [{ name: fileName.replace(/^marcx-/, ''), rows }]);

export function downloadRows(fileName, rows, format) {
  if (format === 'csv') return downloadCsv(fileName, rows);
  return downloadXlsx(fileName, [{ name: fileName, rows }]);
}

/** Reads the first sheet of an .xlsx (or old .xls) file into objects keyed by the header row (lower-case). */
export async function readXlsx(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { isXls, readXls } = await import('./xls.js');
  if (isXls(bytes)) {
    const [names = [], ...rows] = readXls(bytes)[0] || [];
    const keys = names.map((x) => String(x ?? '').trim().toLowerCase());
    return rows.map((r) => Object.fromEntries(r.map((x, i) => [keys[i], x]).filter(([k, x]) => k && x !== ''))).filter((o) => Object.keys(o).length);
  }
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const head = [];
  ws.getRow(1).eachCell((c, i) => (head[i] = String(c.value ?? '').trim().toLowerCase()));
  const out = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const o = {};
    row.eachCell((c, i) => {
      if (head[i]) o[head[i]] = c.value && typeof c.value === 'object' && 'result' in c.value ? c.value.result : c.value;
    });
    if (Object.keys(o).length) out.push(o);
  });
  return out;
}

/** The first sheet of an Excel or CSV file as plain rows of cells (numbers stay numbers). */
export async function readTable(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { isXls, readXls } = await import('./xls.js');
  if (isXls(bytes)) return readXls(bytes)[0] || [];
  if (/\.csv$/i.test(file.name || '')) return csvRows(new TextDecoder().decode(bytes));
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer);
  return sheetRows(wb.worksheets[0]);
}
/** Cells of an ExcelJS sheet: formulas give their result, links and rich text their words. */
export function sheetRows(ws) {
  const out = [];
  ws?.eachRow({ includeEmpty: true }, (row) => {
    const cells = [];
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      const v = cell.value;
      cells[i - 1] = v && typeof v === 'object' && !(v instanceof Date) ? (v.result ?? v.text ?? v.richText?.map((t) => t.text).join('') ?? '') : (v ?? '');
    });
    out.push(cells);
  });
  return out;
}
export function csvRows(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') rows.at(-1).push(cell), (cell = '');
    else if (ch === '\n') rows.at(-1).push(cell.replace(/\r$/, '')), rows.push([]), (cell = '');
    else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some((x) => x !== ''));
}
