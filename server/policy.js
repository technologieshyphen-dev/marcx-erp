// Who sees what, and who may change what — enforced on the server, not only hidden in the browser.
//
// Read:  only the owner and the admins (and the accountant) get the whole book. Decided by the role, never by a name.
//        A staff login gets only its own work, put together from nothing (staffBook): its purchases with their items,
//        sellers, files and payments, its salary and leave, the purchase price list. Nothing of others, no stock.
//        A partner (view only) gets the whole business without the salaries of people, ID photos, logins and the log.
//        Office and billing get a trimmed copy: no old purchase price, no sold price, no buyer, no dues, no profit,
//        no partners / investors, no other people's salaries. What they entered today stays readable for
//        them until midnight in India, so that they can finish the bill and send it.
// Write: money records (invoices, notes, returns, bills, payments, capital, closings) can only be
//        changed or voided by an admin. Others create change requests instead.
import { ADD_AREAS, canAdd, isAdmin, isOwner, isPartner, ownWorkOnly, priceShown, seesPast } from '../src/lib/access.js';
import { deletedBy, forOwner } from '../src/lib/approvals.js';
import { SHAREABLE_DOCS } from '../src/lib/actions.js';
import { attendanceOf } from '../src/lib/attendance.js';
import { createEngine } from '../src/lib/engine.js';
import { advanceCandidates } from '../src/lib/salary.js';
import { TODAY, indiaDate, indiaHour } from '../src/lib/format.js';
import { holds, pfState } from '../src/lib/holds.js';
import { canOpenKyc, isKycType, maskId } from '../src/lib/kyc.js';
import { dateProblem, isLive, needsApproval } from '../src/lib/live.js';
import { buyName, oldBuyNo } from '../src/lib/series.js';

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
/** Is this time today in India? A record without a readable time counts as an old one. */
const isToday = (at) => Number.isFinite(Date.parse(at || '')) && indiaDate(new Date(at)) === TODAY;
/** Entered by this login today: it may read its own entry (price, buyer) until the day is over. */
const freshOwn = (user, r) => !!r && r.enteredBy === user.id && isToday(r.enteredAt);

/** What a login without the old prices may know of a seller's earlier bills: how many, when and which item last. No price. */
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
  const shares = eng.groupOf(p) === 'investor' ? eng.writtenShares(p.id).map(({ key, period, from, to, share, pct, how, profit, expenses, items, closed, paid, toPay, ofMoney, money, waiting }) => ({ key, period, from, to, share, pct, how, profit, expenses, closed, paid, toPay, ofMoney, money, waiting: !!waiting, items: (items || []).map(({ date, type, mx, name, serial, part, price, cost, own, fair, profit: pr }) => ({ date, type, name: [mx, name].filter(Boolean).join(' '), serial, part, price, cost, own, fair, profit: pr })) })) : [];
  return { kind: 'investor', ids, putIn: eng.putIn(ids), shares, stock: eng.fundedBy(p.id).flatMap((pb) => pb.lines.map((u) => eng.U(u)).filter((u) => u && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status)).map((u) => ({ name: `${eng.mx(u)} ${eng.uname(u)}`, serial: eng.sn(u), date: pb.date, price: (+u.price || 0) * eng.fundPart(pb, p.id) }))) };
}

/** Team of a purchase = team of the staff member who bought it. */
export function teamOfPurchase(state, pb) {
  const st = (state.staff || []).find((s) => s.id === pb?.staff);
  return st?.team || (st?.office ? 'wholesale' : '');
}

/** What is kept with a login and never leaves the server. */
export const SECRET = ['pass', 'invite', 'sessions', 'out', 'devices', 'passkeys'];
/** A login as the browser gets it: no hashes and no lists of phones, only what the page has to know. */
export function publicUser(u) {
  return { ...strip(u, SECRET), hasPass: !!u.pass, keys: (u.passkeys || []).map(({ id, name, at }) => ({ id: id.slice(0, 12), name, at })) };
}
/** The logins as somebody who is not the owner gets them: his own, and the names of the others where he works with their entries. */
function publicUsers(state, user, { names = true } = {}) {
  return (state.users || []).filter((u) => names || u.id === user.id).map((u) => (u.id === user.id ? publicUser(u) : { id: u.id, name: u.name, username: u.username, role: u.role, active: u.active, team: u.team || '' }));
}

const SHAREABLE = SHAREABLE_DOCS;

/** Contacts as limited roles see them: ID numbers only as their last 4 characters. */
const publicContact = (k) => ({ ...k, ...(k.pan ? { pan: maskId(k.pan) } : {}), ...(k.idno ? { idno: maskId(k.idno) } : {}) });

