// Invoice, delivery challan, receipt, note and statement PDFs made on the server: saved in the month's
// Drive folder and shared with buyers. Same figures as the screens (createEngine).
import PDFDocument from 'pdfkit';
import { amountInWords, finYear, fmtDate, stateCode } from '../src/lib/format.js';
import { createEngine } from '../src/lib/engine.js';
import { partyBook } from '../src/lib/party.js';
import { BOLD, LOGO, REGULAR } from './assets/pdf-assets.js';
import { receiptFolder, returnFolder, saleFolder } from './layout.js';

const INK = '#141A33';
const MUTED = '#596180';
const LINE = '#D9DFEC';
const SOFT = '#F4F6FB';
const M = 40;
const W = 595.28 - M * 2;
const money = (n) => `₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(+n || 0)}`;
const text = (s) => String(s ?? '').replace(/[^\u0020-\u017f\u20b9\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u2212\u2192\n]/g, '?');

function open(title) {
  const doc = new PDFDocument({ size: 'A4', margin: M, font: REGULAR, info: { Title: title, Producer: 'MARCX ERP' }, bufferPages: true });
  doc.registerFont('r', REGULAR);
  doc.registerFont('b', BOLD);
  doc.font('r').fillColor(INK);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));
  return { doc, finish: () => (doc.end(), done) };
}

function header(doc, S, { title, sub, no, date, extra = [] }) {
  const top = M;
  doc.image(LOGO, M, top, { width: 118 });
  const s = S.settings;
  let y = top + 38;
  doc.font('b').fontSize(9.5).text(text(s.company), M, y, { width: 290 });
  doc.font('r').fontSize(8.5).fillColor(MUTED);
  const lines = [s.address, [s.phone && `Ph ${s.phone}`, s.email].filter(Boolean).join(' · '), `${s.gstin ? `GSTIN: ${s.gstin} · ` : ''}State: ${s.state} (${stateCode(s.state)})`].filter(Boolean);
  doc.text(text(lines.join('\n')), M, doc.y + 1, { width: 290, lineGap: 1 });
  const left = doc.y;
  doc.fillColor(INK).font('b').fontSize(17).text(text(title), 320, top, { width: W + M - 320, align: 'right' });
  if (sub) doc.font('r').fontSize(8.5).fillColor(MUTED).text(text(sub), 320, doc.y, { width: W + M - 320, align: 'right' });
  doc.fillColor(INK).fontSize(9.5).font('r');
  const meta = [title === 'STATEMENT' ? '' : `No: ${no}`, `Date: ${fmtDate(date)}`, `FY: ${finYear(date)}`, ...extra].filter(Boolean);
  doc.moveDown(0.4);
  meta.forEach((m) => doc.text(text(m), 320, doc.y, { width: W + M - 320, align: 'right' }));
  y = Math.max(left, doc.y) + 10;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.4).strokeColor(INK).stroke();
  doc.y = y + 12;
}

function boxes(doc, list) {
  const gap = 12;
  const w = (W - gap * (list.length - 1)) / list.length;
  const y = doc.y;
  const heights = list.map((b) => {
    doc.font('b').fontSize(10.5);
    let h = 22 + doc.heightOfString(text(b.name || ''), { width: w - 20 });
    doc.font('r').fontSize(9);
    return h + doc.heightOfString(text(b.lines.filter(Boolean).join('\n')), { width: w - 20, lineGap: 1 }) + 12;
  });
  const h = Math.max(...heights);
  list.forEach((b, i) => {
    const x = M + i * (w + gap);
    doc.roundedRect(x, y, w, h, 6).lineWidth(0.8).strokeColor(LINE).stroke();
    doc.font('b').fontSize(7.5).fillColor(MUTED).text(text(b.label.toUpperCase()), x + 10, y + 8, { width: w - 20 });
    doc.font('b').fontSize(10.5).fillColor(INK).text(text(b.name || ''), x + 10, doc.y + 2, { width: w - 20 });
    doc.font('r').fontSize(9).text(text(b.lines.filter(Boolean).join('\n')), x + 10, doc.y + 1, { width: w - 20, lineGap: 1 });
  });
  doc.x = M;
  doc.y = y + h + 14;
}
const partyBox = (label, k) => ({
  label,
  name: k.name,
  lines: [[k.address, k.place].filter(Boolean).join(', '), `${k.state || ''} (${stateCode(k.state)})`, k.phone && `Mobile: ${k.phone}`, k.gstin && `GSTIN: ${k.gstin}`],
});

