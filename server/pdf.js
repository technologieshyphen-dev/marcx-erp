// Invoice, delivery challan, receipt, note and statement PDFs made on the server: saved in the month's
// Drive folder and shared with buyers. Same figures as the screens (createEngine).
import PDFDocument from 'pdfkit';
import { amountInWords, fmtDate, stateCode } from '../src/lib/format.js';
import { bankLines, companyLines } from '../src/lib/company.js';
import { QC_ITEMS, docLabel } from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { pfAdvance, pfTotal } from '../src/lib/proforma.js';
import { PAYSLIP_WORDS, payslipLines } from '../src/lib/payslip.js';
import { isKycType, maskId } from '../src/lib/kyc.js';
import { partyBook } from '../src/lib/party.js';
import { periodName } from '../src/lib/periods.js';
import { BOLD, LOGO, ML_BOLD, ML_REGULAR, REGULAR } from './assets/pdf-assets.js';
import { asIs, shownIn } from '../src/lib/names.js';
import { billName, buyName, isDocNo } from '../src/lib/series.js';
import { clean, purchaseFolder, receiptFolder, returnFolder, saleFolder } from './layout.js';

const INK = '#141A33';
const MUTED = '#596180';
const LINE = '#D9DFEC';
const SOFT = '#F4F6FB';
const M = 40;
const W = 595.28 - M * 2;
const money = (n) => `₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(+n || 0)}`;
/** The book the paper is made from. A paper is drawn in one go, so two papers never mix. Old numbers are written as they are called today. */
let BOOK = {};
const text = (s) => shownIn(BOOK, String(s ?? '')).replace(/[^\u0020-\u017f\u20b9\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u2212\u2192\n]/g, '?');

/** A picture kept in the settings (logo, signature): data:image/png;base64,… → bytes, or null. */
const picture = (v) => (/^data:image\/(png|jpe?g);base64,/.test(v || '') ? Buffer.from(v.slice(v.indexOf(',') + 1), 'base64') : null);
function draw(doc, pic, x, y, opts) {
  try {
    doc.image(pic, x, y, opts);
    return true;
  } catch (e) {
    console.error('[pdf picture]', e.message);
    return false;
  }
}

function open(S, title) {
  BOOK = S;
  const doc = new PDFDocument({ size: 'A4', margin: M, font: REGULAR, info: { Title: shownIn(S, title), Producer: 'MARCX ERP' }, bufferPages: true });
  doc.registerFont('r', REGULAR);
  doc.registerFont('b', BOLD);
  doc.registerFont('ml', ML_REGULAR);
  doc.registerFont('mlb', ML_BOLD);
  doc.font('r').fillColor(INK);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));
  return { doc, finish: () => (doc.end(), done) };
}

function header(doc, S, { title, sub, no, date, extra = [] }) {
  const top = M;
  const s = S.settings;
  const own = picture(s.logo);
  if (!own || !draw(doc, own, M, top, { fit: [150, 44] })) doc.image(LOGO, M, top, { width: 118 });
  let y = top + (own ? 50 : 38);
  doc.font('b').fontSize(9.5).text(text(s.company), M, y, { width: 290 });
  doc.font('r').fontSize(8.5).fillColor(MUTED);
  const lines = companyLines(s);
  doc.text(text(lines.join('\n')), M, doc.y + 1, { width: 290, lineGap: 1 });
  const left = doc.y;
  doc.fillColor(INK).font('b').fontSize(17).text(text(title), 320, top, { width: W + M - 320, align: 'right' });
  if (sub) doc.font('r').fontSize(8.5).fillColor(MUTED).text(text(sub), 320, doc.y, { width: W + M - 320, align: 'right' });
  doc.fillColor(INK).fontSize(9.5).font('r');
  const meta = [title === 'STATEMENT' ? '' : `No: ${no}`, `Date: ${fmtDate(date)}`, ...extra].filter(Boolean);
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
  lines: [[k.address, k.place].filter(Boolean).join(', '), k.state && `${k.state}${stateCode(k.state) ? ` (${stateCode(k.state)})` : ''}`, k.phone && `Mobile: ${k.phone}`, k.gstin && `GSTIN: ${k.gstin}`],
});

/** Serial number. An item without one has an inside code, which is never printed. */
const sn = (u) => (u?.noSerial ? 'No serial yet' : u?.serial || '');
/** One item on a paper: name, MX number, serial, condition. */
const goods = (c, u, more = []) => [c.uname(u), [c.mx(u), sn(u), ...more].filter(Boolean).join(' · ')].filter(Boolean).join('\n');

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

/** Text that may hold Malayalam words: each part is written in its own font. */
const isMl = (s) => /[\u0D00-\u0D7F]/.test(s);
const runs = (line) => line.split(/([\u0D00-\u0D7F\u200C\u200D]+(?:[ .,()-]+[\u0D00-\u0D7F\u200C\u200D]+)*)/).filter(Boolean);
function mixed(doc, s, x, y, { width, size = 9, bold } = {}) {
  doc.fontSize(size);
  if (!isMl(String(s))) return doc.font(bold ? 'b' : 'r').text(text(s), x, y, { width, lineGap: 1 });
  doc.x = x;
  doc.y = y;
  for (const line of String(s).split('\n')) {
    const parts = runs(line);
    parts.forEach((p, i) => {
      doc.font(isMl(p) ? (bold ? 'mlb' : 'ml') : bold ? 'b' : 'r');
      const opts = { width, continued: i < parts.length - 1, lineGap: 1 };
      if (i) doc.text(isMl(p) ? p : text(p), opts);
      else doc.text(isMl(p) ? p : text(p), x, doc.y, opts);
    });
    if (!parts.length) doc.moveDown(1);
  }
  return doc;
}
function mixedHeight(doc, s, width, size = 9) {
  doc.fontSize(size);
  if (!isMl(String(s))) return doc.font('r').heightOfString(text(s), { width, lineGap: 1 });
  return String(s).split('\n').reduce((h, line) => {
    const w = runs(line).reduce((a, p) => (doc.font(isMl(p) ? 'ml' : 'r'), a + doc.widthOfString(isMl(p) ? p : text(p))), 0);
    return h + Math.max(1, Math.ceil(w / (width * 0.94))) * (size * 1.45);
  }, 0);
}