/** Can this login see this purchase (and so its documents)? Staff: their own only. Billing: no purchases. */
export function canSeePurchase(state, user, pbId) {
  if (!user || user.role === 'investor' || user.role === 'billing') return false;
  if (seesPast(user) || user.role === 'ops') return true;
  return isOwnPurchase(user, (state.purchases || []).find((p) => p.id === pbId));
}
/** The people a staff login has to do with: the sellers of its purchases and whom it entered itself. */
function ownContacts(state, user) {
  return new Set([...(state.purchases || []).filter((p) => isOwnPurchase(user, p)).map((p) => p.contact), ...(state.contacts || []).filter((k) => k.enteredBy === user.id).map((k) => k.id)]);
}
/** …and what was paid for it? Only the admins and the CA; the others for a bill they entered today. */
export function canSeeBill(state, user, collection, id) {
  if (!user || user.role === 'investor') return false;
  if (seesPast(user)) return true;
  if (user.role === 'billing' && collection === 'purchases') return false;
  const r = (state[collection] || []).find((x) => x.id === id);
  // staff: their own purchases, on any day. They make no sales and see none
  if (ownWorkOnly(user)) return !!r && collection === 'purchases' && isOwnPurchase(user, r);
  return freshOwn(user, r) && (user.role !== 'billing' || r.tax !== 'bos');
}

/** May this login see the bill (or customer) a file belongs to? d: { pb, sale, rcpt, contact } */
export function canUseDeal(state, user, d) {
  if (!user || user.role === 'investor') return false;
  if (d.pb) return canSeePurchase(state, user, d.pb);
  if (d.sale) return canSeeBill(state, user, 'sales', d.sale);
  if (d.rcpt) return canSeeBill(state, user, 'receipts', d.rcpt);
  if (ownWorkOnly(user)) return ownContacts(state, user).has(d.contact);
  return (state.contacts || []).some((k) => k.id === d.contact);
}

/** Documents this login may open: purchase viewers see all of that purchase; billing only shareable ones; ID files only owner, admin and CA. */
export function visibleDocs(state, user) {
  const docs = (state.docs || []).filter((d) => d.status !== 'removed');
  if (!user || user.role === 'investor') return [];
  const ids = canOpenKyc(user);
  if (user.role === 'billing') return docs.filter((d) => (d.pb ? SHAREABLE.includes(d.type) : !isKycType(d.type) && canUseDeal(state, user, d)));
  // Payment screenshots show what was paid: not for logins without the old prices.
  return docs.filter((d) => (isKycType(d.type) ? ids : (d.type !== 'payment' || seesPast(user)) && canUseDeal(state, user, d)));
}
/** For everyone else an ID file is only a mark that it exists ("KYC on file ✓") — no file id, so it cannot be opened. */
const kycMarks = (state, only = null) => (state.docs || []).filter((d) => d.status !== 'removed' && isKycType(d.type) && (!only || only.has(d.contact))).map((d) => ({ id: d.id, pb: d.pb, unit: '', type: d.type, contact: d.contact, kyc: true, masked: d.masked, at: d.at, byName: d.byName, status: 'ok', locked: true }));

/** The selling price this login does not see, taken out: the list with its history, and the log lines that name it. */
function onlyOwnPrice(out, user) {
  const shown = priceShown(user);
  if (shown === 'both') return out;
  const R = ['retail', 'retailMin'];
  const W = ['wholesale', 'wholesaleMin'];
  const hide = shown === 'wholesale' ? R : shown === 'retail' ? W : [...R, ...W];
  if (Array.isArray(out.priceList)) out.priceList = out.priceList.map((r) => ({ ...strip(r, hide), ...(r.history ? { history: r.history.map((h) => strip(h, hide)) } : {}) }));
  // a line about a price change names both prices
  if (Array.isArray(out.audit)) out.audit = out.audit.filter((l) => !l.prices && !hide.some((k) => l[k]));
  return out;
}

/**
 * Partners and investors are for the owner alone. Admins and the CA get the money of these accounts without a name, so that
 * cash, bank and the total profit stay right, and nothing else: no person, no profit share, no e-mail to them, no log line.
 */
const ABOUT_PEOPLE = /partner|investor|profit share|profit split|capital|drawing|commission/i;
function withoutInvestors(base) {
  const secret = new Set(['investors', 'capital', 'shares']);
  return {
    ...base,
    settings: strip(base.settings || {}, ['profitSplits', 'mails', 'codeMails']),
    investors: [],
    shares: [],
    mails: [],
    capital: (base.capital || []).map((x) => ({ ...strip(x, ['share', 'pair', 'forMonth', 'fromExpense', 'enteredBy']), who: '', remark: '' })),
    closings: (base.closings || []).map((x) => (x.figures ? { ...x, figures: strip(x.figures, ['shares', 'investors', 'partners']) } : x)),
    purchases: (base.purchases || []).map((x) => strip(x, ['fund'])),
    expenses: (base.expenses || []).map((x) => (x.who ? { ...strip(x, ['who', 'span']), desc: x.cat, remarks: '' } : x)),
    bin: (base.bin || []).filter((b) => !secret.has(b.kind) && !(b.rows || []).some((y) => y.record?.who)),
    changes: (base.changes || []).filter((c) => !['setFund', 'reopenShare', 'expenseToDrawing', 'voidCapital', 'editCapital'].includes(c.action) && !(forOwner(c.action) && deletedBy(c).some((x) => secret.has(x.collection)))),
    audit: (base.audit || []).filter((l) => !l.people && !ABOUT_PEOPLE.test(l.action || '')),
  };
}

