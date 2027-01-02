// Change requests: staff / office edits and voids of money records wait for an admin's approval.
// The request stores the action and its arguments; on approval the admin's browser runs it,
// so the change is applied with admin rights and both steps are in the audit log.
import * as A from './actions.js';
import { TODAY, fmtDate, inr, nextDocNo } from './format.js';
import { attendanceId, correctAttendance } from './attendance.js';
import { MONEY_RECORDS, howLabel, moveToAccount } from './money.js';
import { removeMany } from './remove.js';
import { moveAdvances } from './salary.js';

export const APPROVER_ROLES = ['owner', 'admin'];
export const isApprover = (u) => !!u && u.active !== false && APPROVER_ROLES.includes(u.role);

/** Requests that take something out of the book: only the owner decides them, and a copy goes into the Google Sheet first. */
export const isDelete = (action) => !!REQUESTS[action]?.deletes;
/** The records such a request takes away: [{ collection, id }]. */
export function deletedBy(c) {
  if (!isDelete(c?.action)) return [];
  if (c.action === 'deleteMany') return c.args?.items || [];
  const [collection, id] = REQUESTS[c.action].target(c.args || {}) || [];
  return id ? [{ collection, id }] : [];
}
/** Only the owner says yes: deletes, and what touches the accounts of partners and investors. */
export const forOwner = (action) => isDelete(action) || !!REQUESTS[action]?.owner;
/** May this person say yes to it? */
export const mayDecide = (user, c) => isApprover(user) && (user.role === 'owner' || !forOwner(c?.action));

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const byId = (list, id) => (list || []).find((r) => r.id === id);

