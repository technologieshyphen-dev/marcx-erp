// Proforma invoice: a price offer that keeps the items on hold. Nothing in the books changes before it becomes a bill:
// no stock out, no sale, no profit, no GST, no due. Only an advance is real money.
//   { id: 'PF-26-0001', date, contact, tax, validUntil, delivery, note, status: 'draft' | 'sent' | 'converted' | 'cancelled',
//     lines: [{ key, item, unit?, qty, price, base?, disc?, used: [{ unit, sale }], off? }], invoices: ['MRC-441'], history: [] }
import { priceShown } from './access.js';
import { assertNewUtr, checkListPrice, createSale, upsertContact } from './actions.js';
import { TODAY, addDays, inr, uid } from './format.js';
import { holdProblem, holds, openQty, pfState } from './holds.js';
import { payVia } from './money.js';
import { dayPrice, rangeText } from './prices.js';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const byId = (list, id) => (list || []).find((x) => x.id === id);
const r2 = (n) => Math.round((+n || 0) * 100) / 100;

export const DEFAULT_DAYS = 7;
export const validDays = (settings) => Math.max(1, +settings?.proformaDays || DEFAULT_DAYS);
export const PF_STATES = { draft: ['Draft', 'accent'], sent: ['Sent', 'info'], part: ['Partly billed', 'info'], converted: ['Converted', 'ok'], cancelled: ['Cancelled', 'muted'], expired: ['Expired', 'warn'], released: ['Hold released', 'warn'] };

/** PF-26-0001: its own running number, never a number of the sale bills. */
function nextNo(e, date) {
  const series = `PF-${String(date).slice(2, 4)}`;
  let n = +e.n[series] || 0;
  do n++;
  while (byId(e.proformas, `${series}-${String(n).padStart(4, '0')}`));
  e.n[series] = n;
  return `${series}-${String(n).padStart(4, '0')}`;
}

/** Price of one piece with the discount taken off; with GST on top also the price before it. */
const priced = (tax, x) => {
  const net = r2((+x.price || 0) - (+x.disc || 0));
  return tax === 'full' ? { base: net, price: r2(net * 1.18) } : { price: net };
};
/** The price a line was offered at, as it is typed: before GST and before the discount. */
export const offered = (l) => r2((l.base ?? l.price) + (+l.disc || 0));
export const pfTotal = (p) => r2((p.lines || []).reduce((a, l) => a + l.price * ((l.unit ? 1 : +l.qty || 1) - (+l.off || 0)), 0));
export const pfOpen = (p) => r2((p.lines || []).reduce((a, l) => a + l.price * openQty(p, l), 0));
export const pieces = (p) => (p.lines || []).reduce((a, l) => a + (l.unit ? 1 : +l.qty || 1) - (+l.off || 0), 0);
/** The advance that is still kept for this proforma, and all that was received on it. */
export const pfAdvance = (e, p) => {
  const of = (e.pay || []).filter((x) => x.pf === p.id && x.kind === 'in' && !x.type && x.status !== 'cancelled');
  return { left: r2(of.filter((x) => !x.doc).reduce((a, x) => a + x.amount, 0)), all: r2(of.reduce((a, x) => a + x.amount, 0)) };
};

/**
 * New proforma, or a change of an open one.
 * t: { id?, date, buyer, tax, lines: [{ unit | item, qty, price, disc }], validUntil, delivery, note, byAdmin }
 */
