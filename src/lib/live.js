// "Live": the real daily work has begun. From then on
//   · a new entry always carries today's date (the owner may enter older ones for a short time: "import")
//   · every change of a saved entry waits for "Approve" in the e-mail to the company
//   · the opening position is locked
// The server checks all of it again (server/policy.js), so the rules hold for every phone.
import { TODAY, fmtDate } from './format.js';

export const isLive = (settings) => !!settings?.live?.on;
/** The owner opened the book for older entries (opening data), until this moment. */
export const importOpen = (settings, now = new Date()) => !!settings?.importUntil && settings.importUntil > now.toISOString();

/** Entries of the daily work: who entered them and when is kept, and in "Live" they are always of today. */
export const ENTRIES = {
  purchases: 'Purchase', sales: 'Sale', pay: 'Payment', receipts: 'Receipt', expenses: 'Expense', income: 'Other income', credits: 'Credit', capital: 'Partner / investor entry',
  advances: 'Salary advance', salPay: 'Salary payment', notes: 'Credit / debit note', purchaseReturns: 'Purchase return', transfers: 'Move between accounts', proformas: 'Proforma', jobs: 'Repair', docs: 'File', leaves: 'Leave', followups: 'Follow-up',
};
/** Who entered it is noted on these too, though they are no entry of a day. */
export const STAMPED = { ...ENTRIES, contacts: 'Contact' };
const DATED = ['purchases', 'sales', 'pay', 'receipts', 'expenses', 'income', 'credits', 'capital', 'advances', 'salPay', 'notes', 'purchaseReturns', 'transfers'];
/** Written by the system with the date of the month or bill they belong to, not by hand. */
const POSTING = ['profit_credit', 'loss_debit'];
const ownDate = (c, r) => (c === 'capital' && (r.opening || POSTING.includes(r.kind))) || (c === 'pay' && (r.type === 'realloc' || !!r.splitFrom));

/** What is wrong with the date of a new entry, or ''. */
export function dateProblem(settings, user, collection, rec, { today = TODAY, hour = 12 } = {}) {
  if (!isLive(settings) || !DATED.includes(collection) || !rec?.date || rec.date === today || ownDate(collection, rec)) return '';
  // a change made just before midnight may arrive just after it
  if (hour < 1 && rec.date === new Date(Date.parse(`${today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)) return '';
  if (user?.role === 'owner' && importOpen(settings) && rec.date < today) return '';
  return rec.date > today ? 'The date is in the future' : `New entries are always dated today (${fmtDate(today)}). Only the owner can enter an older date, after “Allow older dates” in Settings`;
}

/** Can this login choose another date than today? */
export const canBackdate = (settings, user) => !isLive(settings) || (user?.role === 'owner' && importOpen(settings));

/** Notes on every new entry who made it and when. `before` / `after`: the whole book. */
export function stampNew(before, after, user, now = new Date().toISOString()) {
  if (!user) return after;
  for (const c of Object.keys(STAMPED)) {
    const list = after[c];
    if (!Array.isArray(list) || !list.length) continue;
    const old = new Set((before?.[c] || []).map((r) => r.id));
    for (const r of list) if (r && !old.has(r.id) && !r.enteredBy) Object.assign(r, { enteredBy: user.id, enteredAt: now });
  }
  return after;
}

/** Older dates entered during an import, for the audit log. */
export function olderEntries(before, after, today = TODAY) {
  return DATED.flatMap((c) => {
    const old = new Set((before?.[c] || []).map((r) => r.id));
    return (after[c] || []).filter((r) => !old.has(r.id) && r.date && r.date < today && !ownDate(c, r)).map((r) => `${ENTRIES[c]} ${r.id} · ${fmtDate(r.date)}`);
  });
}

// ---- changes of a saved entry -------------------------------------------------------------------------------------
/** What may not be changed on a saved entry without approval (in "Live" for everyone, also the owner). */
export const LOCKED = {
  sales: ['contact', 'date', 'tax', 'exp', 'comm', 'pos', 'floor', 'staff'],
  purchases: ['contact', 'date', 'total', 'lines', 'staff', 'fund'],
  units: ['price', 'pb', 'serial', 'item'],
  expenses: ['amount', 'date', 'cat', 'mode', 'acct', 'exclude', 'desc', 'status', 'periodOverride'],
  credits: ['amount', 'date', 'to', 'acct', 'status'],
  advances: ['amount', 'date', 'staff', 'acct', 'periodOverride'],
  salPay: ['amount', 'date', 'staff', 'acct', 'period'],
  contacts: ['opening'],
  accounts: ['opening', 'openingDate'],
  attendance: ['in', 'out', 'mark'],
};
const WHOLE = ['notes', 'purchaseReturns', 'receipts', 'capital', 'transfers', 'income', 'pay'];
const FREE = ['remark', 'remarkPrint', 'checkedPrice', 'note', 'updatedAt', 'shot'];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Why this update of a saved entry needs an approval, or ''. */
export function needsApproval(collection, was, rec) {
  const say = `A saved entry is changed only after “Approve” in the e-mail (${was.id})`;
  if (WHOLE.includes(collection)) {
    // an advance that is now used on a bill keeps its money and its date
    if (collection === 'pay' && !was.doc && was.kind === 'in' && rec.kind === 'in' && +rec.amount <= +was.amount + 0.01 && rec.date === was.date && (rec.status || '') === (was.status || '')) return '';
    return [...new Set([...Object.keys(was), ...Object.keys(rec)])].some((k) => !FREE.includes(k) && !same(was[k], rec[k])) ? say : '';
  }
  const keys = LOCKED[collection];
  if (!keys) return '';
  if (collection === 'units' && was.noSerial && !was.sale && rec.serial && !rec.noSerial) return keys.some((k) => k !== 'serial' && !same(was[k], rec[k])) ? say : '';
  if (keys.some((k) => !same(was[k], rec[k]))) return say;
  if (['sales', 'purchases'].includes(collection) && (rec.status === 'cancelled') !== (was.status === 'cancelled')) return say;
  if (collection === 'sales' && (was.lines || []).some((l, i) => l.unit !== rec.lines?.[i]?.unit || +l.price !== +rec.lines?.[i]?.price)) return say;
  if (collection === 'credits' && (was.returns || []).some((r, i) => !same(r, rec.returns?.[i]))) return say;
  return '';
}

/** Where approval mails go: the address in Settings, the company's e-mail, else every admin. */
export function approvalMails(state) {
  const one = String(state.settings?.approvalMail || state.settings?.email || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(one)) return [one];
  return (state.users || []).filter((u) => ['owner', 'admin'].includes(u.role) && u.active && !u.deleted && u.email).map((u) => u.email);
}