/** cols: [{ label, w (share), right }] */
function table(doc, cols, rows, foot) {
  const total = cols.reduce((a, c) => a + c.w, 0);
  const widths = cols.map((c) => (c.w / total) * W);
  const xs = widths.reduce((a, w, i) => [...a, i ? a[i - 1] + widths[i - 1] : M], []);
  const draw = (cells, { bold, fill } = {}) => {
    doc.font(bold ? 'b' : 'r').fontSize(8.8);
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(text(c), { width: widths[i] - 12, lineGap: 1 }))) + 10;
    if (doc.y + h > 841.89 - M - 20) {
      doc.addPage();
      doc.y = M;
    }
    const y = doc.y;
    if (fill) doc.rect(M, y, W, h).fill(fill);
    doc.fillColor(INK);
    cells.forEach((c, i) => {
      doc.rect(xs[i], y, widths[i], h).lineWidth(0.6).strokeColor(LINE).stroke();
      doc.text(text(c), xs[i] + 6, y + 5, { width: widths[i] - 12, align: cols[i].right ? 'right' : 'left', lineGap: 1 });
    });
    doc.x = M;
    doc.y = y + h;
  };
  draw(cols.map((c) => c.label), { bold: true, fill: SOFT });
  rows.forEach((r) => draw(r));
  if (foot) draw(foot, { bold: true, fill: SOFT });
  doc.y += 12;
}

function totals(doc, rows) {
  const w = 235;
  const x = M + W - w;
  rows.forEach(([label, value, strong]) => {
    if (doc.y > 760) doc.addPage();
    const y = doc.y;
    doc.font(strong ? 'b' : 'r').fontSize(strong ? 11.5 : 9.5).fillColor(strong ? INK : MUTED);
    doc.text(text(label), x, y, { width: 120 });
    doc.fillColor(INK).text(text(value), x + 100, y, { width: w - 100, align: 'right' });
    doc.y = y + (strong ? 19 : 15);
  });
  doc.x = M;
}

function footer(doc, S, note) {
  if (doc.y > 700) doc.addPage();
  const y = Math.max(doc.y + 18, doc.y);
  const s = S.settings;
  doc.font('r').fontSize(8.8).fillColor(INK);
  doc.text(text([s.bank && `Bank: ${s.bank}`, s.upi && `UPI: ${s.upi}`].filter(Boolean).join('\n')), M, y, { width: 280 });
  if (note) doc.fillColor(MUTED).fontSize(8.2).text(text(note), M, doc.y + 6, { width: 280 });
  doc.fillColor(INK).font('b').fontSize(8.8).text(text(`For ${s.company}`), 330, y + 6, { width: M + W - 330, align: 'right' });
  doc.font('r').text('Authorised signatory', 330, y + 48, { width: M + W - 330, align: 'right' });
}

/** Title and figures of a sale document — shared with the screen (DocsPage) so both always agree. */
export async function invoicePdf(S, s) {
  const c = createEngine(S);
  const k = c.C(s.contact);
  const inter = c.saleInter(s);
  const normal = s.tax === 'bos';
  const { doc, finish } = open(s.id);
  header(doc, S, {
    title: normal ? 'BILL' : 'TAX INVOICE',
    sub: normal ? '' : s.tax === 'margin' ? 'Margin scheme – Rule 32(5)' : 'GST on full price',
    no: s.id,
    date: s.date,
    extra: normal ? [] : [`Place of supply: ${c.posOf(s)} (${stateCode(c.posOf(s))})`],
  });
  boxes(doc, [
    partyBox('Bill to', k),
    { label: 'Supply', name: normal ? 'Sale of goods' : k.gstin ? 'B2B (registered buyer)' : 'B2C (unregistered buyer)', lines: [!normal && s.tax === 'full' && (inter ? 'Other state → IGST 18%' : 'Same state → CGST 9% + SGST 9%'), s.challan && `Delivery challan: ${s.challan}`, s.eway && s.eway !== 'NA' && `E-way bill: ${s.eway}`, s.status === 'cancelled' && 'CANCELLED'] },
  ]);
  const item = (u) => `${c.uname(u)}\n${u.serial} · ${u.cond}`;
  const units = s.lines.map((l) => ({ l, u: c.U(l.unit) || {} }));
  const total = c.saleTotal(s);
  if (s.tax === 'full') {
    const base = (l) => l.base ?? l.price / 1.18;
    table(doc, [{ label: '#', w: 4 }, { label: 'Description / serial', w: 40 }, { label: 'HSN', w: 10 }, { label: 'Taxable value', w: 16, right: true }, { label: 'GST 18%', w: 14, right: true }, { label: 'Amount', w: 16, right: true }],
      units.map(({ l, u }, i) => [i + 1, item(u), u.hsn, money(base(l)), money(l.price - base(l)), money(l.price)]),
      ['', 'Total', '', money(units.reduce((a, x) => a + base(x.l), 0)), money(units.reduce((a, x) => a + x.l.price - base(x.l), 0)), money(total)]);
    const tax = units.reduce((a, x) => a + x.l.price - base(x.l), 0);
    totals(doc, [...(inter ? [['IGST 18%', money(tax)]] : [['CGST 9%', money(tax / 2)], ['SGST 9%', money(tax / 2)]]), ['Invoice total', money(total), true], ['Received', money(c.docPaid(s.id))], ['Balance due', money(c.saleDue(s))]]);
  } else {
    table(doc, [{ label: '#', w: 4 }, { label: 'Description / serial', w: 52 }, ...(normal ? [] : [{ label: 'HSN', w: 12 }]), { label: 'Qty', w: 8, right: true }, { label: 'Price', w: 20, right: true }],
      units.map(({ l, u }, i) => [i + 1, item(u), ...(normal ? [] : [u.hsn]), 1, money(l.price)]),
      ['', 'Total', ...(normal ? [] : ['']), units.length, money(total)]);
    totals(doc, [[normal ? 'Bill total' : 'Invoice total', money(total), true], ['Received', money(c.docPaid(s.id))], ['Balance due', money(c.saleDue(s))]]);
  }
  doc.font('b').fontSize(9.2).text('Amount in words: ', M, doc.y + 4, { continued: true }).font('r').text(text(amountInWords(total)));
  if (s.tax === 'margin') doc.fontSize(8.4).fillColor(MUTED).text('Second-hand goods sold under the margin scheme, Rule 32(5) CGST Rules. Tax is included in the price. Input tax credit is not available on this invoice.', M, doc.y + 4, { width: W }).fillColor(INK);
  footer(doc, S, S.settings.terms);
  return finish();
}

