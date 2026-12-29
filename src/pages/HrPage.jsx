import { CalendarDaysIcon, FileTextIcon, PlusIcon, PrinterIcon, Share2Icon, TrashIcon } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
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
  Tabs,
  Textarea,
} from '../components/ui.jsx';
import { can, isOwnOnly } from '../lib/access.js';
import { addLeave, addLetter, deleteLeave } from '../lib/actions.js';
import { leaveBalance, leaveOk, leaveTypes } from '../lib/attendance.js';
import { MyLeave } from '../components/attendance.jsx';
import { HolidayCard } from '../components/settings.jsx';
import { LeaveRequests } from './AttendancePage.jsx';
import { TODAY, amountInWords, companyPhone, fmtDate, inr, waLink } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { periodName, periodShort } from '../lib/periods.js';
import { useStore } from '../store.jsx';
const LETTER_KINDS = [
  ['offer', 'Offer letter'],
  ['salary', 'Salary certificate'],
  ['increment', 'Increment letter'],
  ['experience', 'Experience certificate'],
  ['warning', 'Warning letter'],
];
function letterText(e, t, n) {
  let { S, c: i } = n;
  let a = i.salaryAt(t, i.curPeriod());
  let o = a.basic + a.allow + (a.other || 0);
  let s = (t.history || []).filter((e) => e.from < i.curPeriod()).slice(-1)[0];
  let c = S.settings.company;
  switch (e) {
    case 'offer': {
      return `Dear ${t.name},\n\nWe are pleased to offer you the position of ${t.designation || 'Purchase executive'} at ${c}, starting ${fmtDate(t.joined)}.\n\nYour monthly salary will be ${inr(o)} (basic ${inr(a.basic)}${a.allow ? `, allowance ${inr(a.allow)}` : ''}). You will also earn an incentive of ${inr(a.rate)} for every item bought above a monthly target of ${a.target} items.\n\nOur salary month runs from the 6th to the 5th of the next month, and salary is paid on the 5th.\n\nPlease sign and return a copy of this letter to confirm.`;
    }
    case 'salary': {
      return `This is to certify that ${t.name} is working with ${c} as ${t.designation || 'staff'} since ${fmtDate(t.joined)}.\n\nTheir current monthly salary is ${inr(o)} (${amountInWords(o)}), plus performance incentive.\n\nThis certificate is issued on request for the purpose stated by the employee.`;
    }
    case 'increment': {
      return `Dear ${t.name},\n\nIn recognition of your work, your monthly salary is revised${s ? ` from ${inr(s.basic + s.allow + (s.other || 0))}` : ''} to ${inr(o)} with effect from the ${periodName((t.history || []).slice(-1)[0]?.from || i.curPeriod())} salary period.\n\nAll other terms remain the same. Thank you for your contribution.`;
    }
    case 'experience': {
      return `This is to certify that ${t.name} worked with ${c} as ${t.designation || 'staff'} from ${fmtDate(t.joined)}${t.left ? ` to ${fmtDate(t.left)}` : ' till date'}.\n\nDuring this period we found them sincere and hard-working. We wish them the very best.`;
    }
    case 'warning': {
      return `Dear ${t.name},\n\nThis letter is a formal warning regarding: ____________________.\n\nWe expect immediate improvement. Repeated issues may lead to further action as per company policy.\n\nPlease acknowledge by signing a copy of this letter.`;
    }
    default: {
      return '';
    }
  }
}
function LetterDialog({ draft, onClose }) {
  let { S, c: r, act, user } = useStore();
  let o = r.byId(S.staff, draft.staff);
  let [s, c] = useState(
    draft.body ||
      letterText(draft.kind, o, {
        S: S,
        c: r,
      })
  );
  let l = LETTER_KINDS.find((t) => t[0] === draft.kind)?.[1];
  let u = !!draft.id;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`${l} · ${o.name}`}
      sub={u ? draft.id : 'Edit the text, then save (gets a number) and print'}
      footer={
        <>
          {o.phone && (
            <a href={waLink(o.phone, `${l} from ${S.settings.brand}`)} target="_blank" rel="noreferrer">
              <Button variant="secondary" icon={Share2Icon}>
                WhatsApp
              </Button>
            </a>
          )}
          {!u && can(user, 'hr', 'full') && (
            <Button
              variant="secondary"
              onClick={() =>
                act(
                  (t) =>
                    addLetter(t, {
                      staff: o.id,
                      kind: draft.kind,
                      body: s,
                      date: TODAY,
                    }),
                  {
                    action: 'Issued HR letter',
                    ref: o.name,
                    detail: l,
                  },
                  'Letter saved'
                ) && onClose()
              }
            >
              Save
            </Button>
          )}
          <Button icon={PrinterIcon} onClick={() => window.print()}>
            Print / PDF
          </Button>
        </>
      }
    >
      {!u && (
        <Field label="Letter text" className="mb-4">
          <Textarea value={s} onChange={(e) => c(e.target.value)} className="min-h-[180px] text-[13px]" />
        </Field>
      )}
      <article className="print-area mx-auto w-full max-w-[760px] rounded-xl bg-white p-6 text-[#141A33] shadow-card ring-1 ring-line sm:p-10">
        <div className="flex items-start justify-between border-b-2 border-[#141A33] pb-4">
          <div>
            <Logo paper size="lg" />
            <div className="mt-2 text-[11.5px] leading-relaxed">
              <b>{S.settings.company}</b>
              <br />
              {S.settings.address}
              <br />
              {[companyPhone(S.settings) && `Ph ${companyPhone(S.settings)}`, S.settings.email].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div className="text-right text-[12px]">
            <b>Ref:</b> {draft.id || 'HR/—'}
            <br />
            <b>Date:</b> {fmtDate(draft.date || TODAY)}
          </div>
        </div>
        <h2 className="mt-6 text-center font-display text-[17px] font-extrabold uppercase tracking-wide">
          {l}
        </h2>
        <div className="mt-5 whitespace-pre-line text-[13.5px] leading-relaxed">{s}</div>
        <div className="mt-12 grid grid-cols-2 gap-6 text-[12px]">
          <div className="border-t border-[#141A33] pt-1">Employee signature</div>
          <div className="border-t border-[#141A33] pt-1 text-right">
            {'For '}
            {S.settings.company}
            <br />
            Authorised signatory
          </div>
        </div>
      </article>
    </Modal>
  );
}
export function HrPage() {
  let { S, c: t, act, user, month } = useStore();
  let [a, o] = useFilterParam('leave');
  let s = isOwnOnly(user, 'hr');
  let c = can(user, 'hr', 'full');
  let l = t.activeStaff().filter((e) => !s || e.id === user.staffId);
  let [u, d] = useState(null);
  let [f, p] = useState(null);
  let [m, h] = useState(null);
  let g = (S.leaves || [])
    .filter((e) => t.pOf(e) === month && (!s || e.staff === user.staffId))
    .sort((e, t) => t.date.localeCompare(e.date));
  let _ = (S.letters || [])
    .filter((e) => !s || e.staff === user.staffId)
    .slice()
    .reverse();
  let y = S.settings.paidLeave ?? 1;
  return (
    <>
      <PageHeader
        title={s ? 'My leave' : 'Leave and letters'}
        sub={s ? 'Ask for leave and see the holidays' : `Paid leave is not taken off the salary. ${leaveTypes(S.settings).some((t) => t.days !== '' && t.days != null) ? 'The days a year are in Settings.' : `${y} paid day a month; more days are taken off.`}`}
        actions={
          c && (
            <>
              {a === 'leave' ? (
                <Button
                  icon={PlusIcon}
                  onClick={() =>
                    d({
                      staff: l[0]?.id,
                      date: TODAY,
                      type: 'Casual',
                      days: 1,
                      note: '',
                    })
                  }
                >
                  Add leave
                </Button>
              ) : (
                <Button
                  icon={FileTextIcon}
                  onClick={() =>
                    h({
                      staff: l[0]?.id,
                      kind: 'salary',
                    })
                  }
                >
                  New letter
                </Button>
              )}
            </>
          )
        }
      />
      <Tabs
        value={a}
        onChange={o}
        items={[
          ['leave', 'Leave', g.length],
          ['holidays', 'Holidays'],
          ['letters', 'Letters', _.length],
          ['staff', 'Staff'],
        ]}
      />
      {a === 'holidays' && <HolidayCard readOnly={!['owner', 'admin'].includes(user.role)} />}
      {a === 'leave' && s && <MyLeave />}
      {a === 'leave' && !s && (
        <>
          <LeaveRequests />
          <PeriodChip />
          <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
            <Card title={`Leave in ${periodShort(month)}`} sub="And what is left this year" icon={CalendarDaysIcon}>
              <ul className="divide-y divide-line">
                {l.map((e) => {
                  let n = t.payrollLine(e, month);
                  return (
                    <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                      <b>{e.name}</b>
                      <span className="num text-muted">
                        {n.inactive ? (
                          '—'
                        ) : (
                          <>
                            {leaveBalance(S, e.id).filter((b) => b.left != null).map((b) => <span key={b.id} className="mr-3">{b.name}: {b.left} left</span>)}
                            {`${n.leaveDays || 0} ${n.leaveDays === 1 ? 'day' : 'days'}`}
                            {n.leaveDed ? (
                              <span className="ml-2 font-semibold text-neg">−{inr(n.leaveDed)}</span>
                            ) : (
                              ''
                            )}
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
            <Card title="Leave entries">
              <DataTable
            exportName="leave"
                rows={g}
                empty="No leave in this month"
                columns={[
                  {
                    key: 'd',
                    label: 'Date',
                    mobile: 'sub',
                    render: (e) => (
                      <span className="inline-flex items-center gap-1.5">
                        {fmtDate(e.date)} <PeriodTag rec={e} />
                      </span>
                    ),
                  },
                  {
                    key: 's',
                    label: 'Staff',
                    mobile: 'title',
                    render: (e) => <b>{t.staffName(e.staff)}</b>,
                  },
                  {
                    key: 't',
                    label: 'Type',
                    mobile: 'badge',
                    render: (e) => (
                      <Badge tone={e.type === 'Unpaid' ? 'neg' : e.type === 'Sick' ? 'warn' : 'brand'}>
                        {e.type}{leaveOk(e) ? '' : e.status === 'asked' ? ', waiting' : e.status === 'rejected' ? ', rejected' : ', taken back'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'n',
                    label: 'Days',
                    num: true,
                    mobile: 'amount',
                    render: (e) => e.days,
                  },
                  {
                    key: 'x',
                    label: '',
                    render: (e) =>
                      c && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          icon={TrashIcon}
                          aria-label="Remove leave"
                          onClick={() =>
                            act(
                              (t) => deleteLeave(t, e.id),
                              {
                                action: 'Removed leave',
                                ref: t.staffName(e.staff),
                                detail: e.date,
                              },
                              'Leave removed'
                            )
                          }
                        />
                      ),
                  },
                ]}
              />
            </Card>
          </div>
        </>
      )}
      {a === 'letters' && (
        <Card>
          <DataTable
            exportName="hr-letters"
            rows={_}
            empty="No letters issued yet"
            onRow={(e) => p(e)}
            columns={[
              {
                key: 'id',
                label: 'Ref',
                mobile: 'sub',
                render: (e) => <b className="text-brand">{e.id}</b>,
              },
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
                render: (e) => <b>{t.staffName(e.staff)}</b>,
              },
              {
                key: 'k',
                label: 'Letter',
                mobile: 'badge',
                render: (e) => (
                  <Badge tone={e.kind === 'warning' ? 'neg' : 'brand'}>
                    {LETTER_KINDS.find((t) => t[0] === e.kind)?.[1]}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>
      )}
      {a === 'staff' && (
        <Card>
          <DataTable
            exportName="leave-balance"
            rows={l}
            columns={[
              {
                key: 'n',
                label: 'Name',
                mobile: 'title',
                render: (e) => (
                  <div>
                    <b>{e.name}</b>
                    <div className="text-[11.5px] text-muted">{e.designation}</div>
                  </div>
                ),
              },
              {
                key: 'p',
                label: 'Mobile',
                mobile: 'sub',
                render: (e) => e.phone,
              },
              {
                key: 'j',
                label: 'Joined',
                render: (e) => fmtDate(e.joined),
              },
              {
                key: 'sal',
                label: 'Salary now',
                num: true,
                mobile: 'amount',
                render: (e) => {
                  let n = t.salaryAt(e, t.curPeriod());
                  return inr(n.basic + n.allow + (n.other || 0));
                },
              },
              {
                key: 'h',
                label: 'Changes',
                num: true,
                render: (e) => (e.history || []).length - 1 || '—',
              },
            ]}
          />
          <Hint className="mt-3">
            Edit salary and targets in Payroll → staff (pencil). Each change is kept with the period it starts
            from.
          </Hint>
        </Card>
      )}
      {u && (
        <Sheet
          open
          onClose={() => d(null)}
          title="Add leave"
          footer={
            <>
              <Button variant="secondary" onClick={() => d(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  act(
                    (e) => addLeave(e, u),
                    {
                      action: 'Added leave',
                      ref: t.staffName(u.staff),
                      detail: `${u.date} · ${u.days}d ${u.type}`,
                    },
                    'Leave saved'
                  ) && d(null)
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
                value={u.staff}
                onChange={(e) =>
                  d({
                    ...u,
                    staff: e.target.value,
                  })
                }
                options={l.map((e) => [e.id, e.name])}
              />
            </Field>
            <Field label="Type">
              <Select
                value={u.type}
                onChange={(e) =>
                  d({
                    ...u,
                    type: e.target.value,
                  })
                }
                options={leaveTypes(S.settings).map((t) => [t.id, t.name])}
              />
            </Field>
            <Field label="Date" hint={`Counts in ${periodName(t.pDate(u.date))}`}>
              <Input
                type="date"
                value={u.date}
                onChange={(e) =>
                  d({
                    ...u,
                    date: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Days">
              <Input
                type="number"
                step="0.5"
                value={u.days}
                onChange={(e) =>
                  d({
                    ...u,
                    days: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Note" className="col-span-2">
              <Input
                value={u.note}
                onChange={(e) =>
                  d({
                    ...u,
                    note: e.target.value,
                  })
                }
              />
            </Field>
          </div>
        </Sheet>
      )}
      {m && (
        <Sheet
          open
          onClose={() => h(null)}
          title="New HR letter"
          footer={
            <>
              <Button variant="secondary" onClick={() => h(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  p(m);
                  h(null);
                }}
              >
                Continue
              </Button>
            </>
          }
        >
          <div className="grid gap-3">
            <Field label="Staff">
              <Select
                value={m.staff}
                onChange={(e) =>
                  h({
                    ...m,
                    staff: e.target.value,
                  })
                }
                options={l.map((e) => [e.id, e.name])}
              />
            </Field>
            <Field label="Letter">
              <Select
                value={m.kind}
                onChange={(e) =>
                  h({
                    ...m,
                    kind: e.target.value,
                  })
                }
                options={LETTER_KINDS}
              />
            </Field>
          </div>
        </Sheet>
      )}
      {f && <LetterDialog draft={f} onClose={() => p(null)} />}
    </>
  );
}
