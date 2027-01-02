// Excel (.xlsx) export / import in the browser. ExcelJS is loaded only when someone exports.
import { indiaDate } from './format.js';
import { downloadCsv } from './hooks.js';
import { shown } from './names.js';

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

/**
 * A sheet that people fill in: `style` = { heads, titles, notes, grey: rows by number, fill: { from, to, cols } (yellow),
 * numbers: columns, lists: [[column, words]] (drop-down), widths }. The rows above the first head stay in view.
 */
function paint(ws, { heads = [], titles = [], notes = [], grey = [], fill, numbers = [], lists = [], widths = [] }) {
  const line = { style: 'thin', color: { argb: 'FFD0D0D0' } };
  const border = { top: line, left: line, bottom: line, right: line };
  const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const letter = (n) => ws.getColumn(n).letter;
  ws.eachRow((row, n) => {
    const head = heads.includes(n);
    if (titles.includes(n)) row.font = { bold: true, size: 12, color: { argb: 'FF1F3A5F' } };
    else if (notes.includes(n)) row.font = { size: 9, color: { argb: 'FF595959' } };
    else
      row.eachCell((c) => {
        c.border = border;
        if (head) Object.assign(c, { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: solid('FF1F3A5F'), alignment: { horizontal: 'center', vertical: 'middle', wrapText: true } });
        else if (grey.includes(n)) c.font = { italic: true, color: { argb: 'FF7F7F7F' } };
      });
  });
  if (fill) for (let r = fill.from; r <= fill.to; r++) for (let c = 1; c <= fill.cols; c++) Object.assign(ws.getCell(r, c), { fill: solid('FFFFF7D6'), border });
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const [first, last] = [heads[0] + 1, fill?.to || ws.rowCount];
  for (const c of numbers) {
    for (let r = first; r <= last; r++) ws.getCell(r, c).numFmt = '#,##0';
    ws.dataValidations.add(`${letter(c)}${first}:${letter(c)}${last}`, { type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], allowBlank: true, showErrorMessage: true, errorTitle: 'Price', error: 'Only numbers' });
  }
  for (const [c, words] of lists) ws.dataValidations.add(`${letter(c)}${first}:${letter(c)}${last}`, { type: 'list', formulae: [`"${words.join(',')}"`], allowBlank: true });
}

/** sheets: [{ name, rows: [[header…], [values…], …], style }] */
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
    const ws = wb.addWorksheet(name, { views: [sh.style && !sh.style.fill ? {} : { state: 'frozen', xSplit: sh.style ? 1 : 0, ySplit: sh.style?.heads[0] || 1 }] });
    (sh.rows || []).forEach((r) => ws.addRow(r.map((v) => (typeof v === 'string' ? shown(v) : v))));
    if (sh.style) {
      paint(ws, sh.style);
      continue;
    }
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
