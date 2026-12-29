// Deleting and cancelling records, one or many at once.
//
//   our own records (purchase bill, payment, receipt, expense, stock entry, contact, proforma) → deleted:
//     they leave the book, together with what belongs to them, and wait in the recycle bin for 30 days
//   bills, credit and debit notes with a number → cancelled: the number stays in the book, marked "Cancelled"
//
// These functions only change the state they are given. The server runs them (POST /remove, /bin/restore,
// /changes/decide) after it has checked the e-mailed code or the approval; the browser uses them for the preview.
import { cancelSale, docLabel, docName, isOpenDoc, voidNote, voidPurchaseReturn } from './actions.js';
import { createEngine } from './engine.js';
import { fmtDate, inr } from './format.js';
import { DEFAULT_PERIOD_RULES, periodName, periodOfRecord } from './periods.js';

export const BIN_DAYS = 30;
export const REMOVABLE = {
  purchases: 'Purchase bill',
  units: 'Stock entry',
  pay: 'Payment',
  receipts: 'Receipt',
  expenses: 'Expense',
  income: 'Other income',
  contacts: 'Contact',
  proformas: 'Proforma',
  sales: 'Invoice',
  notes: 'Credit / debit note',
  purchaseReturns: 'Purchase return',
  salPay: 'Salary payment',
  advances: 'Salary advance',
  transfers: 'Move between accounts',
  credits: 'Credit given',
  creditReturns: 'Credit that came back',
  docs: 'File',
};
/** One "came back" line of a credit has no record of its own: credit id + # + its place, date and amount. */
export const returnKey = (credit, i) => `${credit.id}#${credit.returns[i].id || `${i}-${credit.returns[i].date}-${credit.returns[i].amount}`}`;
const findReturn = (e, key) => {
  const [id, mark] = String(key).split('#');
  const credit = byId(e.credits, id);
  const at = credit ? credit.returns.findIndex((x, i) => (x.id || `${i}-${x.date}-${x.amount}`) === mark) : -1;
  return at < 0 ? null : { credit, at, line: credit.returns[at] };
};
/** These keep their number: they are cancelled, never deleted. */
export const CANCEL_ONLY = ['sales', 'notes', 'purchaseReturns'];