/** Every action that can be requested. target(args) names the record shown as before/after. */
export const REQUESTS = {
  editNote: { label: 'Edit credit / debit note', run: A.editNote, target: (a) => ['notes', a.id] },
  voidNote: { label: 'Void note / sales return', deletes: true, run: A.voidNote, target: (a) => ['notes', a.id] },
  voidPurchaseReturn: { label: 'Void purchase return', deletes: true, run: A.voidPurchaseReturn, target: (a) => ['purchaseReturns', a.id] },
  voidPayment: { label: 'Void payment / receipt', deletes: true, run: A.voidPayment, target: (a) => ['pay', a.id] },
  cancelSale: { label: 'Cancel invoice', deletes: true, run: (s, a) => A.cancelSale(s, a.id, a.reason), target: (a) => ['sales', a.id] },
  cancelPurchase: { label: 'Cancel purchase bill', deletes: true, run: (s, a) => A.cancelPurchase(s, a.id, a.reason), target: (a) => ['purchases', a.id] },
  reissueSale: { label: 'Change GST bill ⇄ Normal bill', run: (s, a) => A.reissueSale(s, a), target: (a) => ['sales', a.id] },
  editPurchase: { label: 'Edit purchase bill', run: (s, a) => A.editPurchase(s, a), target: (a) => ['purchases', a.id] },
  editExpense: { label: 'Edit expense', run: (s, a) => A.editExpense(s, a), target: (a) => ['expenses', a.id] },
  voidExpense: { label: 'Void expense', deletes: true, run: (s, a) => A.voidExpense(s, a), target: (a) => ['expenses', a.id] },
  approveExpense: { label: 'Expense above the limit', run: (s, a) => A.approveExpense(s, a), target: (a) => ['expenses', a.id] },
  priceOverRange: { label: 'Bought above the price range', run: (s, a) => A.acceptOverRange(s, a), target: (a) => ['purchases', a.id] },
  voidCapital: { label: 'Void partner / investor entry', deletes: true, run: (s, a) => A.voidCapital(s, a), target: (a) => ['capital', a.id] },
  editCapital: { label: 'Correct partner / investor entry', owner: true, run: (s, a) => A.editCapital(s, a), target: (a) => ['capital', a.id] },
  reopenMonth: { label: 'Re-open a closed month', owner: true, run: (s, a) => A.reopenMonth(s, a), target: (a) => ['closings', a.period] },
  removeDocument: { label: 'Remove a purchase document', deletes: true, run: (s, a) => A.removeDocument(s, a), target: (a) => ['docs', a.id] },
  addSerial: { label: 'Serial number of a sold unit', run: (s, a) => A.addSerial(s, a), target: (a) => ['units', a.unit] },
  moveEntry: { label: 'Correct how an entry was paid', run: (s, a) => moveToAccount(s, a), target: (a) => [MONEY_RECORDS[a.kind]?.[0], a.id] },
  voidTransfer: { label: 'Cancel a move between cash and bank', deletes: true, run: (s, a) => A.voidTransfer(s, a), target: (a) => ['transfers', a.id] },
  voidJob: { label: 'Void repair job card', deletes: true, run: (s, a) => A.voidJob(s, a), target: (a) => ['jobs', a.id] },
  editReceipt: { label: 'Correct a receipt', run: (s, a) => A.editReceipt(s, a), target: (a) => ['receipts', a.id] },
  giveDiscount: { label: 'Discount / short paid', run: (s, a) => A.giveDiscount(s, a), target: (a) => ['sales', a.invoice] },
  // from staff who may not write down money of a dealer themselves: the payment and the discount together
  paidLess: { label: 'Dealer paid less, close the bill', run: (s, a) => A.recordDealerReceipt(s, { ...a.receipt, close: { ...a.close, by: a.approvedBy || '' } }), target: (a) => ['sales', a.close?.invoice] },
  creditNote: { label: 'Credit note, price reduced', run: (s, a) => { const id = A.createNote(s, a); byId(s.notes, id).by = a.approvedBy || ''; return id; }, target: (a) => ['sales', a.invoice] },
  convertNote: { label: 'Credit note → sales return', run: (s, a) => A.convertNoteToReturn(s, a), target: (a) => ['notes', a.id] },
  expenseToDrawing: { label: 'Expense → partner drawing', owner: true, run: (s, a) => A.expenseToDrawing(s, a), target: (a) => ['expenses', a.id] },
  setFund: { label: 'Paid from investor money', owner: true, run: (s, a) => A.setFund(s, a), target: (a) => ['purchases', a.id] },
  reopenShare: { label: 'Open a closed investor period again', owner: true, run: (s, a) => A.reopenShare(s, a), target: (a) => ['shares', a.id] },
  editCredit: { label: 'Edit credit', run: (s, a) => A.editCredit(s, a), target: (a) => ['credits', a.id] },
  moveAdvances: { label: 'Move salary advances into Payroll', run: (s, a) => moveAdvances(s, a, { name: a.approvedBy || '' }), target: () => null },
  correctAttendance: { label: 'Correct attendance', run: (s, a) => correctAttendance(s, a, { name: a.askedBy || a.approvedBy || '' }), target: (a) => ['attendance', attendanceId(a.staff, a.date)] },
  saleBelowFloor: { label: 'Sale below the minimum price', run: (s, a) => A.createSale(s, { ...a.sale, floorReason: a.reason, priceAsk: a.reason, byAdmin: true, floorApprovedBy: a.approvedBy }, a.byId), target: () => null },
  saleBelowList: { label: 'Sale below the list price', run: (s, a) => A.createSale(s, { ...a.sale, floorReason: a.reason, priceAsk: a.reason, byAdmin: true, floorApprovedBy: a.approvedBy }, a.byId), target: () => null },
  deleteRecord: { label: 'Delete a record', deletes: true, run: (s, a) => A.deleteRecord(s, a, { role: 'owner', name: a.approvedBy || '' }), target: (a) => [a.collection, a.id] },
  // Runs on the server only (POST /changes/decide): the browser is never allowed to take records out of the book.
  deleteMany: { label: 'Delete / cancel records', deletes: true, run: (s, a) => removeMany(s, a, { name: a.approvedBy || '', id: a.approvedById || '' }), target: () => null, onServer: true },
  confirmDraft: { label: 'Confirm entry made by AI', run: (s, a) => A.runDraft(s, a), target: () => null },
};

/** Records the request after a dry run, so impossible requests are refused at once. */
export function requestChange(state, { action, args, ref, summary }, user) {
  const spec = REQUESTS[action];
  assert(spec, `Unknown request ${action}`);
  assert(String(args?.reason || '').trim().length >= 4, 'Write a reason (at least 4 letters)');
  const [collection, id] = spec.target(args) || [];
  const before = collection ? structuredClone(byId(state[collection], id) || null) : null;
  const trial = structuredClone(state);
  spec.run(trial, args); // throws if the change is not possible
  const after = collection ? structuredClone(byId(trial[collection], id) || null) : null;
  const rid = nextDocNo(state, 'CR', TODAY);
  (state.changes ||= []).unshift({
    id: rid,
    at: new Date().toISOString(),
    by: user?.id || '',
    byName: user?.name || 'System',
    via: args.via || '',
    action,
    label: spec.label,
    ref: ref || id || '',
    summary: summary || '',
    reason: String(args.reason).trim(),
    args,
    before,
    after,
    status: 'pending',
  });
  return rid;
}

