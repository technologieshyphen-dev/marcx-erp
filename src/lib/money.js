// Money accounts: cash in hand, bank accounts and UPI (which pays into a bank account).
// Every entry that moves money carries `acct`, the id of the account it went into or came out of.
export const ACCOUNT_KINDS = { cash: 'Cash', bank: 'Bank account', upi: 'UPI' };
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

export function saveAccount(e, t) {
  const kind = t.kind;
  assert(ACCOUNT_KINDS[kind], 'Choose the type of account');
  const name = String(t.name || '').trim();
  assert(name, 'Type the name, e.g. Federal Bank');
  const last4 = String(t.last4 || '').replace(/\D/g, '');
  assert(!last4 || last4.length === 4, 'Type only the last 4 digits of the account number');
  const old = t.id ? byId(e.accounts, t.id) : null;
  assert(!t.id || old, 'Account not found');
  assert(!old || old.kind === kind, 'The type of an account cannot be changed — add a new account');
  assert(!allAccounts(e).some((a) => a.id !== t.id && !a.closed && a.kind === kind && a.name.toLowerCase() === name.toLowerCase() && (a.last4 || '') === last4), 'This account is already in the list');
  const rec = { kind, name };
  if (kind === 'upi') {
    const bank = byId(e.accounts, t.bank);
    assert(bank?.kind === 'bank' && !bank.closed, 'Choose the bank account this UPI pays into');
    Object.assign(rec, { bank: bank.id, handle: String(t.handle || '').trim() });
  } else {
    if (kind === 'bank') rec.last4 = last4;
    const opening = Math.round((Number(t.opening) || 0) * 100) / 100;
    assert(/^\d{4}-\d{2}-\d{2}$/.test(t.openingDate || ''), 'Choose the date of the opening balance');
    assert(kind !== 'cash' || opening >= 0, 'Cash in hand cannot be below zero');
    if (e.settings.openingFinal) {
      const same = old ? (+old.opening || 0) === opening && (old.openingDate || t.openingDate) === t.openingDate : opening === 0;
      assert(same, old ? 'The opening position is final. Hawas changes it in Sheet & opening, with the code from the e-mail' : 'The opening position is final, so a new account starts with 0. Then move money into it (Move money)');
    }
    Object.assign(rec, { opening, openingDate: t.openingDate, counted: true });
  }
  if (old) {
    Object.assign(old, rec);
    return old.id;
  }
  const id = `A${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  (e.accounts ||= []).push({ id, ...rec, closed: false });
  return id;
}

/** Closed accounts keep their history but can no longer be chosen. `balance` comes from the engine. */
export function closeAccount(e, { id, balance = 0 }) {
  const a = byId(e.accounts, id);
  assert(a, 'Account not found');
  if (a.closed) {
    a.closed = false;
    return a.id;
  }
  assert(a.kind === 'upi' || Math.abs(balance) < 0.5, `${accountLabel(a)} still has money in it — move it to another account first`);
  assert(!openAccounts(e).some((u) => u.kind === 'upi' && u.bank === id), 'A UPI still pays into this account — change or close the UPI first');
  assert(openAccounts(e).some((x) => x.id !== id && x.kind !== 'upi'), 'Keep at least one account open');
  a.closed = true;
  return a.id;
}

/** Records whose money account can be corrected afterwards: [collection, field]. */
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

/** "Wrong account chosen": moves one entry to the right account. A receipt split over invoices moves as a whole. */
export function moveToAccount(e, { kind, id, acct, reason }) {
  const [collection, field] = MONEY_RECORDS[kind] || [];
  assert(collection, 'This entry cannot be moved');
  assert(String(reason || '').trim().length >= 4, 'Write a reason (at least 4 letters) — it stays in the audit log');
  const rec = byId(e[collection], id);
  assert(rec, 'Entry not found');
  const to = byId(e.accounts, acct);
  assert(to && !to.closed, 'Choose the right account');
  const set = (r) => {
    const modes = MODES_OF[to.kind];
    if (field === 'expAcct') Object.assign(r, { expAcct: to.id, expMode: modes[0], commMode: modes[0] });
    else Object.assign(r, { acct: to.id, mode: modes.includes(r.mode) ? r.mode : modes[0] });
  };
  if (kind === 'pay' && rec.rcpt) {
    e.pay.filter((p) => p.rcpt === rec.rcpt && p.status !== 'cancelled' && p.type !== 'realloc').forEach(set);
    const r = byId(e.receipts, rec.rcpt);
    if (r) set(r);
  } else set(rec);
  return id;
}