/** "Remarks" above the signature, only when “Print on bill” is ticked. */
function remarksBox(doc, remark, print = true) {
  const s = String(remark || '').trim();
  if (!s || print === false) return;
  const h = mixedHeight(doc, s, W - 20) + 26;
  if (doc.y + h > 780) {
    doc.addPage();
    doc.y = M;
  }
  const y = doc.y + 10;
  doc.roundedRect(M, y, W, h, 6).lineWidth(0.8).strokeColor(LINE).stroke();
  doc.font('b').fontSize(7.5).fillColor(MUTED).text('REMARKS', M + 10, y + 7, { width: W - 20 });
  doc.fillColor(INK);
  mixed(doc, s, M + 10, y + 18, { width: W - 20 });
  doc.x = M;
  doc.y = y + h + 2;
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
  // only what is filled in: no empty "Bank:" or "UPI:"
  const pay = bankLines(s).join('\n');
  doc.x = M;
  doc.y = y;
  if (pay) doc.text(text(pay), M, y, { width: 280, lineGap: 1 });
  if (note) doc.fillColor(MUTED).fontSize(8.2).text(text(note), M, doc.y + (pay ? 6 : 0), { width: 280 });
  doc.fillColor(INK).font('b').fontSize(8.8).text(text(`For ${s.company}`), 330, y + 6, { width: M + W - 330, align: 'right' });
  const seal = picture(s.seal);
  if (seal) draw(doc, seal, M + W - 120, doc.y + 2, { fit: [120, 46], align: 'right' });
  doc.font('r').fillColor(INK).text('Authorised signatory', 330, y + (seal ? 72 : 48), { width: M + W - 330, align: 'right' });
}
/** Title and figures of a sale document — shared with the screen (DocsPage) so both always agree. */
export async function invoicePdf(S, s) {
  const c = createEngine(S);
  const k = c.C(s.contact);
  const inter = c.saleInter(s);
  const normal = s.tax === 'bos';
  // A bill of December is known by its number in the sheet (MRC-386). A GST bill of before keeps the number it was issued with.
  const name = c.billNo(s.id);
  const no = normal || name === s.id ? name : asIs(s.id);
  const { doc, finish } = open(S, no);
  header(doc, S, {
    title: normal ? 'BILL' : 'TAX INVOICE',
    sub: normal ? '' : s.tax === 'margin' ? 'Margin scheme – Rule 32(5)' : 'GST on full price',
    no,
    date: s.date,
    extra: normal ? [] : [...(name !== s.id ? [`Our no: ${name}`] : []), `Place of supply: ${c.posOf(s)} (${stateCode(c.posOf(s))})`],
  });
  boxes(doc, [
    partyBox('Bill to', k),
    { label: 'Supply', name: normal ? 'Sale of goods' : k.gstin ? 'B2B (registered buyer)' : 'B2C (unregistered buyer)', lines: [!normal && s.tax === 'full' && (inter ? 'Other state → IGST 18%' : 'Same state → CGST 9% + SGST 9%'), s.challan && `Delivery challan: ${s.challan}`, s.eway && s.eway !== 'NA' && `E-way bill: ${s.eway}`, s.status === 'cancelled' && 'CANCELLED'] },
  ]);
  const item = (u) => goods(c, u, [u.cond]);
  const units = s.lines.map((l) => ({ l, u: c.U(l.unit) || {} }));
  const total = c.saleTotal(s);
  const adv = S.pay.filter((x) => x.doc === s.id && x.pf && x.status !== 'cancelled').reduce((a, x) => a + x.amount, 0);
  const paid = c.docPaid(s.id);
  // a discount or a return after the bill: without it the balance would not add up
  const change = c.saleNet(s) - total;
  const after = Math.abs(change) > 0.5 ? [[change < 0 ? 'Less: discount, returns' : 'Added later', money(Math.abs(change))]] : [];
  const got = [...(adv > 0 ? [['Advance received', money(adv)]] : []), ...(paid - adv > 0.5 || !adv ? [['Received', money(paid - adv)]] : [])];
  if (s.tax === 'full') {
    const base = (l) => l.base ?? l.price / 1.18;
    const gst = (x) => x.l.price - base(x.l);
    const sum = (f) => units.reduce((t, x) => t + f(x), 0);
    const half = (v) => money(Math.round((v / 2) * 100) / 100);
    table(doc, [{ label: '#', w: 4 }, { label: 'Item', w: 34 }, { label: 'HSN', w: 8 }, { label: 'Taxable value', w: 15, right: true }, ...(inter ? [{ label: 'IGST 18%', w: 14, right: true }] : [{ label: 'CGST 9%', w: 13, right: true }, { label: 'SGST 9%', w: 13, right: true }]), { label: 'Amount', w: 16, right: true }],
      units.map((x, i) => [i + 1, item(x.u), x.u.hsn, money(base(x.l)), ...(inter ? [money(gst(x))] : [half(gst(x)), half(gst(x))]), money(x.l.price)]),
      ['', 'Total', '', money(sum((x) => base(x.l))), ...(inter ? [money(sum(gst))] : [half(sum(gst)), half(sum(gst))]), money(total)]);
    const tax = units.reduce((a, x) => a + x.l.price - base(x.l), 0);
    totals(doc, [...(inter ? [['IGST 18%', money(tax)]] : [['CGST 9%', money(tax / 2)], ['SGST 9%', money(tax / 2)]]), ['Invoice total', money(total), true], ...after, ...got, ['Balance due', money(c.saleDue(s))]]);
  } else {
    table(doc, [{ label: '#', w: 4 }, { label: 'Item', w: 52 }, ...(normal ? [] : [{ label: 'HSN', w: 12 }]), { label: 'Qty', w: 8, right: true }, { label: 'Price', w: 20, right: true }],
      units.map(({ l, u }, i) => [i + 1, item(u), ...(normal ? [] : [u.hsn]), 1, money(l.price)]),
      ['', 'Total', ...(normal ? [] : ['']), units.length, money(total)]);
    totals(doc, [[normal ? 'Bill total' : 'Invoice total', money(total), true], ...after, ...got, ['Balance due', money(c.saleDue(s))]]);
  }
  doc.font('b').fontSize(9.2).text('Amount in words: ', M, doc.y + 4, { continued: true }).font('r').text(text(amountInWords(total)));
  if (s.tax === 'margin') doc.fontSize(8.4).fillColor(MUTED).text('Second-hand goods sold under the margin scheme, Rule 32(5) CGST Rules. Tax is included in the price. Input tax credit is not available on this invoice.', M, doc.y + 4, { width: W }).fillColor(INK);
  remarksBox(doc, s.remark, s.remarkPrint);
  footer(doc, S, S.settings.terms);
  return finish();
}

