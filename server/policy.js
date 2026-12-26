// Who sees what, and who may change what — enforced on the server, not only hidden in the browser.
//
// Read:  staff, billing and investor logins get a trimmed copy of the book (no purchase costs of other
//        teams, no profit inputs, no partners / investors, no other people's salaries).
// Write: money records (invoices, notes, returns, bills, payments, capital, closings) can only be
//        changed or voided by an admin (Hawas / Rifan). Others create change requests instead.
import { CAPITAL_KINDS } from '../src/lib/capital.js';
import { isAdmin } from '../src/lib/access.js';
import { SHAREABLE_DOCS } from '../src/lib/actions.js';
import { canOpenKyc, isKycType, maskId } from '../src/lib/kyc.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const strip = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const PRIVATE = ['investors', 'capital', 'closings', 'contracts', 'withdrawals', 'credits'];
const PAYROLL = ['salPay', 'advances', 'leaves', 'letters', 'salarySheets'];

/** Team of a purchase = team of the staff member who bought it. */
export function teamOfPurchase(state, pb) {
  const st = (state.staff || []).find((s) => s.id === pb?.staff);
  return st?.team || (st?.office ? 'wholesale' : '');
}

function publicUsers(state, user) {
  return (state.users || []).map((u) =>
    u.id === user.id ? u : { id: u.id, name: u.name, username: u.username, role: u.role, active: u.active, team: u.team || '' }
  );
}

const SHAREABLE = SHAREABLE_DOCS;

/** Contacts as limited roles see them: ID numbers only as their last 4 characters. */
const publicContact = (k) => ({ ...k, ...(k.pan ? { pan: maskId(k.pan) } : {}), ...(k.idno ? { idno: maskId(k.idno) } : {}) });

/** Can this login see this purchase (and so its documents)? Staff: own team only. Billing: no purchases. */
export function canSeePurchase(state, user, pbId) {
  if (!user || user.role === 'investor' || user.role === 'billing') return false;
  if (isAdmin(user) || ['accountant', 'ops'].includes(user.role)) return true;
  const pb = (state.purchases || []).find((p) => p.id === pbId);
  const team = user.team || (state.staff || []).find((s) => s.id === user.staffId)?.team || '';
  return !!pb && !!team && teamOfPurchase(state, pb) === team;
}

/** May this login see the bill (or customer) a file belongs to? d: { pb, sale, rcpt, contact } */
export function canUseDeal(state, user, d) {
  if (!user || user.role === 'investor') return false;
  if (d.pb) return canSeePurchase(state, user, d.pb);
  const office = isAdmin(user) || ['accountant', 'ops'].includes(user.role);
  if (d.sale) {
    const s = (state.sales || []).find((x) => x.id === d.sale);
    return !!s && (user.role !== 'billing' || s.tax !== 'bos');
  }
  if (d.rcpt) return (state.receipts || []).some((x) => x.id === d.rcpt) && (office || user.role === 'billing');
  return (state.contacts || []).some((k) => k.id === d.contact);
}

/** Documents this login may open: purchase viewers see all of that purchase; billing only shareable ones; ID files only owner, admin and CA. */
export function visibleDocs(state, user) {
  const docs = (state.docs || []).filter((d) => d.status !== 'removed');
  if (!user || user.role === 'investor') return [];
  const ids = canOpenKyc(user);
  if (user.role === 'billing') return docs.filter((d) => (d.pb ? SHAREABLE.includes(d.type) : !isKycType(d.type) && canUseDeal(state, user, d)));
  // Payment screenshots show what a dealer paid: not for staff logins.
  return docs.filter((d) => (isKycType(d.type) ? ids : (d.type !== 'payment' || user.role !== 'staff') && canUseDeal(state, user, d)));
}
/** For everyone else an ID file is only a mark that it exists ("KYC on file ✓") — no file id, so it cannot be opened. */
const kycMarks = (state) => (state.docs || []).filter((d) => d.status !== 'removed' && isKycType(d.type)).map((d) => ({ id: d.id, pb: d.pb, unit: '', type: d.type, contact: d.contact, kyc: true, masked: d.masked, at: d.at, byName: d.byName, status: 'ok', locked: true }));

