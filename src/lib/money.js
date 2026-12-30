// The money of the business is one pool: "Money now". Cash, Bank and UPI on an entry only say how it was paid.
// Every entry that moves money carries `mode` and `acct`; both together give its label. No balance is kept for a label.
/** The labels, in the order they are shown. */
export const HOW = ['Cash', 'Bank', 'UPI'];
/** Label of an entry: how the money went. `kind`: cash | bank | upi, of the account it names. */
export const howLabel = (kind, mode) => (kind === 'cash' ? 'Cash' : kind === 'upi' || mode === 'UPI' ? 'UPI' : kind || mode !== 'Cash' ? 'Bank' : 'Cash');
/** How money can move through each kind of account; the first one is the usual one. */
export const MODES_OF = { cash: ['Cash'], upi: ['UPI'], bank: ['Bank', 'UPI', 'Cheque'] };

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const byId = (list, id) => (list || []).find((r) => r.id === id);

export const allAccounts = (e) => e.accounts || [];
/** Accounts people can still choose. */
export const openAccounts = (e) => allAccounts(e).filter((a) => !a.closed);
export const accountLabel = (a) => (a ? `${a.name}${a.last4 ? ` ••${a.last4}` : ''}` : '—');

/** Where the money of an account really is: a UPI id only leads to its bank account. */
export function holder(e, id) {
  const a = byId(e.accounts, id);
  return (a?.kind === 'upi' && byId(e.accounts, a.bank)) || a || null;
}

/** The account used when an entry only says how it was paid (old entries, entries made through Claude). */
export function accountForMode(e, mode) {
  const list = openAccounts(e).length ? openAccounts(e) : allAccounts(e);
  const first = (kind) => list.find((a) => a.kind === kind);
  if (mode === 'Cash') return first('cash') || first('bank') || null;
  if (mode === 'UPI') return first('upi') || first('bank') || first('cash') || null;
  return first('bank') || first('cash') || null;
}

/** The account and way of paying that are saved with an entry. Throws when the account cannot be used. */
export function payVia(e, { acct, mode } = {}) {
  if (!allAccounts(e).length) return { mode: mode || 'Cash', acct: '' };
  const a = acct ? byId(e.accounts, acct) : accountForMode(e, mode || 'Cash');
  assert(a, 'Choose the money account');
  assert(!a.closed, `${accountLabel(a)} is closed — choose another account`);
  const modes = MODES_OF[a.kind];
  return { mode: modes.includes(mode) ? mode : modes[0], acct: a.id };
}

/** What was there on the first day, as one amount. */
export const poolOpening = (e) => {
  const list = allAccounts(e).filter((a) => a.kind !== 'upi');
  const known = list.filter((a) => a.counted);
  return { amount: list.reduce((s, a) => s + (+a.opening || 0), 0), date: known[0]?.openingDate || e.settings?.openingDate || '', entered: known.length > 0 };
};
/** Saves it. The whole amount is kept in one place, because there are no separate balances. */
export function setPoolOpening(e, { amount, date }) {
  const n = Math.round((Number(String(amount ?? '').replace(/[₹,\s]/g, '')) || 0) * 100) / 100;
  assert(/^\d{4}-\d{2}-\d{2}$/.test(date || ''), 'Choose the date');
  const list = allAccounts(e).filter((a) => a.kind !== 'upi');
  const main = list.find((a) => a.sheet) || list.find((a) => a.kind === 'cash') || list[0];
  assert(main, 'No money account');
  for (const a of list) Object.assign(a, { opening: a === main ? n : 0, openingDate: date, counted: true });
  return main.id;
}
/** The real balance of the bank on a day, typed by the owner. Only a note to compare; it changes nothing. */
export function saveBankNote(e, { amount, date, note = '' }, by = '') {
  const n = Number(String(amount ?? '').replace(/[₹,\s]/g, '') || NaN);
  assert(Number.isFinite(n), 'Type the balance of the bank');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(date || ''), 'Choose the date');
  const rec = { date, amount: Math.round(n * 100) / 100, note: String(note).trim().slice(0, 120), by, at: new Date().toISOString() };
  e.settings.bankNotes = [...(e.settings.bankNotes || []).filter((x) => x.date !== date), rec].sort((a, b) => a.date.localeCompare(b.date)).slice(-60);
  return rec;
}

/** Records whose way of paying can be corrected afterwards: [collection, field]. */
export const MONEY_RECORDS = {
  pay: ['pay', 'acct'],
  expense: ['expenses', 'acct'],
  income: ['income', 'acct'],
  credit: ['credits', 'acct'],
  advance: ['advances', 'acct'],
  salary: ['salPay', 'acct'],
  capital: ['capital', 'acct'],
  job: ['jobs', 'acct'],
  saleExp: ['sales', 'expAcct'],
};

/** "It was paid by bank, not cash": corrects the label of one entry. A receipt split over invoices changes as a whole. */
export function moveToAccount(e, { kind, id, acct, mode, reason }) {
  const [collection, field] = MONEY_RECORDS[kind] || [];
  assert(collection, 'This entry cannot be changed here');
  assert(String(reason || '').trim().length >= 4, 'Write a reason (at least 4 letters) — it stays in the audit log');
  const rec = byId(e[collection], id);
  assert(rec, 'Entry not found');
  const to = byId(e.accounts, acct);
  assert(to && !to.closed, 'Choose Cash, Bank or UPI');
  const set = (r) => {
    const modes = MODES_OF[to.kind];
    const how = [mode, modes[0]].find((m) => modes.includes(m));
    if (field === 'expAcct') Object.assign(r, { expAcct: to.id, expMode: how, commMode: how });
    else Object.assign(r, { acct: to.id, mode: how });
  };
  if (kind === 'pay' && rec.rcpt) {
    e.pay.filter((p) => p.rcpt === rec.rcpt && p.status !== 'cancelled' && p.type !== 'realloc').forEach(set);
    const r = byId(e.receipts, rec.rcpt);
    if (r) set(r);
  } else set(rec);
  return id;
}