export async function challanPdf(S, s) {
  const c = createEngine(S);
  const { doc, finish } = open(S, s.challan);
  header(doc, S, { title: 'DELIVERY CHALLAN', sub: 'Shipping a sale', no: s.challan, date: s.shippedOn || s.date, extra: [`For bill: ${c.billNo(s.id)}`, s.eway && s.eway !== 'NA' ? `E-way bill: ${s.eway}` : ''].filter(Boolean) });
  boxes(doc, [partyBox('Consignee', c.C(s.contact))]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 36 }, { label: 'Item no', w: 14 }, { label: 'Serial / IMEI', w: 24 }, { label: 'HSN', w: 12 }, { label: 'Qty', w: 8, right: true }], s.lines.map((l, i) => { const u = c.U(l.unit) || {}; return [i + 1, c.uname(u), c.mx(u), sn(u), u.hsn, 1]; }), ['', 'Total', '', '', '', s.lines.length]);
  doc.fontSize(8.8).fillColor(MUTED).text('Not a tax invoice. Goods sent for delivery of the sale above.').fillColor(INK);
  remarksBox(doc, s.challanRemark, s.challanRemarkPrint);
  footer(doc, S);
  return finish();
}

export async function receiptPdf(S, r) {
  const c = createEngine(S);
  const k = c.C(r.contact);
  const rows = S.pay.filter((p) => p.rcpt === r.id && p.status !== 'cancelled');
  const { doc, finish } = open(S, r.id);
  header(doc, S, { title: 'PAYMENT RECEIPT', no: r.id, date: r.date });
  boxes(doc, [partyBox('Received from', k), { label: 'Payment', name: money(r.amount), lines: [`By ${r.mode}${r.app ? ` · ${r.app}` : ''}`, r.utr && `UTR / transaction ID: ${r.utr}`, r.payer && `Paid by: ${r.payer}`, r.note, r.status === 'cancelled' && 'CANCELLED'] }]);
  // a bill with several items: one line for each item that got something
  const lines = rows.flatMap((p) => {
    const s = p.doc && c.SL(p.doc);
    if (!s) return [[c.paidFor(p), '', money(p.amount), '']];
    const due = c.saleItems(s);
    return c.payItems(p).map((x) => [`${x.name} ${x.what}${x.name === c.billNo(s.id) ? '' : `\nBill ${c.billNo(s.id)}`}`, fmtDate(s.date), money(x.amount), money(due.find((i) => i.unit === x.unit)?.due || 0)]);
  });
  const cuts = (S.notes || []).filter((n) => n.rcpt === r.id && n.discount && n.status !== 'cancelled');
  table(doc, [{ label: 'For', w: 40 }, { label: 'Bill date', w: 16 }, { label: 'This receipt', w: 22, right: true }, { label: 'Still due', w: 22, right: true }], lines, ['Total', '', money(r.amount), '']);
  if (cuts.length) doc.font('r').fontSize(9.2).text(text(cuts.map((n) => `Discount ${n.id}: ${money(n.amount)} on ${[n.item && c.mx(n.item), c.billNo(n.invoice)].filter(Boolean).join(' · ')}. ${n.reason}`).join('\n')), M, doc.y, { width: W }).moveDown(0.5);
  doc.font('b').fontSize(9.2).text('Amount in words: ', M, doc.y, { continued: true }).font('r').text(text(amountInWords(r.amount)));
  doc.moveDown(0.6).font('b').fontSize(11).text(`Balance now: ${money(c.ledger(r.contact).balance)}`);
  remarksBox(doc, r.remark, r.remarkPrint);
  footer(doc, S);
  return finish();
}

export async function notePdf(S, n) {
  const c = createEngine(S);
  const s = c.SL(n.invoice);
  const { doc, finish } = open(S, n.id);
  header(doc, S, { title: n.units?.length ? 'SALES RETURN' : n.kind === 'credit' ? 'CREDIT NOTE' : 'DEBIT NOTE', sub: n.units?.length ? 'Credit note – goods received back' : n.discount ? 'Discount' : n.kind === 'credit' ? 'Price reduction' : 'Change in value', no: n.id, date: n.date, extra: [`For bill: ${c.billNo(s.id)} (${fmtDate(s.date)})`] });
  boxes(doc, [partyBox('Party', c.C(s.contact))]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Details', w: 70 }, { label: 'Amount', w: 25, right: true }], n.units?.length ? n.units.map((u, i) => [i + 1, goods(c, c.U(u) || {}), money(s.lines.find((l) => l.unit === u)?.price)]) : [[1, n.item ? `${c.mx(n.item)} ${c.uname(c.U(n.item))}\n${n.reason}` : n.reason, money(n.amount)]], ['', 'Total', money(n.amount)]);
  const tax = Math.abs(c.noteGst(n).tax);
  doc.fontSize(9.2).text(text(`Reason: ${n.reason}\nAmount in words: ${amountInWords(n.amount)}${s.tax === 'full' && tax ? `\nGST included: ${money(tax)}` : ''}`));
  footer(doc, S);
  return finish();
}

const words = (doc, amount) => doc.font('b').fontSize(9.2).text('Amount in words: ', M, doc.y, { continued: true }).font('r').text(text(amountInWords(amount)));
const signatures = (doc, left, right) => {
  if (doc.y > 720) doc.addPage();
  const y = doc.y + 46;
  doc.lineWidth(0.8).strokeColor(INK).moveTo(M, y).lineTo(M + 200, y).stroke().moveTo(M + W - 200, y).lineTo(M + W, y).stroke();
  doc.font('b').fontSize(8.8).fillColor(INK).text(left, M, y + 4, { width: 200 });
  doc.text(right, M + W - 200, y + 4, { width: 200, align: 'right' });
};

/** Purchase voucher: goes to the seller on WhatsApp. ID numbers only as their last 4 characters. */
export async function voucherPdf(S, pb) {
  const c = createEngine(S);
  const k = { ...c.C(pb.contact), ...(pb.sellerAs || {}) };
  const { doc, finish } = open(S, buyName(pb));
  header(doc, S, { title: 'PURCHASE VOUCHER', sub: 'Purchase from unregistered person (used goods)', no: buyName(pb), date: pb.date });
  const box = partyBox('Seller', k);
  box.lines.push([maskId(k.idno) && `ID: ${maskId(k.idno)}`, k.pan && `PAN: ${maskId(k.pan)}`].filter(Boolean).join(' · '));
  boxes(doc, [
    box,
    { label: 'Details', name: money(pb.total), lines: [`Bought by: ${c.staffName(pb.staff)}`, pb.status === 'cancelled' ? 'CANCELLED' : pb.status === 'received' ? `Goods received ${fmtDate(pb.receivedOn)}` : 'Goods not received yet', `Paid ${money(c.pbPaid(pb))}`, c.pbDue(pb) > 0 && `Still to pay ${money(c.pbDue(pb))}`] },
  ]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 34 }, { label: 'Item no', w: 13 }, { label: 'Serial / IMEI', w: 22 }, { label: 'HSN · condition', w: 17 }, { label: 'Price', w: 17, right: true }],
    pb.lines.map((id, i) => { const u = c.U(id) || {}; return [i + 1, c.uname(u), c.mx(u), sn(u), [u.hsn, u.cond].filter(Boolean).join(' · '), money(u.price)]; }), ['', 'Total', '', '', '', money(pb.total)]);
  words(doc, pb.total);
  remarksBox(doc, pb.remark, pb.remarkPrint);
  doc.moveDown(0.9);
  const note = `Seller declaration: I, ${k.name}, declare that I am the lawful owner of the goods above, they are not stolen or under any loan, and I have sold them to ${S.settings.company} of my own free will.`;
  const h = doc.heightOfString(text(note), { width: W - 20 }) + 16;
  if (doc.y + h > 740) doc.addPage();
  const y = doc.y;
  doc.roundedRect(M, y, W, h, 6).lineWidth(0.8).strokeColor(LINE).stroke();
  doc.fontSize(8.8).fillColor(INK).text(text(note), M + 10, y + 8, { width: W - 20 });
  doc.x = M;
  doc.y = y + h;
  signatures(doc, 'Seller signature', 'Authorised signatory');
  return finish();
}

