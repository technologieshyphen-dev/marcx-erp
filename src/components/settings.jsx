// Cards of the Settings page. Each card saves its own part, so a new setting is one more card in the list of SettingsPage.
import { CalendarDaysIcon, ClockIcon, EyeIcon, FileTextIcon, HashIcon, MailIcon, PlayIcon, PlusIcon, RocketIcon, SmartphoneIcon, TrashIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { KERALA_HOLIDAYS, leaveTypes, loadHolidays, officeTimes, removeHoliday, saveHoliday } from '../lib/attendance.js';
import { TODAY, addDays, fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { approvalMails, importOpen, isLive } from '../lib/live.js';
import { REPORTS, chosenReports } from '../lib/monthreport.js';
import { lastBuyNo, lastSaleNo, nextBuyName, nextSaleName, setBuySeries, setSaleSeries, withoutSheetNo } from '../lib/series.js';
import { BOTTOM_DEFAULT, NAV_FLAT } from '../nav.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { EmailCode } from './remove.jsx';
import { Badge, Button, Callout, Card, Empty, Field, Hint, Input, Modal, Segmented, Select, Sheet, Toggle, cx } from './ui.jsx';

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---- "Live" -------------------------------------------------------------------------------------------------------
function StartLive({ onClose }) {
  const { S, c, toast, syncNow, health } = useStore();
  const nav = useNavigate();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mail, setMail] = useState({ challenge: '', code: '' });
  const t = c.totalProfit();
  const wrong = Math.abs(t.difference) > 1;
  const go = async () => {
    setBusy(true);
    try {
      await api.live({ on: true, challenge: mail.challenge, code: mail.code });
      await syncNow();
      toast('“Live” is on. The full backup is in Google Drive');
      onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Switch “Live” on"
      sub="The real daily work starts. A full backup goes to Google Drive first."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={RocketIcon} disabled={!sure || wrong || busy || (health?.mail && mail.code.length !== 6)} onClick={go}>
            {busy ? 'Making the backup…' : 'Backup, then switch on'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 text-[14px]">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>New entries always get today’s date.</li>
          <li>A saved entry is changed or deleted only after “Approve” in the e-mail to {approvalMails(S).join(', ') || 'the company'}.</li>
          <li>The opening position ({inr(t.opening)} left after all this) becomes final.</li>
          <li>All December entries stay as they are.</li>
        </ul>
        {wrong ? (
          <Callout tone="neg" title={`The two ways of the total profit differ by ${inr(Math.abs(t.difference))}`} action={<Button size="sm" onClick={() => nav('/profit?t=total')}>Open</Button>}>
            Find the wrong entry first.
          </Callout>
        ) : (
          <Callout tone="ok" title={`Total profit till today ${inr(t.profit)}`}>
            Checked both ways: the same number.
          </Callout>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={sure} onChange={(e) => setSure(e.target.checked)} /> The December numbers are checked and right
        </label>
        {health?.mail && sure && !wrong && <EmailCode purpose="live" value={mail} onChange={setMail} disabled={busy} />}
      </div>
    </Modal>
  );
}
function StopLive({ onClose }) {
  const { toast, syncNow } = useStore();
  const [mail, setMail] = useState({ challenge: '', code: '' });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api.live({ on: false, reason, challenge: mail.challenge, code: mail.code });
      await syncNow();
      toast('“Live” is off');
      onClose();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Switch “Live” off"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={busy || reason.trim().length < 4 || mail.code.length !== 6} onClick={go}>
            {busy ? 'Working…' : 'Switch off'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Reason" required>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <EmailCode purpose="live" value={mail} onChange={setMail} disabled={reason.trim().length < 4} />
      </div>
    </Sheet>
  );
}
export function LiveCard() {
  const { S, act, user } = useStore();
  const [open, setOpen] = useState('');
  const [mail, setMail] = useState(S.settings.approvalMail || '');
  const live = S.settings.live;
  const on = isLive(S.settings);
  const owner = user.role === 'owner';
  const older = importOpen(S.settings);
  return (
    <Card title="Live" icon={PlayIcon} sub={on ? `On since ${fmtDateTime(live.at)}, by ${live.by}` : 'Off: dates can be chosen, and the owner and the admins can correct entries directly'} actions={<Badge tone={on ? 'ok' : 'muted'}>{on ? 'On' : 'Off'}</Badge>}>
      <div className="grid gap-4">
        {on ? (
          <p className="text-[13.5px]">
            New entries get today’s date. Changes and deletions wait for “Approve” in the e-mail. Backup of the start: <b>{live.backup || 'in Google Drive'}</b>
          </p>
        ) : (
          <p className="text-[13.5px]">Switch it on when December is checked. Until then nothing is locked.</p>
        )}
        {owner && (
          <div className="flex flex-wrap gap-2">
            {on ? (
              <>
                <Button
                  variant={older ? 'primary' : 'secondary'}
                  onClick={() =>
                    act(
                      (s) => {
                        if (older) delete s.settings.importUntil;
                        else s.settings.importUntil = new Date(Date.now() + 2 * 3600e3).toISOString();
                      },
                      { action: older ? 'Closed the book for older dates' : 'Allowed older dates for 2 hours', detail: '' },
                      older ? 'Only today again' : 'You can enter older dates for 2 hours',
                      older ? {} : { ask: { title: 'Allow older dates for 2 hours?', text: 'Only you can enter them. Each such entry is written into the audit log.', yes: 'Yes, allow' } }
                    )
                  }
                >
                  {older ? 'Close older dates now' : 'Allow older dates for 2 hours'}
                </Button>
                <Button variant="ghost" className="text-neg" onClick={() => setOpen('off')}>
                  Switch “Live” off
                </Button>
              </>
            ) : (
              <Button icon={RocketIcon} onClick={() => setOpen('on')}>
                Switch “Live” on
              </Button>
            )}
          </div>
        )}
        {older && <Callout tone="warn">Older dates are open till {fmtDateTime(S.settings.importUntil)}, only for the owner. Every such entry is written into the audit log.</Callout>}
        {owner && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Approval e-mails go to" className="min-w-[220px] flex-1" hint={`Now: ${approvalMails(S).join(', ') || 'nobody has an e-mail address yet'}`}>
              <Input type="email" value={mail} onChange={(e) => setMail(e.target.value)} placeholder="Company e-mail" />
            </Field>
            <Button
              variant="secondary"
              className="mb-6"
              icon={MailIcon}
              disabled={mail.trim() === (S.settings.approvalMail || '')}
              onClick={() =>
                act(
                  (s) => {
                    const m = mail.trim();
                    if (m && !MAIL.test(m)) throw new Error('This e-mail address looks wrong');
                    s.settings.approvalMail = m;
                  },
                  { action: 'Changed the approval e-mail', detail: mail.trim() || 'all admins' },
                  'Saved',
                  { ask: { title: 'Change where the approval e-mails go?', lines: [['From now on', mail.trim() || 'All owners and admins']], yes: 'Yes, change' } }
                )
              }
            >
              Save
            </Button>
          </div>
        )}
      </div>
      {open === 'on' && <StartLive onClose={() => setOpen('')} />}
      {open === 'off' && <StopLive onClose={() => setOpen('')} />}
    </Card>
  );
}

// ---- month report -------------------------------------------------------------------------------------------------
export function ReportSettingsCard() {
  const { S, act } = useStore();
  const nav = useNavigate();
  const now = S.settings.reports || {};
  const [f, setF] = useState({ list: chosenReports(S.settings), folder: now.folder || '', after: String(now.after ?? 0), mails: now.mails || '', off: !!now.off });
  const save = () =>
    act(
      (s) => {
        const bad = f.mails.split(/[,;\s]+/).filter(Boolean).find((m) => !MAIL.test(m));
        if (bad) throw new Error(`${bad} is not an e-mail address`);
        if (!f.list.length) throw new Error('Choose at least one report');
        s.settings.reports = { ...s.settings.reports, list: f.list.length === Object.keys(REPORTS).length ? [] : f.list, folder: f.folder.trim(), after: +f.after || 0, mails: f.mails.trim(), off: f.off };
      },
      { action: 'Changed the month report settings', detail: `${f.list.length} reports${f.off ? ', automatic saving off' : ''}` },
      'Saved',
      { ask: { title: 'Save the month report settings?', lines: [['Reports in the file', String(f.list.length)], ['Saved by itself', f.off ? 'No' : 'Yes'], ['Message to', f.mails.trim() || approvalMails(S).join(', ')]], yes: 'Yes, save' } }
    );
  return (
    <Card title="Month report" icon={FileTextIcon} sub="One PDF, one Excel and a full backup of every month, saved in Google Drive" actions={<Button size="sm" variant="secondary" onClick={() => nav('/reports?f=saved')}>Saved reports</Button>}>
      <div className="grid gap-4">
        <Toggle checked={!f.off} onChange={(v) => setF({ ...f, off: !v })} label="Save it by itself when the month is over" hint="With a message by e-mail and in Alerts. If it fails, the system tries again every night." />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Report day">
            <Select value={f.after} onChange={(e) => setF({ ...f, after: e.target.value })} options={[['0', 'The night after the last day'], ['1', 'One day later'], ['2', '2 days later'], ['3', '3 days later'], ['5', '5 days later'], ['10', '10 days later']]} />
          </Field>
          <Field label="Folder in Google Drive" hint="Empty: Reports">
            <Input value={f.folder} onChange={(e) => setF({ ...f, folder: e.target.value })} placeholder="Reports" />
          </Field>
          <Field label="Message goes to" hint={`Empty: ${approvalMails(S).join(', ')}. Several addresses with a comma`} className="sm:col-span-2">
            <Input value={f.mails} onChange={(e) => setF({ ...f, mails: e.target.value })} placeholder="name@gmail.com" />
          </Field>
        </div>
        <Field label="Reports in the file">
          <div className="grid gap-x-4 sm:grid-cols-2">
            {Object.entries(REPORTS).map(([id, label]) => (
              <label key={id} className="flex min-h-10 cursor-pointer items-center gap-3 text-[13.5px]">
                <input type="checkbox" className="h-5 w-5" checked={f.list.includes(id)} onChange={(e) => setF({ ...f, list: e.target.checked ? Object.keys(REPORTS).filter((x) => x === id || f.list.includes(x)) : f.list.filter((x) => x !== id) })} /> {label}
              </label>
            ))}
          </div>
        </Field>
        <Button className="justify-self-start" onClick={save}>
          Save
        </Button>
      </div>
    </Card>
  );
}

// ---- sale bill numbers ----------------------------------------------------------------------------------------------
export function BillNumberCard() {
  const { S, act, user } = useStore();
  const prefix = S.settings.saleNo?.prefix || 'MRC';
  const [f, setF] = useState({ prefix, next: '' });
  const last = lastSaleNo(S, f.prefix.toUpperCase());
  const next = f.next || String(last + 1);
  return (
    <Card title="Sale bill numbers" icon={HashIcon} sub={nextSaleName(S) ? `The next sale is ${nextSaleName(S)}` : 'Continues the numbers of your sheet'}>
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prefix" hint="2 to 5 letters">
            <Input value={f.prefix} maxLength={5} disabled={user.role !== 'owner'} className="font-mono uppercase" onChange={(e) => setF({ prefix: e.target.value.replace(/[^a-z]/gi, '').toUpperCase(), next: '' })} />
          </Field>
          <Field label="Next number" hint={last ? `Last used: ${f.prefix}-${last}` : 'Nothing used yet'}>
            <Input type="number" inputMode="numeric" min={last + 1} value={next} disabled={user.role !== 'owner'} onChange={(e) => setF({ ...f, next: e.target.value })} />
          </Field>
        </div>
        {user.role === 'owner' ? (
          <Button className="justify-self-start" disabled={`${f.prefix}-${next}` === nextSaleName(S)} onClick={async () => (await act((s) => setSaleSeries(s, { prefix: f.prefix, next }), { action: 'Changed the sale bill number', detail: `next ${f.prefix}-${next}` }, 'Saved', { ask: { title: 'Change the sale bill number?', lines: [['Next bill now', nextSaleName(S)], ['Next bill then', `${f.prefix}-${next}`, true]], text: 'Bills that are made keep their numbers.', word: 'CHANGE', yes: 'Yes, change the number' } })) && setF({ ...f, next: '' })}>
            Save
          </Button>
        ) : (
          <Hint>Only the owner can change it.</Hint>
        )}
        <Hint>One running number for GST bills and normal bills together. The same number is never given twice, and a cancelled bill keeps its number.</Hint>
      </div>
    </Card>
  );
}

// ---- purchase bill numbers ------------------------------------------------------------------------------------------
export function PurchaseNumberCard() {
  const { S, c, act, user } = useStore();
  const [v, setV] = useState('');
  const [open, setOpen] = useState(false);
  const last = lastBuyNo({ ...S, n: {} });
  const now = nextBuyName(S);
  const next = v || now.replace('MX-', '') || String(last + 1);
  const bare = withoutSheetNo(S);
  return (
    <Card title="Purchase bill numbers" icon={HashIcon} sub={now ? `The next purchase is ${now}` : 'Continues the numbers of your sheet'}>
      <div className="grid gap-3">
        <Field label="Next number" hint={last ? `Last used: MX-${last}` : 'Nothing used yet'}>
          <div className="flex items-center gap-2">
            <b className="font-mono text-[15px]">MX-</b>
            <Input type="number" inputMode="numeric" min={last + 1} aria-label="Next purchase number" value={next} disabled={user.role !== 'owner'} onChange={(e) => setV(e.target.value)} />
          </div>
        </Field>
        {user.role === 'owner' ? (
          <Button className="justify-self-start" disabled={`MX-${next}` === now} onClick={async () => (await act((s) => setBuySeries(s, next), { action: 'Changed the purchase bill number', detail: `next MX-${next}` }, 'Saved', { ask: { title: 'Change the purchase bill number?', lines: [['Next bill now', now], ['Next bill then', `MX-${next}`, true]], text: 'Bills that are made keep their numbers.', word: 'CHANGE', yes: 'Yes, change the number' } })) && setV('')}>
            Save
          </Button>
        ) : (
          <Hint>Only the owner can change it.</Hint>
        )}
        <Hint>Older bills show the number of the sheet, for example MX-442, with the old PB number in small letters. Type “mrc-442” in the remark of a bill to give it its sheet number.</Hint>
        {bare.length > 0 && (
          <div>
            <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
              {bare.length} bill{bare.length === 1 ? '' : 's'} without a sheet number
            </Button>
            {open && (
              <ul className="scroll-thin mt-2 max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line text-[12.5px]">
                {bare.map((p) => (
                  <li key={p.id} className="px-3 py-2">
                    <Link to={`/purchases?open=${encodeURIComponent(p.id)}`} className="font-semibold text-brand underline">{p.id}</Link> · {fmtDate(p.date)} · {c.C(p.contact).name}
                    <span className="block text-muted">{p.lines.map((u) => c.uname(c.U(u))).join(', ')}{p.status === 'cancelled' ? ' · cancelled' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

// ---- attendance, leave, holidays --------------------------------------------------------------------------------------
export function OfficeTimesCard() {
  const { S, act } = useStore();
  const [f, setF] = useState(officeTimes(S.settings));
  const [types, setTypes] = useState(() => leaveTypes(S.settings).map((t) => ({ ...t, days: t.days ?? '' })));
  const setT = (i, patch) => setTypes(types.map((t, n) => (n === i ? { ...t, ...patch } : t)));
  const save = () =>
    act(
      (s) => {
        if (!(f.start && f.grace && f.close) || f.start > f.grace || f.grace >= f.close) throw new Error('The times must follow each other: start, half day, closing');
        const list = types.filter((t) => String(t.name).trim()).map((t) => ({ id: t.id || String(t.name).trim(), name: String(t.name).trim(), paid: !!t.paid, days: t.days === '' ? '' : Math.max(0, +t.days || 0) }));
        if (!list.length) throw new Error('Keep at least one kind of leave');
        s.settings.attendance = { ...s.settings.attendance, start: f.start, grace: f.grace, close: f.close, countFrom: f.countFrom || '' };
        s.settings.leaveTypes = list;
      },
      { action: 'Changed office times and leave', detail: `${f.start}, half day after ${f.grace}, close ${f.close}${f.countFrom ? `, counts from ${f.countFrom}` : ''}` },
      'Saved',
      { ask: { title: 'Save the office times and leave?', lines: [['Office', `${f.start} to ${f.close}`], ['Half day after', f.grace], ['Counts for the salary', f.countFrom ? `from ${fmtDate(f.countFrom)}` : 'No'], ['Kinds of leave', types.filter((t) => String(t.name).trim()).map((t) => t.name).join(', ')]], warn: f.countFrom && !S.settings.attendance?.countFrom ? 'From this day an absent day is taken off the salary.' : '', yes: 'Yes, save' } }
    );
  return (
    <Card title="Office times and leave" icon={ClockIcon} sub="For check in, half days and the salary">
      <div className="grid gap-4">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Office starts">
            <Input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          </Field>
          <Field label="Half day after">
            <Input type="time" value={f.grace} onChange={(e) => setF({ ...f, grace: e.target.value })} />
          </Field>
          <Field label="Closes">
            <Input type="time" value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} />
          </Field>
        </div>
        <Field label="Attendance counts for the salary from" hint={f.countFrom ? 'From this day an absent day or a late half day is taken off the salary' : 'Empty: attendance is only written down, nothing is taken off yet'}>
          <Input type="date" className="max-w-[220px]" value={f.countFrom} onChange={(e) => setF({ ...f, countFrom: e.target.value })} />
        </Field>
        <div>
          <b className="mb-2 block text-[13px]">Kinds of leave</b>
          <ul className="grid gap-2">
            {types.map((t, i) => (
              <li key={t.id || i} className="flex flex-wrap items-center gap-2">
                <Input aria-label="Name of the leave" className="min-w-[140px] flex-1" value={t.name} onChange={(e) => setT(i, { name: e.target.value })} />
                <Segmented value={t.paid ? 'paid' : 'unpaid'} onChange={(v) => setT(i, { paid: v === 'paid' })} options={[['paid', 'Paid'], ['unpaid', 'Unpaid']]} className="w-40" />
                <Input aria-label="Days a year" type="number" min="0" className="!w-28" value={t.days} placeholder="days / year" disabled={!t.paid} onChange={(e) => setT(i, { days: e.target.value })} />
                <Button size="icon" variant="ghost" icon={TrashIcon} aria-label={`Remove ${t.name}`} onClick={() => setTypes(types.filter((_, n) => n !== i))} />
              </li>
            ))}
          </ul>
          <Button size="sm" variant="soft" className="mt-2" icon={PlusIcon} onClick={() => setTypes([...types, { id: '', name: '', paid: true, days: '' }])}>
            Another kind
          </Button>
        </div>
        <Button className="justify-self-start" onClick={save}>
          Save
        </Button>
      </div>
    </Card>
  );
}
export function HolidayCard({ readOnly }) {
  const { S, act } = useStore();
  const years = [...new Set([TODAY.slice(0, 4), ...Object.keys(KERALA_HOLIDAYS), ...(S.settings.holidays || []).map((h) => h.date.slice(0, 4))])].sort();
  const [year, setYear] = useState(years.includes('2027') && TODAY >= '2026-12-01' && TODAY < '2028-01-01' ? '2027' : TODAY.slice(0, 4));
  const [f, setF] = useState({ date: '', name: '', kind: 'office' });
  const list = (S.settings.holidays || []).filter((h) => h.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date));
  const known = KERALA_HOLIDAYS[year] || [];
  const missing = known.filter(([d]) => !list.some((h) => h.date === d)).length;
  return (
    <Card title="Holidays" icon={CalendarDaysIcon} sub="Nobody is absent on these days" actions={<Segmented value={year} onChange={setYear} options={years.map((y) => [y, y])} className="w-40" />}>
      <div className="grid gap-4">
        {!readOnly && missing > 0 && (
          <Callout tone="info" title={`Kerala holidays ${year}`} action={<Button size="sm" onClick={() => act((s) => loadHolidays(s, year), { action: `Added the Kerala holidays ${year}`, detail: `${missing} days` }, 'Holidays added', { ask: { title: `Add ${missing} Kerala holidays of ${year}?`, text: 'Nobody is absent on these days. You can remove the ones on which you work.', yes: 'Yes, add them' } })}>Add {missing}</Button>}>
            The public holidays of the Government of Kerala. Remove the ones on which you work.
          </Callout>
        )}
        {list.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {list.map((h) => (
              <li key={h.date} className={cx('flex min-h-12 items-center gap-3 px-3.5 py-2 text-[13.5px]', h.date < TODAY && 'text-muted')}>
                <span className="num w-24 shrink-0">{fmtDate(h.date)}</span>
                <span className="min-w-0 flex-1">
                  <b>{h.name}</b>
                  {h.moon && <span className="block text-[12px] text-muted">Depends on the moon, can move by a day</span>}
                </span>
                {h.kind === 'office' && <Badge>Our own</Badge>}
                {!readOnly && <Button size="icon-sm" variant="ghost" className="min-h-9 min-w-9" icon={TrashIcon} aria-label={`Remove ${h.name}`} onClick={() => act((s) => removeHoliday(s, h.date), { action: 'Removed a holiday', ref: h.name, detail: h.date }, 'Removed', { ask: { title: `Remove ${h.name}, ${fmtDate(h.date)}?`, text: 'Then it is a working day.', yes: 'Yes, remove it' } })} />}
              </li>
            ))}
          </ul>
        ) : (
          <Empty text={`No holidays for ${year} yet`} />
        )}
        {!readOnly && (
          <div className="grid items-end gap-3 sm:grid-cols-[170px_1fr_auto]">
            <Field label="Day">
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
            </Field>
            <Field label="Holiday of the office">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Office closed" />
            </Field>
            <Button icon={PlusIcon} disabled={!f.date || !f.name.trim()} onClick={async () => (await act((s) => saveHoliday(s, f), { action: 'Added a holiday', ref: f.name, detail: f.date }, 'Holiday added', { ask: { title: `Add ${f.name.trim()}, ${fmtDate(f.date)}?`, text: 'Nobody is absent on this day.', yes: 'Yes, add it' } })) && setF({ date: addDays(f.date, 1), name: '', kind: 'office' })}>
              Add
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

// ---- who sees what, bottom menu -----------------------------------------------------------------------------------------
export function VisibilityCard() {
  const { S, act, user } = useStore();
  const owner = user.role === 'owner';
  return (
    <Card title="Who sees what" icon={EyeIcon} sub="Decided by the role in Users & roles, never by a name">
      <div className="grid gap-3">
        <ul className="grid gap-1.5 text-[13.5px]">
          <li><b>Owner and admins</b> see old purchase rates, sold prices, buyers and the profit.</li>
          <li><b>Staff</b> see only their own work: their purchases, their money, and the purchase price list.</li>
          <li>The staff profit report is for the owner.</li>
        </ul>
        <Toggle
          checked={!!S.settings.staffProfitPartners}
          disabled={!owner}
          onChange={(v) => owner && act((s) => void (s.settings.staffProfitPartners = v), { action: 'Changed who sees what', ref: 'Staff profit report for admins', detail: v ? 'on' : 'off' }, 'Saved', { ask: { title: v ? 'Show admins the staff profit report?' : 'Hide the staff profit report from admins?', yes: 'Yes' } })}
          label="Admins see the staff profit report"
          hint="Off: only the owner"
        />
      </div>
    </Card>
  );
}
export function BottomPagesCard() {
  const { S, act } = useStore();
  const [list, setList] = useState(() => {
    const l = S.settings.bottomNav?.length === BOTTOM_DEFAULT.length ? S.settings.bottomNav : BOTTOM_DEFAULT;
    return [...l];
  });
  const pages = NAV_FLAT.map((n) => [n.to, n.label]);
  const twice = new Set(list).size < list.length;
  return (
    <Card title="Bottom bar on the phone" icon={SmartphoneIcon} sub="Three pages, the + in the centre, two pages and More">
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {list.map((to, i) => (
            <Field key={i} label={i < 3 ? `Left ${i + 1}` : `Right ${i - 2}`}>
              <Select value={to} onChange={(e) => setList(list.map((x, n) => (n === i ? e.target.value : x)))} options={pages} />
            </Field>
          ))}
        </div>
        {twice && <Hint>Choose five different pages.</Hint>}
        <Button
          className="justify-self-start"
          disabled={twice}
          onClick={() =>
            act(
              (s) => {
                s.settings.bottomNav = list;
              },
              { action: 'Changed the bottom bar', detail: list.join(' ') },
              'Saved',
              { ask: { title: 'Change the bottom bar for everybody?', lines: [list.map((to) => NAV_FLAT.find((n) => n.to === to)?.label).join(' · ')], yes: 'Yes, change it' } }
            )
          }
        >
          Save
        </Button>
        <Hint>A login that cannot open one of these pages sees another page it can open, so the + stays in the centre.</Hint>
      </div>
    </Card>
  );
}