/** Approve (runs the action now) or reject a pending request. Only admins. */
export function decideChange(state, { id, approve, comment }, user) {
  const r = byId(state.changes, id);
  assert(r && r.status === 'pending', 'This request is not pending any more');
  // A draft made through Claude is confirmed (or discarded) by the person who made it, or an admin.
  const ownDraft = r.action === 'confirmDraft' && r.by === user?.id;
  assert(isApprover(user) || ownDraft, 'Only the owner or an admin can approve');
  assert(!approve || ownDraft || mayDecide(user, r), isDelete(r.action) ? 'Only the owner can approve a delete' : 'Only the owner can approve this');
  if (!approve && ownDraft && !comment) comment = 'Discarded';
  if (approve) REQUESTS[r.action].run(state, { ...r.args, approvedBy: user.name, approvedById: user.id, askedBy: r.byName });
  else assert(String(comment || '').trim().length >= 2, 'Write why it is rejected');
  // the change may have put new copies of the records in place (deleting many does), so look the request up again
  Object.assign(byId(state.changes, id) || r, {
    status: approve ? 'approved' : 'rejected',
    decidedBy: user.name,
    decidedById: user.id,
    decidedAt: new Date().toISOString(),
    comment: String(comment || '').trim(),
  });
  return r.ref || r.id;
}

/** The requester can withdraw their own pending request. */
export function withdrawChange(state, { id }, user) {
  const r = byId(state.changes, id);
  assert(r && r.status === 'pending', 'This request is not pending any more');
  assert(r.by === user?.id || isApprover(user), 'Only the person who asked can withdraw it');
  Object.assign(r, { status: 'withdrawn', decidedBy: user?.name || '', decidedAt: new Date().toISOString() });
  return r.id;
}

export const pendingChanges = (state, user) =>
  (state.changes || []).filter((r) => r.status === 'pending' && (isApprover(user) || r.by === user?.id));

// ---- what a request changes, in words (e-mail and Approvals page) ---------------------------------------------------
const FIELD = {
  amount: 'Amount', date: 'Date', cat: 'Category', desc: 'Description', mode: 'Paid by', acct: 'Cash, bank or UPI', remarks: 'Remarks', remark: 'Remark', note: 'Note', notes: 'Notes', total: 'Total', staff: 'Bought by', contact: 'Name', status: 'Status', reason: 'Reason text',
  utr: 'Bank / UPI number', payer: 'Paid by', app: 'App', who: 'Person', kind: 'Type', tax: 'Bill type', price: 'Price', serial: 'Serial number', cond: 'Condition', in: 'Check in', out: 'Check out', mark: 'Marked as', to: 'Given to', fund: 'Investor money', opening: 'Opening balance', openingDate: 'Counted on', name: 'Name', refundMode: 'Refund', from: 'From', invoice: 'Bill',
};
const SKIP = new Set(['id', 'history', 'by', 'enteredBy', 'enteredAt', 'cancelReason', 'movedTo', 'alloc', 'lines', 'conds', 'range', 'team', 'read', 'checkedBy', 'gstPart', 'units', 'remarkPrint', 'updatedAt', 'replacedBy', 'share', 'entry', 'items']);
/** [{ field, was, now }] — what the record says now and what it would say after the approval. */
export function changeLines(r, state) {
  const { before, after, args = {} } = r;
  const name = (list, id) => (state?.[list] || []).find((x) => x.id === id)?.name || id;
  const show = (k, v) => {
    if (v === '' || v == null) return 'nothing';
    if (k === 'acct') return howLabel((state?.accounts || []).find((x) => x.id === v)?.kind, '');
    if (k === 'staff') return name('staff', v);
    if (k === 'contact') return name('contacts', v);
    if (k === 'who') return name('investors', v);
    if (k === 'fund') return (v || []).map((x) => `${name('investors', x.who)} ${inr(x.amount)}`).join(', ') || 'nothing';
    if (['amount', 'total', 'price', 'opening'].includes(k)) return inr(+v);
    if (['date', 'openingDate'].includes(k)) return fmtDate(v);
    return typeof v === 'object' ? 'changed' : String(v).slice(0, 120);
  };
  const out = [];
  if (before && after)
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (SKIP.has(k) || JSON.stringify(before[k] ?? '') === JSON.stringify(after[k] ?? '')) continue;
      out.push({ field: FIELD[k] || k, was: show(k, before[k]), now: k === 'status' && after[k] === 'cancelled' ? 'Cancelled' : show(k, after[k]) });
    }
  // prices and serial numbers of a purchase bill are on its units
  for (const l of args.lines || []) {
    const u = (state?.units || []).find((x) => x.id === l.unit);
    if (!u) continue;
    if (l.price != null && +l.price !== +u.price) out.push({ field: `Price of ${u.brand} ${u.model}`, was: inr(u.price), now: inr(+l.price) });
    if (l.serial && l.serial !== u.serial) out.push({ field: `Serial of ${u.brand} ${u.model}`, was: u.serial, now: l.serial });
  }
  if (r.action === 'expenseToDrawing') out.push({ field: 'Becomes', was: 'Expense', now: `Partner drawing of ${name('investors', args.who)}` });
  return out;
}