/** Money paid to a seller (or back to a buyer). */
export async function paymentPdf(S, p) {
  const c = createEngine(S);
  const against = p.kind === 'in' ? c.SL(p.doc) : c.P(p.doc) || c.SL(p.doc);
  const k = c.C(p.contact || against?.contact);
  const { doc, finish } = open(S, p.id);
  header(doc, S, { title: p.kind === 'in' ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER', no: p.id, date: p.date });
  boxes(doc, [partyBox(p.kind === 'in' ? 'Received from' : 'Paid to', k), { label: 'Payment', name: money(p.amount), lines: [`By ${p.mode}`, (p.utr || p.ref) && `Reference: ${p.utr || p.ref}`, `For: ${c.paidFor(p)}`, p.status === 'cancelled' && 'VOID'] }]);
  words(doc, p.amount);
  signatures(doc, p.kind === 'in' ? 'Paid by' : 'Receiver signature', 'Authorised signatory');
  return finish();
}

export async function purchaseReturnPdf(S, n) {
  const c = createEngine(S);
  const pb = c.P(n.pb);
  const { doc, finish } = open(S, n.id);
  header(doc, S, { title: 'PURCHASE RETURN', sub: 'Debit note to supplier – goods sent back', no: n.id, date: n.date, extra: [`Against bill: ${c.billNo(n.pb)}${pb ? ` (${fmtDate(pb.date)})` : ''}`] });
  boxes(doc, [partyBox('Seller / dealer', c.C(n.contact))]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 70 }, { label: 'Value', w: 25, right: true }], n.units.map((id, i) => [i + 1, goods(c, c.U(id) || {}), money(c.U(id)?.price)]), ['', 'Total', money(n.amount)]);
  doc.fontSize(9.2).text(text(`Reason: ${n.reason}\nMoney: ${n.refundMode === 'adjust' ? 'Adjusted against the amount we owe' : `Refunded by ${n.refundMode}`}${n.status === 'cancelled' ? '\nCANCELLED' : ''}`));
  words(doc, n.amount);
  footer(doc, S);
  return finish();
}

/** A price offer that keeps the items on hold. The GST on it is only an estimate: the real one stands on the invoice. */
export async function proformaPdf(S, p) {
  const c = createEngine(S);
  const k = c.C(p.contact);
  const full = p.tax === 'full';
  const inter = k.state && k.state !== S.settings.state;
  const n = (l) => (l.unit ? 1 : +l.qty || 1) - (+l.off || 0);
  const lines = p.lines.filter((l) => n(l) > 0);
  const each = (l) => (full ? l.base ?? l.price / 1.18 : l.price);
  const net = lines.reduce((a, l) => a + each(l) * n(l), 0);
  const total = pfTotal(p);
  const adv = pfAdvance(S, p).all;
  const { doc, finish } = open(S, p.id);
  header(doc, S, { title: 'PROFORMA INVOICE', sub: 'This is not a tax invoice', no: p.id, date: p.date, extra: [p.validUntil && `Valid until: ${fmtDate(p.validUntil)}`, p.delivery && `Delivery: ${fmtDate(p.delivery)}`].filter(Boolean) });
  boxes(doc, [partyBox('To', k)]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 45 }, { label: 'Qty', w: 8, right: true }, { label: full ? 'Price before GST' : 'Price', w: 21, right: true }, { label: 'Amount', w: 21, right: true }],
    lines.map((l, i) => {
      const u = c.U(l.unit);
      const it = c.item(l.item || u?.item) || u || {};
      return [i + 1, [it.sku || u?.sku, `${it.brand || ''} ${it.model || ''}`.trim(), u && `${c.mx(u)} · ${sn(u)}`, +l.disc > 0 && `Discount ${money(l.disc)} each`].filter(Boolean).join('\n'), n(l), money(each(l)), money(each(l) * n(l))];
    }),
    ['', 'Total', lines.reduce((a, l) => a + n(l), 0), '', money(net)]);
  const gst = total - net;
  totals(doc, [
    ...(full ? (inter ? [['IGST 18% (estimate)', money(gst)]] : [['CGST 9% (estimate)', money(gst / 2)], ['SGST 9% (estimate)', money(gst / 2)]]) : []),
    ['Total', money(total), true],
    ...(adv > 0 ? [['Advance received', money(adv)], ['Balance', money(Math.max(0, total - adv))]] : []),
  ]);
  words(doc, total);
  if (p.tax === 'margin') doc.font('r').fontSize(8.4).fillColor(MUTED).text('GST is included in the price (margin scheme).', M, doc.y + 2, { width: W }).fillColor(INK);
  if (p.status === 'cancelled') doc.font('b').fontSize(10).text('CANCELLED', M, doc.y + 6);
  remarksBox(doc, p.note, true);
  footer(doc, S, ['This is a price offer and not a tax invoice. The items are kept for you until the date above. The bill with its own number is made when you confirm.', S.settings.terms].filter(Boolean).join('\n'));
  return finish();
}