/** The copy of the book this user is allowed to load. Pure: never changes `state`. */
export function redactFor(state, user) {
  const base = { ...state, users: (state.users || []).map((u) => (user && u.id === user.id ? u : strip(u, ['pass']))) };
  if (!user || isAdmin(user)) return base;
  if (user.role === 'accountant') return { ...base, bin: [] };
  const out = { ...base };
  out.changes = (state.changes || []).filter((c) => c.by === user.id);

  if (user.role === 'ops') {
    for (const c of ['investors', 'closings', 'contracts', 'withdrawals']) out[c] = [];
    // The money accounts must show what is really in them, so the money of partners and investors stays in the
    // statement, without saying whose it is or why.
    out.capital = (state.capital || [])
      .filter((x) => x.status !== 'cancelled' && CAPITAL_KINDS[x.kind]?.cash)
      .map((x) => ({ id: x.id, date: x.date, kind: CAPITAL_KINDS[x.kind].cash === 'in' ? 'introduced' : 'withdrawn', amount: x.amount, mode: x.mode, acct: x.acct, who: '', status: 'ok', ...(x.opening ? { opening: true } : {}) }));
    out.settings = strip(state.settings || {}, ['profitSplits', 'moneySheet', 'sheetSkip']);
    out.docs = [...visibleDocs(state, user), ...kycMarks(state)];
    out.contacts = (state.contacts || []).map(publicContact);
    out.bin = [];
    return out;
  }

  if (user.role === 'investor') {
    const keep = {
      version: state.version,
      settings: strip(state.settings || {}, ['bank', 'brandCodes', 'moneySheet', 'sheetSkip']),
      n: {},
      ack: state.ack,
    };
    for (const [k, v] of Object.entries(state)) if (Array.isArray(v)) keep[k] = [];
    keep.users = publicUsers(state, user).filter((u) => u.id === user.id);
    keep.investors = (state.investors || []).filter((i) => i.id === user.investorId);
    keep.capital = (state.capital || []).filter((c) => c.who === user.investorId);
    keep.closings = (state.closings || []).map((c) => ({
      ...strip(c, ['figures']),
      figures: c.figures ? { net: c.figures.net, mine: c.figures.shares?.[user.investorId] ?? 0, capDays: c.figures.capDays?.[user.investorId] } : null,
    }));
    return keep;
  }

  // staff and billing
  for (const c of [...PRIVATE, 'expenses', 'income', 'transfers', 'bankChecks', 'bin']) out[c] = [];
  // They choose the account money goes into, but never see what is in it.
  out.accounts = (state.accounts || []).map((a) => strip(a, ['opening', 'openingDate', 'counted', 'handle']));
  out.docs = [...visibleDocs(state, user), ...(user.role === 'staff' ? kycMarks(state) : [])];
  out.contacts = (state.contacts || []).map((k) => strip(publicContact(k), ['opening']));
  out.jobs = (state.jobs || []).map((j) => ({ ...j, cost: null, estimate: null }));
  out.followups = (state.followups || []).filter((f) => f.by === user.id || f.assignee === user.id);
  out.users = publicUsers(state, user);
  out.audit = [];
  out.settings = strip(state.settings || {}, ['profitSplits', 'opening', 'openingMode', 'bank', 'minCash', 'moneySheet', 'sheetSkip']);
  out.items = (state.items || []).map((i) => ({ ...i, buy: null }));
  const myStaff = (state.staff || []).find((s) => s.id === user.staffId);
  out.staff = (state.staff || []).map((s) => (s.id === user.staffId ? s : { id: s.id, name: s.name, office: s.office, team: s.team || '', designation: s.designation || '' }));
  for (const c of PAYROLL) out[c] = (state[c] || []).filter((r) => r.staff === user.staffId);

  if (user.role === 'staff') {
    const team = user.team || myStaff?.team || '';
    const pbTeam = new Map((state.purchases || []).map((p) => [p.id, teamOfPurchase(state, p)]));
    const ownTeam = (pbId) => team && pbTeam.get(pbId) === team;
    out.priceList = (state.priceList || []).filter(
      (r) => !r.hidden && (r.staff ? r.staff === user.staffId : r.team === team)
    );
    out.purchases = (state.purchases || []).map((p) => (ownTeam(p.id) ? p : { ...p, total: null, contact: '' }));
    out.units = (state.units || []).map((u) => (ownTeam(u.pb) ? u : { ...u, price: null }));
    out.purchaseReturns = (state.purchaseReturns || []).filter((r) => ownTeam(r.pb));
    out.pay = (state.pay || []).filter((p) => p.kind === 'out' && ownTeam(p.doc));
    out.receipts = [];
    out.sales = (state.sales || []).map((s) => strip(s, ['exp', 'comm']));
    return out;
  }

  // billing: tax invoices only, no purchase prices
  const taxSales = (state.sales || []).filter((s) => s.tax !== 'bos');
  const visible = new Set(taxSales.map((s) => s.id));
  out.sales = taxSales.map((s) => strip(s, ['exp', 'comm']));
  out.proformas = (state.proformas || []).filter((p) => p.tax !== 'bos');
  out.notes = (state.notes || []).filter((n) => visible.has(n.invoice));
  out.pay = (state.pay || []).filter((p) => visible.has(p.doc) || (p.kind === 'in' && !p.doc));
  out.receipts = (state.receipts || []).filter((r) => out.pay.some((p) => p.rcpt === r.id));
  out.purchases = (state.purchases || []).map((p) => ({ id: p.id, date: p.date, receivedOn: p.receivedOn, status: p.status, lines: p.lines, staff: '', contact: '', total: null }));
  out.purchaseReturns = [];
  out.priceList = [];
  out.units = (state.units || [])
    .filter((u) => !u.sale || visible.has(u.sale) || ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status))
    .map((u) => ({ ...u, price: null }));
  out.contacts = (state.contacts || []).map((c) => strip(c, ['idno', 'pan', 'opening']));
  return out;
}