export async function challanPdf(S, s) {
  const c = createEngine(S);
  const { doc, finish } = open(s.challan);
  header(doc, S, { title: 'DELIVERY CHALLAN', sub: 'Shipping a sale', no: s.challan, date: s.shippedOn || s.date, extra: [`Against: ${s.id}`, s.eway && s.eway !== 'NA' ? `E-way bill: ${s.eway}` : ''].filter(Boolean) });
  boxes(doc, [partyBox('Consignee', c.C(s.contact))]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 40 }, { label: 'Serial / IMEI', w: 30 }, { label: 'HSN', w: 12 }, { label: 'Qty', w: 8, right: true }], s.lines.map((l, i) => { const u = c.U(l.unit) || {}; return [i + 1, c.uname(u), u.serial, u.hsn, 1]; }), ['', 'Total', '', '', s.lines.length]);
  doc.fontSize(8.8).fillColor(MUTED).text('Not a tax invoice. Goods sent for delivery of the sale above.').fillColor(INK);
  footer(doc, S);
  return finish();
}

export async function receiptPdf(S, r) {
  const c = createEngine(S);
  const k = c.C(r.contact);
  const rows = S.pay.filter((p) => p.rcpt === r.id && p.status !== 'cancelled');
  const { doc, finish } = open(r.id);
  header(doc, S, { title: 'PAYMENT RECEIPT', no: r.id, date: r.date });
  boxes(doc, [partyBox('Received from', k), { label: 'Payment', name: money(r.amount), lines: [`By ${r.mode}${r.app ? ` · ${r.app}` : ''}`, r.utr && `UTR / transaction ID: ${r.utr}`, r.payer && `Paid by: ${r.payer}`, r.note, r.status === 'cancelled' && 'CANCELLED'] }]);
  table(doc, [{ label: 'Against', w: 34 }, { label: 'Bill date', w: 20 }, { label: 'This receipt', w: 22, right: true }, { label: 'Still due', w: 22, right: true }],
    rows.map((p) => { const s = p.doc && c.SL(p.doc); return [p.doc || 'Advance (not used yet)', s ? fmtDate(s.date) : '', money(p.amount), s ? money(c.saleDue(s)) : '']; }), ['Total', '', money(r.amount), '']);
  doc.font('b').fontSize(9.2).text('Amount in words: ', M, doc.y, { continued: true }).font('r').text(text(amountInWords(r.amount)));
  doc.moveDown(0.6).font('b').fontSize(11).text(`Balance now: ${money(c.ledger(r.contact).balance)}`);
  footer(doc, S);
  return finish();
}

