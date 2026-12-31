import { CheckIcon, Settings2Icon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CheckCard, DayList, MARK, MyLeave } from '../components/attendance.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, Modal, PageHeader, PeriodChip, Segmented, Sheet, Stat, cx } from '../components/ui.jsx';
import { isAdmin } from '../lib/access.js';
import { attendanceOf, correctAttendance, dayOf, decideLeave, officeTimes } from '../lib/attendance.js';
import { isLive } from '../lib/live.js';
import { TODAY, clock, fmtDate } from '../lib/format.js';
import { periodName, periodSpan } from '../lib/periods.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';

function CorrectSheet({ st, day, onClose }) {
  const { S, act, user } = useStore();
  const change = useChange();
  const [f, setF] = useState({ in: day.in, out: day.auto ? '' : day.out, mark: '', reason: '' });
  const args = { staff: st.id, date: day.date, ...f };
  const words = { action: 'Corrected attendance', ref: `${st.name} · ${fmtDate(day.date)}`, detail: `${f.in || 'no time'}–${f.out || 'no time'}${f.mark ? ` · ${MARK[f.mark][0]}` : ''} · ${f.reason}` };
  const save = async () => (isLive(S.settings) && (S.attendance || []).some((a) => a.staff === st.id && a.date === day.date) ? await change('correctAttendance', args, { ref: words.ref, summary: words.detail }) : await act((s) => correctAttendance(s, args, user), words, 'Corrected', { ask: { title: 'Correct this day?', lines: [words.ref, words.detail], yes: 'Yes, correct it' } })) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={`${st.name}, ${fmtDate(day.date)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={f.reason.trim().length < 4} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Check in">
            <Input type="time" value={f.in} onChange={(e) => setF({ ...f, in: e.target.value })} />
          </Field>
          <Field label="Check out">
            <Input type="time" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} />
          </Field>
        </div>
        <Field label="Count this day as">
          <Segmented value={f.mark} onChange={(mark) => setF({ ...f, mark })} options={[['', 'By the times'], ['present', 'Present'], ['half', 'Half'], ['absent', 'Absent']]} />
        </Field>
        <Field label="Reason" required hint="Kept in the log">
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Forgot to check in" />
        </Field>
      </div>
    </Sheet>
  );
}

export function LeaveRequests() {
  const { S, c, act, user } = useStore();
  const [no, setNo] = useState(null);
  const [why, setWhy] = useState('');
  const groups = Object.values(
    (S.leaves || []).filter((l) => l.status === 'asked').reduce((a, l) => {
      (a[l.group] ||= { ...l, days: 0 }).days += +l.days;
      if ((l.to || l.date) > (a[l.group].to || a[l.group].date)) a[l.group].to = l.to;
      return a;
    }, {})
  );
  if (!groups.length || !isAdmin(user)) return null;
  const decide = (g, approve, comment = '') => act((s) => decideLeave(s, { group: g.group, approve, comment }, user), { action: approve ? 'Approved leave' : 'Rejected leave', ref: c.staffName(g.staff), detail: `${fmtDate(g.date)} · ${g.days} day(s) · ${g.type}${comment ? ` · ${comment}` : ''}` }, approve ? 'Leave approved' : 'Rejected', { ask: { title: `${approve ? 'Approve' : 'Reject'} the leave of ${c.staffName(g.staff)}?`, lines: [['From', fmtDate(g.date)], ['Days', String(g.days)], ['Kind', g.type], comment && ['Remark', comment]], yes: approve ? 'Yes, approve' : 'Yes, reject' } });
  return (
    <Card title="Leave requests" sub="Approve or reject">
      <ul className="divide-y divide-line rounded-xl border border-line">
        {groups.map((g) => (
          <li key={g.group} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
            <span className="min-w-0 flex-1 text-[13.5px]">
              <b>{c.staffName(g.staff)}</b>, {fmtDate(g.date)}{g.to && g.to !== g.date ? ` to ${fmtDate(g.to)}` : ''}
              <span className="block text-[12.5px] text-muted">{[`${g.days} day${g.days === 1 ? '' : 's'}`, g.type, g.note].filter(Boolean).join(' · ')}</span>
            </span>
            <Button size="sm" variant="secondary" icon={XIcon} onClick={() => (setNo(g), setWhy(''))}>
              Reject
            </Button>
            <Button size="sm" variant="ok" icon={CheckIcon} onClick={() => decide(g, true)}>
              Approve
            </Button>
          </li>
        ))}
      </ul>
      {no && (
        <Sheet open onClose={() => setNo(null)} title={`Reject the leave of ${c.staffName(no.staff)}`} footer={<><Button variant="secondary" onClick={() => setNo(null)}>Cancel</Button><Button variant="danger" disabled={why.trim().length < 2} onClick={() => decide(no, false, why) && setNo(null)}>Reject</Button></>}>
          <Field label="Why is it not possible?" required>
            <Input value={why} onChange={(e) => setWhy(e.target.value)} />
          </Field>
        </Sheet>
      )}
    </Card>
  );
}

export function AttendancePage() {
  const { S, c, user, month } = useStore();
  const nav = useNavigate();
  const [open, setOpen] = useState('');
  const [fix, setFix] = useState(null);
  const o = officeTimes(S.settings);
  if (user.role === 'staff') {
    const me = c.byId(S.staff, user.staffId);
    if (!me) return <Empty text="Your login is not linked to a staff member yet. Ask the owner." />;
    const sheet = attendanceOf(S, me, month);
    return (
      <>
        <PageHeader title="My attendance" ml="Ente haajar" sub={`${periodName(month)}, ${periodSpan(month, c.RULES)}`} />
        <CheckCard />
        <PeriodChip />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Present" value={sheet.present} tone="ok" />
          <Stat label="Half days" value={sheet.half} tone="warn" />
          <Stat label="Leave" value={sheet.leave} tone="accent" />
          <Stat label="Absent" value={sheet.absent} tone="neg" />
        </div>
        <MyLeave />
        <Card title="Day by day">
          <DayList sheet={sheet} />
        </Card>
      </>
    );
  }
  const staff = c.activeStaff().filter((s) => !s.left || s.left >= c.pRange(month).start);
  const rows = staff.map((st) => ({ st, sheet: attendanceOf(S, st, month), now: dayOf(S, st, TODAY), line: c.payrollLine(st, month) }));
  const shown = rows.find((r) => r.st.id === open);
  const admin = isAdmin(user);
  const linked = new Set((S.users || []).filter((u) => u.active && u.staffId).map((u) => u.staffId));
  return (
    <>
      <PageHeader
        title="Attendance"
        sub={`Office ${clock(o.start)} to ${clock(o.close)}. After ${clock(o.grace)} it is half a day. Who forgets to check out is checked out at ${clock(o.close)}.`}
        actions={
          admin && (
            <Button variant="secondary" icon={Settings2Icon} onClick={() => nav('/settings#attendance')}>
              Office times and holidays
            </Button>
          )
        }
      />
      <CheckCard />
      {admin && !o.countFrom && (
        <Callout tone="warn" title="Absent days are not taken off the salary yet" action={<Button size="sm" onClick={() => nav('/settings#attendance')}>Set the first day</Button>}>
          Staff can check in now. When all of them do it every day, set from which day it counts for the salary.
        </Callout>
      )}
      <LeaveRequests />
      <Card title="Today" sub={fmtDate(TODAY)}>
        {rows.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => (
              <li key={r.st.id}>
                <button type="button" onClick={() => setOpen(r.st.id)} className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line px-3.5 py-2 text-left hover:border-brand/40">
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px]">{r.st.name}</b>
                    <span className="block text-[12px] text-muted">{r.now.in ? `In ${clock(r.now.in)}${r.now.out ? `, out ${clock(r.now.out)}` : ''}` : linked.has(r.st.id) ? 'No check in yet' : 'No login yet'}</span>
                  </span>
                  {MARK[r.now.mark][0] && <Badge tone={MARK[r.now.mark][1]}>{MARK[r.now.mark][0]}</Badge>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty text="Add the staff in Payroll first" />
        )}
      </Card>
      <PeriodChip />
      <Card title={`Attendance sheet of ${periodName(month)}`} sub="Tap a person to see every day">
        <DataTable
          exportName={`attendance-${month}`}
          rows={rows}
          rowKey={(r) => r.st.id}
          onRow={(r) => setOpen(r.st.id)}
          columns={[
            { key: 'n', label: 'Staff', mobile: 'title', render: (r) => <b>{r.st.name}</b> },
            { key: 'p', label: 'Present', num: true, render: (r) => r.sheet.present },
            { key: 'h', label: 'Half days', num: true, render: (r) => r.sheet.half },
            { key: 'l', label: 'Leave', num: true, render: (r) => r.sheet.leave },
            { key: 'a', label: 'Absent', num: true, render: (r) => <span className={cx(r.sheet.absent && 'font-bold text-neg')}>{r.sheet.absent}</span> },
            { key: 'f', label: 'Holidays', num: true, render: (r) => r.sheet.holidays },
            { key: 'c', label: 'Days off the salary', num: true, mobile: 'amount', render: (r) => (r.line.inactive ? '' : r.line.unpaidLeave || 0) },
          ]}
        />
        <Hint className="mt-2">Paid leave and holidays are not taken off. Unpaid leave, absent days and late half days are, in Payroll.</Hint>
      </Card>
      {shown && (
        <Modal open onClose={() => setOpen('')} title={shown.st.name} sub={`${periodName(month)}${admin ? '. Tap a day to correct it' : ''}`}>
          <DayList sheet={shown.sheet} onDay={admin ? (d) => setFix(d) : null} />
        </Modal>
      )}
      {fix && shown && <CorrectSheet st={shown.st} day={fix} onClose={() => setFix(null)} />}
    </>
  );
}