// ---- writes ---------------------------------------------------------------------------------

/** Collections each non-admin role may write to (audit / own user / change requests always allowed). */
const WRITABLE = {
  accountant: null, // all collections (money rules below still apply)
  ops: ['contacts', 'items', 'units', 'purchases', 'sales', 'notes', 'proformas', 'pay', 'receipts', 'staff', 'leaves', 'letters', 'salPay', 'advances', 'expenses', 'purchaseReturns', 'credits', 'docs', 'jobs', 'followups', 'transfers', 'bankChecks', 'income'],
  staff: ['contacts', 'items', 'units', 'purchases', 'pay', 'leaves', 'docs', 'jobs', 'followups'],
  billing: ['contacts', 'units', 'sales', 'notes', 'proformas', 'pay', 'receipts', 'followups', 'docs'],
};

/** Fields an existing money record keeps unless an admin changes it. */
const LOCKED_FIELDS = {
  sales: ['contact', 'date', 'tax', 'exp', 'comm', 'by', 'pos', 'floor'],
  purchases: ['contact', 'date', 'total', 'lines', 'staff', 'by'],
  units: ['price', 'pb', 'serial', 'item'],
  expenses: ['amount', 'date', 'cat', 'mode', 'acct'],
  contacts: ['opening'],
};
/** Collections whose records nobody but an admin may change after they are created. */
const FROZEN = ['notes', 'purchaseReturns', 'receipts', 'capital', 'closings', 'contracts', 'withdrawals', 'docs', 'transfers', 'income'];
const NO_DELETE = ['income', 'accounts', 'transfers', 'bin', 'salarySheets', 'bankChecks', 'docs', 'jobs', 'sales', 'purchases', 'notes', 'purchaseReturns', 'pay', 'receipts', 'capital', 'closings', 'expenses', 'units', 'contacts', 'items', 'users', 'changes', 'audit', 'proformas', 'credits', 'salPay', 'advances'];

/** Restores fields a trimmed copy did not carry, so a staff / billing save never wipes them. */
export function mergeHidden(collection, existing, incoming, user) {
  if (!existing || isAdmin(user) || user.role === 'accountant') return incoming;
  const out = { ...existing, ...incoming };
  // The serial of a unit that has only a temporary number may be added by anyone while it is unsold.
  const serialNow = collection === 'units' && existing.noSerial && !existing.sale && incoming.serial && !incoming.noSerial;
  for (const k of LOCKED_FIELDS[collection] || []) if (k in existing && !(serialNow && k === 'serial')) out[k] = existing[k];
  if (serialNow) delete out.noSerial;
  if (collection === 'items' && existing.buy != null) out.buy = existing.buy;
  if (collection === 'jobs') for (const k of ['cost', 'estimate']) if (incoming[k] == null && existing[k] != null) out[k] = existing[k];
  if (collection === 'staff') for (const k of ['history', 'openingAdvance', 'phone', 'joined', 'left']) if (k in existing) out[k] = existing[k];
  if (collection === 'contacts') for (const k of ['idno', 'pan']) if (existing[k] && (!incoming[k] || /•/.test(incoming[k]))) out[k] = existing[k];
  if (collection === 'sales') {
    // line prices are locked; hold flags may change
    out.lines = (existing.lines || []).map((l) => {
      const n = (incoming.lines || []).find((x) => x.unit === l.unit) || {};
      return { ...l, hold: n.hold ?? l.hold, holdNote: n.holdNote ?? l.holdNote };
    });
  }
  return out;
}