/** Salaries and advances of everybody, added up for each day and account: the profit and Money now stay right, and nobody's pay is in it. */
function paidOutTogether(list, prefix, by) {
  const out = new Map();
  for (const x of list || []) {
    if (x.status === 'cancelled') continue;
    const key = by(x);
    const row = out.get(key) || { id: `${prefix}${out.size + 1}`, staff: '', date: x.date, mode: x.mode, acct: x.acct || '', amount: 0, ...(x.period ? { period: x.period } : {}), ...(x.periodOverride ? { periodOverride: x.periodOverride } : {}) };
    row.amount = Math.round((row.amount + (+x.amount || 0)) * 100) / 100;
    out.set(key, row);
  }
  return [...out.values()];
}
/**
 * Partner (view only): sales, purchases, stock, profit, investments, money, dues and reports as they are. Not in it: what a single
 * person earns, ID photos and numbers, the logins, the settings of the company mail, the log and the recycle bin.
 */
function partnerBook(state, base, user) {
  const day = (x) => [x.date, x.acct, x.mode, x.period, x.periodOverride].join('|');
  const pay = new Set(advanceCandidates(state).map((r) => r.x.id));
  return {
    ...base,
    settings: strip(base.settings || {}, ['mails', 'codeMails', 'approvalMail', 'whatsapp', 'priceSheet', 'moneySheet', 'sheetSkip', 'incentive', 'bankNotes']),
    users: publicUsers(state, user),
    staff: (state.staff || []).map((x) => ({ id: x.id, name: x.name, office: x.office, team: x.team || '', designation: x.designation || '', joined: x.joined, left: x.left })),
    // a salary advance that was typed in as an expense: the amount, without the name
    expenses: (base.expenses || []).map((x) => (pay.has(x.id) ? { ...x, desc: 'Salary advance', remarks: '', bill: null, spentBy: '' } : x)),
    salPay: paidOutTogether(state.salPay, 'SAL', day),
    advances: paidOutTogether(state.advances, 'ADV', day),
    leaves: [],
    letters: [],
    salarySheets: [],
    attendance: [],
    contacts: (state.contacts || []).map(publicContact),
    docs: visibleDocs(state, user),
    changes: (state.changes || []).filter((c) => c.by === user.id),
    audit: [],
    bin: [],
    mails: [],
    waLog: [],
  };
}

