import { PlusIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Callout,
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
import { can, canAdd, canAsk, isAdmin, isOwner, seesTotals } from '../lib/access.js';
import { addCapitalEntry, addExpense } from '../lib/actions.js';
import { advanceCandidates } from '../lib/salary.js';
import { ByFilter, EnteredBy, EntryDate } from '../components/entry.jsx';
import { MoveAdvances, ToDrawing } from '../components/expenses.jsx';
import { isApprover, requestChange } from '../lib/approvals.js';
import { useChange } from '../lib/useChange.js';
import { fileUrl, prepareFile, uploadFile } from '../sync/client.js';
import { FileButtons } from '../components/capture.jsx';
import { EXPENSE_CATS } from '../lib/constants.js';
import { INVESTOR_CATS, PAID_TO_INVESTOR } from '../lib/mails.js';
import { AccountField, startVia } from '../components/money.jsx';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { IncomeButton, IncomeCard, IncomeForm } from '../components/income.jsx';
import { periodName, periodShort } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
import { MailLine } from '../components/mails.jsx';
function ExpenseForm({ onClose, edit }) {
  let change = useChange();
  let [reason, setReason] = useState('');
  let { act, c, S, user, toast } = useStore();
  let [uploading, setUploading] = useState(false);
  let limit = +S.settings.expenseLimit || 0;
  // Money that goes out is a cost of the business, or it is for a partner himself.
  let [kind, setKind] = useState('expense');
  let [who, setWho] = useState('');
  let nav = useNavigate();
  let partners = c.partners();
  // Profit and commission for a partner or investor: with the name, only by the owner.
  let skip = useRef(false); // "Do not send this time"
  let people = isOwner(user) ? S.investors.filter((p) => !p.of) : [];
  let drawing = !edit && kind === 'drawing';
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
      title={edit ? 'Edit expense' : drawing ? 'New partner drawing' : 'New expense'}
      sub={drawing ? 'Goes off the partner’s own account. The profit does not change.' : 'Goes off the profit of its month.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={uploading || (drawing && !who)}
            onClick={async () => {
              if (drawing) {
                await act((e) => addCapitalEntry(e, { who, noMail: skip.current, kind: 'drawings', date: r.date, amount: r.amount, acct: r.acct, mode: r.mode, remark: [r.desc, r.remarks].filter(Boolean).join(' · ') }), { action: 'Partner drawing', ref: c.person(who).name, detail: `${inr(+r.amount)} ${r.desc}` }, 'Drawing saved', { ask: { amount: +r.amount, title: `Drawing of ${c.person(who).name}?`, lines: [['Partner', c.person(who).name], ['Amount', inr(+r.amount || 0), true], ['Paid by', c.acctOf(r)], ['Date', fmtDate(r.date)], r.desc && ['For', r.desc]].filter(Boolean), text: 'It goes off the partner’s own account. The profit does not change.', extra: <MailLine who={who} kind="withdraw" skip={skip} /> } }) && onClose();
                return;
              }
              if (edit) {
                if (await change('editExpense', { id: edit.id, date: r.date, cat: r.cat, desc: r.desc, amount: r.amount, mode: r.mode, acct: r.acct, remarks: r.remarks, reason }, { ref: edit.desc, summary: `${inr(edit.amount)} → ${inr(+r.amount)}`, okMessage: 'Expense updated', ask: { amount: +r.amount, title: 'Change this expense?', lines: [[r.cat, Math.abs(edit.amount - r.amount) > 0.5 ? `${inr(edit.amount)} → ${inr(+r.amount)}` : inr(+r.amount), true], r.desc && ['For', r.desc], ['Paid by', c.acctOf(r)], ['Date', fmtDate(r.date)], ['Reason', reason]].filter(Boolean) } })) onClose();
                return;
              }
              let pending = false;
              await act(
                (e) => {
                  let id = addExpense(e, { ...r, noMail: skip.current, byAdmin: isApprover(user) });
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
                () => (pending ? 'Saved · waits for approval (above the limit)' : 'Expense saved'), { ask: { amount: +r.amount, title: 'Save this expense?', lines: [[r.cat, inr(+r.amount || 0), true], r.desc && ['For', r.desc], ['Paid by', c.acctOf(r)], ['Date', fmtDate(r.date)]].filter(Boolean), warn: limit > 0 && +r.amount > limit && !isApprover(user) ? 'Above the limit: it counts only after the owner or an Admin says yes.' : '', extra: PAID_TO_INVESTOR[r.cat] && r.who ? <MailLine who={r.who} kind={PAID_TO_INVESTOR[r.cat]} skip={skip} /> : null } }
              ) && onClose();
            }}
          >
            {uploading ? 'Uploading bill…' : edit ? 'Save change' : drawing ? 'Save drawing' : 'Save expense'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!edit && partners.length > 0 && canAdd(user, 'investors') && (
          <Field label="The money is for">
            <Segmented value={kind} onChange={setKind} options={[['expense', 'The business (expense)'], ['drawing', 'A partner (drawing)']]} />
          </Field>
        )}
        {drawing && (
          <Field label="Partner" required>
            <Segmented value={who} onChange={setWho} options={partners.map((p) => [p.id, p.name])} />
          </Field>
        )}
        <Field label="Category" className={cx(drawing && 'hidden')}>
          <div className="flex flex-wrap gap-1.5">
            {EXPENSE_CATS.filter((e) => !INVESTOR_CATS.includes(e) || (people.length && !edit) || edit?.cat === e).map((e) => (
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
        {!drawing && !edit && people.length > 0 && INVESTOR_CATS.includes(r.cat) && (
          <Field label="Paid to (partner or investor)" required hint="It shows in their history, and they get the e-mail">
            <Select value={r.who || ''} onChange={(e) => s({ who: e.target.value })} options={[['', 'Choose…'], ...people.map((p) => [p.id, p.name])]} />
          </Field>
        )}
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
          <EntryDate value={r.date} onChange={(date) => s({ date })} edit={!!edit} />
          <Field label="Description" className="sm:col-span-2">
            <Input
              value={r.desc}
              onChange={(e) =>
                s({
                  desc: e.target.value,
                })
              }
              placeholder={drawing ? 'e.g. Personal, house rent' : 'e.g. Office rent November'}
            />
          </Field>
          <AccountField label="Paid by" use="expense" acct={r.acct} mode={r.mode} onChange={s} />
          {/advance|salary/i.test(`${r.desc} ${r.remarks}`) && !drawing && (
            <div className="sm:col-span-2">
              <Callout tone="warn" title="Is it a salary advance?" action={<Button size="sm" onClick={() => (onClose(), nav('/payroll?new=1'))}>Open Payroll</Button>}>
                Advances are entered in Payroll, so that they are taken off the salary.
              </Callout>
            </div>
          )}
          <Field
            className={cx(drawing && 'hidden')}
            label="Counts in month"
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
          <Field label="Spent by (staff)" className={cx(drawing && 'hidden')}>
            <Select value={r.spentBy} onChange={(e) => s({ spentBy: e.target.value })} options={[['', '—'], ...S.staff.map((x) => [x.id, x.name])]} />
          </Field>
          {!edit && !drawing && (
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
          {r.cat === 'GST payment' && !drawing && (
            <div className="rounded-xl bg-brand-soft px-3 py-2 text-[12.5px] sm:col-span-2">
              GST paid to the government. {inr(c.gstCollectedDue())} of what is due was collected from buyers and is only passed on. The rest, the GST on your profit, counts as a cost.
            </div>
          )}
          {edit && (
            <Field label="Reason for the change" required className="sm:col-span-2" hint="Kept in the audit log">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
          {limit > 0 && +r.amount > limit && !isApprover(user) && !drawing && (
            <div className="sm:col-span-2 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] font-semibold text-warn">
              Above the {inr(limit)} limit — it counts in the books after the owner or an admin approves it.
            </div>
          )}
        </div>
        {!drawing && <Toggle
          checked={r.exclude}
          onChange={(e) =>
            s({
              exclude: e,
            })
          }
          label="Do not count it in the profit"
          hint="For things that are not of the business, like Kuri. It still goes out of the cash or bank."
        />}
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
  let [by, setBy] = useState('');
  let del = useRemove('expenses');
  let nav = useNavigate();
  let salaries = can(user, 'payroll') ? t.monthPL(month).sal : 0;
  let [toDrawing, setToDrawing] = useState(null);
  let [moving, setMoving] = useState(false);
  let maybe = useMemo(() => (isAdmin(user) && !S.settings.advancesMoved ? advanceCandidates(S).filter((x) => x.staff) : []), [S, user]);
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
    .filter((e) => (!c || e.cat === c) && (!by || t.enteredBy(e) === by) && textMatch(o, [e.cat, e.desc, e.mode, acctName(e)]))
    .sort((e, t) => t.date.localeCompare(e.date));
  let f = EXPENSE_CATS.map((e) => [e, u.filter((t) => t.cat === e).reduce((e, t) => e + t.amount, 0)])
    .filter((e) => e[1] > 0)
    .sort((e, t) => t[1] - e[1]);
  let p = u.filter((e) => !e.exclude).reduce((e, t) => e + t.amount, 0);
  let m = Math.max(1, salaries, ...f.map((e) => e[1]));
  return (
    <>
      <PageHeader
        title={income ? 'Other income' : 'Expenses'}
        ml={income ? 'Mattu varavu' : 'Chilavu'}
        sub={`${income ? 'Bank interest, cashback and other money that is not a sale' : 'What the business spent'}, ${periodName(month)}`}
        actions={
          canAdd(user, 'expenses') &&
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
        {seesTotals(user) && <Card title="By category" sub={`Total ${inr(p + salaries)}`}>
          <ul className="flex flex-col gap-3">
            {salaries > 0 && (
              <li>
                <button type="button" onClick={() => nav('/payroll')} className="w-full rounded-xl p-2 text-left transition hover:bg-surface2">
                  <span className="flex justify-between text-[13px]">
                    <b>Salaries</b>
                    <span className="num font-semibold">{inr(salaries)}</span>
                  </span>
                  <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
                    <span className="block h-full rounded-full bg-gradient-to-r from-accent to-neg/80" style={{ width: `${(salaries / m) * 100}%` }} />
                  </span>
                  <span className="mt-1 block text-[12px] text-muted">Paid in this month, advances included</span>
                </button>
              </li>
            )}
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
            {!f.length && <li className="text-[13px] text-muted">No expenses in this month.</li>}
          </ul>
        </Card>}
        <Card className={seesTotals(user) ? '' : 'lg:col-span-2'}>
          <div className="flex flex-col gap-3">
            {maybe.length > 0 && (
              <Callout tone="warn" title={`${maybe.length} salary advance${maybe.length === 1 ? ' is' : 's are'} in Expenses`} action={<Button size="sm" onClick={() => setMoving(true)}>Move into Payroll</Button>}>
                In Payroll they are taken off the salary, and nothing is counted twice.
              </Callout>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <SearchInput value={o} onChange={s} placeholder="Search category, description…" className="flex-1" />
              <ByFilter rows={all} value={by} onChange={setBy} className="sm:w-48" />
            </div>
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
                  label: 'Paid from',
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
                    e.status === 'pending' ? <Badge tone="warn">Waiting approval</Badge> : e.status === 'cancelled' ? <Badge tone="muted">{e.movedTo ? 'Moved' : 'Cancelled'}</Badge> : e.bill ? <Badge tone="ok">Bill</Badge> : '',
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
              foot={seesTotals(user) && [`${d.length} entries`, '', '', '', '', '', inr(d.filter((e) => !e.status || e.status === 'ok').reduce((e, t) => e + t.amount, 0)), '']}
              footMobile={seesTotals(user) && `${d.length} entries · ${inr(d.filter((e) => !e.status || e.status === 'ok').reduce((e, t) => e + t.amount, 0))}`}
            />
            <Hint>
              Money lent to somebody or a room advance is not an expense: enter it under Credit. Money for a partner himself is a drawing.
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
              {canAsk(user, 'expenses') && (!shown.status || shown.status === 'ok') && t.partners().length > 0 && (
                <Button variant="secondary" onClick={() => (setOpenId(''), setToDrawing(shown))}>
                  Change to partner drawing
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
              ...(shown.status && shown.status !== 'ok' ? [['Status', shown.status === 'pending' ? 'Waiting for approval' : shown.cancelReason || 'Cancelled']] : []),
            ]}
          />
          <EnteredBy rec={shown} className="mt-3 block" />
        </Sheet>
      )}
      {isNew && (income ? <IncomeForm onClose={() => setNew(false)} /> : <ExpenseForm onClose={() => setNew(false)} />)}
      {editing && <ExpenseForm edit={editing} onClose={() => setEditing(null)} />}
      {toDrawing && <ToDrawing x={toDrawing} onClose={() => setToDrawing(null)} />}
      {moving && <MoveAdvances onClose={() => setMoving(false)} />}
      {del.ui}
    </>
  );
}
