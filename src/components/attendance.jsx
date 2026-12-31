// Attendance pieces: the Check in / Check out card, one month of days, asking for leave.
import { CalendarPlusIcon, LogInIcon, LogOutIcon } from 'lucide-react';
import { useState } from 'react';
import { askLeave, dayOf, leaveBalance, leaveTypes, officeTimes, withdrawLeave, workDays } from '../lib/attendance.js';
import { TODAY, clock, fmtDate } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { Badge, Button, Card, Field, Hint, Input, Segmented, Select, Sheet, cx } from './ui.jsx';

export const MARK = {
  present: ['Present', 'ok', 'P'],
  half: ['Half day', 'warn', '½'],
  absent: ['Absent', 'neg', 'A'],
  leave: ['Leave', 'accent', 'L'],
  holiday: ['Holiday', 'brand', 'H'],
  off: ['Weekly off', 'muted', '–'],
  open: ['Not in yet', 'muted', '…'],
  none: ['', 'muted', ''],
};
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });

/** Big button for the person who is signed in. The time is the server's. */
export function CheckCard() {
  const { S, c, user, toast, syncNow } = useStore();
  const [busy, setBusy] = useState(false);
  const st = c.byId(S.staff, user.staffId);
  if (!st || st.office) return null;
  const o = officeTimes(S.settings);
  const d = dayOf(S, st, TODAY);
  const press = async (action) => {
    setBusy(true);
    try {
      const { record } = await api.attendance(action);
      await syncNow();
      toast(action === 'in' ? `Checked in at ${clock(record.in)}` : `Checked out at ${clock(record.out)}`);
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  const text = !d.in ? (d.holiday ? `Holiday today: ${d.holiday.name}` : d.off ? 'Weekly day off' : d.leave >= 1 ? 'You are on leave today' : `Office from ${clock(o.start)}. After ${clock(o.grace)} it counts as half a day.`) : d.out ? `In ${clock(d.in)}, out ${clock(d.out)}${d.auto ? ' (checked out by the system)' : ''}` : `In since ${clock(d.in)}${d.mark === 'half' ? '. Half day, because it was after ' + clock(o.grace) : ''}`;
  return (
    <section aria-label="Attendance today" className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-[15.5px] font-bold">Attendance today</h2>
        <p className="mt-0.5 text-[13.5px] text-muted">{text}</p>
      </div>
      {!d.in ? (
        <Button size="lg" variant="ok" icon={LogInIcon} disabled={busy} onClick={() => press('in')} className="w-full sm:w-auto sm:min-w-[170px]">
          {busy ? 'Saving…' : 'Check in'}
        </Button>
      ) : !d.out ? (
        <Button size="lg" icon={LogOutIcon} disabled={busy} onClick={() => press('out')} className="w-full sm:w-auto sm:min-w-[170px]">
          {busy ? 'Saving…' : 'Check out'}
        </Button>
      ) : (
        <Badge tone={MARK[d.mark][1]} className="!text-[13px]">
          {MARK[d.mark][0]}
        </Badge>
      )}
    </section>
  );
}

/** Every day of one month for one person. onDay: the owner or an admin correct a day. */
export function DayList({ sheet, onDay }) {
  const list = sheet.days.filter((d) => d.date <= TODAY || ['leave', 'holiday'].includes(d.mark)).reverse(); // the newest day first
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {list.map((d) => {
        const Tag = onDay && d.date <= TODAY ? 'button' : 'div';
        return (
          <li key={d.date}>
            <Tag {...(Tag === 'button' ? { type: 'button', onClick: () => onDay(d) } : {})} className={cx('flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left text-[13.5px]', Tag === 'button' && 'hover:bg-brand-soft/40')}>
              <span className="w-24 shrink-0">
                <b className="block">{fmtDate(d.date).slice(0, 6)}</b>
                <span className="text-[12px] text-muted">{day(d.date)}</span>
              </span>
              <span className="min-w-0 flex-1 text-[13px]">
                {d.in ? `${clock(d.in)} – ${clock(d.out) || '…'}${d.auto ? ' (system)' : ''}` : d.holiday?.name || (d.mark === 'leave' ? d.leaveType : '')}
                {d.by && <span className="block text-[12px] text-muted">Corrected by {d.by}: {d.note}</span>}
              </span>
              {MARK[d.mark][0] && <Badge tone={MARK[d.mark][1]}>{MARK[d.mark][0]}</Badge>}
            </Tag>
          </li>
        );
      })}
    </ul>
  );
}

export function AskLeaveSheet({ onClose }) {
  const { S, user, act, c } = useStore();
  const types = leaveTypes(S.settings);
  const [f, setF] = useState({ from: TODAY, to: TODAY, half: false, type: types[0].id, note: '' });
  const last = f.half ? f.from : f.to;
  const days = f.from && last >= f.from ? workDays(S.settings, f.from, last).length : 0;
  const left = leaveBalance(S, user.staffId).find((t) => t.id === f.type);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Ask for leave"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!days} onClick={() => act((s) => askLeave(s, { ...f, staff: user.staffId }), { action: 'Asked for leave', ref: c.staffName(user.staffId), detail: `${fmtDate(f.from)}${last !== f.from ? ` to ${fmtDate(last)}` : ''} · ${f.type}` }, 'Sent. The owner decides') && onClose()}>
            Send
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Segmented value={f.half ? 'half' : 'full'} onChange={(v) => setF({ ...f, half: v === 'half' })} options={[['full', 'Whole days'], ['half', 'Half a day']]} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.half ? 'Day' : 'First day'}>
            <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} />
          </Field>
          {!f.half && (
            <Field label="Last day">
              <Input type="date" min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
            </Field>
          )}
        </div>
        <Field label="Kind of leave" hint={left?.left != null ? `${left.left} of ${left.days} days left this year` : left && !left.paid ? 'Taken off the salary' : ''}>
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={types.map((t) => [t.id, t.name])} />
        </Field>
        <Field label="Why">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <Hint>{f.half ? 'Half a day' : `${days} working day${days === 1 ? '' : 's'}`}. Sundays and holidays are not counted.</Hint>
      </div>
    </Sheet>
  );
}

