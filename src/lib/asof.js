// The book as it stood at the end of a past day. createEngine(stateOn(S, '2026-12-28')) answers every question
// for that day: cash, stock, what dealers owed, profit … It never changes the book.
import { TODAY } from './format.js';

const live = (x) => x.status !== 'cancelled';

export function stateOn(S, date) {
  if (!date || date >= TODAY) return S;
  const upto = (x) => !x.date || x.date <= date;
  const list = (name, test = upto) => (S[name] || []).filter(test);
  const sales = list('sales');
  const saleIds = new Set(sales.map((s) => s.id));
  const laterSales = new Set((S.sales || []).filter((s) => !upto(s)).map((s) => s.id));
  // money received before the bill it was later used for: on that day it was an advance
  const pay = list('pay').map((p) => (laterSales.has(p.doc) ? { ...p, doc: '' } : p));
  const paidEarly = new Set(pay.filter((p) => p.kind === 'out' && live(p)).map((p) => p.doc));
  const purchases = list('purchases', (p) => upto(p) || paidEarly.has(p.id)).map((p) => (p.status === 'received' && (p.receivedOn || p.date) > date ? { ...p, status: 'ordered', receivedOn: '' } : p));
  const bill = new Map(purchases.map((p) => [p.id, p]));
  const notes = list('notes', (n) => upto(n) && saleIds.has(n.invoice));
  const purchaseReturns = list('purchaseReturns');

  const back = new Set(notes.filter((n) => live(n) && n.kind === 'credit').flatMap((n) => (n.units || []).map((u) => `${n.invoice}|${u}`)));
  const soldOn = new Map();
  for (const s of sales.filter(live).sort((a, b) => a.date.localeCompare(b.date))) for (const l of s.lines) if (!back.has(`${s.id}|${l.unit}`)) soldOn.set(l.unit, s.id);
  const sentBack = new Set(purchaseReturns.filter(live).flatMap((r) => r.units || []));
  const units = (S.units || [])
    .filter((u) => bill.has(u.pb) || !u.pb)
    .map((u) => {
      const pb = bill.get(u.pb);
      if (soldOn.has(u.id)) return { ...u, status: 'sold', sale: soldOn.get(u.id) };
      if (sentBack.has(u.id)) return { ...u, status: 'sent_back', sale: '' };
      if (pb && !live(pb)) return u;
      if (pb?.status === 'ordered') return { ...u, status: 'incoming', sale: '' };
      if (u.status === 'at_dealer' && u.sentOn && u.sentOn <= date) return u;
      return { ...u, status: u.status === 'damaged' ? 'damaged' : 'in_stock', sale: '' };
    });

  return {
    ...S,
    asOf: date,
    sales,
    pay,
    purchases,
    notes,
    purchaseReturns,
    units,
    ...Object.fromEntries(['expenses', 'income', 'capital', 'advances', 'salPay', 'transfers', 'receipts'].map((n) => [n, list(n)])),
    credits: list('credits').map((c) => ({ ...c, returns: (c.returns || []).filter(upto) })),
    jobs: (S.jobs || []).map((j) => (j.status === 'Done' && (j.doneOn || j.date) > date ? { ...j, status: 'Pending' } : j)),
  };
}