/** Throws 403 when this user may not apply this operation. `existing` is the stored record or null. */
export function authorizeOp(user, op, existing) {
  if (!user) throw httpError(401, 'Sign in first');
  const c = op.collection;
  const rec = op.record || {};
  if (c === 'audit') {
    if (op.op !== 'create') throw httpError(403, 'The audit log is append-only');
    return;
  }
  if (c === 'bin') throw httpError(403, 'The recycle bin is filled by the server only');
  if (op.op === 'delete' && NO_DELETE.includes(c)) throw httpError(403, 'Records are cancelled with a reason, never deleted');
  if (c === 'users') return authorizeUser(user, op, existing);
  if (c === 'changes') return authorizeChange(user, op, existing);
  if (isAdmin(user)) return;
  if (user.role === 'investor') throw httpError(403, 'Investor logins are read-only');

  const allowed = WRITABLE[user.role];
  if (allowed && !allowed.includes(c)) throw httpError(403, `Your role cannot change ${c}`);
  if (c === 'priceList' || c === 'closings' || c === 'accounts' || (c === 'capital' && user.role !== 'accountant')) throw httpError(403, 'Only an admin can change this');
  if (c === 'salarySheets') {
    // The CA prepares the sheet; approving it (and opening it again) is for an admin.
    if (rec.status !== 'draft' || existing?.status === 'approved') throw httpError(403, 'Only Hawas or Rifan can approve salaries');
    return;
  }
  if (op.op !== 'update' || !existing) {
    if (op.op === 'create' && existing) throw httpError(409, `${op.id} already exists`);
    if (op.op === 'create' && c === 'expenses' && rec.status && rec.status !== 'pending' && rec.status !== 'ok') throw httpError(403, 'Not allowed');
    return;
  }
  if (!!rec.deleted !== !!existing.deleted && !(c === 'proformas')) throw httpError(403, 'Only an admin can delete or restore records');
  if (FROZEN.includes(c)) throw httpError(403, `Only Hawas or Rifan can change ${existing.id} — send a change request`);
  if (c === 'pay') {
    // only allocating an advance to an invoice (doc '' → invoice, amount down) is allowed
    const ok = !existing.doc && existing.kind === 'in' && rec.kind === 'in' && +rec.amount <= +existing.amount + 0.01 && rec.date === existing.date && (rec.status || '') === (existing.status || '');
    if (!ok) throw httpError(403, `Only Hawas or Rifan can change payment ${existing.id} — send a change request`);
    return;
  }
  if (c === 'sales') {
    if (rec.status === 'cancelled' && existing.status !== 'cancelled') throw httpError(403, 'Cancelling an invoice needs approval');
    if (existing.status === 'cancelled' && rec.status !== 'cancelled') throw httpError(403, 'A cancelled invoice stays cancelled');
  }
  if (c === 'purchases') {
    if (rec.status === 'cancelled' && existing.status !== 'cancelled') throw httpError(403, 'Cancelling a bill needs approval');
    if (rec.range?.status === 'approved' && existing.range?.status !== 'approved') throw httpError(403, 'Only an admin can approve a price above the range');
  }
  if (c === 'expenses') {
    if ((rec.status || 'ok') !== (existing.status || 'ok')) throw httpError(403, 'Only an admin can approve or void an expense');
  }
  if (c === 'credits' && !same(rec.amount, existing.amount)) throw httpError(403, 'Only an admin can change a credit amount');
  if (c === 'jobs' && ['Done', 'cancelled'].includes(existing.status)) throw httpError(403, `Job card ${existing.id} is finished — only an admin can change it`);
}

function authorizeUser(user, op, existing) {
  const rec = op.record || {};
  const self = op.id === user.id;
  if (self && op.op === 'update') {
    if (rec.role !== existing?.role || rec.active === false) throw httpError(403, 'You cannot change your own role or switch yourself off');
    return;
  }
  if (!isAdmin(user)) throw httpError(403, 'Only an admin can change logins');
  if (user.role === 'admin') {
    const big = (r) => ['owner', 'admin'].includes(r?.role);
    if (big(rec) || big(existing)) throw httpError(403, 'Only the super admin can create or change owner / admin logins');
  }
}

function authorizeChange(user, op, existing) {
  const rec = op.record || {};
  if (isAdmin(user)) return;
  if (op.op === 'create') {
    if (rec.status !== 'pending' || rec.by !== user.id) throw httpError(403, 'A change request starts as pending, in your own name');
    return;
  }
  if (existing?.by === user.id && existing.status === 'pending' && rec.status === 'withdrawn') return;
  if (existing?.by === user.id && existing.status === 'pending' && existing.action === 'confirmDraft' && ['approved', 'rejected'].includes(rec.status)) return;
  throw httpError(403, 'Only Hawas or Rifan can approve or reject a request');
}

/** Settings: admins change everything; office / item roles may only add brand codes. */
export function authorizeSettings(user, current = {}, next = {}) {
  if (isAdmin(user)) return;
  const keys = new Set([...Object.keys(current), ...Object.keys(next)]);
  for (const k of keys) {
    if (k === 'brandCodes') continue;
    if (!same(current[k], next[k]) && next[k] !== undefined) throw httpError(403, 'Only an admin can change company settings');
  }
}
