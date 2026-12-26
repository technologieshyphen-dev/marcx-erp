// Opens a bank statement in the browser: Excel, CSV / text, or PDF (also with a password). Nothing is uploaded.
import { readCsv, readPdfWords, readRows } from './bankcheck.js';

const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());

async function excelRows(bytes) {
  const { default: ExcelJS } = await import('exceljs/dist/exceljs.min.js').then((m) => (m.default?.Workbook ? m : { default: m }));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer);
  const plain = (v) => (v && typeof v === 'object' && !(v instanceof Date) ? (v.richText ? v.richText.map((x) => x.text).join('') : (v.result ?? v.text ?? '')) : (v ?? ''));
  return wb.worksheets.map((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => rows.push(Array.from({ length: row.cellCount }, (_, i) => plain(row.getCell(i + 1).value))));
    return rows;
  });
}
const htmlRows = (text) => [...new DOMParser().parseFromString(text, 'text/html').querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));

async function pdfWords(bytes, password) {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: bytes, password: password || undefined, isEvalSupported: false }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw Object.assign(new Error(password ? 'That password does not open this PDF' : 'This PDF has a password'), { password: true });
    throw new Error('This PDF cannot be opened. Download it again from net banking.');
  }
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const height = page.getViewport({ scale: 1 }).height;
    const { items } = await page.getTextContent();
    pages.push(items.filter((i) => i.str?.trim()).map((i) => ({ t: i.str.trim(), x: i.transform[4], x2: i.transform[4] + i.width, y: height - i.transform[5] })));
  }
  doc.destroy?.();
  return pages;
}

/** → { lines, from, to, closing, broken }. Throws { password: true } when the PDF needs its password. */
export async function readStatement(file, password = '') {
  const bytes = await bytesOf(file);
  const start = String.fromCharCode(...bytes.slice(0, 8));
  if (start.startsWith('%PDF')) return readPdfWords(await pdfWords(bytes, password));
  if (start.startsWith('PK')) {
    let problem;
    for (const rows of await excelRows(bytes)) {
      try {
        return readRows(rows);
      } catch (e) {
        problem = e;
      }
    }
    throw problem || new Error('The Excel file is empty');
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is the old Excel type (.xls) or it has a password. Open it in Excel, choose “Save as” .xlsx, and upload that. A CSV or PDF works too.');
  const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes);
  if (/<table|<tr/i.test(text.slice(0, 20000))) return readRows(htmlRows(text));
  return readRows(readCsv(text));
}
