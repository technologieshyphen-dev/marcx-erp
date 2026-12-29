// Who sees what, and who may change what — enforced on the server, not only hidden in the browser.
//
// Read:  staff, billing and investor logins get a trimmed copy of the book (no purchase costs of other
//        teams, no profit inputs, no partners / investors, no other people's salaries).
// Write: money records (invoices, notes, returns, bills, payments, capital, closings) can only be
//        changed or voided by an admin (Hawas / Rifan). Others create change requests instead.
import { CAPITAL_KINDS } from '../src/lib/capital.js';
import { ADD_AREAS, canAdd, isAdmin, seesWholesale } from '../src/lib/access.js';
import { SHAREABLE_DOCS } from '../src/lib/actions.js';
import { attendanceOf } from '../src/lib/attendance.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, indiaHour } from '../src/lib/format.js';
import { canOpenKyc, isKycType, maskId } from '../src/lib/kyc.js';
import { dateProblem, isLive, needsApproval } from '../src/lib/live.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const strip = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const PRIVATE = ['investors', 'capital', 'closings', 'contracts', 'withdrawals', 'credits', 'shares', 'mails', 'waLog'];
const PAYROLL = ['salPay', 'advances', 'leaves', 'letters', 'salarySheets', 'attendance'];
/** An old balance and what it is for. */
const OLD_BALANCE = ['opening', 'openingNote', 'openingLines'];
/** Settings that say something about money, profit or partners. */
const PRIVATE_SETTINGS = ['profitSplits', 'moneySheet', 'sheetSkip', 'incentive', 'approvalMail', 'openingFinal', 'reports', 'whatsapp', 'priceSheet'];

/** The staff member who bought it, or the login that entered it. */
const isOwnPurchase = (user, p) => !!p && ((!!user.staffId && p.staff === user.staffId) || p.enteredBy === user.id);
const isOwnSale = (user, s) => !!s && ((!!user.staffId && s.staff === user.staffId) || s.enteredBy === user.id);

/** What a staff login may know about its own work; worked out here, because the figures behind it are not sent. */
function staffOwn(state, user) {
  const eng = createEngine(state);
  const st = eng.byId(state.staff, user.staffId);
  if (!st) return null;
  const showProfit = !!state.settings?.staffSeesProfit;
  const line = (x) => ({ unit: x.u.id, pb: x.pb.id, name: eng.uname(x.u), serial: x.u.serial, cat: x.u.cat, price: +x.u.price || 0, date: x.pb.date, days: x.days ?? null, status: x.u.status });
  const months = Object.fromEntries(
    eng.months().map((m) => {
      const r = eng.staffProfit(m).list.find((x) => x.st.id === st.id);
      return [m, { target: r.target, bought: r.bought, boughtVal: r.boughtVal, left: r.left, above: r.above, pct: r.pct, sold: r.sold, units: r.units.map(line), ...(showProfit ? { profit: r.profit, rows: r.rows.map((x) => ({ date: x.date, type: x.type, unit: x.unit, name: eng.uname(x.u), serial: x.u?.serial || '', cost: x.cost, profit: x.profit })) } : { rows: r.rows.map((x) => ({ date: x.date, type: x.type, unit: x.unit, name: eng.uname(x.u), serial: x.u?.serial || '' })) }) }];
    })
  );
  const now = eng.staffProfit({ from: '0000-01-01', to: TODAY }).list.find((x) => x.st.id === st.id);
  const plan = showProfit ? eng.incentive() : null;
  return { kind: 'staff', showProfit, months, toSell: now.toSell.map(line), incentive: plan ? { ...plan, list: plan.list.filter((x) => x.st.id === st.id).map(({ st: _, ...x }) => x) } : null, attendance: attendanceOf(state, st, eng.curPeriod()) };
}