/** Goods sent to a dealer on approval: a challan without a sale. */
export async function approvalChallanPdf(S, u) {
  const c = createEngine(S);
  const { doc, finish } = open(S, u.challan);
  header(doc, S, { title: 'DELIVERY CHALLAN', sub: 'Sale on approval at dealer', no: u.challan, date: u.sentOn });
  boxes(doc, [partyBox('Consignee', c.C(u.dealer))]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 36 }, { label: 'Item no', w: 14 }, { label: 'Serial / IMEI', w: 24 }, { label: 'HSN', w: 12 }, { label: 'Qty', w: 8, right: true }], [[1, c.uname(u), c.mx(u), sn(u), u.hsn, 1]]);
  doc.fontSize(8.8).fillColor(MUTED).text('Not a tax invoice. Goods sent on approval; the bill is made when the price is agreed.').fillColor(INK);
  footer(doc, S);
  return finish();
}

/** The quality check made at purchase, one block per unit. Kept beside the bill and the photos. */
export async function checklistPdf(S, pb) {
  const c = createEngine(S);
  const { doc, finish } = open(S, `Checklist ${buyName(pb)}`);
  header(doc, S, { title: 'PURCHASE CHECKLIST', no: buyName(pb), date: pb.date });
  boxes(doc, [partyBox('Seller', c.C(pb.contact)), { label: 'Bought by', name: c.staffName(pb.staff), lines: [`${pb.lines.length} item(s)`] }]);
  const mark = (v) => (v === true ? 'Yes' : v === false ? 'NO' : 'Not checked');
  pb.lines.map((id) => c.U(id)).filter((u) => u?.qc).forEach((u) => {
    if (doc.y > 640) doc.addPage();
    doc.font('b').fontSize(10.5).fillColor(INK).text(text(`${c.uname(u)} · ${c.mx(u)} · ${sn(u)} · ${u.cond}`), M, doc.y);
    doc.moveDown(0.4);
    table(doc, [{ label: 'Check', w: 60 }, { label: 'Result', w: 40 }], [...QC_ITEMS.map(([key, label]) => [label, mark(u.qc[key])]), ['Damage', u.qc.damage || 'None noted'], ...(u.qc.note ? [['Note', u.qc.note]] : []), ['Checked by', `${u.qc.by || ''} · ${fmtDate(String(u.qc.at || '').slice(0, 10))}`]]);
  });
  return finish();
}

/** First page of "Download all as one file": what was bought from whom, and the list of the papers behind it. */
export async function coverPdf(S, pb) {
  const c = createEngine(S);
  const k = { ...c.C(pb.contact), ...(pb.sellerAs || {}) };
  const { doc, finish } = open(S, `Papers ${buyName(pb)}`);
  header(doc, S, { title: 'PURCHASE PAPERS', sub: 'For the company only', no: buyName(pb), date: pb.date });
  const box = partyBox('Seller', k);
  box.lines.push([maskId(k.idno) && `ID: ${maskId(k.idno)}`, k.pan && `PAN: ${maskId(k.pan)}`].filter(Boolean).join(' · '));
  boxes(doc, [box, { label: 'Bought by', name: c.staffName(pb.staff), lines: [`Total ${money(pb.total)}`, `Paid ${money(c.pbPaid(pb))}`, c.pbDue(pb) > 0 && `Still to pay ${money(c.pbDue(pb))}`, pb.status === 'cancelled' && 'CANCELLED'].filter(Boolean) }]);
  table(doc, [{ label: '#', w: 5 }, { label: 'Item', w: 36 }, { label: 'Item no', w: 13 }, { label: 'Serial / IMEI', w: 24 }, { label: 'Condition', w: 16 }, { label: 'Price', w: 17, right: true }],
    pb.lines.map((id, i) => { const u = c.U(id) || {}; return [i + 1, c.uname(u), c.mx(u), sn(u), u.cond, money(u.price)]; }), ['', 'Total', '', '', '', money(pb.total)]);
  const docs = [...c.docsOf(pb.id).filter((d) => !isKycType(d.type)), ...c.kycOf(pb.contact)];
  doc.moveDown(1);
  table(doc, [{ label: '#', w: 5 }, { label: 'Paper', w: 55 }, { label: 'For', w: 24 }, { label: 'Added', w: 26 }], docs.length ? docs.map((d, i) => [i + 1, docLabel(d), d.unit ? c.mx(d.unit) : isKycType(d.type) ? 'Seller' : 'Whole bill', `${fmtDate(String(d.at).slice(0, 10))} · ${d.byName || ''}`]) : [['', 'No files yet', '', '']]);
  if (docs.some((d) => isKycType(d.type))) {
    doc.moveDown(0.8);
    doc.font('b').fontSize(9).fillColor(INK).text('The seller ID is private. Do not send it to anybody outside the company.', M, doc.y, { width: W });
  }
  return finish();
}