/** The copy of the book this user is allowed to load. Pure: never changes `state`. */
export function redactFor(state, user) {
  return ownWorkOnly(user) ? redact(state, user) : onlyOwnPrice(redact(state, user), user);
}
function redact(state, user) {
  const base = { ...state, users: (state.users || []).map(publicUser) };
  if (!user || isOwner(user)) return base;
  // logins are for the owner alone: the others know who somebody is, nothing more
  if (isAdmin(user)) return { ...withoutInvestors(base), users: publicUsers(state, user) };
  if (user.role === 'accountant') return { ...withoutInvestors(base), users: publicUsers(state, user), bin: [] };
  if (isPartner(user)) return partnerBook(state, base, user);
  if (user.role === 'investor') {
    const keep = {
      version: state.version,
      settings: strip(state.settings || {}, ['bank', 'brandCodes', 'bankNotes', ...PRIVATE_SETTINGS]),
      n: {},
      ack: state.ack,
    };
    for (const [k, v] of Object.entries(state)) if (Array.isArray(v)) keep[k] = [];
    keep.users = publicUsers(state, user).filter((u) => u.id === user.id);
    const mine = investorOwn(state, user);
    const ids = mine?.ids || [user.investorId];
    keep.investors = (state.investors || []).filter((i) => ids.includes(i.id)).map((i) => strip(i, ['note']));
    keep.capital = (state.capital || []).filter((c) => ids.includes(c.who));
    keep.expenses = (state.expenses || []).filter((x) => x.who && ids.includes(x.who)).map(({ id, date, amount, cat, who, span, mode, status }) => ({ id, date, amount, cat, desc: cat, who, span, mode, status }));
    keep.mine = mine;
    keep.closings = (state.closings || []).map((c) => ({
      ...strip(c, ['figures']),
      figures: c.figures ? { mine: c.figures.shares?.[user.investorId] ?? 0 } : null,
    }));
    return keep;
  }

  if (ownWorkOnly(user)) return staffBook(state, user);

  // office and billing: the book without old prices, buyers, dues and profit
  const out = { ...base };
  const office = user.role === 'ops';
  for (const c of [...PRIVATE, 'income', 'transfers', 'bankChecks', 'bin', ...(office ? [] : ['expenses'])]) out[c] = [];
  // what a partner or investor was paid is not for the office
  out.expenses = out.expenses.filter((x) => !x.who);
  // They choose the account money goes into, but never see what is in it.
  out.accounts = (state.accounts || []).map((a) => strip(a, ['opening', 'openingDate', 'counted', 'handle']));
  out.docs = [...visibleDocs(state, user), ...(user.role === 'billing' ? [] : kycMarks(state))];
  out.contacts = (state.contacts || []).map((k) => strip(publicContact(k), user.role === 'billing' ? ['idno', 'pan', ...OLD_BALANCE] : OLD_BALANCE));
  out.jobs = (state.jobs || []).map((j) => ({ ...j, cost: null, estimate: null }));
  out.followups = (state.followups || []).filter((f) => f.by === user.id || f.assignee === user.id);
  out.users = publicUsers(state, user);
  out.audit = [];
  out.settings = strip(state.settings || {}, ['opening', 'openingMode', 'minCash', 'bankNotes', ...(office ? [] : ['bank']), ...PRIVATE_SETTINGS]);
  out.items = (state.items || []).map((i) => ({ ...i, buy: null }));
  out.changes = (state.changes || []).filter((c) => c.by === user.id).map((c) => (c.status === 'pending' || isToday(c.decidedAt || c.at) ? c : oldRequest(c)));
  if (!office) {
    out.staff = (state.staff || []).map((s) => (s.id === user.staffId ? s : { id: s.id, name: s.name, office: s.office, team: s.team || '', designation: s.designation || '' }));
    for (const c of PAYROLL) out[c] = (state[c] || []).filter((r) => r.staff === user.staffId);
  }

  // Bills: today's own ones whole, of the others only what is needed to know the item.
  const buys = user.role !== 'billing';
  const myBuys = new Set(buys ? (state.purchases || []).filter((p) => freshOwn(user, p)).map((p) => p.id) : []);
  const mine = () => office;
  out.purchases = (state.purchases || []).map((p) => (myBuys.has(p.id) ? strip(p, ['fund', 'range']) : oldPurchase(p, mine(p))));
  out.purchaseReturns = (state.purchaseReturns || []).filter((r) => myBuys.has(r.pb));
  const sold = (state.sales || []).filter((s) => freshOwn(user, s) && (buys || s.tax !== 'bos'));
  const mySales = new Set(sold.map((s) => s.id));
  out.sales = sold.map((s) => strip(s, ['exp', 'comm', 'floor']));
  out.notes = (state.notes || []).filter((n) => mySales.has(n.invoice));
  out.proformas = ownProformas(state, user).filter((p) => (buys || p.tax !== 'bos') && (!['converted', 'cancelled'].includes(pfState(p)) || freshOwn(user, p)));
  out.reserved = reservedFor(state, out.proformas);
  const myPf = new Set(out.proformas.map((p) => p.id));
  out.pay = (state.pay || []).filter((p) => (p.kind === 'out' ? myBuys.has(p.doc) : mySales.has(p.doc) || myPf.has(p.pf)));
  out.receipts = (state.receipts || []).filter((r) => freshOwn(user, r));
  const own = new Set((state.purchases || []).filter(mine).map((p) => p.id));
  out.units = (state.units || [])
    .filter((u) => u.status !== 'sold' || own.has(u.pb) || mySales.has(u.sale))
    .map((u) => ({ ...u, ...(myBuys.has(u.pb) ? {} : { price: null }), ...(u.sale && !mySales.has(u.sale) ? { sale: 'sold' } : {}), dealer: '' }));

  // The price list of today, never the days before.
  out.priceList = (state.priceList || []).filter((r) => !r.hidden && r.status !== 'cancelled' && !r.staff).map((r) => strip(r, ['history', 'notes', 'min', 'max']));

  if (buys) out.sellerBills = sellerBills(state);
  return out;
}

const ownProformas = (state, user) => (state.proformas || []).filter((p) => p.enteredBy === user.id && !p.deleted);
/** Which items are promised on a proforma. Its number only when it is one of their own; never to whom or for how much. */
const reservedFor = (state, own) => {
  const mine = new Set(own.map((p) => p.id));
  return Object.fromEntries([...holds(state).byUnit].map(([unit, pf]) => [unit, mine.has(pf) ? pf : true]));
};

