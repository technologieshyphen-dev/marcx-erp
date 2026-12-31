// Two corrections of saved expenses: "it was a partner drawing" and "these are salary advances".
import { useMemo, useState } from 'react';
import { createEngine } from '../lib/engine.js';
import { fmtDate, inr } from '../lib/format.js';
import { periodName } from '../lib/periods.js';
import { advanceCandidates, moveAdvances } from '../lib/salary.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';
import { Button, Callout, Field, Hint, Input, Modal, Segmented, Select, Sheet } from './ui.jsx';

/** A saved expense was for a partner: the type changes; the money, date and account stay. */
export function ToDrawing({ x, onClose }) {
  const { c } = useStore();
  const change = useChange();
  const [who, setWho] = useState('');
  const [reason, setReason] = useState('');
  return (
    <Sheet
      open
      onClose={onClose}
      title="Change to partner drawing"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!who || reason.trim().length < 4} onClick={async () => await change('expenseToDrawing', { id: x.id, who, reason }, { ref: x.desc, summary: `${inr(x.amount)}: expense → drawing of ${c.person(who).name}`, okMessage: 'Changed to a partner drawing' }) && onClose()}>
            Change
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[14px]">
          <b>{x.desc}</b>, {inr(x.amount)}, {fmtDate(x.date)}
        </p>
        <Field label="Whose drawing is it?" required>
          <Segmented value={who} onChange={setWho} options={c.partners().map((p) => [p.id, p.name])} />
        </Field>
        <Field label="Reason" required hint="Kept in the log">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="It was personal, not for the office" />
        </Field>
        <Hint>The profit of that month goes up by {inr(x.amount)}, and the partner’s money goes down by the same amount. Money now stays the same.</Hint>
      </div>
    </Sheet>
  );
}

/** One time: salary advances that were entered as expenses go into Payroll. Shows what changes before anything is saved. */
export function MoveAdvances({ onClose }) {
  const { S, c, user } = useStore();
  const change = useChange();
  const all = useMemo(() => advanceCandidates(S), [S]);
  const staff = S.staff.filter((s) => !s.office);
  const [pick, setPick] = useState(() => Object.fromEntries(all.map(({ x, staff }) => [x.id, { on: !!staff, staff }])));
  const [reason, setReason] = useState('Salary advances belong in Payroll');
  const items = all.filter(({ x }) => pick[x.id]?.on && pick[x.id].staff).map(({ x }) => ({ expense: x.id, staff: pick[x.id].staff }));
  const key = JSON.stringify(items);
  // the same change on a copy: what it does to the profit and the cash
  const after = useMemo(() => {
    if (!items.length) return null;
    try {
      const copy = structuredClone(S);
      moveAdvances(copy, { items, reason: 'try' }, user);
      const n = createEngine(copy);
      const months = [...new Set(items.map((i) => c.pOf(S.expenses.find((x) => x.id === i.expense))))].sort();
      return {
        months: months.map((m) => ({ m, was: c.monthPL(m).final, now: n.monthPL(m).final, sal: n.monthPL(m).sal })),
        cash: [c.closing(), n.closing()],
        rows: [...new Set(items.map((i) => i.staff))].map((id) => ({ l: n.payrollLine(copy.staff.find((s) => s.id === id), months.at(-1)), name: c.staffName(id) })),
      };
    } catch (e) {
      return { error: e.message };
    }
  }, [key, S]); // eslint-disable-line react-hooks/exhaustive-deps
  const noPay = after?.rows?.filter((r) => !(r.l.earned > 0)) || [];
  const total = items.reduce((a, i) => a + S.expenses.find((x) => x.id === i.expense).amount, 0);
  const set = (id, patch) => setPick({ ...pick, [id]: { ...pick[id], ...patch } });
  return (
    <Modal
      open
      onClose={onClose}
      title="Move salary advances into Payroll"
      sub="One time. Same amount and date, so Money now does not change."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!items.length || !!after?.error || reason.trim().length < 4} onClick={async () => await change('moveAdvances', { items, reason }, { ref: `${items.length} advances`, summary: `${inr(total)} from Expenses to Payroll`, okMessage: `${items.length} advances moved into Payroll` }) && onClose()}>
            Move {items.length || ''}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {all.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {all.map(({ x }) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input type="checkbox" className="h-5 w-5 shrink-0" checked={!!pick[x.id]?.on} onChange={(e) => set(x.id, { on: e.target.checked })} />
                  <span className="min-w-0">
                    <b className="block truncate text-[13.5px]">{x.desc}</b>
                    <span className="block text-[12px] text-muted">{[fmtDate(x.date), x.cat, x.remarks].filter(Boolean).join(' · ')}</span>
                  </span>
                </label>
                <Select className="!w-40" aria-label={`Staff of ${x.desc}`} value={pick[x.id]?.staff || ''} onChange={(e) => set(x.id, { on: !!e.target.value, staff: e.target.value })} options={[['', 'Choose staff'], ...staff.map((s) => [s.id, s.name])]} />
                <b className="num text-[14px]">{inr(x.amount)}</b>
              </li>
            ))}
          </ul>
        ) : (
          <Hint>No expense looks like a salary advance.</Hint>
        )}
        {after?.error && <Callout tone="neg">{after.error}</Callout>}
        {noPay.length > 0 && (
          <Callout tone="warn" title="Enter the monthly salary first">
            {noPay.map((r) => r.name).join(', ')} {noPay.length === 1 ? 'has' : 'have'} no salary in Payroll yet. Without it, the advances stay open as money they owe back.
          </Callout>
        )}
        {after?.months && (
          <div className="rounded-xl bg-surface2 px-3.5 py-3 text-[13.5px]">
            <b>What changes</b>
            {after.months.map((m) => (
              <p key={m.m}>
                Profit of {periodName(m.m)}: {inr(m.was)} → <b>{inr(m.now)}</b>. The advances count as salary paid ({inr(m.sal)}), on the same dates.
              </p>
            ))}
            <p>
              Money now: {inr(after.cash[1])}, {Math.abs(after.cash[0] - after.cash[1]) < 1 ? 'no change' : <b className="text-neg">was {inr(after.cash[0])}</b>}
            </p>
          </div>
        )}
        <Field label="Reason" required>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