export async function notePdf(S, n) {
  const c = createEngine(S);
  const s = c.SL(n.invoice);
  const { doc, finish } = open(n.id);
  header(doc, S, { title: n.units?.length ? 'SALES RETURN' : n.kind === 'credit' ? 'CREDIT NOTE' : 'DEBIT NOTE', sub: n.units?.length ? 'Credit note – goods received back' : n.kind === 'credit' ? 'Price reduction' : 'Change in value', no: n.id, date: n.date, extra: [`Against: ${s.id} (${fmtDate(s.date)})`] });
  boxes(doc, [partyBox('Party', c.C(s.contact))]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Details', w: 70 }, { label: 'Amount', w: 25, right: true }], n.units?.length ? n.units.map((u, i) => [i + 1, `${c.uname(c.U(u))} · ${c.U(u)?.serial}`, money(s.lines.find((l) => l.unit === u)?.price)]) : [[1, n.reason, money(n.amount)]], ['', 'Total', money(n.amount)]);
  const tax = Math.abs(c.noteGst(n).tax);
  doc.fontSize(9.2).text(text(`Reason: ${n.reason}\nAmount in words: ${amountInWords(n.amount)}${s.tax === 'full' && tax ? `\nGST included: ${money(tax)}` : ''}`));
  footer(doc, S);
  return finish();
}

export async function statementPdf(S, contact, from, to) {
  const c = createEngine(S);
  const B = partyBook(c, S, contact, from || '', to || '9999-12-31');
  const k = c.C(contact);
  const { doc, finish } = open(`Statement ${k.name}`);
  const last = B.rows.at(-1)?.date || to || S.settings.openingDate;
  header(doc, S, { title: 'STATEMENT', sub: from ? `${fmtDate(from)} – ${fmtDate(to)}` : 'All entries', no: k.name, date: to && to < '9999' ? to : last });
  boxes(doc, [partyBox('Party', k), { label: 'Position', name: B.net >= 0 ? `To receive ${money(B.net)}` : `To pay ${money(-B.net)}`, lines: [`They owe: ${money(B.theyOwe)}`, B.weOwe ? `We owe: ${money(B.weOwe)}` : '', B.advance ? `Advance with us: ${money(B.advance)}` : '', B.overdue ? `Overdue: ${money(B.overdue)}` : ''] }]);
  const num = (v) => (v ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(v) : '');
  table(doc, [{ label: 'Date', w: 13 }, { label: 'Entry', w: 36 }, { label: 'Debit', w: 16, right: true }, { label: 'Credit', w: 16, right: true }, { label: 'Balance', w: 18, right: true }],
    [...(B.opening ? [['', 'Opening balance', '', '', num(B.opening)]] : []), ...B.rows.map((r) => [fmtDate(r.date), `${r.type} ${r.ref}${r.utr ? `\nUTR ${r.utr}` : ''}`, num(r.debit), num(r.credit), num(Math.round(r.bal * 100) / 100) || '0'])]);
  footer(doc, S, 'Please tell us within 7 days if any entry is not correct.');
  return finish();
}

/** The PDF of a document id, or null. kind: sale | challan | receipt | note */
export async function pdfFor(S, kind, id) {
  const find = (l) => (l || []).find((x) => x.id === id);
  if (kind === 'sale') return find(S.sales) && { name: id, buffer: await invoicePdf(S, find(S.sales)) };
  if (kind === 'challan') return find(S.sales)?.challan ? { name: find(S.sales).challan, buffer: await challanPdf(S, find(S.sales)) } : null;
  if (kind === 'receipt') return find(S.receipts) && { name: id, buffer: await receiptPdf(S, find(S.receipts)) };
  if (kind === 'note') return find(S.notes) && { name: id, buffer: await notePdf(S, find(S.notes)) };
  return null;
}

/** After a save: puts new or changed invoices, challans, receipts and notes as PDFs in their month folders. */
export async function savePdfs(r, state, ops) {
  const touched = (c) => [...new Set(ops.filter((o) => o.collection === c && o.op !== 'delete').map((o) => o.id))].slice(0, 12);
  const file = (id) => `${id.replace(/\//g, '-')}.pdf`;
  const put = (folder, id, content) => r.storage.putTo(folder, { name: file(id), key: `pdf:${id}`, content, mime: 'application/pdf' });
  let n = 0;
  for (const id of touched('sales')) {
    const s = state.sales.find((x) => x.id === id);
    if (!s) continue;
    await put(saleFolder(state, s), s.id, await invoicePdf(state, s));
    if (s.challan) await put(saleFolder(state, s), s.challan, await challanPdf(state, s));
    n++;
  }
  for (const id of touched('receipts')) {
    const x = (state.receipts || []).find((q) => q.id === id);
    if (!x) continue;
    const folder = receiptFolder(state, x);
    await put(folder, x.id, await receiptPdf(state, x));
    if (x.shot?.id) await r.storage.moveTo(x.shot.id, folder, `${x.id.replace(/\//g, '-')} payment screenshot.${{ 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[x.shot.mime] || 'jpg'}`).catch((e) => console.error('[move]', e.message));
    n++;
  }
  for (const id of touched('notes')) {
    const x = (state.notes || []).find((q) => q.id === id);
    const s = x && state.sales.find((q) => q.id === x.invoice);
    if (!s) continue;
    await put(returnFolder(state, x, s.contact), x.id, await notePdf(state, x));
    n++;
  }
  return n;
}