/** Settings a staff login needs to work: the company on its own papers, the days and the rules of its salary, the codes for a new SKU. */
const STAFF_SETTINGS = ['company', 'brand', 'tagline', 'address', 'phone', 'email', 'gstin', 'state', 'live', 'importUntil', 'openingFinal', 'openingDate', 'startedOn', 'periodRules', 'payrollFrom', 'advancesMoved', 'paidLeave', 'weeklyOff', 'holidays', 'leaveTypes', 'attendance', 'brandCodes', 'teams', 'kycAbove', 'bottomNav', 'purchaseNo', 'numbers', 'ai'];
/** The running numbers it gives itself: bills, payments, inside codes of items without a serial, requests. */
const STAFF_COUNTERS = /^(MX|P|CR|TMP-\d\d|MX-\d\d|U\/.*|PB\/.*|PM\/.*|CR\/.*)$/;
const LIVE_UNIT = ['in_stock', 'at_dealer'];
/** What it must not know of its own item: where it is now, which dealer has it, on which bill it was sold. */
const UNIT_PLACE = ['dealer', 'sentOn', 'challan', 'location', 'returnedFrom'];

/**
 * The book of a staff login. It starts empty and takes in only what is its own work, so a new list in the book is
 * hidden from it until somebody adds it here on purpose.
 */
function staffBook(state, user) {
  const out = { version: state.version, ack: state.ack };
  for (const [k, v] of Object.entries(state)) if (Array.isArray(v)) out[k] = [];
  out.settings = Object.fromEntries(STAFF_SETTINGS.filter((k) => state.settings?.[k] !== undefined).map((k) => [k, state.settings[k]]));
  out.n = Object.fromEntries(Object.entries(state.n || {}).filter(([k]) => STAFF_COUNTERS.test(k)));
  out.users = publicUsers(state, user, { names: false });
  out.staff = (state.staff || []).filter((x) => x.id === user.staffId);
  for (const c of PAYROLL) out[c] = (state[c] || []).filter((r) => r.staff === user.staffId && !!user.staffId);
  out.salarySheets = []; // a sheet holds the figures of everybody

  // its purchases, whole and on any day
  const buys = (state.purchases || []).filter((p) => isOwnPurchase(user, p));
  const myBuys = new Set(buys.map((p) => p.id));
  out.purchases = buys.map((p) => strip(p, ['fund']));
  out.purchaseReturns = (state.purchaseReturns || []).filter((r) => myBuys.has(r.pb));
  // its items: that one is sold, never on which bill, to whom or for how much
  out.units = (state.units || [])
    .filter((u) => myBuys.has(u.pb))
    .map((u) => ({ ...strip(u, UNIT_PLACE), dealer: '', sale: u.sale ? 'sold' : '', ...(u.status === 'at_dealer' ? { status: 'in_stock' } : {}) }));
  // “In stock” and no number
  out.inStock = Object.fromEntries((state.units || []).filter((u) => u.item && LIVE_UNIT.includes(u.status)).map((u) => [u.item, true]));

  const people = ownContacts(state, user);
  out.contacts = (state.contacts || []).filter((k) => people.has(k.id)).map((k) => strip(publicContact(k), OLD_BALANCE));
  out.docs = [...visibleDocs(state, user), ...kycMarks(state, people)];
  out.pay = (state.pay || []).filter((p) => myBuys.has(p.doc));
  out.accounts = (state.accounts || []).map((a) => strip(a, ['opening', 'openingDate', 'counted', 'handle']));
  out.changes = (state.changes || []).filter((c) => c.by === user.id).map((c) => strip(/^(sale|giveDiscount|paidLess|creditNote)/.test(c.action || '') ? oldRequest(c) : c, ['decidedById']));

  // SKU list and the purchase price: the retail price of the list
  out.items = (state.items || []).filter((i) => !i.deleted).map((i) => strip(i, ['buy']));
  const st = out.staff[0];
  const team = user.team || st?.team || '';
  out.priceList = (state.priceList || []).filter((r) => !r.hidden && r.status !== 'cancelled' && !r.staff && (!r.team || r.team === team)).map((r) => ({ ...strip(r, ['history', 'notes', 'min', 'max', 'wholesale', 'wholesaleMin']), by: '' }));
  out.sellerBills = sellerBills({ ...state, purchases: buys });
  out.mine = st ? { kind: 'staff', attendance: attendanceOf(state, st, createEngine(state).curPeriod()) } : null;
  return out;
}