/** What a staff login may know of a seller's earlier bills, also those of the others: how many, when and which item last. No price. */
function sellerBills(state) {
  const units = new Map((state.units || []).map((u) => [u.id, u]));
  const items = new Map((state.items || []).map((i) => [i.id, i]));
  const out = {};
  for (const p of state.purchases || []) {
    if (!p.contact || p.status === 'cancelled') continue;
    const k = (out[p.contact] ||= { bills: 0, date: '' });
    k.bills++;
    if (p.date < k.date) continue;
    const u = units.get((p.lines || []).at(-1));
    const it = items.get(u?.item);
    Object.assign(k, { date: p.date, pb: p.id, last: u ? { item: u.item || '', cat: it?.cat || u.cat, brand: it?.brand || u.brand || '', model: it?.model || u.model || '', sku: it?.sku || u.sku || '', cond: u.cond || 'Used' } : null });
  }
  return out;
}

/** Their own account for a partner or outside investor, with the working of each share. */
function investorOwn(state, user) {
  const eng = createEngine(state);
  const p = eng.byId(state.investors, user.investorId);
  if (!p) return null;
  const ids = eng.withParts(p.id);
  if (p.kind === 'partner') return { kind: 'partner', ids, putIn: eng.putIn(ids), months: eng.partnerShares(p.id).map(({ period, share, pct, paid, toPay, closed }) => ({ period, share, pct, paid: paid || 0, toPay: toPay || 0, closed })) };
  const shares = eng.groupOf(p) === 'investor' ? eng.shareHistory(p.id).map(({ key, period, from, to, share, pct, how, profit, expenses, items, closed, paid, toPay, ofMoney, money, waiting }) => ({ key, period, from, to, share, pct, how, profit, expenses, closed, paid, toPay, ofMoney, money, waiting: !!waiting, items: (items || []).map(({ date, type, name, serial, part, price, cost, own, fair, profit: pr }) => ({ date, type, name, serial, part, price, cost, own, fair, profit: pr })) })) : [];
  return { kind: 'investor', ids, putIn: eng.putIn(ids), shares, stock: eng.fundedBy(p.id).flatMap((pb) => pb.lines.map((u) => eng.U(u)).filter((u) => u && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status)).map((u) => ({ name: eng.uname(u), serial: u.serial, date: pb.date, price: (+u.price || 0) * eng.fundPart(pb, p.id) }))) };
}

/** Team of a purchase = team of the staff member who bought it. */
export function teamOfPurchase(state, pb) {
  const st = (state.staff || []).find((s) => s.id === pb?.staff);
  return st?.team || (st?.office ? 'wholesale' : '');
}

function publicUsers(state, user) {
  return (state.users || []).map((u) =>
    u.id === user.id ? strip(u, ['invite']) : { id: u.id, name: u.name, username: u.username, role: u.role, active: u.active, team: u.team || '' }
  );
}

const SHAREABLE = SHAREABLE_DOCS;

/** Contacts as limited roles see them: ID numbers only as their last 4 characters. */
const publicContact = (k) => ({ ...k, ...(k.pan ? { pan: maskId(k.pan) } : {}), ...(k.idno ? { idno: maskId(k.idno) } : {}) });

/** Can this login see this purchase (and so its documents)? Staff: their own only. Billing: no purchases. */
export function canSeePurchase(state, user, pbId) {
  if (!user || user.role === 'investor' || user.role === 'billing') return false;
  if (isAdmin(user) || ['accountant', 'ops'].includes(user.role)) return true;
  return isOwnPurchase(user, (state.purchases || []).find((p) => p.id === pbId));
}

