// One party's whole book: what they owe us (sales side) − what we owe them (purchase side).
import { TODAY, daysBetween } from './format.js';

export function partyBook(c, S, id, from = '', to = '9999-12-31') {
  const k = c.C(id);
  const sales = c.sales().filter((s) => s.contact === id);
  const bills = c.purchases().filter((p) => p.contact === id);
  const notes = (S.notes || []).filter((n) => n.status !== 'cancelled' && sales.some((s) => s.id === n.invoice));
  const pret = (S.purchaseReturns || []).filter((r) => r.status !== 'cancelled' && r.contact === id);
  const pay = S.pay.filter((p) => p.status !== 'cancelled' && p.type !== 'realloc');
  const rows = [];
  if (+k.opening) rows.push({ date: S.settings.openingDate, type: 'Old balance, from before the books', ref: '', what: k.openingNote || '', debit: k.opening > 0 ? +k.opening : 0, credit: k.opening < 0 ? -k.opening : 0 });
  // debit = they owe us more; credit = they owe us less (or we owe them)
  sales.forEach((s) => rows.push({ date: s.date, type: s.tax === 'bos' ? 'Normal bill' : 'GST bill', ref: c.billNo(s.id), what: s.lines.map((l) => `${c.mx(l.unit)} ${c.uname(c.U(l.unit))}`.trim()).join(', '), debit: c.saleTotal(s), credit: 0, go: `/sales?open=${encodeURIComponent(s.id)}` }));
  notes.forEach((n) =>
    rows.push({
      date: n.date,
      type: n.units?.length ? 'Sales return' : n.discount ? 'Discount' : n.kind === 'credit' ? 'Credit note' : 'Debit note',
      ref: n.id,
      what: [n.item && c.mx(n.item), c.billNo(n.invoice), n.reason].filter(Boolean).join(' · '),
      debit: n.kind === 'debit' ? n.amount : 0,
      credit: n.kind === 'credit' ? n.amount : 0,
    })
  );
  const receipts = {};
  pay
    .filter((p) => p.kind === 'in' && !p.type && (p.contact === id || sales.some((s) => s.id === p.doc)))
    .forEach((p) => {
      const key = p.rcpt || p.id;
      receipts[key] ||= { date: p.date, type: p.doc ? 'Receipt' : 'Receipt (advance)', ref: key, debit: 0, credit: 0, mode: p.mode, utr: p.utr || '', shot: (S.receipts || []).find((r) => r.id === key)?.shot || null, rcpt: key };
      receipts[key].credit += p.amount;
      receipts[key].what = [receipts[key].what, p.doc ? c.paidFor(p) : ''].filter(Boolean).join(' + ');
    });
  rows.push(...Object.values(receipts));
  pay.filter((p) => p.type === 'refund' && (p.contact === id || sales.some((s) => s.id === p.doc))).forEach((p) => rows.push({ date: p.date, type: 'Refund paid to them', ref: p.id, debit: p.amount, credit: 0, mode: p.mode }));
  bills.forEach((b) => rows.push({ date: b.date, type: 'Purchase bill (we owe)', ref: c.billNo(b.id), what: b.lines.map((u) => (b.lines.length > 1 ? `${c.mx(u)} ${c.uname(c.U(u))}` : c.uname(c.U(u)))).filter(Boolean).join(', '), debit: 0, credit: b.total, go: `/purchases?open=${encodeURIComponent(b.id)}` }));
  pret.forEach((r) => rows.push({ date: r.date, type: 'Purchase return', ref: r.id, what: c.billNo(r.pb), debit: r.amount, credit: 0 }));
  pay.filter((p) => p.kind === 'out' && !p.type && bills.some((b) => b.id === p.doc)).forEach((p) => rows.push({ date: p.date, type: 'Paid to them', ref: p.id, what: c.billNo(p.doc), debit: p.amount, credit: 0, mode: p.mode }));
  pay.filter((p) => p.kind === 'out' && p.doc === `OPEN:${id}`).forEach((p) => rows.push({ date: p.date, type: 'Old balance paid to them', ref: p.id, debit: p.amount, credit: 0, mode: p.mode }));
  pay.filter((p) => p.type === 'sellerRefund' && bills.some((b) => b.id === p.doc)).forEach((p) => rows.push({ date: p.date, type: 'Refund received from them', ref: p.id, debit: 0, credit: p.amount, mode: p.mode }));
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.debit ? -1 : 1));
  let bal = 0;
  rows.forEach((r) => {
    bal += r.debit - r.credit;
    r.bal = bal;
  });
  const opening = rows.filter((r) => r.date < from).reduce((a, r) => a + r.debit - r.credit, 0);
  const shown = rows.filter((r) => r.date >= from && r.date <= to);

  const theyOwe = sales.reduce((a, s) => a + c.saleDue(s), 0) + c.openDue(id);
  const weOwe = bills.reduce((a, b) => a + c.pbDue(b), 0) + c.openOwe(id);
  const advance = c.ledger(id).advance;
  const ageing = { a: 0, b: 0, c: 0 };
  let overdue = 0;
  const old = c.openDue(id);
  if (old) ageing[daysBetween(S.settings.openingDate, TODAY) <= 30 ? 'a' : daysBetween(S.settings.openingDate, TODAY) <= 60 ? 'b' : 'c'] += old;
  sales.forEach((s) => {
    const due = c.saleDue(s);
    if (!due) return;
    const d = daysBetween(s.date, TODAY);
    if (d <= 30) ageing.a += due;
    else if (d <= 60) ageing.b += due;
    else ageing.c += due;
    if (c.overdueDays(s) > 0) overdue += due;
  });
  return {
    k,
    sales,
    bills,
    notes,
    pret,
    rows: shown,
    opening,
    closing: bal,
    business: sales.reduce((a, s) => a + c.saleNet(s), 0) + bills.reduce((a, b) => a + c.pbNet(b), 0),
    soldTo: sales.reduce((a, s) => a + c.saleNet(s), 0),
    boughtFrom: bills.reduce((a, b) => a + c.pbNet(b), 0),
    theyOwe,
    weOwe,
    net: theyOwe - weOwe - advance,
    advance,
    overdue,
    ageing,
  };
}
