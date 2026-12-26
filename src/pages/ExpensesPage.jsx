import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DefList,
  Field,
  Hint,
  Input,
  Modal,
  PageHeader,
  PeriodChip,
  PeriodTag,
  SearchInput,
  Segmented,
  Select,
  Sheet,
  Toggle,
  cx,
} from '../components/ui.jsx';
import { can, canAsk } from '../lib/access.js';
import { addExpense } from '../lib/actions.js';
import { isApprover, requestChange } from '../lib/approvals.js';
import { useChange } from '../lib/useChange.js';
import { fileUrl, prepareFile, uploadFile } from '../sync/client.js';
import { FileButtons } from '../components/capture.jsx';
import { EXPENSE_CATS } from '../lib/constants.js';
import { AccountField, startVia } from '../components/money.jsx';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { IncomeButton, IncomeCard, IncomeForm } from '../components/income.jsx';
import { periodName, periodShort } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
function ExpenseForm({ onClose, edit }) {
  let change = useChange();
  let [reason, setReason] = useState('');
  let { act, c, S, user, toast } = useStore();
  let [uploading, setUploading] = useState(false);
  let limit = +S.settings.expenseLimit || 0;
  let [r, i] = useState({
    spentBy: user.staffId || '',
    bill: null,
    date: TODAY,
    cat: 'Rent',
    desc: '',
    ...startVia(S, user, 'expense'),
    amount: '',
    exclude: false,
    remarks: '',
    periodOverride: '',
    ...(edit || {}),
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
      title={edit ? 'Edit expense' : 'New expense'}
      sub="Posts to Cash & Bank and the accounting-period P&L"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={uploading}
            onClick={() => {
              if (edit) {
                if (change('editExpense', { id: edit.id, date: r.date, cat: r.cat, desc: r.desc, amount: r.amount, mode: r.mode, acct: r.acct, remarks: r.remarks, reason }, { ref: edit.desc, summary: `${inr(edit.amount)} → ${inr(+r.amount)}`, okMessage: 'Expense updated' })) onClose();
                return;
              }
              let pending = false;
              act(
                (e) => {
                  let id = addExpense(e, { ...r, byAdmin: isApprover(user) });
                  if (e.expenses.find((x) => x.id === id).status === 'pending') {
                    pending = true;
                    requestChange(e, { action: 'approveExpense', args: { id, reason: `${r.cat} ${inr(+r.amount)} is above the ${inr(limit)} limit` }, ref: id, summary: r.desc || r.cat }, user);
                  }
                  return id;
                },
                {
                  action: 'Added expense',
                  detail: `${r.cat} ${inr(r.amount)}`,
                },
                () => (pending ? 'Saved · waits for approval (above the limit)' : 'Expense saved')
              ) && onClose();
            }}
          >
            {uploading ? 'Uploading bill…' : edit ? 'Save change' : 'Save expense'}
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
          <AccountField label="Paid from" use="expense" acct={r.acct} mode={r.mode} onChange={s} />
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
          <Field label="Spent by (staff)">
            <Select value={r.spentBy} onChange={(e) => s({ spentBy: e.target.value })} options={[['', '—'], ...S.staff.map((x) => [x.id, x.name])]} />
          </Field>
          {!edit && (
            <Field label="Bill / photo" hint={r.bill ? `Attached · ${r.bill.name}` : 'Photo or PDF — saved in this month’s Expenses folder in Google Drive'}>
              <div>
                <FileButtons
                  compact
                  multiple={false}
                  busy={uploading}
                  onFiles={async ([f]) => {
                    setUploading(true);
                    try {
                      let up = await uploadFile({ target: { kind: 'expense', date: r.date }, file: await prepareFile(f) });
                      s({ bill: { id: up.id, name: up.name, mime: up.mime, link: up.link } });
                    } catch (err) {
                      toast(err.message, 'neg');
                    } finally {
                      setUploading(false);
                    }
                  }}
                />
              </div>
            </Field>
          )}
          {r.cat === 'GST payment' && (
            <div className="rounded-xl bg-brand-soft px-3 py-2 text-[12.5px] sm:col-span-2">
              GST paid to the government. It first settles the tax collected on full-price GST bills (now {inr(c.gstCollectedDue())}); only the rest, GST on the margin, counts as a cost.
            </div>
          )}
          {edit && (
            <Field label="Reason for the change" required className="sm:col-span-2" hint="Kept in the audit log">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
          {limit > 0 && +r.amount > limit && !isApprover(user) && (
            <div className="sm:col-span-2 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] font-semibold text-warn">
              Above the {inr(limit)} limit — it counts in the books after Hawas or Rifan approves it.
            </div>
          )}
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
  let { S, c: t, month, user, toast } = useStore();
  let acctName = (x) => t.acctOf(x);
  let { isNew, setNew, openId, setOpenId } = useOpenParams();
  let shown = S.expenses.find((e) => e.id === openId);
  let [view, setView] = useFilterParam('expenses');
  let income = view === 'income';
  let [o, s] = useState('');
  let [c, l] = useState('');
  let del = useRemove('expenses');
  let nav = useNavigate();
  let wages = can(user, 'payroll') ? (S.advances || []).filter((e) => t.pOf(e) === month).reduce((e, t) => e + t.amount, 0) : 0;
  let [editing, setEditing] = useState(null);
  let all = S.expenses.filter((e) => t.pOf(e) === month);
  let u = all.filter((e) => !e.status || e.status === 'ok');
  let openBill = async (b) => {
    try {
      window.open(await fileUrl(b.id), '_blank');
    } catch (err) {
      toast(err.message, 'neg');
    }
  };
  let d = all
    .filter((e) => (!c || e.cat === c) && textMatch(o, [e.cat, e.desc, e.mode, acctName(e)]))
    .sort((e, t) => t.date.localeCompare(e.date));
  let f = EXPENSE_CATS.map((e) => [e, u.filter((t) => t.cat === e).reduce((e, t) => e + t.amount, 0)])
    .filter((e) => e[1] > 0)
    .sort((e, t) => t[1] - e[1]);
  let p = u.filter((e) => !e.exclude).reduce((e, t) => e + t.amount, 0);
  let m = Math.max(1, ...f.map((e) => e[1]));
  return (
    <>
      <PageHeader
        title={income ? 'Other income' : 'Expenses'}
        ml={income ? 'Mattu varavu' : 'Chilavu'}
        sub={`${income ? 'Bank interest, cashback and other money that is not a sale' : 'Office and running costs'} · ${periodName(month)} accounting period (change it at the top)`}
        actions={
          can(user, 'expenses', 'full') &&
          (income ? (
            <IncomeButton onClick={() => setNew(true)} />
          ) : (
            <Button icon={PlusIcon} onClick={() => setNew(true)}>
              New expense
            </Button>
          ))
        }
      />
      <PeriodChip />
      <Segmented value={income ? 'income' : 'expenses'} onChange={setView} options={[['expenses', 'Expenses'], ['income', 'Other income']]} className="w-full sm:w-80" />
      {income && <IncomeCard openId={openId} onOpen={setOpenId} />}
      <div className={cx('gap-5 lg:grid-cols-[340px_1fr]', income ? 'hidden' : 'grid')}>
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
            {wages > 0 && (
              <Hint>
                Salary advances of this period ({inr(wages)}) are under <button type="button" className="font-semibold text-brand underline" onClick={() => nav('/payroll')}>Payroll</button>, because they are taken off the salary.
              </Hint>
            )}
            <SearchInput value={o} onChange={s} placeholder="Search category, description…" />
            <DataTable
              rows={d}
              onRow={(e) => setOpenId(e.id)}
              pick={del.pick}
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
                  render: (e) => <span className="text-[12.5px]">{acctName(e)}</span>,
                },
                {
                  key: 'by',
                  label: 'Spent by',
                  render: (e) => (e.spentBy ? t.staffName(e.spentBy) : ''),
                },
                {
                  key: 'st',
                  label: 'Status',
                  render: (e) =>
                    e.status === 'pending' ? <Badge tone="warn">Waiting approval</Badge> : e.status === 'cancelled' ? <Badge tone="muted">Void</Badge> : e.bill ? <Badge tone="ok">Bill</Badge> : '',
                },
                {
                  key: 'amt',
                  label: 'Amount',
                  num: true,
                  mobile: 'amount',
                  render: (e) => <span className={e.status === 'cancelled' ? 'text-muted line-through' : 'text-neg'}>{inr(e.amount)}</span>,
                },
                {
                  key: 'x',
                  label: '',
                  render: (e) => (
                    <span className="flex justify-end gap-1" onClick={(ev) => ev.stopPropagation()}>
                      {e.bill && (
                        <Button size="sm" variant="ghost" onClick={() => openBill(e.bill)}>
                          View bill
                        </Button>
                      )}
                      {canAsk(user, 'expenses') && e.status !== 'cancelled' && (
                        <Button size="sm" variant="ghost" onClick={() => setEditing(e)}>
                          Edit
                        </Button>
                      )}
                      {del.allowed && (
                        <Button size="sm" variant="ghost" className="text-neg" onClick={() => del.ask(e.id)}>
                          {del.word}
                        </Button>
                      )}
                    </span>
                  ),
                },
              ]}
              exportName="expenses"
              foot={[`${d.length} entries`, '', '', '', '', '', inr(d.filter((e) => !e.status || e.status === 'ok').reduce((e, t) => e + t.amount, 0)), '']}
              footMobile={`${d.length} entries · ${inr(d.filter((e) => !e.status || e.status === 'ok').reduce((e, t) => e + t.amount, 0))}`}
            />
            <Hint>
              Credit given (loans to partners, room advance) is not an expense — record it under Credit.
            </Hint>
          </div>
        </Card>
      </div>
      {shown && (
        <Sheet
          open
          onClose={() => setOpenId('')}
          title={shown.desc}
          footer={
            <>
              {del.allowed && shown.status !== 'cancelled' && (
                <Button variant="ghost" className="mr-auto text-neg" onClick={() => (setOpenId(''), del.ask(shown.id))}>
                  {del.word}
                </Button>
              )}
              {shown.bill && (
                <Button variant="secondary" onClick={() => openBill(shown.bill)}>
                  View bill
                </Button>
              )}
              {canAsk(user, 'expenses') && shown.status !== 'cancelled' && <Button onClick={() => (setOpenId(''), setEditing(shown))}>Edit</Button>}
            </>
          }
        >
          <DefList
            rows={[
              ['Amount', inr(shown.amount), true],
              ['Category', shown.cat],
              ['Date', fmtDate(shown.date)],
              ['Paid from', acctName(shown)],
              ...(shown.spentBy ? [['Spent by', t.staffName(shown.spentBy)]] : []),
              ...(shown.remarks ? [['Remark', shown.remarks]] : []),
              ...(shown.status && shown.status !== 'ok' ? [['Status', shown.status === 'pending' ? 'Waiting for approval' : 'Cancelled']] : []),
            ]}
          />
        </Sheet>
      )}
      {isNew && (income ? <IncomeForm onClose={() => setNew(false)} /> : <ExpenseForm onClose={() => setNew(false)} />)}
      {editing && <ExpenseForm edit={editing} onClose={() => setEditing(null)} />}
      {del.ui}
    </>
  );
}