export function saveProforma(e, t, by) {
  assert(t.date, 'Date is required');
  assert(['margin', 'full', 'bos'].includes(t.tax), 'Choose GST bill or Normal bill');
  const old = t.id ? byId(e.proformas, t.id) : null;
  assert(!t.id || old, 'Proforma not found');
  assert(!old || !['converted', 'cancelled'].includes(pfState(old)), 'This proforma is finished, it cannot be changed');
  const validUntil = t.validUntil || addDays(t.date, validDays(e.settings));
  assert(validUntil >= (old ? TODAY : t.date), '“Valid until” is in the past');
  assert(t.lines?.length, 'Choose at least one item');
  const seen = new Set();
  const lines = t.lines.map((x) => {
    const was = old?.lines.find((l) => (l.key || l.unit) === x.key);
    const billed = (was?.used || []).length;
    const unit = x.unit || '';
    const u = unit ? byId(e.units, unit) : null;
    const item = u ? u.item : x.item;
    const it = byId(e.items, item);
    const name = u ? `${u.brand} ${u.model}` : it ? `${it.brand} ${it.model}` : '';
    assert(u || it, 'Choose the SKU');
    assert(!unit || !seen.has(unit), `${name} ${u?.serial || ''} is on it twice`);
    seen.add(unit);
    assert(!u || was || ['in_stock', 'at_dealer'].includes(u.status), `${name} ${u?.serial || ''} is not in stock any more`);
    const qty = unit ? 1 : Math.round(+x.qty || 0);
    assert(qty > 0, `${name}: how many?`);
    assert(qty >= billed, `${name}: ${billed} are billed already`);
    const p = priced(t.tax, x);
    assert(p.price > 0, `${name}: enter the price`);
    return { key: was?.key || x.key || uid('L'), item, unit, qty, ...p, ...(+x.disc > 0 ? { disc: r2(x.disc) } : {}), used: was?.used || [], ...(was?.off ? { off: was.off } : {}) };
  });
  // a line that is billed already stays on the paper
  for (const l of old?.lines || []) assert(!(l.used || []).length || lines.some((x) => x.key === (l.key || l.unit)), 'A billed item cannot be taken off');
  if (!t.byAdmin) checkOwnPrice(e, t, lines, by);
  const contact = upsertContact(e, t.buyer, t.buyer?.type || 'dealer');
  const rec = { date: t.date, contact, tax: t.tax, lines, validUntil, delivery: t.delivery || '', note: String(t.note || '').trim() };
  let id = old?.id;
  if (old) {
    old.history = [...(old.history || []), { at: new Date().toISOString(), by, total: pfTotal(old), pieces: pieces(old), validUntil: old.validUntil || '', contact: old.contact }].slice(-30);
    Object.assign(old, rec);
  } else {
    id = nextNo(e, t.date);
    (e.proformas ||= []).push({ id, status: 'draft', invoices: [], by, ...rec });
  }
  const units = lines.filter((l) => l.unit && !l.used.length).map((l) => l.unit);
  const wrong = holdProblem(e, units, id);
  assert(!wrong, wrong);
  const missing = shortOf(e, id);
  assert(t.byAdmin || !missing, `Only ${missing?.have} in stock: ${missing?.name}. The owner or an admin can save it with the rest “To arrange”`);
  return id;
}
/** A login that is not an admin offers its own price of the list, like on a sale. */
function checkOwnPrice(e, t, lines, by) {
  const units = lines.filter((l) => l.unit).map((l) => ({ unit: l.unit, price: l.price, base: l.base }));
  if (units.length) checkListPrice(e, t, units, by);
  const wrong = skuPriceProblem(e, lines, byId(e.users, by));
  assert(!wrong, wrong);
}
/** A line with a SKU and no serial number, for another price than the list gives this login: '' or what is wrong. */
export function skuPriceProblem(e, lines, user) {
  for (const l of lines.filter((x) => !x.unit && x.item)) {
    const rec = dayPrice(e, l.item);
    const kind = priceShown(user) === 'wholesale' ? 'wholesale' : 'retail';
    const high = +rec?.[kind] || 0;
    const low = +rec?.[`${kind}Min`] || high;
    const at = l.price; // what the customer pays, GST included
    if (high > 0 && (at < low - 1.5 || at > high + 1.5)) return `${byId(e.items, l.item)?.sku || 'SKU'}: the price of the list is ${rangeText(low, high)}. Ask the owner for another price`;
  }
  return '';
}

