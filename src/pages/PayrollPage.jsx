import {
  BadgeIndianRupeeIcon,
  HandCoinsIcon,
  PencilIcon,
  PlusIcon,
  PrinterIcon,
  RotateCcwClockIcon,
} from 'lucide-react';
import { useState } from 'react';
import { PayStatus } from '../components/status.jsx';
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
  Logo,
  Modal,
  PageHeader,
  PeriodChip,
  PeriodTag,
  Select,
  Sheet,
  Stat,
} from '../components/ui.jsx';
import { can, isOwnOnly } from '../lib/access.js';
import { addAdvance, paySalary, saveStaff } from '../lib/actions.js';
import { PAY_MODES } from '../lib/constants.js';
import { TODAY, amountInWords, fmtDate, inr } from '../lib/format.js';
import { periodName, periodShort, periodSpan, shiftPeriod } from '../lib/periods.js';
import { useStore } from '../store.jsx';
const periodOptions = (e, t, n = 2) =>
  Array.from(
    {
      length: n * 2 + 1,
    },
    (e, r) => shiftPeriod(t, r - n)
  ).map((t) => [t, `${periodShort(t)} · ${periodSpan(t, e.RULES)}`]);
function StaffForm({ staff, onClose }) {
  let { act, c: r, month } = useStore();
  let a = staff ? r.salaryAt(staff, month) : null;
  let [o, s] = useState(
    staff
      ? {
          ...staff,
          ...a,
          effectiveFrom: month,
        }
      : {
          name: '',
          phone: '',
          designation: '',
          joined: TODAY,
          basic: 10000 /* 1e4 */,
          allow: 0,
          other: 0,
          target: 4,
          rate: 500,
          profitPct: 0,
          bonus: 0,
          effectiveFrom: r.curPeriod(),
        }
  );
  let c = (e) => (
    <Input
      type="number"
      value={o[e]}
      onChange={(t) =>
        s({
          ...o,
          [e]: t.target.value,
        })
      }
    />
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={staff ? `Edit ${staff.name}` : 'Add staff'}
      sub="Salary changes take effect from the period you choose — earlier periods keep the old salary."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act(
                (e) => saveStaff(e, o),
                {
                  action: staff ? 'Edited staff / salary' : 'Added staff',
                  ref: o.name,
                  detail: `from ${o.effectiveFrom}: basic ${o.basic}`,
                },
                'Staff saved'
              ) && onClose()
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2">
          <Input
            value={o.name}
            onChange={(e) =>
              s({
                ...o,
                name: e.target.value,
              })
            }
          />
        </Field>
        <Field label="Mobile">
          <Input
            inputMode="numeric"
            value={o.phone}
            onChange={(e) =>
              s({
                ...o,
                phone: e.target.value.replace(/\D/g, '').slice(0, 10),
              })
            }
          />
        </Field>
        <Field label="Joined">
          <Input
            type="date"
            value={o.joined}
            onChange={(e) =>
              s({
                ...o,
                joined: e.target.value,
              })
            }
          />
        </Field>
        <Field label="Designation" className="col-span-2">
          <Input
            value={o.designation}
            onChange={(e) =>
              s({
                ...o,
                designation: e.target.value,
              })
            }
          />
        </Field>
        <div className="col-span-2 mt-2 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
          Salary structure
        </div>
        <Field
          label="Effective from (period)"
          className="col-span-2"
          hint="An earlier period keeps its old salary; the new one counts from the period you choose"
        >
          <Select
            value={o.effectiveFrom}
            onChange={(e) =>
              s({
                ...o,
                effectiveFrom: e.target.value,
              })
            }
            options={periodOptions(r, r.curPeriod(), 3)}
          />
        </Field>
        <Field label="Basic">{c('basic')}</Field>
        <Field label="Allowance">{c('allow')}</Field>
        <Field label="Other fixed">{c('other')}</Field>
        <Field label="Fixed bonus">{c('bonus')}</Field>
        <Field label="Purchase target (items)">{c('target')}</Field>
        <Field label="Incentive per extra item">{c('rate')}</Field>
        <Field label="Profit incentive %" hint="% of profit on items they bought" className="col-span-2">
          {c('profitPct')}
        </Field>
      </div>
      {staff?.history?.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
            <RotateCcwClockIcon className="h-3.5 w-3.5" />
            Salary history
          </div>
          <ul className="divide-y divide-line rounded-xl border border-line text-[13px]">
            {staff.history
              .slice()
              .reverse()
              .map((e) => (
                <li key={e.from} className="flex justify-between px-3 py-2">
                  <span>
                    {'From '}
                    <b>{periodName(e.from)}</b>
                  </span>
                  <span className="num">
                    {inr(e.basic + e.allow + (e.other || 0))}
                    {' · target '}
                    {e.target}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
function AdvanceForm({ onClose }) {
  let { act, S, c } = useStore();
  let [i, a] = useState({
    staff: c.activeStaff()[0]?.id,
    amount: '',
    date: TODAY,
    mode: 'Cash',
    periodOverride: '',
    note: '',
  });
  let o = c.pDate(i.date);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Give salary advance"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act(
                (e) => addAdvance(e, i),
                {
                  action: 'Gave salary advance',
                  detail: `${c.staffName(i.staff)} ${inr(i.amount)}${i.periodOverride ? ` → ${i.periodOverride}` : ''}`,
                },
                'Advance saved'
              ) && onClose()
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Staff">
          <Select
            value={i.staff}
            onChange={(e) =>
              a({
                ...i,
                staff: e.target.value,
              })
            }
            options={c.activeStaff().map((e) => [e.id, e.name])}
          />
        </Field>
        <Field label="Amount">
          <Input
            type="number"
            value={i.amount}
            onChange={(e) =>
              a({
                ...i,
                amount: e.target.value,
              })
            }
            autoFocus
          />
        </Field>
        <Field label="Date">
          <Input
            type="date"
            value={i.date}
            onChange={(e) =>
              a({
                ...i,
                date: e.target.value,
              })
            }
          />
        </Field>
        <Field label="Paid by">
          <Select
            value={i.mode}
            onChange={(e) =>
              a({
                ...i,
                mode: e.target.value,
              })
            }
            options={PAY_MODES}
          />
        </Field>
        <Field
          label="Deduct in period"
          className="col-span-2"
          hint={`Normally ${periodName(o)} (from the date). Choose another period to move it — e.g. advance on the 4th, deduct next month.`}
        >
          <Select
            value={i.periodOverride}
            onChange={(e) =>
              a({
                ...i,
                periodOverride: e.target.value,
              })
            }
            options={[
              ['', `Auto · ${periodShort(o)} · ${periodSpan(o, c.RULES)}`],
              ...periodOptions(c, o, 1)
                .filter(([e]) => e !== o)
                .map(([e, t]) => [e, `Move to ${t}`]),
            ]}
          />
        </Field>
        <Field label="Note" className="col-span-2">
          <Input
            value={i.note}
            onChange={(e) =>
              a({
                ...i,
                note: e.target.value,
              })
            }
            placeholder="Optional"
          />
        </Field>
      </div>
      <Hint>
        If advances are more than the salary, the extra is carried forward and deducted next period
        automatically.
      </Hint>
    </Sheet>
  );
}
function PaySalaryDialog({ line, onClose }) {
  let { act, c } = useStore();
  let i = c.pRange(line.p).end;
  let [a, o] = useState({
    amount: Math.round(line.balance),
    date: i < TODAY || i > TODAY ? TODAY : i,
    mode: 'Bank',
  });
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pay salary · ${line.st.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="ok"
            onClick={() =>
              act(
                (t) =>
                  paySalary(t, {
                    staff: line.st.id,
                    period: line.p,
                    ...a,
                  }),
                {
                  action: 'Paid salary',
                  detail: `${line.st.name} ${periodShort(line.p)} ${inr(a.amount)}`,
                },
                'Salary payment saved'
              ) && onClose()
            }
          >
            Pay
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        {periodName(line.p)}
        {' · net '}
        {inr(line.net)}
        {' · already paid '}
        {inr(line.paid)}
        {' · '}
        <b className="text-ink">
          {'balance '}
          {inr(line.balance)}
        </b>
      </p>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Amount" hint="Part payment is fine">
          <Input
            type="number"
            value={a.amount}
            onChange={(e) =>
              o({
                ...a,
                amount: e.target.value,
              })
            }
            autoFocus
          />
        </Field>
        <Field label="Date">
          <Input
            type="date"
            value={a.date}
            onChange={(e) =>
              o({
                ...a,
                date: e.target.value,
              })
            }
          />
        </Field>
        <Field label="Mode">
          <Select
            value={a.mode}
            onChange={(e) =>
              o({
                ...a,
                mode: e.target.value,
              })
            }
            options={PAY_MODES}
          />
        </Field>
      </div>
    </Sheet>
  );
}
function PayslipDialog({ line, onClose }) {
  let { S, c } = useStore();
  let i = (S.salPay || []).filter((t) => t.staff === line.st.id && t.period === line.p);
  let a = c.pRange(line.p);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Payslip · ${line.st.name}`}
      sub={`${periodName(line.p)} · ${fmtDate(a.start)} – ${fmtDate(a.end)}`}
      footer={
        <Button icon={PrinterIcon} onClick={() => window.print()}>
          Print / PDF
        </Button>
      }
    >
      <div className="print-area rounded-2xl border border-line bg-white p-5 text-ink">
        <div className="flex items-start justify-between gap-3">
          <div>
            <Logo paper size="sm" className="mb-2" />
            <b className="font-display text-[14px]">{S.settings.company}</b>
            <div className="text-[11.5px] text-muted">{S.settings.address}</div>
          </div>
          <Badge tone="brand">Payslip</Badge>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 text-[13px]">
          <div>
            <span className="text-muted">Employee</span>
            <div className="font-bold">{line.st.name}</div>
            <div className="text-[11.5px] text-muted">{line.st.designation}</div>
          </div>
          <div>
            <span className="text-muted">Salary period</span>
            <div className="font-bold">{periodName(line.p)}</div>
            <div className="num text-[11.5px] text-muted">
              {fmtDate(a.start)}
              {' – '}
              {fmtDate(a.end)}
            </div>
          </div>
        </div>
        <DefList
          className="mt-4"
          rows={[
            ['Basic', inr(line.sal.basic)],
            ['Allowance', inr(line.sal.allow)],
            ...(line.sal.other ? [['Other fixed', inr(line.sal.other)]] : []),
            [
              `Incentive (${line.items} bought, target ${line.sal.target}: ${line.extra} × ${inr(line.sal.rate)}${line.sal.profitPct ? ` + ${line.sal.profitPct}% profit` : ''}${line.sal.bonus ? ' + bonus' : ''})`,
              inr(line.inc),
            ],
            ['Gross', inr(line.gross), true],
            [`− Leave (${line.leaveDays} day(s), ${line.unpaidLeave} unpaid)`, inr(line.leaveDed)],
            ['− Advances this period', inr(line.adv)],
            ...(line.carryIn ? [['− Advance carried from last period', inr(line.carryIn)]] : []),
            ['Net pay', inr(line.net), true],
            ...(line.carryOut ? [['Advance carried to next period', inr(line.carryOut)]] : []),
          ]}
        />
        <p className="mt-3 text-[12px] font-semibold">{amountInWords(Math.round(line.net))}</p>
        <div className="mt-3 text-[12px] text-muted">
          {i.length
            ? i.map((e) => `Paid ${inr(e.amount)} on ${fmtDate(e.date)} (${e.mode})`).join(' · ')
            : 'Not paid yet'}
          {line.balance > 0 && i.length ? ` · balance ${inr(line.balance)}` : ''}
        </div>
      </div>
    </Modal>
  );
}
export function PayrollPage() {
  let { c: e, user, month } = useStore();
  let [r, i] = useState(false);
  let [a, o] = useState(null);
  let [s, c] = useState(null);
  let [l, u] = useState(undefined);
  let d = isOwnOnly(user, 'payroll');
  let f = e.payroll(month).filter((e) => !d || e.st.id === user.staffId);
  let p = can(user, 'payroll', 'full');
  let m = month > e.curPeriod();
  let h = (e) => f.reduce((t, n) => t + n[e], 0);
  let g = e.pRange(month);
  return (
    <>
      <PageHeader
        title={`Payroll · ${periodName(month)}`}
        sub="Salary month = accounting period (6th → 5th). Paid on the 5th, the period's closing day."
        actions={
          p && (
            <>
              <Button variant="secondary" icon={HandCoinsIcon} onClick={() => i(true)}>
                Give advance
              </Button>
              <Button icon={PlusIcon} onClick={() => u(null)}>
                Add staff
              </Button>
            </>
          )
        }
      />
      <PeriodChip />
      {!d && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Gross salary" value={inr(h('gross'))} icon={BadgeIndianRupeeIcon} />
          <Stat label="Advances + carried" value={inr(h('deduct'))} icon={HandCoinsIcon} tone="warn" />
          <Stat label="Net payable" value={inr(h('net'))} sub={`Due ${fmtDate(g.end)}`} tone="brand" />
          <Stat label="Balance to pay" value={inr(h('balance'))} tone={h('balance') > 0 ? 'neg' : 'ok'} />
        </div>
      )}
      {m && (
        <Callout tone="info" title="Future period">
          Figures will fill in as purchases, leave and advances are recorded.
        </Callout>
      )}
      <Card>
        <DataTable
            exportName={`payroll-${month}`}
          rows={f}
          rowKey={(e) => e.st.id}
          onRow={(e) => c(e)}
          columns={[
            {
              key: 'n',
              label: 'Staff',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.st.name}</b>
                  <div className="text-[11.5px] text-muted">{e.st.designation}</div>
                </div>
              ),
            },
            {
              key: 'i',
              label: 'Bought / target',
              num: true,
              mobile: 'sub',
              render: (e) => (
                <span className={e.items >= e.sal.target ? 'text-pos' : ''}>
                  {e.items}
                  {' / '}
                  {e.sal.target}
                </span>
              ),
            },
            {
              key: 'b',
              label: 'Fixed',
              num: true,
              render: (e) => inr(e.sal.basic + e.sal.allow + (e.sal.other || 0)),
            },
            {
              key: 'inc',
              label: 'Incentive',
              num: true,
              render: (e) => (e.inc ? <span className="text-pos">+{inr(e.inc)}</span> : '—'),
            },
            {
              key: 'lv',
              label: 'Leave',
              num: true,
              render: (e) =>
                e.leaveDed ? (
                  <span className="text-neg">−{inr(e.leaveDed)}</span>
                ) : e.leaveDays ? (
                  `${e.leaveDays}d`
                ) : (
                  '—'
                ),
            },
            {
              key: 'ad',
              label: 'Advance',
              num: true,
              render: (e) =>
                e.adv || e.carryIn ? (
                  <span className="text-neg" title={e.carryIn ? `incl. ${inr(e.carryIn)} carried` : ''}>
                    −{inr(e.deduct)}
                    {e.carryIn ? ' *' : ''}
                  </span>
                ) : (
                  '—'
                ),
            },
            {
              key: 'net',
              label: 'Net',
              num: true,
              mobile: 'amount',
              render: (e) => <b>{inr(e.net)}</b>,
            },
            {
              key: 'paid',
              label: 'Paid',
              num: true,
              render: (e) => (e.paid ? inr(e.paid) : '—'),
            },
            {
              key: 'st',
              label: 'Status',
              mobile: 'badge',
              render: (e) =>
                e.carryOut ? (
                  <Badge tone="warn">
                    {'Carry '}
                    {inr(e.carryOut)}
                    {' →'}
                  </Badge>
                ) : e.status === 'Nothing due' ? (
                  <Badge tone="muted">Nothing due</Badge>
                ) : (
                  <PayStatus status={e.status} />
                ),
            },
            {
              key: 'act',
              label: '',
              render: (e) => (
                <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  {p && !m && e.balance > 0 && (
                    <Button size="sm" variant="ok" icon={BadgeIndianRupeeIcon} onClick={() => o(e)}>
                      Pay
                    </Button>
                  )}
                  {p && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      icon={PencilIcon}
                      onClick={() => u(e.st)}
                      aria-label="Edit staff"
                    />
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    icon={PrinterIcon}
                    onClick={() => c(e)}
                    aria-label="Payslip"
                  />
                </div>
              ),
            },
          ]}
          foot={[
            'Total',
            '',
            inr(f.reduce((e, t) => e + t.sal.basic + t.sal.allow + (t.sal.other || 0), 0)),
            inr(h('inc')),
            inr(h('leaveDed')),
            inr(h('deduct')),
            inr(h('net')),
            inr(h('paid')),
            '',
            '',
          ]}
          footMobile={`Net ${inr(h('net'))} · paid ${inr(h('paid'))}`}
        />
        <Hint className="mt-3">
          * includes advance carried from the previous period. Incentive counts items the staff member bought
          in this period (a purchase on 3 Jan 2027 counts in December 2026).
        </Hint>
      </Card>
      {!d && <AdvancesList />}
      {r && <AdvanceForm onClose={() => i(false)} />}
      {a && <PaySalaryDialog line={a} onClose={() => o(null)} />}
      {s && <PayslipDialog line={s} onClose={() => c(null)} />}
      {l !== undefined && <StaffForm staff={l} onClose={() => u(undefined)} />}
    </>
  );
}
function AdvancesList() {
  let { S, c, month } = useStore();
  let r = (S.advances || [])
    .filter((e) => c.pOf(e) === month || c.pDate(e.date) === month)
    .sort((e, t) => t.date.localeCompare(e.date));
  return (
    <Card title="Advances in this period" sub="Advance moved to another period shows ✎ on its period chip">
      <DataTable
            exportName={`advances-${month}`}
        dense
        rows={r}
        empty="No advances in this period"
        columns={[
          {
            key: 'd',
            label: 'Date',
            mobile: 'sub',
            render: (e) => fmtDate(e.date),
          },
          {
            key: 's',
            label: 'Staff',
            mobile: 'title',
            render: (e) => <b>{c.staffName(e.staff)}</b>,
          },
          {
            key: 'p',
            label: 'Deducted in',
            mobile: 'badge',
            render: (e) => <PeriodTag rec={e} />,
          },
          {
            key: 'n',
            label: 'Note',
            render: (e) => <span className="text-muted">{e.note || e.mode}</span>,
          },
          {
            key: 'a',
            label: 'Amount',
            num: true,
            mobile: 'amount',
            render: (e) => inr(e.amount),
          },
        ]}
      />
    </Card>
  );
}