export async function statementPdf(S, contact, from, to) {
  const c = createEngine(S);
  const B = partyBook(c, S, contact, from || '', to || '9999-12-31');
  const k = c.C(contact);
  const { doc, finish } = open(S, `Statement ${k.name}`);
  const last = B.rows.at(-1)?.date || to || S.settings.openingDate;
  header(doc, S, { title: 'STATEMENT', sub: from ? `${fmtDate(from)} – ${fmtDate(to)}` : 'All entries', no: k.name, date: to && to < '9999' ? to : last });
  boxes(doc, [partyBox('Party', k), { label: 'Position', name: B.net >= 0 ? `To receive ${money(B.net)}` : `To pay ${money(-B.net)}`, lines: [`They owe: ${money(B.theyOwe)}`, B.weOwe ? `We owe: ${money(B.weOwe)}` : '', B.advance ? `Advance with us: ${money(B.advance)}` : '', B.overdue ? `Overdue: ${money(B.overdue)}` : ''] }]);
  const num = (v) => (v ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(v) : '');
  table(doc, [{ label: 'Date', w: 13 }, { label: 'Entry', w: 36 }, { label: 'Debit', w: 16, right: true }, { label: 'Credit', w: 16, right: true }, { label: 'Balance', w: 18, right: true }],
    [...(B.opening ? [['', 'Opening balance', '', '', num(B.opening)]] : []), ...B.rows.map((r) => [fmtDate(r.date), `${r.type} ${r.ref}${r.what ? `\n${r.what}` : ''}${r.utr ? `\nUTR ${r.utr}` : ''}`, num(r.debit), num(r.credit), num(Math.round(r.bal * 100) / 100) || '0'])]);
  footer(doc, S, 'Please tell us within 7 days if any entry is not correct.');
  return finish();
}

/** The money book for some dates: date, details, how it was paid, in, out, running balance. how 'all' = every entry; Cash, Bank or UPI = only those, without a balance. */
export async function accountPdf(S, id, from, to) {
  const c = createEngine(S);
  const how = ['Cash', 'Bank', 'UPI'].includes(id) ? id : '';
  const st = c.accountStatement(how, from || '', to || '9999-12-31');
  const name = how ? `Paid by ${how}` : 'Cash and bank';
  const { doc, finish } = open(S, `Money ${name}`);
  header(doc, S, { title: 'STATEMENT', sub: from ? `${fmtDate(from)} – ${fmtDate(to)}` : 'All entries', no: name, date: to && to < '9999' ? to : st.rows.at(-1)?.date || S.settings.openingDate });
  boxes(doc, [{ label: 'Money', name, lines: [how ? 'Only the entries with this label' : 'One balance for the business'] }, how ? { label: 'In these dates', name: `In ${money(st.inn)}`, lines: [`Out ${money(st.out)}`] } : { label: 'Closing balance', name: money(st.closing), lines: [`Opening ${money(st.opening)}`, `In ${money(st.inn)} · out ${money(st.out)}`] }]);
  const num = (v) => (v ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(v) : '');
  const cols = [{ label: 'Date', w: 13 }, { label: 'Details', w: how ? 57 : 41 }, { label: 'In', w: 15, right: true }, { label: 'Out', w: 15, right: true }, ...(how ? [] : [{ label: 'Balance', w: 16, right: true }])];
  const cut = (r) => (how ? r.slice(0, 4) : r);
  table(doc, cols, [...(!how && st.opening ? [['', 'Opening balance', '', '', num(st.opening)]] : []), ...st.rows.map((r) => cut([fmtDate(r.date), `${r.desc}${isDocNo(r.ref) ? ` · ${c.billNo(r.ref)}` : ''}${how ? '' : `\n${r.acct}`}`, num(r.inn), num(r.out), num(Math.round(r.bal * 100) / 100) || '0']))], cut(['', 'Total', num(st.inn), num(st.out), num(st.closing) || '0']));
  return finish();
}

/** Payslip with English and Malayalam labels. id: "period|staff" */
export async function payslipPdf(S, staff, period) {
  const c = createEngine(S);
  const st = (S.staff || []).find((x) => x.id === staff);
  const l = c.payrollLine(st, period);
  const { start, end } = c.pRange(period);
  const { days, rows, payments } = payslipLines(l, c, S);
  const W2 = PAYSLIP_WORDS;
  const { doc, finish } = open(S, `Payslip ${st.name} ${period}`);
  header(doc, S, { title: 'PAYSLIP', sub: `${fmtDate(start)} – ${fmtDate(end)}`, no: `${period} · ${st.name}`, date: l.sheet?.approvedAt ? l.sheet.approvedAt.slice(0, 10) : end });
  // both languages side by side on one line: English, then Malayalam in grey
  const label = (key, x, y, width, { size = 10, bold } = {}) => {
    const [en, ml] = W2[key];
    doc.font(bold ? 'b' : 'r').fontSize(size).fillColor(INK).text(en, x, y, { width, lineBreak: false });
    const w = doc.widthOfString(en);
    doc.font(bold ? 'mlb' : 'ml').fontSize(size - 1.2).fillColor(MUTED).text(ml, x + w + 7, y + 1.4, { width: width - w - 7, lineBreak: false });
    doc.fillColor(INK);
  };
  let y = doc.y;
  doc.roundedRect(M, y, W, 74, 6).lineWidth(0.8).strokeColor(LINE).stroke();
  label('name', M + 12, y + 10, 220, { size: 8.5 });
  doc.font('b').fontSize(13).text(text(st.name), M + 12, y + 24, { width: 240 });
  doc.font('r').fontSize(9).fillColor(MUTED).text(text([st.designation, st.phone].filter(Boolean).join(' · ')), M + 12, y + 42, { width: 240 }).fillColor(INK);
  days.forEach(([key, v], i) => {
    label(key, M + 270, y + 10 + i * 20, 200, { size: 9 });
    doc.font('b').fontSize(10.5).text(String(v ?? '—'), M + W - 60, y + 9 + i * 20, { width: 48, align: 'right' });
  });
  y += 88;
  rows.forEach((r) => {
    const h = r.note ? 32 : 24;
    if (r.strong) doc.rect(M, y, W, h).fill(SOFT);
    doc.fillColor(INK);
    label(r.key, M + 12, y + 7, 330, { bold: r.strong, size: r.key === 'net' ? 12 : 10 });
    if (r.note) doc.font('r').fontSize(8).fillColor(MUTED).text(text(r.note), M + 12, y + 20, { width: 330 }).fillColor(INK);
    doc.font(r.strong ? 'b' : 'r').fontSize(r.key === 'net' ? 13 : 10.5).text(text(`${r.sign || ''}${money(r.amount)}`), M + W - 172, y + 6, { width: 160, align: 'right' });
    doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
    y += h;
  });
  doc.x = M;
  doc.y = y + 12;
  words(doc, l.net);
  doc.moveDown(0.8);
  y = doc.y;
  if (payments.length) {
    payments.forEach((p) => {
      label('paid', M, y, 200, { size: 9.5 });
      doc.font('r').fontSize(9.5).text(text(`${p.text} · ${money(p.amount)}`), M + 130, y, { width: W - 130 });
      y += 16;
    });
    if (l.balance > 0.5) {
      label('balance', M, y, 200, { size: 9.5 });
      doc.font('b').fontSize(9.5).text(money(l.balance), M + 130, y);
      y += 16;
    }
  } else doc.font('r').fontSize(9.5).fillColor(MUTED).text(l.state === 'approved' ? 'Approved, not paid yet' : 'Draft, not approved yet', M, y).fillColor(INK);
  doc.x = M;
  doc.y = y + 8;
  remarksBox(doc, l.sheet?.note);
  signatures(doc, 'Staff signature', text(`For ${S.settings.company}`).slice(0, 44));
  return finish();
}