/** May this login see the bill (or customer) a file belongs to? d: { pb, sale, rcpt, contact } */
export function canUseDeal(state, user, d) {
  if (!user || user.role === 'investor') return false;
  if (d.pb) return canSeePurchase(state, user, d.pb);
  const office = isAdmin(user) || ['accountant', 'ops'].includes(user.role);
  if (d.sale) {
    const s = (state.sales || []).find((x) => x.id === d.sale);
    return !!s && (user.role !== 'billing' || s.tax !== 'bos') && (user.role !== 'staff' || isOwnSale(user, s));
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

/** Everything that shows a wholesale price, taken out: the list with its history, and the log lines that name it. */
function withoutWholesale(out, user) {
  if (seesWholesale(user)) return out;
  if (Array.isArray(out.priceList)) out.priceList = out.priceList.map((r) => ({ ...strip(r, ['wholesale']), ...(r.history ? { history: r.history.map((h) => strip(h, ['wholesale'])) } : {}) }));
  if (Array.isArray(out.audit)) out.audit = out.audit.filter((l) => !l.wholesale);
  return out;
}

/** The copy of the book this user is allowed to load. Pure: never changes `state`. */
export function redactFor(state, user) {
  return withoutWholesale(redact(state, user), user);
}
function redact(state, user) {
  const base = { ...state, users: (state.users || []).map((u) => strip(u, user && u.id === user.id ? ['invite'] : ['pass', 'invite'])) };
  if (!user || isAdmin(user)) return base;
  if (user.role === 'accountant') return { ...base, bin: [] };
  const out = { ...base };
  out.changes = (state.changes || []).filter((c) => c.by === user.id);

  if (user.role === 'ops') {
    for (const c of ['investors', 'closings', 'contracts', 'withdrawals', 'shares', 'mails', 'waLog']) out[c] = [];
    out.purchases = (state.purchases || []).map((p) => (p.fund ? strip(p, ['fund']) : p));
    // The money accounts must show what is really in them, so the money of partners and investors stays in the
    // statement, without saying whose it is or why.
    out.capital = (state.capital || [])
      .filter((x) => x.status !== 'cancelled' && CAPITAL_KINDS[x.kind]?.cash)
      .map((x) => ({ id: x.id, date: x.date, kind: CAPITAL_KINDS[x.kind].cash === 'in' ? 'introduced' : 'withdrawn', amount: x.amount, mode: x.mode, acct: x.acct, who: '', status: 'ok', ...(x.opening ? { opening: true } : {}) }));
    out.settings = strip(state.settings || {}, PRIVATE_SETTINGS);
    out.docs = [...visibleDocs(state, user), ...kycMarks(state)];
    out.contacts = (state.contacts || []).map(publicContact);
    out.bin = [];
    return out;
  }

  if (user.role === 'investor') {
    const keep = {
      version: state.version,
      settings: strip(state.settings || {}, ['bank', 'brandCodes', ...PRIVATE_SETTINGS]),
      n: {},
      ack: state.ack,
    };
    for (const [k, v] of Object.entries(state)) if (Array.isArray(v)) keep[k] = [];
    keep.users = publicUsers(state, user).filter((u) => u.id === user.id);
    const mine = investorOwn(state, user);
    const ids = mine?.ids || [user.investorId];
    keep.investors = (state.investors || []).filter((i) => ids.includes(i.id)).map((i) => strip(i, ['note']));
    keep.capital = (state.capital || []).filter((c) => ids.includes(c.who));
    keep.mine = mine;
    keep.closings = (state.closings || []).map((c) => ({
      ...strip(c, ['figures']),
      figures: c.figures ? { mine: c.figures.shares?.[user.investorId] ?? 0 } : null,
    }));
    return keep;
  }

  // staff and billing
  for (const c of [...PRIVATE, 'expenses', 'income', 'transfers', 'bankChecks', 'bin']) out[c] = [];
  // They choose the account money goes into, but never see what is in it.
  out.accounts = (state.accounts || []).map((a) => strip(a, ['opening', 'openingDate', 'counted', 'handle']));
  out.docs = [...visibleDocs(state, user), ...(user.role === 'staff' ? kycMarks(state) : [])];
  out.contacts = (state.contacts || []).map((k) => strip(publicContact(k), OLD_BALANCE));
  out.jobs = (state.jobs || []).map((j) => ({ ...j, cost: null, estimate: null }));
  out.followups = (state.followups || []).filter((f) => f.by === user.id || f.assignee === user.id);
  out.users = publicUsers(state, user);
  out.audit = [];
  out.settings = strip(state.settings || {}, ['opening', 'openingMode', 'bank', 'minCash', ...PRIVATE_SETTINGS]);
  out.items = (state.items || []).map((i) => ({ ...i, buy: null }));
  const myStaff = (state.staff || []).find((s) => s.id === user.staffId);
  out.staff = (state.staff || []).map((s) => (s.id === user.staffId ? s : { id: s.id, name: s.name, office: s.office, team: s.team || '', designation: s.designation || '' }));
  for (const c of PAYROLL) out[c] = (state[c] || []).filter((r) => r.staff === user.staffId);

  if (user.role === 'staff') {
    const team = user.team || myStaff?.team || '';
    out.priceList = (state.priceList || []).filter(
      (r) => !r.hidden && (r.staff ? r.staff === user.staffId : !r.team || r.team === team)
    );
    const own = new Set((state.purchases || []).filter((p) => isOwnPurchase(user, p)).map((p) => p.id));
    // Their own sales only: not what the others sold, to whom and for how much.
    const sold = (state.sales || []).filter((s) => isOwnSale(user, s));
    const mySales = new Set(sold.map((s) => s.id));
    out.purchases = (state.purchases || []).map((p) => (own.has(p.id) ? strip(p, ['fund']) : { id: p.id, date: p.date, receivedOn: p.receivedOn, status: p.status, lines: p.lines, staff: '', contact: '', total: null }));
    out.units = (state.units || []).filter((u) => u.status !== 'sold' || own.has(u.pb) || mySales.has(u.sale)).map((u) => ({ ...u, ...(own.has(u.pb) ? {} : { price: null }), ...(u.sale && !mySales.has(u.sale) ? { sale: 'sold' } : {}), dealer: '' }));
    out.purchaseReturns = (state.purchaseReturns || []).filter((r) => own.has(r.pb));
    out.pay = (state.pay || []).filter((p) => p.kind === 'out' && own.has(p.doc));
    out.receipts = [];
    out.sales = sold.map((s) => strip(s, ['exp', 'comm', 'floor']));
    out.notes = (state.notes || []).filter((n) => mySales.has(n.invoice));
    out.proformas = (state.proformas || []).filter((p) => p.enteredBy === user.id);
    out.changes = (state.changes || []).filter((c) => c.by === user.id);
    out.mine = staffOwn(state, user);
    out.sellerBills = sellerBills(state);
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
  // the retail price only: they sell, they do not buy
  out.priceList = (state.priceList || []).filter((r) => !r.hidden && r.status !== 'cancelled' && !r.staff).map((r) => ({ ...strip(r, ['min', 'max', 'history', 'notes']), min: 0, max: 0 }));
  out.units = (state.units || [])
    .filter((u) => !u.sale || visible.has(u.sale) || ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status))
    .map((u) => ({ ...u, price: null }));
  out.contacts = (state.contacts || []).map((c) => strip(c, ['idno', 'pan', ...OLD_BALANCE]));
  return out;
}

// ---- writes ---------------------------------------------------------------------------------

/** Collections each non-admin role may write to (audit / own user / change requests always allowed). */
const WRITABLE = {
  accountant: null, // all collections (money rules below still apply)
  ops: ['contacts', 'items', 'units', 'purchases', 'sales', 'notes', 'proformas', 'pay', 'receipts', 'staff', 'leaves', 'letters', 'salPay', 'advances', 'expenses', 'purchaseReturns', 'credits', 'docs', 'jobs', 'followups', 'transfers', 'bankChecks', 'income'],
  staff: ['contacts', 'items', 'units', 'purchases', 'pay', 'leaves', 'docs', 'jobs', 'followups', 'sales'],
  billing: ['contacts', 'units', 'sales', 'notes', 'proformas', 'pay', 'receipts', 'followups', 'docs'],
};

/** Fields an existing money record keeps unless an admin changes it. */
const LOCKED_FIELDS = {
  sales: ['contact', 'date', 'tax', 'exp', 'comm', 'by', 'pos', 'floor'],
  purchases: ['contact', 'date', 'total', 'lines', 'staff', 'by'],
  units: ['price', 'pb', 'serial', 'item'],
  expenses: ['amount', 'date', 'cat', 'mode', 'acct'],
  contacts: OLD_BALANCE,
};
/** The page a new entry belongs to: the owner decides for each login where it may add. */
const areaOf = (c, rec) =>
  ({ purchases: 'purchases', sales: 'sales', receipts: 'receipts', expenses: 'expenses', credits: 'credit', capital: 'investors', advances: 'payroll', salPay: 'payroll' })[c] || (c === 'pay' && rec.kind === 'out' && !rec.type ? 'payments' : '');
/** Collections whose records nobody but an admin may change after they are created. */
const FROZEN = ['notes', 'purchaseReturns', 'receipts', 'capital', 'closings', 'contracts', 'withdrawals', 'docs', 'transfers', 'income'];
const NO_DELETE = ['shares', 'attendance', 'mails', 'income', 'accounts', 'transfers', 'bin', 'salarySheets', 'bankChecks', 'docs', 'jobs', 'sales', 'purchases', 'notes', 'purchaseReturns', 'pay', 'receipts', 'capital', 'closings', 'expenses', 'units', 'contacts', 'items', 'users', 'changes', 'audit', 'proformas', 'credits', 'salPay', 'advances'];

/** Restores fields a trimmed copy did not carry, so a staff / billing save never wipes them. */
export function mergeHidden(collection, existing, incoming, user) {
  // who entered it and when never changes
  if (existing?.enteredBy) incoming = { ...incoming, enteredBy: existing.enteredBy, enteredAt: existing.enteredAt };
  if (!existing || isAdmin(user) || user.role === 'accountant') return incoming;
  const out = { ...existing, ...incoming };
  // The serial of a unit that has only a temporary number may be added by anyone while it is unsold.
  const serialNow = collection === 'units' && existing.noSerial && !existing.sale && incoming.serial && !incoming.noSerial;
  for (const k of LOCKED_FIELDS[collection] || []) if (k in existing && !(serialNow && k === 'serial')) out[k] = existing[k];
  if (serialNow) delete out.noSerial;
  if (collection === 'items' && existing.buy != null) out.buy = existing.buy;
  if (collection === 'jobs') for (const k of ['cost', 'estimate']) if (incoming[k] == null && existing[k] != null) out[k] = existing[k];
  if (collection === 'staff') for (const k of ['history', 'openingAdvance', 'phone', 'joined', 'left']) if (k in existing) out[k] = existing[k];
  if (user.role === 'staff' && collection === 'purchases' && existing.fund) out.fund = existing.fund;
  if (user.role === 'staff' && collection === 'units') for (const k of ['sale', 'dealer']) if (incoming[k] === 'sold' || (!incoming[k] && existing[k])) out[k] = existing[k];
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

/**
 * Throws 403 when this user may not apply this operation. `existing` is the stored record or null.
 * ctx: { settings, batch } — the stored settings and all operations of the same save.
 */
export function authorizeOp(user, op, existing, ctx = {}) {
  const settings = ctx.settings || {};
  if (!user) throw httpError(401, 'Sign in first');
  const c = op.collection;
  const rec = op.record || {};
  if (c === 'audit') {
    if (op.op !== 'create') throw httpError(403, 'The audit log is append-only');
    return;
  }
  if (c === 'bin' || c === 'mails' || c === 'waLog') throw httpError(403, 'This list is written by the server only');
  // "Live": today's date on every new entry, and no change of a saved one without approval — for the owner too.
  const fresh = op.op === 'create' || !existing;
  if (fresh && op.op !== 'delete') {
    const late = dateProblem(settings, user, c, rec, { today: TODAY, hour: indiaHour() });
    if (late) throw httpError(403, late);
  } else if (op.op === 'update' && isLive(settings)) {
    const why = needsApproval(c, existing, rec);
    if (why && (isAdmin(user) || user.role === 'accountant')) throw httpError(403, why);
  }
  if (fresh && !isAdmin(user) && Array.isArray(user.adds)) {
    const area = areaOf(c, rec);
    // money paid together with a new purchase belongs to that purchase
    const withBill = c === 'pay' && (ctx.batch || []).some((o) => o.op === 'create' && ['purchases', 'sales'].includes(o.collection) && (o.id ?? o.record?.id) === rec.doc);
    if (area && !withBill && !canAdd(user, area)) throw httpError(403, `Your login cannot add ${ADD_AREAS.find(([a]) => a === area)[1].toLowerCase()} — ask Hawas`);
  }
  if (settings.openingFinal && op.op !== 'delete') {
    const was = existing || {};
    const touched = (c === 'contacts' && (+was.opening || 0) !== (+rec.opening || 0)) || (c === 'accounts' && existing && ((+was.opening || 0) !== (+rec.opening || 0) || was.openingDate !== rec.openingDate)) || (c === 'accounts' && !existing && +rec.opening) || (['capital', 'credits'].includes(c) && (was.opening || rec.opening) && (!existing || !same(was.amount, rec.amount) || (was.status || 'ok') !== (rec.status || 'ok')));
    if (touched && isAdmin(user)) throw httpError(403, 'The opening position is final. Hawas changes it in Sheet & opening, with the code from the e-mail');
  }
  if (c === 'purchases' && user.role !== 'owner') {
    if (fresh ? user.staffId && rec.staff !== user.staffId : 'staff' in rec && existing.staff !== rec.staff && isAdmin(user)) throw httpError(403, '“Bought by” is the person who is signed in. Only Hawas can change it');
  }
  if (c === 'sales' && fresh && user.role !== 'owner' && user.staffId && rec.staff && rec.staff !== user.staffId) throw httpError(403, '“Sold by” is the person who is signed in. Only Hawas can change it');
  if (op.op === 'delete' && NO_DELETE.includes(c)) throw httpError(403, 'Records are cancelled with a reason, never deleted');
  if (c === 'priceList' && user.role !== 'owner') throw httpError(403, 'Only Hawas can change the prices');
  if (c === 'users') return authorizeUser(user, op, existing);
  if (c === 'changes') return authorizeChange(user, op, existing, isLive(settings));
  if (isAdmin(user)) return;
  if (user.role === 'investor') throw httpError(403, 'Investor logins are read-only');

  const allowed = WRITABLE[user.role];
  if (allowed && !allowed.includes(c)) throw httpError(403, `Your role cannot change ${c}`);
  if (user.role === 'staff' && c === 'sales' && !fresh) throw httpError(403, 'A saved sale is changed by the office');
  if (user.role === 'staff' && c === 'leaves') {
    const mine = rec.staff === user.staffId && (!existing || existing.staff === user.staffId);
    if (!mine || (fresh ? rec.status !== 'asked' : !(existing.status === 'asked' && rec.status === 'withdrawn'))) throw httpError(403, 'Ask for leave in your own name — Hawas or Rifan approves it');
    return;
  }
  if (c === 'attendance') throw httpError(403, 'Use Check in / Check out. Only Hawas or Rifan can correct a day');
  if (c === 'closings' || c === 'shares' || c === 'accounts' || (c === 'capital' && user.role !== 'accountant')) throw httpError(403, 'Only an admin can change this');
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
    if (!isAdmin(user) && ['wholesale', 'adds', 'staffId', 'investorId', 'invite'].some((k) => k in rec && !same(rec[k] ?? null, existing?.[k] ?? null))) throw httpError(403, 'Only Hawas can change what your login may do');
    return;
  }
  if (!isAdmin(user)) throw httpError(403, 'Only an admin can change logins');
  if (user.role !== 'owner' && !!rec.wholesale !== !!existing?.wholesale) throw httpError(403, 'Only Hawas decides who sees the wholesale price');
  if (user.role === 'admin') {
    const big = (r) => ['owner', 'admin'].includes(r?.role);
    if (big(rec) || big(existing)) throw httpError(403, 'Only the super admin can create or change owner / admin logins');
  }
}

function authorizeChange(user, op, existing, live) {
  const rec = op.record || {};
  if (isAdmin(user) && !live) return;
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
    if (k === 'brandCodes' || PRIVATE_SETTINGS.includes(k)) continue;
    if (!same(current[k], next[k]) && next[k] !== undefined) throw httpError(403, 'Only an admin can change company settings');
  }
}