/** A purchase bill as a login without the old prices gets it. `mine`: its own (or the office's) work, so with the seller and the state of the papers. */
const oldPurchase = (p, mine) => ({
  id: p.id,
  date: p.date,
  receivedOn: p.receivedOn,
  status: p.status,
  lines: p.lines,
  staff: mine ? p.staff : '',
  contact: mine ? p.contact : '',
  total: null,
  // the number people know it by, without the remark it is written in
  ...(oldBuyNo(p) ? { sheet: buyName(p) } : {}),
  ...(mine ? { team: p.team || '', by: p.by, enteredBy: p.enteredBy, enteredAt: p.enteredAt, ...(p.kycSkip ? { kycSkip: p.kycSkip } : {}), ...(p.cancelReason ? { cancelReason: p.cancelReason } : {}) } : {}),
});
/** A finished request of an earlier day: that it was asked and answered, without the price and the name in it. */
const oldRequest = (c) => ({ id: c.id, at: c.at, by: c.by, byName: c.byName, action: c.action, label: c.label, status: c.status, reason: c.reason, decidedAt: c.decidedAt, decidedBy: c.decidedBy, comment: c.comment, ref: /^[A-Z]{2,5}[/-]/.test(c.ref || '') ? c.ref : '', summary: '', args: {}, before: null, after: null });

// ---- writes ---------------------------------------------------------------------------------

/** Collections each non-admin role may write to (audit / own user / change requests always allowed). */
const WRITABLE = {
  accountant: null, // all collections (money rules below still apply)
  ops: ['contacts', 'items', 'units', 'purchases', 'sales', 'notes', 'proformas', 'pay', 'receipts', 'staff', 'leaves', 'letters', 'salPay', 'advances', 'expenses', 'purchaseReturns', 'docs', 'jobs', 'followups'],
  staff: ['contacts', 'items', 'units', 'purchases', 'pay', 'leaves', 'docs'],
  billing: ['contacts', 'units', 'sales', 'notes', 'proformas', 'pay', 'receipts', 'followups', 'docs'],
};

/** Fields an existing money record keeps unless an admin changes it. */
const LOCKED_FIELDS = {
  sales: ['contact', 'date', 'tax', 'exp', 'comm', 'by', 'pos', 'floor'],
  purchases: ['contact', 'date', 'total', 'lines', 'staff', 'by'],
  units: ['price', 'pb', 'serial', 'item', 'mx'],
  expenses: ['amount', 'date', 'cat', 'mode', 'acct'],
  contacts: OLD_BALANCE,
};
/** The page a new entry belongs to: the owner decides for each login where it may add. */
const areaOf = (c, rec) =>
  ({ purchases: 'purchases', sales: 'sales', proformas: 'sales', receipts: 'receipts', expenses: 'expenses', credits: 'credit', capital: 'investors', advances: 'payroll', salPay: 'payroll' })[c] || (c === 'pay' && rec.kind === 'out' && !rec.type ? 'payments' : '');
/** Collections whose records nobody but an admin may change after they are created. */
const FROZEN = ['notes', 'purchaseReturns', 'receipts', 'capital', 'closings', 'contracts', 'withdrawals', 'docs', 'transfers', 'income'];
const NO_DELETE = ['shares', 'investors', 'staff', 'priceList', 'attendance', 'mails', 'income', 'accounts', 'transfers', 'bin', 'salarySheets', 'bankChecks', 'docs', 'jobs', 'sales', 'purchases', 'notes', 'purchaseReturns', 'pay', 'receipts', 'capital', 'closings', 'expenses', 'units', 'contacts', 'items', 'users', 'changes', 'audit', 'proformas', 'credits', 'salPay', 'advances'];