const STATE = { asked: ['Waiting', 'warn'], ok: ['Approved', 'ok'], rejected: ['Not possible', 'neg'], withdrawn: ['Taken back', 'muted'] };
export function MyLeave() {
  const { S, user, act, c } = useStore();
  const [ask, setAsk] = useState(false);
  const mine = (S.leaves || []).filter((l) => l.staff === user.staffId).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Card title="My leave" actions={<Button size="sm" icon={CalendarPlusIcon} onClick={() => setAsk(true)}>Ask for leave</Button>}>
      <div className="mb-3 flex flex-wrap gap-2">
        {leaveBalance(S, user.staffId).map((t) => (
          <Badge key={t.id} tone={t.paid ? 'brand' : 'muted'}>
            {t.name}: {t.used} taken{t.left != null ? `, ${t.left} left` : ''}
          </Badge>
        ))}
      </div>
      {mine.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {mine.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[13.5px]">
              <span className="min-w-0 flex-1">
                <b>{fmtDate(l.date)}{l.to && l.to !== l.date ? ` to ${fmtDate(l.to)}` : ''}</b>
                <span className="block text-[12px] text-muted">{[`${l.days} day${+l.days === 1 ? '' : 's'}`, l.type, l.note, l.comment && `“${l.comment}”`].filter(Boolean).join(' · ')}</span>
              </span>
              <Badge tone={STATE[l.status || 'ok'][1]}>{STATE[l.status || 'ok'][0]}</Badge>
              {l.status === 'asked' && (
                <Button size="sm" variant="ghost" onClick={() => act((s) => withdrawLeave(s, l.group), { action: 'Took back a leave request', ref: c.staffName(l.staff), detail: fmtDate(l.date) }, 'Taken back')}>
                  Take back
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Hint>No leave yet.</Hint>
      )}
      {ask && <AskLeaveSheet onClose={() => setAsk(false)} />}
    </Card>
  );
}