/** The first line of a proforma for which not enough is in stock: { name, have, need }, or null. */
export function shortOf(e, id) {
  const p = byId(e.proformas, id);
  const h = holds(e);
  for (const l of p?.lines || []) {
    const miss = h.short.get(`${id}|${l.key || l.unit}`);
    if (miss) {
      const it = byId(e.items, l.item) || byId(e.units, l.unit);
      return { name: `${it?.brand || ''} ${it?.model || ''}`.trim(), need: openQty(p, l), have: openQty(p, l) - miss };
    }
  }
  return null;
}

const open = (e, id) => {
  const p = byId(e.proformas, id);
  assert(p, 'Proforma not found');
  assert(!['converted', 'cancelled'].includes(pfState(p)), 'This proforma is finished');
  return p;
};
/** WhatsApp, e-mail or print: from now on it counts as sent. */
export function markSent(e, { id, how }) {
  const p = open(e, id);
  if (p.status === 'draft') p.status = 'sent';
  p.sentAt = new Date().toISOString();
  p.sentBy = how || '';
  return id;
}
/** Longer valid, or the hold is given up. An expired one holds the items again when the date is moved. */
export function extendProforma(e, { id, validUntil }) {
  const p = open(e, id);
  assert(validUntil >= TODAY, 'Choose today or a later day');
  p.history = [...(p.history || []), { at: new Date().toISOString(), validUntil: p.validUntil || '' }].slice(-30);
  p.validUntil = validUntil;
  delete p.released;
  const wrong = holdProblem(e, p.lines.filter((l) => l.unit && openQty(p, l)).map((l) => l.unit), id);
  assert(!wrong, wrong);
  return id;
}
export function releaseHold(e, { id }) {
  open(e, id).released = true;
  return id;
}
export function cancelProforma(e, { id, reason }) {
  const p = open(e, id);
  assert(String(reason || '').trim().length >= 4, 'Write a reason (at least 4 letters)');
  // what is billed stays billed: only the rest is given up
  if (p.invoices?.length) {
    p.lines.forEach((l) => (l.off = (+l.off || 0) + openQty(p, l)));
    Object.assign(p, { status: 'converted', closedReason: String(reason).trim() });
  } else Object.assign(p, { status: 'cancelled', cancelReason: String(reason).trim(), cancelledAt: new Date().toISOString() });
  return id;
}

/** Real money: a receipt that waits for the bill of this proforma. */
export function receiveAdvance(e, { id, amount, date, acct, mode, utr }) {
  const p = open(e, id);
  const sum = r2(amount);
  assert(sum > 0, 'Enter the amount received');
  assert(sum <= pfOpen(p) - pfAdvance(e, p).left + 0.5, `More than the proforma: ${inr(pfOpen(p) - pfAdvance(e, p).left)} is open`);
  const day = date || TODAY;
  assert(day <= TODAY, 'The payment date is in the future');
  const via = payVia(e, { acct, mode });
  if (via.mode !== 'Cash' && utr) assertNewUtr(e, utr);
  const no = nextReceipt(e, day);
  const ref = String(utr || '').trim();
  e.pay.push({ id: `${no}-ADV`, rcpt: no, kind: 'in', doc: '', pf: id, contact: p.contact, date: day, amount: sum, ...via, payers: [], ref: ref ? `${ref} · advance for ${id}` : `Advance for ${id}`, ...(ref ? { utr: ref } : {}) });
  (e.receipts ||= []).push({ id: no, date: day, contact: p.contact, amount: sum, ...via, alloc: 'advance', pf: id, payers: [], utr: ref, note: `Advance for ${id}`, status: 'ok' });
  return no;
}
function nextReceipt(e, date) {
  const y = +date.slice(0, 4) - (date.slice(5, 7) < '04' ? 1 : 0);
  const series = `PR/${String(y).slice(2)}-${String(y + 1).slice(2)}`;
  e.n[series] = (+e.n[series] || 0) + 1;
  return `${series}/${String(e.n[series]).padStart(4, '0')}`;
}
/** The advance goes back to the customer. It was never a sale, so the profit stays the same. */
export const GIVEN_BACK = 'ADVBACK:';
export function refundAdvance(e, { id, amount, date, acct, mode, reason }) {
  const p = byId(e.proformas, id);
  assert(p, 'Proforma not found');
  const have = pfAdvance(e, p).left;
  let left = r2(amount || have);
  assert(left > 0 && left <= have + 0.5, `Only ${inr(have)} of the advance is left`);
  const no = uid('RFA');
  const total = left;
  for (const x of e.pay.filter((y) => y.pf === id && y.kind === 'in' && !y.type && !y.doc && y.status !== 'cancelled')) {
    if (left <= 0.005) break;
    const take = Math.min(left, x.amount);
    if (take >= x.amount - 0.005) x.doc = `${GIVEN_BACK}${no}`;
    else {
      x.amount = r2(x.amount - take);
      e.pay.push({ ...x, id: `${x.id}-B${e.pay.length}`, amount: r2(take), doc: `${GIVEN_BACK}${no}`, splitFrom: x.id });
    }
    left = r2(left - take);
  }
  e.pay.push({ id: no, kind: 'in', type: 'refund', doc: `${GIVEN_BACK}${no}`, pf: id, contact: p.contact, date: date || TODAY, amount: r2(total), ...payVia(e, { acct, mode }), ref: `Advance of ${id} given back${reason ? `: ${String(reason).trim()}` : ''}` });
  return no;
}