/** A salary advance: how much, when, how, and all advances of the month. */
export async function advancePdf(S, x) {
  const c = createEngine(S);
  const st = (S.staff || []).find((s) => s.id === x.staff) || { name: '—' };
  const period = c.pOf(x);
  const list = c.advancesIn(x.staff, period);
  const { doc, finish } = open(S, `Advance slip ${st.name} ${x.date}`);
  header(doc, S, { title: 'ADVANCE SLIP', sub: 'Salary advance', no: x.id, date: x.date });
  boxes(doc, [
    { label: 'Staff', name: st.name, lines: [st.designation, st.phone] },
    { label: 'Advance', name: money(x.amount), lines: [`Paid by ${[...new Set([x.mode, c.acctOf(x)].filter(Boolean))].join(' · ')}`, `Salary month: ${periodName(period)}`, x.note] },
  ]);
  table(doc, [{ label: '#', w: 6 }, { label: `Advances in ${periodName(period)}`, w: 54 }, { label: 'How', w: 22 }, { label: 'Amount', w: 20, right: true }], list.map((y, i) => [i + 1, `${fmtDate(y.date)}${y.id === x.id ? ' (this one)' : ''}`, c.acctOf(y), money(y.amount)]), ['', 'Total this month', '', money(list.reduce((a, y) => a + y.amount, 0))]);
  words(doc, x.amount);
  signatures(doc, 'Staff signature', text(`For ${S.settings.company}`).slice(0, 44));
  return finish();
}

