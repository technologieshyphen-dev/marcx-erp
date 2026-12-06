import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Hint,
  Input,
  Modal,
  PageHeader,
  PeriodChip,
  PeriodTag,
  SearchInput,
  Select,
  Toggle,
  cx,
} from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { addExpense } from '../lib/actions.js';
import { EXPENSE_CATS, PAY_MODES } from '../lib/constants.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useOpenParams } from '../lib/hooks.js';
import { periodName, periodShort } from '../lib/periods.js';
import { useStore } from '../store.jsx';
function ExpenseForm({ onClose }) {
  let { act, c } = useStore();
  let [r, i] = useState({
    date: TODAY,
    cat: 'Rent',
    desc: '',
    mode: 'Cash',
    amount: '',
    exclude: false,
    remarks: '',
    periodOverride: '',
  });
  let a = c.pDate(r.date);
  let o = [-1, 0, 1].map((e) => {
    let t = c.pDate(r.date);
    let i = +t.slice(0, 4);
    let a = t.slice(5, 7) - 1 + e;
    let o = new Date(i, a, 1);
    return `${o.getFullYear()}-${String(o.getMonth() + 1).padStart(2, '0')}`;
  });
  let s = (e) =>
    i((t) => ({
      ...t,
      ...e,
    }));
  return (
    <Modal
      open
      onClose={onClose}
      title="New expense"
      sub="Posts to Cash & Bank and the accounting-period P&L"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act(
                (e) => addExpense(e, r),
                {
                  action: 'Added expense',
                  detail: `${r.cat} ${inr(r.amount)}`,
                },
                'Expense saved'
              ) && onClose()
            }
          >
            Save expense
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Category">
          <div className="flex flex-wrap gap-1.5">
            {EXPENSE_CATS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() =>
                  s({
                    cat: e,
                    exclude: e === 'Kuri',
                  })
                }
                className={cx(
                  'h-9 rounded-xl border px-3 text-[12.5px] font-semibold',
                  r.cat === e ? 'border-brand bg-brand-soft text-brand' : 'border-line text-muted'
                )}
              >
                {e}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount" required>
            <Input
              type="number"
              inputMode="decimal"
              value={r.amount}
              onChange={(e) =>
                s({
                  amount: e.target.value,
                })
              }
              autoFocus
            />
          </Field>
          <Field label="Date">
            <Input
              type="date"
              value={r.date}
              max={TODAY}
              onChange={(e) =>
                s({
                  date: e.target.value,
                })
              }
            />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Input
              value={r.desc}
              onChange={(e) =>
                s({
                  desc: e.target.value,
                })
              }
              placeholder="e.g. Office rent November"
            />
          </Field>
          <Field label="Paid by">
            <Select
              value={r.mode}
              onChange={(e) =>
                s({
                  mode: e.target.value,
                })
              }
              options={PAY_MODES}
            />
          </Field>
          <Field
            label="Accounting period"
            hint={`From the date: ${periodName(a)}. Change only if this cost belongs to another month.`}
          >
            <Select
              value={r.periodOverride}
              onChange={(e) =>
                s({
                  periodOverride: e.target.value,
                })
              }
              options={[
                ['', `Auto · ${periodShort(a)}`],
                ...o.filter((e) => e !== a).map((e) => [e, `Move to ${periodShort(e)}`]),
              ]}
            />
          </Field>
          <Field label="Remarks" className="sm:col-span-2">
            <Input
              value={r.remarks}
              onChange={(e) =>
                s({
                  remarks: e.target.value,
                })
              }
              placeholder="Optional note"
            />
          </Field>
          <Field label="Bill / photo" hint="Attach on the live system (stored with the entry)">
            <Input type="file" accept="image/*,application/pdf" className="!py-2 text-[12px]" />
          </Field>
        </div>
        <Toggle
          checked={r.exclude}
          onChange={(e) =>
            s({
              exclude: e,
            })
          }
          label="Exclude from dashboard profit"
          hint="For non-business items like Kuri. Still in the Cash & Bank book."
        />
      </div>
    </Modal>
  );
}
export function ExpensesPage() {
  let { S, c: t, month, user } = useStore();
  let { isNew, setNew } = useOpenParams();
  let [o, s] = useState('');
  let [c, l] = useState('');
  let u = S.expenses.filter((e) => t.pOf(e) === month);
  let d = u
    .filter((e) => (!c || e.cat === c) && textMatch(o, [e.cat, e.desc, e.mode]))
    .sort((e, t) => t.date.localeCompare(e.date));
  let f = EXPENSE_CATS.map((e) => [e, u.filter((t) => t.cat === e).reduce((e, t) => e + t.amount, 0)])
    .filter((e) => e[1] > 0)
    .sort((e, t) => t[1] - e[1]);
  let p = u.filter((e) => !e.exclude).reduce((e, t) => e + t.amount, 0);
  let m = Math.max(1, ...f.map((e) => e[1]));
  return (
    <>
      <PageHeader
        title="Expenses"
        sub={`Office and running costs · ${periodName(month)} accounting period (change it at the top)`}
        actions={
          can(user, 'expenses', 'full') && (
            <Button icon={PlusIcon} onClick={() => setNew(true)}>
              New expense
            </Button>
          )
        }
      />
      <PeriodChip />
      <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
        <Card title="By category" sub={`Total ${inr(p)} (business)`}>
          <ul className="flex flex-col gap-3">
            {f.map(([e, t]) => (
              <li key={e}>
                <button
                  onClick={() => l(c === e ? '' : e)}
                  className={cx(
                    'w-full rounded-xl p-2 text-left transition',
                    c === e ? 'bg-brand-soft' : 'hover:bg-surface2'
                  )}
                >
                  <div className="flex justify-between text-[13px]">
                    <b>{e}</b>
                    <span className="num font-semibold">{inr(t)}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-accent to-neg/80"
                      style={{
                        width: `${(t / m) * 100}%`,
                      }}
                    />
                  </div>
                </button>
              </li>
            ))}
            {!f.length && <li className="text-[13px] text-muted">No expenses in this period.</li>}
          </ul>
        </Card>
        <Card>
          <div className="flex flex-col gap-3">
            <SearchInput value={o} onChange={s} placeholder="Search category, description…" />
            <DataTable
              rows={d}
              columns={[
                {
                  key: 'date',
                  label: 'Date',
                  mobile: 'sub',
                  render: (e) => (
                    <span className="inline-flex items-center gap-1.5">
                      {fmtDate(e.date)} <PeriodTag rec={e} />
                    </span>
                  ),
                },
                {
                  key: 'cat',
                  label: 'Category',
                  mobile: 'badge',
                  render: (e) => (
                    <Badge tone={e.exclude ? 'muted' : 'warn'}>
                      {e.cat}
                      {e.exclude ? ' · excluded' : ''}
                    </Badge>
                  ),
                },
                {
                  key: 'desc',
                  label: 'Description',
                  mobile: 'title',
                  render: (e) => (
                    <div>
                      <b className="font-semibold">{e.desc}</b>
                      {e.remarks && <div className="text-[11.5px] text-muted">{e.remarks}</div>}
                    </div>
                  ),
                },
                {
                  key: 'mode',
                  label: 'Mode',
                  render: (e) => e.mode,
                },
                {
                  key: 'amt',
                  label: 'Amount',
                  num: true,
                  mobile: 'amount',
                  render: (e) => <span className="text-neg">{inr(e.amount)}</span>,
                },
              ]}
              foot={[`${d.length} entries`, '', '', '', inr(d.reduce((e, t) => e + t.amount, 0))]}
              footMobile={`${d.length} entries · ${inr(d.reduce((e, t) => e + t.amount, 0))}`}
            />
            <Hint>
              Credit given (loans to partners, room advance) is not an expense — record it under Credit.
            </Hint>
          </div>
        </Card>
      </div>
      {isNew && <ExpenseForm onClose={() => setNew(false)} />}
    </>
  );
}