/**
 * Proforma → invoice, whole or in part. The sale bill gets its number here.
 * lines: [{ key, units: [unit ids], price?, off? }] — `off` pieces are taken off the proforma for good; what is not named stays on hold.
 */
export function convertProforma(e, { id, date = TODAY, tax, lines, floorReason, byAdmin, billOverride, exp, comm, recvNow, acct, mode, ref }, by) {
  const p = open(e, id);
  assert(byAdmin || !['expired', 'released'].includes(pfState(p)), 'The hold has ended. Extend the date first');
  const kind = tax || p.tax;
  const sale = [];
  for (const x of lines || []) {
    const l = p.lines.find((y) => (y.key || y.unit) === x.key);
    assert(l, 'This proforma was changed meanwhile. Open it again');
    const have = openQty(p, l);
    const off = Math.min(Math.max(0, Math.round(+x.off || 0)), have);
    if (off) l.off = (+l.off || 0) + off;
    const units = l.unit ? (x.units?.length ? [l.unit] : []) : [...new Set(x.units || [])];
    const it = byId(e.items, l.item) || byId(e.units, l.unit);
    assert(units.length <= have - off, `${it?.brand || ''} ${it?.model || ''}: only ${have - off} are open on ${id}`);
    for (const u of units) {
      const unit = byId(e.units, u);
      assert(unit && (l.unit || unit.item === l.item), `${unit?.serial || u} is another SKU than on the proforma`);
      const net = byAdmin && x.price != null && x.price !== '' ? r2(x.price) : r2(l.base ?? l.price);
      sale.push({ unit: u, price: net, line: l });
    }
  }
  assert(sale.length, 'Choose the items for the bill');
  const no = createSale(
    e,
    { date, buyer: { ...byId(e.contacts, p.contact), use: p.contact }, lines: sale.map(({ unit, price }) => ({ unit, price })), tax: kind, gstOnTop: kind === 'full', exp: exp || 0, comm: comm || 0, notes: `From ${id}`, remark: p.note || '', quote: id, pf: id, byAdmin, floorReason, billOverride, recvNow, acct, mode, ref },
    by
  );
  byId(e.sales, no).pf = id;
  for (const { unit, line } of sale) (line.used ||= []).push({ unit, sale: no });
  p.invoices = [...(p.invoices || []), no];
  p.invoice = no;
  if (!p.lines.some((l) => openQty(p, l) > 0)) p.status = 'converted';
  else if (p.status === 'draft') p.status = 'sent';
  return no;
}