/** Every report of a month in one PDF: a list of contents, then one part for each report, wide tables on their side. */
export async function reportPdf(S, { title, sub, list }) {
  BOOK = S;
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: M, font: REGULAR, info: { Title: title, Producer: 'MARCX ERP' }, bufferPages: true });
  doc.registerFont('r', REGULAR);
  doc.registerFont('b', BOLD);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));
  const PW = 841.89 - M * 2;
  const PH = 595.28;
  const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);
  const cell = (v) => (typeof v === 'number' ? num.format(Math.round(v)).replace('-', '−') : day(String(v ?? '')));
  doc.image(LOGO, M, M, { width: 130 });
  doc.font('b').fontSize(24).fillColor(INK).text(text(title), M, M + 70);
  doc.font('r').fontSize(11).fillColor(MUTED).text(text(`${S.settings.company} · ${sub}`)).text(text(`Made on ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. All amounts in rupees.`));
  doc.moveDown(1);
  list.forEach((r, i) => doc.font('r').fontSize(11.5).fillColor(INK).text(text(`${i + 1}.  ${r.title}`), { lineGap: 4 }));
  for (const r of list) {
    doc.addPage();
    doc.font('b').fontSize(15).fillColor(INK).text(text(r.title), M, M, { width: PW });
    doc.font('r').fontSize(9).fillColor(MUTED).text(text(r.sub || sub), { width: PW }).fillColor(INK);
    doc.y += 8;
    if (!r.rows.length) {
      doc.font('r').fontSize(10).fillColor(MUTED).text('Nothing in these days.').fillColor(INK);
      continue;
    }
    const right = new Set(r.right || []);
    const strong = new Set(r.strong || []);
    // the width of each column follows what is in it
    doc.font('r').fontSize(8);
    const want = r.head.map((h, i) => Math.max(34, Math.min(right.has(i) ? 90 : 230, Math.max(doc.widthOfString(text(h)) * 1.12, ...r.rows.slice(0, 300).map((x) => doc.widthOfString(text(cell(x[i])))), r.foot ? doc.widthOfString(text(cell(r.foot[i]))) * 1.08 : 0) + 12)));
    const all = want.reduce((a, b) => a + b, 0);
    const two = r.head.length === 2;
    const widths = two ? [PW * 0.5, PW * 0.2] : want.map((w) => (w / all) * PW);
    const xs = widths.reduce((a, w, i) => [...a, i ? a[i - 1] + widths[i - 1] : M], []);
    const total = widths.reduce((a, b) => a + b, 0);
    const draw = (cells, { bold, fill } = {}) => {
      doc.font(bold ? 'b' : 'r').fontSize(8);
      const h = Math.max(...cells.map((c, i) => doc.heightOfString(text(cell(c)), { width: widths[i] - 10 }))) + 7;
      if (doc.y + h > PH - M - 14) {
        doc.addPage();
        doc.y = M;
        draw(r.head, { bold: true, fill: SOFT });
        doc.font(bold ? 'b' : 'r').fontSize(8);
      }
      const y = doc.y;
      if (fill) doc.rect(M, y, total, h).fill(fill);
      cells.forEach((c, i) => doc.fillColor(typeof c === 'number' && c < 0 ? '#B3261E' : INK).text(text(cell(c)), xs[i] + 5, y + 3.5, { width: widths[i] - 10, align: right.has(i) ? 'right' : 'left' }));
      doc.moveTo(M, y + h).lineTo(M + total, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.fillColor(INK);
      doc.x = M;
      doc.y = y + h;
    };
    draw(r.head, { bold: true, fill: SOFT });
    r.rows.forEach((x) => draw(x, { bold: strong.has(x[0]), fill: strong.has(x[0]) ? '#FAFBFE' : '' }));
    if (r.foot) draw(r.foot, { bold: true, fill: SOFT });
  }
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('r').fontSize(7.5).fillColor(MUTED).text(text(`${S.settings.brand || 'MARCX'} · ${title}`), M, PH - 26, { width: PW / 2, lineBreak: false });
    doc.text(`${i + 1} / ${pages.count}`, M + PW / 2, PH - 26, { width: PW / 2, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

/** "MX-451 Name of the dealer": how a paper is called when it is saved or sent. */
export function paperName(S, no, contact, word = '') {
  const who = (S.contacts || []).find((k) => k.id === contact)?.name || '';
  return clean([word, shownIn(S, no).replace(/\//g, '-'), who].filter(Boolean).join(' '));
}
/** The PDF of a document id, or null. kind: sale | challan | receipt | note … */
export async function pdfFor(S, kind, id) {
  const find = (l) => (l || []).find((x) => x.id === id);
  const sale = (x) => (S.sales || []).find((s) => s.id === x);
  const made = async (x, no, contact, word, make) => ({ name: paperName(S, no, contact, word), buffer: await make(S, x) });
  const x = { sale: S.sales, challan: S.sales, receipt: S.receipts, note: S.notes, purchase: S.purchases, payment: S.pay, preturn: S.purchaseReturns, proforma: S.proformas, approval: S.units, cover: S.purchases, checklist: S.purchases }[kind];
  const rec = x && find(x);
  if (!rec) return null;
  if (kind === 'sale') return made(rec, billName(rec), rec.contact, '', invoicePdf);
  if (kind === 'challan') return rec.challan ? made(rec, rec.challan, rec.contact, '', challanPdf) : null;
  if (kind === 'receipt') return made(rec, rec.id, rec.contact, '', receiptPdf);
  if (kind === 'note') return made(rec, rec.id, sale(rec.invoice)?.contact, '', notePdf);
  if (kind === 'purchase') return made(rec, buyName(rec), rec.contact, '', voucherPdf);
  if (kind === 'payment') return made(rec, rec.rcpt || rec.id, rec.contact || (sale(rec.doc) || (S.purchases || []).find((p) => p.id === rec.doc))?.contact, '', paymentPdf);
  if (kind === 'preturn') return made(rec, rec.id, rec.contact, '', purchaseReturnPdf);
  if (kind === 'proforma') return made(rec, rec.id, rec.contact, '', proformaPdf);
  if (kind === 'approval') return rec.challan ? made(rec, rec.challan, rec.dealer, '', approvalChallanPdf) : null;
  if (kind === 'cover') return made(rec, buyName(rec), rec.contact, 'Papers', coverPdf);
  if (kind === 'checklist') return rec.lines.some((u) => (S.units || []).find((q) => q.id === u)?.qc) ? made(rec, buyName(rec), rec.contact, 'Checklist', checklistPdf) : null;
  return null;
}

const SHOT_EXT = { 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const live = (x) => x && !x.deleted;

/**
 * The PDFs that belong to one record: [{ key, folder, name, make }]. `key` is kept on the Drive file, so making
 * it again replaces the same file. Used after every save and for filling the folders with older bills.
 */
export function pdfsOf(state, collection, id) {
  const get = (c, i) => (state[c] || []).find((x) => x.id === i);
  // the key goes with the number in the book, the name is the one people know
  const one = (folder, key, no, make) => ({ key: `pdf:${key}`, folder, name: `${shownIn(state, no).replace(/\//g, '-')}.pdf`, make });
  const x = get(collection, id);
  if (!live(x)) return [];
  if (collection === 'sales') return [one(saleFolder(state, x), x.id, billName(x), () => invoicePdf(state, x)), ...(x.challan ? [one(saleFolder(state, x), x.challan, x.challan, () => challanPdf(state, x))] : [])];
  if (collection === 'receipts') return [one(receiptFolder(state, x), x.id, x.id, () => receiptPdf(state, x))];
  if (collection === 'notes') {
    const s = get('sales', x.invoice);
    return s ? [one(returnFolder(state, x, s.contact), x.id, x.id, () => notePdf(state, x))] : [];
  }
  if (collection === 'purchaseReturns') return [one(returnFolder(state, x, x.contact), x.id, x.id, () => purchaseReturnPdf(state, x))];
  if (collection === 'purchases') {
    const checked = x.lines.some((u) => get('units', u)?.qc);
    return [
      one(purchaseFolder(state, x), x.id.replace(/^PB/, 'PV').replace(/^MX-/, 'PV MX-'), `Voucher ${buyName(x)}`, () => voucherPdf(state, x)),
      ...(checked ? [{ key: `pdf:checklist:${x.id}`, folder: purchaseFolder(state, x), name: `Checklist ${shownIn(state, buyName(x))}.pdf`, make: () => checklistPdf(state, x) }] : []),
    ];
  }
  if (collection === 'pay' && x.kind === 'out' && get('purchases', x.doc)) return [one(purchaseFolder(state, get('purchases', x.doc)), x.id, x.id, () => paymentPdf(state, x))];
  return [];
}
/** The payment screenshot sits beside the receipt. */
export const shotPlace = (state, x) => ({ folder: receiptFolder(state, x), name: `${shownIn(state, x.id)} payment screenshot.${SHOT_EXT[x.shot?.mime] || 'jpg'}` });

/** After a save: puts the PDFs of new or changed bills, vouchers, receipts, notes and checklists in their month folders. */
export async function savePdfs(r, state, ops) {
  const list = ops.filter((o) => o.op !== 'delete');
  const touched = new Map(); // "collection:id" once each
  const add = (c, id) => id && touched.set(`${c}:${id}`, [c, id]);
  for (const o of list) {
    if (['sales', 'receipts', 'notes', 'purchaseReturns', 'purchases', 'pay'].includes(o.collection)) add(o.collection, o.id);
    // the voucher shows what is paid; the checklist belongs to the purchase
    if (o.collection === 'pay' && o.record?.kind === 'out') add('purchases', o.record.doc);
    if (o.collection === 'units' && o.record?.qc && (o.op === 'create' || !o.was || 'qc' in o.was)) add('purchases', o.record.pb);
  }
  let n = 0;
  for (const [c, id] of [...touched.values()].slice(0, 24)) {
    for (const f of pdfsOf(state, c, id)) {
      await r.storage.putTo(f.folder, { name: f.name, key: f.key, content: await f.make(), mime: 'application/pdf' });
      n++;
    }
    const x = c === 'receipts' && (state.receipts || []).find((q) => q.id === id);
    if (x?.shot?.id) {
      const to = shotPlace(state, x);
      await r.storage.moveTo(x.shot.id, to.folder, to.name).catch((e) => console.error('[move]', e.message));
    }
  }
  return n;
}