/** Nobody deletes or cancels these with an ordinary save, the owner too: POST /remove writes the copy first, then deletes. */
const GUARDED = ['purchases', 'sales', 'pay', 'receipts', 'expenses', 'income', 'credits', 'capital', 'advances', 'salPay', 'notes', 'purchaseReturns', 'transfers', 'contacts', 'investors', 'staff', 'items', 'users', 'docs', 'proformas', 'jobs'];
const isGone = (r) => !!r?.deleted || ['cancelled', 'removed'].includes(r?.status);
/** The entry is replaced by a corrected one in the same save, a posting is taken back with its month, a price offer is given up with its reason: that is not a delete. */
const isCorrection = (c, was, rec) => !!((c === 'proformas' && !rec.deleted && rec.cancelReason) || rec.replacedBy || rec.movedTo || (c === 'pay' && /^(Receipt corrected|Return .* voided)/.test(rec.cancelReason || '')) || (c === 'notes' && was.rcpt && /^Receipt corrected/.test(rec.cancelReason || '')) || (c === 'capital' && (was.opening || ['profit_credit', 'loss_debit'].includes(was.kind))) || (c === 'credits' && was.opening));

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
  if (collection === 'staff') for (const k of ['history', 'openingAdvance', 'email', 'phone', 'joined', 'left']) if (k in existing) out[k] = existing[k];
  if (collection === 'purchases') for (const k of ['fund', 'range', 'sellerAs', 'team']) if (k in existing && !incoming[k]) out[k] = existing[k];
  if (collection === 'units') {
    if (incoming.sale === 'sold' || (!incoming.sale && existing.sale && incoming.status === existing.status)) out.sale = existing.sale;
    // which dealer has an item is not sent to them; it changes only when the item goes to a dealer or comes back
    if (!incoming.dealer && existing.dealer && incoming.status === existing.status) out.dealer = existing.dealer;
    if (existing.status === 'at_dealer' && incoming.status === 'in_stock') Object.assign(out, { dealer: '', sentOn: '' });
  }
  if (collection === 'units' && ownWorkOnly(user)) {
    const came = existing.status === 'incoming' && incoming.status === 'in_stock';
    for (const k of ['status', 'sale', 'dealer', 'sentOn', 'challan', 'location', 'returnedFrom', 'pb']) if (!(came && k === 'status')) k in existing ? (out[k] = existing[k]) : delete out[k];
  }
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
  if (isPartner(user)) partnerMay(user, op, existing);
  // logins are made and changed on their own page only: owner, with the code from the company mailbox (server/logins.js)
  if (c === 'users') throw httpError(403, 'Logins are changed in Users & roles, by the owner, with the code from the e-mail');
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
  if (fresh && !isAdmin(user) && (ownWorkOnly(user) || Array.isArray(user.adds))) {
    const area = areaOf(c, rec);
    // money paid together with a new purchase belongs to that purchase
    const withBill = c === 'pay' && (ctx.batch || []).some((o) => o.op === 'create' && ['purchases', 'sales'].includes(o.collection) && (o.id ?? o.record?.id) === rec.doc);
    if (area && !withBill && !canAdd(user, area)) throw httpError(403, `Your login cannot add ${ADD_AREAS.find(([a]) => a === area)[1].toLowerCase()} — ask the owner`);
  }
  if (settings.openingFinal && op.op !== 'delete') {
    const was = existing || {};
    const touched = (c === 'contacts' && (+was.opening || 0) !== (+rec.opening || 0)) || (c === 'accounts' && existing && ((+was.opening || 0) !== (+rec.opening || 0) || was.openingDate !== rec.openingDate)) || (c === 'accounts' && !existing && +rec.opening) || (['capital', 'credits'].includes(c) && (was.opening || rec.opening) && (!existing || !same(was.amount, rec.amount) || (was.status || 'ok') !== (rec.status || 'ok')));
    if (touched && isAdmin(user)) throw httpError(403, 'The opening position is final. The owner changes it in Sheet & opening, with the code from the e-mail');
  }
  if (c === 'purchases' && user.role !== 'owner') {
    if (fresh ? user.staffId && rec.staff !== user.staffId : 'staff' in rec && existing.staff !== rec.staff && isAdmin(user)) throw httpError(403, '“Bought by” is the person who is signed in. Only the owner can change it');
  }
  if (c === 'sales' && fresh && user.role !== 'owner' && user.staffId && rec.staff && rec.staff !== user.staffId) throw httpError(403, '“Sold by” is the person who is signed in. Only the owner can change it');
  if (op.op === 'delete' && NO_DELETE.includes(c)) throw httpError(403, 'Records are cancelled with a reason, never deleted');
  if (op.op === 'delete' && user.role !== 'owner') throw httpError(403, 'Only the owner can delete. Use “Ask to delete”');
  if (op.op === 'update' && existing && GUARDED.includes(c) && !isGone(existing) && isGone(rec) && !isCorrection(c, existing, rec))
    throw httpError(403, user.role === 'owner' ? 'Reload this page. Deleting needs the code from the company mail, and a copy goes into the Google Sheet first' : 'Only the owner can delete or cancel. Use “Ask to delete”');
  if (['investors', 'capital', 'shares', 'closings'].includes(c) && !isOwner(user)) throw httpError(403, 'Only the owner can change the accounts of partners and investors, or close a month');
  if (c === 'expenses' && rec.who && !isOwner(user)) throw httpError(403, 'Only the owner can pay a partner or investor');
  if (c === 'priceList' && user.role !== 'owner') throw httpError(403, 'Only the owner can change the prices');
  if (c === 'salarySheets' && existing?.status === 'approved' && !isOwner(user) && !same(strip(existing, ['updatedAt']), strip(rec, ['updatedAt']))) throw httpError(403, 'This salary is approved. Only the owner can undo an approval, with a reason');
  if (c === 'changes') return authorizeChange(user, op, existing, isLive(settings));
  if (isAdmin(user)) return;
  if (user.role === 'investor') throw httpError(403, 'Investor logins are read-only');
  // a lower price after the bill takes off the profit: the owner or an Admin says yes to it
  if (c === 'notes' && fresh && rec.kind === 'credit' && !rec.units?.length) throw httpError(403, 'Only the owner or an Admin gives a discount. Use “Ask for approval”');

  if (isPartner(user)) return; // partnerMay() has looked at it
  const allowed = WRITABLE[user.role];
  if (allowed && !allowed.includes(c)) throw httpError(403, `Your role cannot change ${c}`);
  if (ownWorkOnly(user)) ownWork(user, c, rec, existing, ctx.own, fresh);
  if (user.role === 'staff' && c === 'leaves') {
    const mine = rec.staff === user.staffId && (!existing || existing.staff === user.staffId);
    if (!mine || (fresh ? rec.status !== 'asked' : !(existing.status === 'asked' && rec.status === 'withdrawn'))) throw httpError(403, 'Ask for leave in your own name — the owner or an admin approves it');
    return;
  }
  if (c === 'attendance') throw httpError(403, 'Use Check in / Check out. Only the owner or an admin can correct a day');
  if (c === 'closings' || c === 'shares' || c === 'accounts' || (c === 'capital' && user.role !== 'accountant')) throw httpError(403, 'Only an admin can change this');
  if (c === 'salarySheets') {
    // The CA prepares the sheet; approving it (and opening it again) is for an admin.
    if (rec.status !== 'draft' || existing?.status === 'approved') throw httpError(403, 'Only the owner or an admin can approve salaries');
    return;
  }
  if (op.op !== 'update' || !existing) {
    if (op.op === 'create' && existing) throw httpError(409, `${op.id} already exists`);
    if (op.op === 'create' && c === 'expenses' && rec.status && rec.status !== 'pending' && rec.status !== 'ok') throw httpError(403, 'Not allowed');
    return;
  }
  if (!!rec.deleted !== !!existing.deleted && !(c === 'proformas')) throw httpError(403, 'Only an admin can delete or restore records');
  if (FROZEN.includes(c)) throw httpError(403, `Only the owner or an admin can change ${existing.id} — send a change request`);
  if (c === 'pay') {
    // only allocating an advance to an invoice (doc '' → invoice, amount down) is allowed
    const ok = !existing.doc && existing.kind === 'in' && rec.kind === 'in' && +rec.amount <= +existing.amount + 0.01 && rec.date === existing.date && (rec.status || '') === (existing.status || '');
    if (!ok) throw httpError(403, `Only the owner or an admin can change payment ${existing.id} — send a change request`);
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

/** Staff write only in their own work. `own`: what of the stored book is theirs (repo.js hands it over). */
function ownWork(user, c, rec, existing, own, fresh) {
  const no = (what) => {
    throw httpError(403, `This is not one of your own ${what}`);
  };
  if (c === 'items' && !fresh) throw httpError(403, 'Only the owner or an admin can change an item');
  if (!own) return;
  const bought = (id) => own.purchases.has(id) || own.newBuys.has(id);
  if (fresh) {
    if (c === 'pay' && !(rec.kind === 'out' && bought(rec.doc))) no('bills');
    if (c === 'units' && !own.newBuys.has(rec.pb)) no('purchases');
    if (c === 'docs' && rec.pb && !bought(rec.pb)) no('purchases');
    return;
  }
  if (c === 'purchases' && !isOwnPurchase(user, existing)) no('purchases');
  if (c === 'units' && !own.purchases.has(existing.pb)) no('purchases');
  if (c === 'contacts' && !own.contacts.has(existing.id)) no('sellers');
  if (c === 'pay') no('payments');
}
/**
 * A partner looks and changes nothing. What the owner ticked for him is the only way in: a new expense, a new receipt with its
 * postings, a new payment to a seller. Never a change of something that is saved.
 */
function partnerMay(user, op, existing) {
  const c = op.collection;
  const rec = op.record || {};
  const no = () => {
    throw httpError(403, 'Your login is view only');
  };
  if (op.op !== 'create' || existing) no();
  const area = areaOf(c, rec) || (c === 'pay' && rec.kind === 'in' && !rec.type ? 'receipts' : c === 'changes' && rec.action === 'giveDiscount' ? 'receipts' : '');
  if (!area || !canAdd(user, area) || rec.who) no(); // money for a partner or investor is the owner's
}
/** For ownWork(): worked out once for a save, from the stored book and the new purchases in the same save. */
export function ownScope(state, user, ops) {
  const made = (list) => new Set(ops.filter((o) => o.collection === list && o.op === 'create').map((o) => o.id ?? o.record?.id));
  return {
    purchases: new Set((state.purchases || []).filter((p) => isOwnPurchase(user, p)).map((p) => p.id)),
    contacts: ownContacts(state, user),
    newBuys: made('purchases'),
  };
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
  throw httpError(403, 'Only the owner or an admin can approve or reject a request');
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