const no = (msg) => {
  throw new Error(msg);
};
const byId = (list, id) => (list || []).find((r) => r.id === id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function openMonth(e, rec, field = 'date') {
  if (!rec?.[field]) return;
  const p = periodOfRecord(rec, e.settings.periodRules || DEFAULT_PERIOD_RULES, field);
  if ((e.closings || []).some((c) => c.id === p && c.status === 'closed')) no(`${periodName(p)} is closed — an admin must open that month again first`);
}
/** Takes rows out of a collection and remembers them for the bin. */
function take(e, rows, collection, test) {
  const gone = (e[collection] || []).filter(test);
  if (!gone.length) return gone;
  e[collection] = e[collection].filter((x) => !gone.includes(x));
  gone.forEach((record) => rows.push({ collection, record }));
  return gone;
}

/** The mark "original bill received" follows the files that are really there. */
function markBill(e, d) {
  const pb = d.type === 'bill' && byId(e.purchases, d.pb);
  if (!pb) return;
  for (const uid of d.unit ? [d.unit] : pb.lines) {
    const u = byId(e.units, uid);
    if (!u) continue;
    const has = (e.docs || []).some((x) => x.status !== 'removed' && x.type === 'bill' && x.pb === d.pb && (!x.unit || x.unit === uid));
    if (has) u.billStatus = 'received';
    else if (u.billStatus === 'received') u.billStatus = 'pending';
  }
}
function unitFree(e, u) {
  if (!u) return;
  if (u.status === 'sold') no(`${u.serial} is already sold on ${u.sale} — it cannot be deleted. Cancel or return that sale first`);
  if (u.status === 'at_dealer') no(`${u.serial} is with ${byId(e.contacts, u.dealer)?.name || 'a dealer'} — take it back to stock first`);
  const s = e.sales.find((x) => x.lines.some((l) => l.unit === u.id));
  if (s) no(`${u.serial} is written on ${s.id}${s.status === 'cancelled' ? ' (cancelled)' : ''}. That bill must stay complete, so this cannot be deleted`);
  const pf = (e.proformas || []).find((x) => !x.deleted && x.status === 'draft' && x.lines.some((l) => l.unit === u.id));
  if (pf) no(`${u.serial} is on the proforma ${pf.id} — delete that first`);
}
const unitExtras = (e, rows, ids) => {
  take(e, rows, 'jobs', (j) => ids.includes(j.unit));
  take(e, rows, 'followups', (f) => f.unit && ids.includes(f.unit));
};

const HOW = {
  purchases(e, pb, rows) {
    openMonth(e, pb);
    const units = pb.lines.map((id) => byId(e.units, id)).filter(Boolean);
    units.forEach((u) => unitFree(e, u));
    const prs = (e.purchaseReturns || []).filter((r) => r.pb === pb.id);
    if (prs.some((r) => r.status !== 'cancelled')) no(`${prs.find((r) => r.status !== 'cancelled').id} (purchase return) belongs to this bill — cancel it first`);
    take(e, rows, 'purchases', (p) => p === pb);
    const u = take(e, rows, 'units', (x) => pb.lines.includes(x.id));
    const p = take(e, rows, 'pay', (x) => x.doc === pb.id);
    p.forEach((x) => openMonth(e, x));
    take(e, rows, 'purchaseReturns', (r) => r.pb === pb.id);
    const d = take(e, rows, 'docs', (x) => x.pb === pb.id && !x.kyc && x.status !== 'removed');
    unitExtras(e, rows, pb.lines);
    take(e, rows, 'followups', (f) => f.doc === pb.id);
    const live = p.filter((x) => x.status !== 'cancelled');
    return {
      ref: pb.id,
      party: byId(e.contacts, pb.contact)?.name || '',
      amount: pb.total,
      links: [plural(u.length, 'stock unit'), live.length && `${plural(live.length, 'payment')} ${inr(live.reduce((a, x) => a + x.amount, 0))}`, d.length && plural(d.length, 'file')].filter(Boolean),
    };
  },
  units(e, u, rows) {
    const pb = byId(e.purchases, u.pb);
    if (!pb || pb.lines.length <= 1) return pb ? HOW.purchases(e, pb, rows) : (unitFree(e, u), take(e, rows, 'units', (x) => x === u), { ref: u.serial, party: '', amount: +u.price || 0, links: [] });
    openMonth(e, pb);
    unitFree(e, u);
    const paid = createEngine(e).pbPaid(pb);
    if (paid > pb.total - u.price + 0.5) no(`${inr(paid)} is already paid on ${pb.id}, more than the bill would be without ${u.serial}. Delete the payment first`);
    take(e, rows, 'units', (x) => x === u);
    const d = take(e, rows, 'docs', (x) => x.unit === u.id && !x.kyc && x.status !== 'removed');
    unitExtras(e, rows, [u.id]);
    pb.lines = pb.lines.filter((id) => id !== u.id);
    pb.total -= +u.price || 0;
    return { ref: u.serial, party: byId(e.contacts, pb.contact)?.name || '', amount: +u.price || 0, links: [`taken off ${pb.id}`, d.length && plural(d.length, 'file')].filter(Boolean), line: { pb: pb.id, unit: u.id, price: +u.price || 0 } };
  },
  receipts(e, r, rows) {
    openMonth(e, r);
    const mine = e.pay.filter((p) => p.rcpt === r.id);
    const docs = mine.map((p) => p.doc).filter(Boolean);
    const moved = e.pay.find((p) => p.type === 'realloc' && p.amount < 0 && docs.includes(p.doc) && p.status !== 'cancelled');
    if (moved) no(`A part of this money was moved to another bill (${moved.ref}) — correct the receipt instead`);
    take(e, rows, 'receipts', (x) => x === r);
    take(e, rows, 'pay', (p) => mine.includes(p));
    const d = take(e, rows, 'docs', (x) => x.rcpt === r.id && x.status !== 'removed');
    return { ref: r.id, party: byId(e.contacts, r.contact)?.name || '', amount: r.amount, links: [docs.length && `on ${[...new Set(docs)].join(', ')}`, r.shot?.id && 'screenshot', d.length && plural(d.length, 'file')].filter(Boolean) };
  },
  pay(e, p, rows) {
    if (p.type === 'realloc') no('This line only moves money between two bills — it goes away with them');
    if (p.rcpt) {
      const r = byId(e.receipts, p.rcpt);
      if (r) return HOW.receipts(e, r, rows);
    }
    openMonth(e, p);
    take(e, rows, 'pay', (x) => x === p);
    const doc = byId(e.purchases, p.doc) || byId(e.sales, p.doc);
    return { ref: p.id, party: byId(e.contacts, p.contact || doc?.contact)?.name || '', amount: p.amount, links: [p.doc && `on ${docName(p.doc)}`].filter(Boolean) };
  },
  income(e, x, rows) {
    openMonth(e, x);
    take(e, rows, 'income', (y) => y === x);
    return { ref: x.desc, party: x.cat, amount: x.amount, links: [] };
  },
  expenses(e, x, rows) {
    openMonth(e, x);
    take(e, rows, 'expenses', (y) => y === x);
    return { ref: x.desc, party: x.cat, amount: x.amount, links: [x.bill?.id && 'bill photo'].filter(Boolean) };
  },
  contacts(e, k, rows) {
    const used = [
      ...e.purchases.filter((p) => p.contact === k.id),
      ...e.sales.filter((s) => s.contact === k.id),
      ...(e.receipts || []).filter((r) => r.contact === k.id),
      ...(e.proformas || []).filter((p) => p.contact === k.id && !p.deleted),
      ...e.pay.filter((p) => p.contact === k.id && !p.rcpt),
    ];
    if (used.length) no(`${k.name} is on ${used.slice(0, 3).map((x) => x.id).join(', ')}${used.length > 3 ? ` and ${used.length - 3} more` : ''} — delete those first`);
    if (e.units.some((u) => u.dealer === k.id && u.status === 'at_dealer')) no(`${k.name} has goods on approval — take them back first`);
    take(e, rows, 'contacts', (x) => x === k);
    const d = take(e, rows, 'docs', (x) => x.contact === k.id && x.status !== 'removed');
    take(e, rows, 'followups', (f) => f.party === k.id);
    return { ref: k.name, party: k.phone, amount: 0, links: [d.length && plural(d.length, 'file')].filter(Boolean) };
  },
  credits(e, x, rows) {
    openMonth(e, x);
    if (x.opening && e.settings.openingFinal) no('The opening position is final. It is changed in Sheet & opening, with the code from the e-mail');
    take(e, rows, 'credits', (y) => y === x);
    const back = x.returns.reduce((a, r) => a + r.amount, 0);
    return { ref: x.note ? `${x.to} · ${x.note}` : x.to, party: 'Credit given', amount: x.amount, links: [back && `and ${inr(back)} that came back`, x.opening && 'opening position'].filter(Boolean) };
  },
  creditReturns(e, { credit, at, line }, rows) {
    openMonth(e, line);
    credit.returns.splice(at, 1);
    return { ref: `${credit.to}${credit.note ? ` · ${credit.note}` : ''}`, party: `came back ${fmtDate(line.date)}`, amount: line.amount, links: ['only this line; the credit itself stays'], back: { credit: credit.id, line, at }, rows };
  },
  proformas(e, p, rows) {
    if (p.status === 'converted') no(`${p.id} became ${p.invoice} — cancel that invoice instead`);
    take(e, rows, 'proformas', (x) => x === p);
    return { ref: p.id, party: byId(e.contacts, p.contact)?.name || '', amount: p.lines.reduce((a, l) => a + l.price, 0), links: [] };
  },
  salPay(e, x, rows) {
    openMonth(e, x);
    take(e, rows, 'salPay', (y) => y === x);
    return { ref: `Salary ${x.period}`, party: byId(e.staff, x.staff)?.name || '', amount: x.amount, links: [] };
  },
  advances(e, x, rows) {
    openMonth(e, x);
    take(e, rows, 'advances', (y) => y === x);
    return { ref: 'Salary advance', party: byId(e.staff, x.staff)?.name || '', amount: x.amount, links: [] };
  },
  docs(e, d, rows) {
    if (d.status === 'removed') no('This file is deleted already');
    take(e, rows, 'docs', (x) => x === d);
    markBill(e, d);
    const deal = d.pb || d.sale || d.rcpt || '';
    const who = d.contact || byId(e.purchases, d.pb)?.contact || byId(e.sales, d.sale)?.contact || byId(e.receipts, d.rcpt)?.contact;
    return { ref: docLabel(d), party: byId(e.contacts, who)?.name || '', amount: 0, links: [deal && `on ${deal}`].filter(Boolean) };
  },
  transfers(e, x, rows) {
    openMonth(e, x);
    take(e, rows, 'transfers', (y) => y === x);
    return { ref: x.id, party: '', amount: x.amount, links: [] };
  },
};
const CANCEL = {
  sales(e, s, reason) {
    if (s.status === 'cancelled') no(`${s.id} is already cancelled. Its number stays in the book`);
    openMonth(e, s);
    const amount = createEngine(e).saleTotal(s);
    cancelSale(e, s.id, reason);
    return { ref: s.id, party: byId(e.contacts, s.contact)?.name || '', amount, links: [`${plural(s.lines.length, 'unit')} back in stock`] };
  },
  notes(e, n, reason) {
    openMonth(e, n);
    voidNote(e, { id: n.id, reason });
    return { ref: n.id, party: byId(e.contacts, byId(e.sales, n.invoice)?.contact)?.name || '', amount: n.amount, links: [`on ${n.invoice}`] };
  },
  purchaseReturns(e, r, reason) {
    openMonth(e, r);
    voidPurchaseReturn(e, { id: r.id, reason });
    return { ref: r.id, party: byId(e.contacts, r.contact)?.name || '', amount: r.amount, links: [`on ${r.pb}`] };
  },
};

/** One record. → { collection, id, how: 'delete' | 'cancel', ref, party, amount, links, rows, line? } or throws. */
function removeOne(e, { collection, id }, reason) {
  if (!REMOVABLE[collection]) no('This record cannot be deleted here');
  const rec = collection === 'creditReturns' ? findReturn(e, id) : byId(e[collection], id);
  if (!rec) return null; // already gone together with another record of the same group
  if (CANCEL[collection]) return { collection, id, how: 'cancel', rows: [], ...CANCEL[collection](e, rec, reason) };
  const rows = [];
  return { collection, id, how: 'delete', rows, ...HOW[collection](e, rec, rows) };
}

/** Works on a copy and only keeps the changes of the records that could be removed. */
function attempt(e, item, reason) {
  const copy = structuredClone(e);
  const out = removeOne(copy, item, reason);
  if (out) for (const k of Object.keys(copy)) e[k] = copy[k];
  return out;
}

/** What would happen, before anything is done. → { rows: [{ …, how: 'delete' | 'cancel' | 'blocked', why }], total, … } */
export function planRemoval(state, items) {
  const e = structuredClone(state);
  const rows = [];
  for (const item of items) {
    try {
      const out = attempt(e, item, 'Preview');
      if (out) rows.push({ collection: item.collection, id: item.id, how: out.how, ref: out.ref, party: out.party, amount: out.amount, links: out.links });
    } catch (x) {
      const rec = byId(state[item.collection], item.id);
      rows.push({ collection: item.collection, id: item.id, how: 'blocked', why: x.message, ref: rec?.serial || rec?.name || rec?.desc || item.id, party: '', amount: 0, links: [] });
    }
  }
  const of = (how) => rows.filter((r) => r.how === how);
  return { rows, del: of('delete'), cancel: of('cancel'), blocked: of('blocked'), total: rows.reduce((a, r) => a + (+r.amount || 0), 0) };
}

/** Removes the records. All or nothing: one that cannot be removed stops the group with its reason. */
export function removeMany(e, { items, reason, approvedBy, askedBy }, user) {
  const why = String(reason || '').trim();
  if (why.length < 4) no('Write a reason (at least 4 letters) — it stays in the audit log');
  if (!Array.isArray(items) || !items.length) no('Tick at least one record');
  if (items.length > 200) no('200 records at most in one go');
  const now = new Date();
  const done = [];
  for (const item of items) {
    const out = attempt(e, item, why);
    if (!out) continue;
    done.push(out);
    if (out.how !== 'delete') continue;
    (e.bin ||= []).unshift({
      id: `BIN${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      at: now.toISOString(),
      until: new Date(now.getTime() + BIN_DAYS * 864e5).toISOString(),
      by: user?.id || '',
      byName: user?.name || approvedBy || '',
      askedBy: askedBy || '',
      reason: why,
      kind: out.collection,
      ref: out.ref,
      party: out.party,
      amount: out.amount,
      links: out.links,
      ...(out.line ? { line: out.line } : {}),
      ...(out.back ? { back: out.back } : {}),
      rows: out.rows,
    });
  }
  // An entry of the Money Master sheet that is deleted here must not come back with the next reading of the sheet.
  const fromSheet = done.flatMap((d) => d.rows.filter((r) => ['expenses', 'advances', 'purchases'].includes(r.collection) && r.record.sheet).map((r) => ({ key: r.record.sheet, text: `${d.ref}${d.party ? ` · ${d.party}` : ''}`, amount: d.amount })));
  if (fromSheet.length) e.settings.sheetSkip = [...(e.settings.sheetSkip || []).filter((x) => !fromSheet.some((y) => y.key === x.key)), ...fromSheet];
  // Requests that were waiting for one of these records have nothing left to decide.
  const gone = new Set(done.flatMap((d) => d.rows.map((r) => r.record.id)));
  (e.changes || []).filter((c) => c.status === 'pending' && c.action !== 'deleteMany' && gone.has(c.args?.id)).forEach((c) => Object.assign(c, { status: 'withdrawn', comment: 'The record was deleted', decidedAt: now.toISOString(), decidedBy: user?.name || approvedBy || '' }));
  return done.map(({ rows, ...d }) => ({ ...d, records: rows.length }));
}

/** Puts a deleted record and everything that went with it back into the book. */
export function restoreBin(e, id) {
  const b = byId(e.bin, id);
  if (!b) no('Not in the recycle bin any more');
  for (const { collection, record } of b.rows) {
    if (byId(e[collection], record.id)) no(`${record.id} is in the book again already`);
    if (collection === 'units') {
      const twin = e.units.find((u) => String(u.serial).toUpperCase() === String(record.serial).toUpperCase() && !['returned', 'sent_back'].includes(u.status));
      if (twin) no(`Serial ${record.serial} was entered again on ${twin.pb} — delete that first`);
    }
    if (collection === 'contacts') {
      const twin = e.contacts.find((k) => k.phone === record.phone);
      if (twin) no(`${twin.name} now uses the mobile number ${record.phone}`);
    }
  }
  if (b.line) {
    const pb = byId(e.purchases, b.line.pb);
    if (!pb) no(`The bill ${b.line.pb} is not in the book — restore it first`);
    pb.lines.push(b.line.unit);
    pb.total += b.line.price;
  }
  if (b.back) {
    const c = byId(e.credits, b.back.credit);
    if (!c) no('The credit entry was deleted too — restore it first');
    if (c.returns.reduce((a, r) => a + r.amount, 0) + b.back.line.amount > c.amount + 0.5) no('More would have come back than was given');
    c.returns.splice(Math.min(b.back.at, c.returns.length), 0, b.back.line);
  }
  for (const { collection, record } of b.rows) (e[collection] ||= []).push(record);
  for (const { collection, record } of b.rows) if (collection === 'docs') markBill(e, record);
  const eng = createEngine(e);
  for (const { collection, record: r } of b.rows) {
    const party = ['purchases', 'receipts', 'proformas'].includes(collection) ? r.contact : '';
    if (party && !byId(e.contacts, party)) no('The contact of this record was deleted too — restore the contact first');
    if (collection !== 'pay' || r.status === 'cancelled' || !r.doc || isOpenDoc(r.doc)) continue;
    const pb = byId(e.purchases, r.doc);
    const s = byId(e.sales, r.doc);
    if (!pb && !s) no(`${r.doc} is not in the book — restore it first`);
    if (s?.status === 'cancelled') no(`${s.id} was cancelled meanwhile — enter the payment again as a new one`);
    if (r.kind === 'out' && pb && eng.pbPaid(pb) > eng.pbNet(pb) + 0.5) no(`${pb.id} would be paid twice — it was paid again after this was deleted`);
    if (r.kind === 'in' && !r.type && s && eng.docPaid(s.id) > eng.saleNet(s) + 0.5) no(`${s.id} would be paid twice — it was paid again after this was deleted`);
  }
  e.bin = e.bin.filter((x) => x.id !== id);
  const back = new Set(b.rows.map((r) => r.record.sheet).filter(Boolean));
  if (back.size && e.settings.sheetSkip) e.settings.sheetSkip = e.settings.sheetSkip.filter((x) => !back.has(x.key));
  return { ref: b.ref, kind: b.kind, records: b.rows.length };
}

/** Files in Google Drive that belong to a bin entry (they go to the Drive bin when the 30 days are over). */
export const binFiles = (b) => b.rows.flatMap(({ record: r }) => [r.fileId, ...(r.versions || []).map((v) => v.fileId), r.shot?.id, r.bill?.id]).filter(Boolean);
/** Takes entries older than 30 days out of the bin. → the entries */
export function emptyOldBin(e, now = new Date()) {
  const old = (e.bin || []).filter((b) => b.until < now.toISOString());
  if (old.length) e.bin = e.bin.filter((b) => !old.includes(b));
  return old;
}
