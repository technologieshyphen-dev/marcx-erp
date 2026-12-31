// Salary day in one step, and the one-time move of salary advances that were entered as expenses.
import { approveSalaries, paySalary } from './actions.js';
import { createEngine } from './engine.js';
import { TODAY, uid } from './format.js';
import { periodOfRecord } from './periods.js';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const near = (a, b) => String(a || '').toLowerCase().replace(/[^a-z]/g, '').includes(String(b || '').toLowerCase().replace(/[^a-z]/g, ''));

/** "Salary paid": the month of this person closes. The advances are taken off, only the rest is paid. The profit goes down on the day of the payment. */
export function salaryPaid(e, { staff, period, date, acct, mode }, user) {
  const st = (e.staff || []).find((s) => s.id === staff);
  assert(st, 'Staff not found');
  const line = createEngine(e).payrollLine(st, period);
  assert(!line.inactive, `${st.name} is not on payroll in this month`);
  assert(line.earned > 0, `Enter the salary of ${st.name} first (Payroll → Staff)`);
  assert(!(line.paid > 0.5 && line.balance < 0.5), `The salary of ${st.name} for this month is paid already`);
  if (line.state !== 'approved') approveSalaries(e, { period, staff: [staff] }, user);
  const now = createEngine(e).payrollLine(st, period);
  if (now.balance > 0.5) paySalary(e, { staff, period, date: date || TODAY, amount: now.balance, acct, mode });
  return { paid: now.balance, owes: now.carryOut };
}

const WORDS = /advance|salary|shambalam|wages/i;
/** Expenses that look like salary advances, with the staff member they probably belong to. */
export function advanceCandidates(e) {
  const staff = (e.staff || []).filter((s) => !s.office);
  return (e.expenses || [])
    .filter((x) => (!x.status || x.status === 'ok') && !x.exclude && (WORDS.test(`${x.desc} ${x.remarks || ''}`) || (x.cat === 'Other' && staff.some((s) => s.name.length > 2 && near(x.desc, s.name.split(' ')[0])))))
    .map((x) => ({ x, staff: (staff.find((s) => near(`${x.desc} ${x.remarks || ''}`, s.name)) || staff.find((s) => s.name.length > 2 && near(`${x.desc} ${x.remarks || ''}`, s.name.split(' ')[0])) || {}).id || '' }))
    .sort((a, b) => a.x.date.localeCompare(b.x.date));
}
/**
 * Moves them into Payroll as advances: same amount, date and account, so the cash stays as it is.
 * The profit stays the same too: an advance is a cost on its date, here or there.
 */
export function moveAdvances(e, { items, reason }, user) {
  assert(items?.length, 'Tick the entries that are salary advances');
  const rules = e.settings.periodRules;
  const periods = new Set();
  for (const { expense, staff } of items) {
    const x = (e.expenses || []).find((y) => y.id === expense);
    assert(x && (!x.status || x.status === 'ok'), 'An entry is not there any more');
    assert((e.staff || []).some((s) => s.id === staff), `${x.desc}: choose the staff member`);
    const id = `A${uid()}`;
    (e.advances ||= []).push({ id, staff, date: x.date, amount: x.amount, mode: x.mode, acct: x.acct || '', periodOverride: x.periodOverride || '', note: [x.desc, x.remarks].filter(Boolean).join(' · '), fromExpense: x.id, ...(x.sheet ? { sheet: x.sheet } : {}), ...(x.enteredBy ? { enteredBy: x.enteredBy, enteredAt: x.enteredAt } : {}) });
    Object.assign(x, { status: 'cancelled', movedTo: id, cancelReason: `Moved into Payroll as a salary advance${reason ? `: ${String(reason).trim()}` : ''}`, ...(x.sheet ? { sheetWas: x.sheet, sheet: '' } : {}) });
    periods.add(periodOfRecord(x, rules));
  }
  const first = [...periods].sort()[0];
  assert(!(e.closings || []).some((c) => c.status === 'closed' && c.id >= first), 'A month is closed already. Open it again first');
  // the payroll of these months must run, else the advances would not be taken off a salary
  if (!e.settings.payrollFrom || e.settings.payrollFrom > first) e.settings.payrollFrom = first;
  e.settings.advancesMoved = { at: new Date().toISOString(), by: user?.name || '', count: items.length };
  return items.length;
}
