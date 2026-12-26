// Change requests: staff / office edits and voids of money records wait for an admin's approval.
// The request stores the action and its arguments; on approval the admin's browser runs it,
// so the change is applied with admin rights and both steps are in the audit log.
import * as A from './actions.js';
import { TODAY, nextDocNo } from './format.js';
import { MONEY_RECORDS, moveToAccount } from './money.js';
import { removeMany } from './remove.js';

export const APPROVER_ROLES = ['owner', 'admin'];
export const isApprover = (u) => !!u && u.active !== false && APPROVER_ROLES.includes(u.role);

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const byId = (list, id) => (list || []).find((r) => r.id === id);

/** Every action that can be requested. target(args) names the record shown as before/after. */
export const REQUESTS = {
  editNote: { label: 'Edit credit / debit note', run: A.editNote, target: (a) => ['notes', a.id] },
  voidNote: { label: 'Void note / sales return', run: A.voidNote, target: (a) => ['notes', a.id] },
  voidPurchaseReturn: { label: 'Void purchase return', run: A.voidPurchaseReturn, target: (a) => ['purchaseReturns', a.id] },
  voidPayment: { label: 'Void payment / receipt', run: A.voidPayment, target: (a) => ['pay', a.id] },
  cancelSale: { label: 'Cancel invoice', run: (s, a) => A.cancelSale(s, a.id, a.reason), target: (a) => ['sales', a.id] },
  cancelPurchase: { label: 'Cancel purchase bill', run: (s, a) => A.cancelPurchase(s, a.id, a.reason), target: (a) => ['purchases', a.id] },
  reissueSale: { label: 'Change GST bill ⇄ Normal bill', run: (s, a) => A.reissueSale(s, a), target: (a) => ['sales', a.id] },
  editPurchase: { label: 'Edit purchase bill', run: (s, a) => A.editPurchase(s, a), target: (a) => ['purchases', a.id] },
  editExpense: { label: 'Edit expense', run: (s, a) => A.editExpense(s, a), target: (a) => ['expenses', a.id] },
  voidExpense: { label: 'Void expense', run: (s, a) => A.voidExpense(s, a), target: (a) => ['expenses', a.id] },
  approveExpense: { label: 'Expense above the limit', run: (s, a) => A.approveExpense(s, a), target: (a) => ['expenses', a.id] },
  priceOverRange: { label: 'Bought above the price range', run: (s, a) => A.acceptOverRange(s, a), target: (a) => ['purchases', a.id] },
  voidCapital: { label: 'Void partner / investor entry', run: (s, a) => A.voidCapital(s, a), target: (a) => ['capital', a.id] },
  reopenMonth: { label: 'Re-open a closed month', run: (s, a) => A.reopenMonth(s, a), target: (a) => ['closings', a.period] },
  removeDocument: { label: 'Remove a purchase document', run: (s, a) => A.removeDocument(s, a), target: (a) => ['docs', a.id] },
  addSerial: { label: 'Serial number of a sold unit', run: (s, a) => A.addSerial(s, a), target: (a) => ['units', a.unit] },
  moveEntry: { label: 'Move an entry to the right account', run: (s, a) => moveToAccount(s, a), target: (a) => [MONEY_RECORDS[a.kind]?.[0], a.id] },
  voidTransfer: { label: 'Cancel a move between accounts', run: (s, a) => A.voidTransfer(s, a), target: (a) => ['transfers', a.id] },
  voidJob: { label: 'Void repair job card', run: (s, a) => A.voidJob(s, a), target: (a) => ['jobs', a.id] },
  editReceipt: { label: 'Correct a receipt', run: (s, a) => A.editReceipt(s, a), target: (a) => ['receipts', a.id] },
  convertNote: { label: 'Credit note → sales return', run: (s, a) => A.convertNoteToReturn(s, a), target: (a) => ['notes', a.id] },
  saleBelowFloor: { label: 'Sale below the minimum price', run: (s, a) => A.createSale(s, { ...a.sale, floorReason: a.reason, byAdmin: true, floorApprovedBy: a.approvedBy }, a.byId), target: () => null },
  deleteRecord: { label: 'Delete a record', run: (s, a) => A.deleteRecord(s, a, { role: 'owner', name: a.approvedBy || '' }), target: (a) => [a.collection, a.id] },
  // Runs on the server only (POST /changes/decide): the browser is never allowed to take records out of the book.
  deleteMany: { label: 'Delete / cancel records', run: (s, a) => removeMany(s, a, { name: a.approvedBy || '', id: a.approvedById || '' }), target: () => null, onServer: true },
  confirmDraft: { label: 'Confirm entry made via Claude', run: (s, a) => A.runDraft(s, a), target: () => null },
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
  assert(isApprover(user) || ownDraft, 'Only Hawas (super admin) or an admin can approve');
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
