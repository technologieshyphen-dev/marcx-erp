import { ArrowDownToLineIcon, BadgeIndianRupeeIcon, CalendarCheckIcon, CheckIcon, FileSpreadsheetIcon, FileTextIcon, HandCoinsIcon, LockOpenIcon, MailIcon, PencilIcon, PlusIcon, RotateCcwClockIcon, ScrollTextIcon, UserIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccountField, startVia } from '../components/money.jsx';
import { FileButtons } from '../components/capture.jsx';
import { SharePdfButton } from '../components/receipts.jsx';
import { useRemove } from '../components/remove.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, Modal, PageHeader, PeriodChip, PeriodTag, PromptDialog, Segmented, Select, Sheet, Stat, cx } from '../components/ui.jsx';
import { useNavigate, useSearchParams } from 'react-router';
import { EntryDate } from '../components/entry.jsx';
import { salaryPaid } from '../lib/salary.js';
import { can, canAdd, isAdmin, isOwnOnly, teamsOf } from '../lib/access.js';
import { addAdvance, approveSalaries, checkSalaryRows, importSalaries, payAllSalaries, paySalary, reopenSalary, saveSalarySheet, saveStaff, setAttendance } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { HOW } from '../lib/money.js';
import { PAYSLIP_WORDS, payslipLines } from '../lib/payslip.js';
import { periodName, periodShort, periodSpan, shiftPeriod } from '../lib/periods.js';
import { downloadXlsx, readXlsx } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { api, downloadPdf, fileUrl, prepareFile, uploadFile } from '../sync/client.js';

const periodOptions = (e, t, n = 2) => Array.from({ length: n * 2 + 1 }, (_, r) => shiftPeriod(t, r - n)).map((t) => [t, `${periodShort(t)} · ${periodSpan(t, e.RULES)}`]);
const STATE = { draft: ['Draft', 'muted'], approved: ['Approved', 'brand'], paid: ['Paid', 'ok'], part: ['Part paid', 'warn'] };
/** Draft → Approved → Paid */
const stateOf = (l) => (l.state !== 'approved' ? 'draft' : l.net < 0.5 || l.balance < 0.5 ? 'paid' : l.paid > 0 ? 'part' : 'approved');

/** Round photo of a staff member, or a sign for "no photo". */
function StaffPhoto({ staff, size = 'h-10 w-10' }) {
  const [src, setSrc] = useState('');
  const id = staff.photo?.id;
  useEffect(() => {
    if (!id) return setSrc('');
    let alive = true;
    let url = '';
    fileUrl(id)
      .then((u) => (alive ? setSrc((url = u)) : URL.revokeObjectURL(u)))
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return <span className={cx('grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface2 ring-1 ring-line', size)}>{src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <UserIcon className="h-1/2 w-1/2 text-muted" />}</span>;
}

/** Staff profile: person, salary, incentive rule, where the salary is paid to, photo, active or left. */
function StaffForm({ staff, onClose }) {
  const { S, act, c, month, toast } = useStore();
  const [f, setF] = useState(() =>
    staff
      ? { ...staff, ...c.salaryAt(staff, month), team: staff.team || '', payTo: { upi: '', bank: '', account: '', ifsc: '', ...staff.payTo }, openingAdvance: staff.openingAdvance || '', effectiveFrom: month }
      : { name: '', phone: '', designation: '', team: '', email: '', joined: TODAY, basic: '', allow: '', other: '', target: '', rate: '', profitPct: '', bonus: '', payTo: { upi: '', bank: '', account: '', ifsc: '' }, idno: '', left: '', openingAdvance: '', effectiveFrom: c.curPeriod() }
  );
  const [busy, setBusy] = useState(false);
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const pay = (x) => set({ payTo: { ...f.payTo, ...x } });
  const num = (k, label, hint, className) => (
    <Field label={label} hint={hint} className={className}>
      <Input type="number" inputMode="decimal" value={f[k]} placeholder="0" onChange={(e) => set({ [k]: e.target.value })} />
    </Field>
  );
  const photo = async ([file]) => {
    setBusy(true);
    try {
      set({ photo: await uploadFile({ target: { kind: 'staff', staff: staff?.id || '' }, file: await prepareFile(file) }) });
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
      title={staff ? staff.name : 'Add staff'}
      sub="A salary change counts from the month you choose. Earlier months keep the old salary."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={async () => await act((s) => saveStaff(s, f), { action: staff ? 'Edited staff / salary' : 'Added staff', ref: f.name, detail: `from ${f.effectiveFrom}: basic ${inr(+f.basic || 0)}, allowance ${inr(+f.allow || 0)}` }, 'Staff saved', { ask: { title: staff ? `Change ${staff.name}?` : `Add ${f.name} to the staff?`, lines: [['Salary', inr((+f.basic || 0) + (+f.allow || 0) + (+f.other || 0)), true], ['From the month', periodName(f.effectiveFrom)]], yes: 'Yes, save' } }) && onClose()}>
            Save staff
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <StaffPhoto staff={f} size="h-16 w-16" />
          <FileButtons compact multiple={false} accept="image/*" busy={busy} onFiles={photo} uploadLabel={busy ? 'Saving…' : 'Choose photo'} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" required className="col-span-2">
            <Input value={f.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Mobile" hint="Can be added later">
            <Input inputMode="numeric" value={f.phone} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
          </Field>
          <Field label="E-mail" hint="The salary slip and the advance slip go here" className="col-span-2">
            <Input type="email" inputMode="email" autoCapitalize="none" value={f.email || ''} onChange={(e) => set({ email: e.target.value })} placeholder="name@gmail.com" />
          </Field>
          <Field label="Role">
            <Input value={f.designation} onChange={(e) => set({ designation: e.target.value })} placeholder="Purchase executive" />
          </Field>
          <Field label="Team">
            <Select value={f.team} onChange={(e) => set({ team: e.target.value })} options={[['', 'No team'], ...teamsOf(S.settings).map((t) => [t.id, t.name])]} />
          </Field>
          <Field label="Joined on">
            <Input type="date" value={f.joined} onChange={(e) => set({ joined: e.target.value })} />
          </Field>
        </div>
        <section className="grid grid-cols-2 gap-3 rounded-2xl bg-surface2 p-3.5">
          <b className="col-span-2 text-[13px]">Monthly salary</b>
          <Field label="Counts from" className="col-span-2">
            <Select value={f.effectiveFrom} onChange={(e) => set({ effectiveFrom: e.target.value })} options={periodOptions(c, c.curPeriod(), 3)} />
          </Field>
          {num('basic', 'Basic')}
          {num('allow', 'Allowance')}
          <b className="col-span-2 mt-1 text-[13px]">Incentive</b>
          {num('target', 'Target: items to buy', 'The incentive starts above it')}
          {num('rate', '₹ for each item above the target')}
          {num('profitPct', '% of the profit on their items')}
          {num('bonus', 'Fixed bonus every month')}
        </section>
        <section className="grid grid-cols-2 gap-3">
          <b className="col-span-2 text-[13px]">Salary is paid to</b>
          <Field label="UPI ID" className="col-span-2">
            <Input value={f.payTo.upi} onChange={(e) => pay({ upi: e.target.value })} placeholder="name@okhdfcbank" />
          </Field>
          <Field label="Bank">
            <Input value={f.payTo.bank} onChange={(e) => pay({ bank: e.target.value })} />
          </Field>
          <Field label="IFSC">
            <Input value={f.payTo.ifsc} className="font-mono" onChange={(e) => pay({ ifsc: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Account number" className="col-span-2">
            <Input inputMode="numeric" value={f.payTo.account} className="font-mono" onChange={(e) => pay({ account: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="ID number (optional)" hint="Only the last 4 digits of an Aadhaar number are kept">
            <Input value={f.idno || ''} onChange={(e) => set({ idno: e.target.value })} />
          </Field>
          {num('openingAdvance', 'Advance before the books began', 'Taken off the first salaries')}
        </section>
        <section className="grid gap-3">
          <Segmented value={f.left ? 'left' : 'active'} onChange={(v) => set({ left: v === 'left' ? TODAY : '' })} options={[['active', 'Active'], ['left', 'Left the company']]} />
          {f.left && (
            <Field label="Last working day" required>
              <Input type="date" value={f.left} onChange={(e) => set({ left: e.target.value })} />
            </Field>
          )}
        </section>
        {staff?.history?.length > 0 && (
          <div>
            <b className="mb-2 flex items-center gap-1.5 text-[13px]">
              <RotateCcwClockIcon className="h-4 w-4" /> Salary history
            </b>
            <ul className="divide-y divide-line rounded-xl border border-line text-[13px]">
              {staff.history
                .slice()
                .reverse()
                .map((h) => (
                  <li key={h.from} className="flex justify-between gap-3 px-3 py-2">
                    <span>
                      From <b>{periodName(h.from)}</b>
                    </span>
                    <span className="num">{inr(h.basic + h.allow + (h.other || 0))}</span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

function AdvanceForm({ onClose, staff }) {
  let { act, S, c, user } = useStore();
  let [i, a] = useState({
    staff: staff || '',
    amount: '',
    date: TODAY,
    ...startVia(S, user, 'expense'),
    periodOverride: '',
    note: '',
  });
  let o = c.pDate(i.date);
  let who = c.byId(S.staff, i.staff);
  let line = who && c.payrollLine(who, i.periodOverride || o);
  // what is still to pay of this month's salary, before this advance
  let left = line && !line.inactive ? line.balance : 0;
  let over = who ? Math.max(0, (+i.amount || 0) - left) : 0;
  let dues = line?.owes || line?.carryOut || 0;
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
            onClick={async () =>
              await act(
                (e) => addAdvance(e, i),
                {
                  action: 'Gave salary advance',
                  detail: `${c.staffName(i.staff)} ${inr(i.amount)}${i.periodOverride ? ` → ${i.periodOverride}` : ''}`,
                },
                'Advance saved', { ask: { title: `Give ${c.staffName(i.staff)} an advance?`, amount: +i.amount, lines: [['Staff', c.staffName(i.staff)], ['Amount', inr(+i.amount || 0), true], ['Paid by', c.acctOf(i)], ['Date', fmtDate(i.date)]], text: 'It is taken off the next salary. The profit goes down today.' } }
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
            options={[['', 'Choose staff'], ...c.activeStaff().filter((e) => !e.left || e.left >= TODAY).map((e) => [e.id, e.name])]}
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
        <EntryDate value={i.date} onChange={(date) => a({ ...i, date })} />
        <AccountField label="Paid by" use="expense" acct={i.acct} mode={i.mode} onChange={(v) => a({ ...i, ...v })} />
        <Field
          label="Taken off in"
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
      <div className="mt-3 grid gap-3">
        {who && (
          <p className="rounded-xl bg-surface2 px-3.5 py-2.5 text-[13.5px]">
            Salary still to pay to {who.name} this month: <b className="num">{inr(left)}</b>
            {dues > 0.5 && <b className="block text-neg">Owes {inr(dues)} already</b>}
          </p>
        )}
        {over > 0.5 && (
          <Callout tone="warn" title="More than the salary still to pay this month">
            {inr(over)} will be taken off the next salary.
          </Callout>
        )}
        <Hint>An advance is a part of the salary. The profit goes down on the day the money is paid.</Hint>
      </div>
    </Sheet>
  );
}
/** Salary day of one person in one step: the month is closed for them and the rest of the salary is paid. */
function SalaryPaidSheet({ line, onClose }) {
  const { S, act, user, c } = useStore();
  const [f, setF] = useState({ date: TODAY, ...startVia(S, user, 'salary') });
  const rest = Math.max(0, line.net - line.paid);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Salary paid: ${line.st.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" icon={BadgeIndianRupeeIcon} onClick={async () => await act((s) => salaryPaid(s, { staff: line.st.id, period: line.p, ...f }, user), { action: 'Salary paid', ref: line.st.name, detail: `${line.p} · ${inr(line.earned)} · paid now ${inr(rest)}` }, `Salary of ${line.st.name} closed for ${periodName(line.p)}`, { ask: { title: rest > 0.5 ? `Pay the salary of ${line.st.name}?` : `Close the month of ${line.st.name}?`, amount: rest, lines: [['Staff', line.st.name], ['Month', periodName(line.p)], ['To pay now', inr(rest), true], rest > 0.5 && ['Paid by', c.acctOf(f)], ['Date', fmtDate(f.date)]].filter(Boolean), text: 'After this the month is locked for this person. It cannot be paid twice.', backup: `Salary of ${line.st.name}`, ...(rest > 0.5 ? {} : { yes: 'Yes, close it' }) } }) && onClose()}>
            {rest > 0.5 ? `Pay ${inr(rest)}` : 'Close the month'}
          </Button>
        </>
      }
    >
      <ul className="mb-4 divide-y divide-line rounded-xl border border-line text-[14px]">
        {[
          [`Salary of ${periodName(line.p)}`, line.gross],
          line.leaveDed > 0 && ['Leave and absent days', -line.leaveDed],
          line.minus > 0 && [line.minusNote || 'Taken off', -line.minus],
          line.deduct > 0 && ['Advances already given', -line.deduct],
          line.paid > 0 && ['Paid before', -line.paid],
        ]
          .filter(Boolean)
          .map(([k, v]) => (
            <li key={k} className="flex justify-between gap-3 px-3.5 py-2.5">
              <span>{k}</span>
              <b className="num">{v < 0 ? `− ${inr(-v)}` : inr(v)}</b>
            </li>
          ))}
        <li className="flex items-baseline justify-between gap-3 bg-surface2 px-3.5 py-3 font-bold">
          <span>To pay now</span>
          <span className="num font-display text-[18px]">{inr(rest)}</span>
        </li>
      </ul>
      {line.carryOut > 0.5 && (
        <Callout tone="warn" title={`Owes ${inr(line.carryOut)}`}>
          The advances are more than the salary. It is taken off the next salary first.
        </Callout>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
        {rest > 0.5 && <AccountField className="col-span-2" label="Paid by" use="salary" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />}
      </div>
    </Sheet>
  );
}

function PaySalaryDialog({ line, onClose }) {
  const { S, act, c, user } = useStore();
  const [f, setF] = useState({ amount: Math.round(line.balance), date: TODAY, ...startVia(S, user, 'salary') });
  const to = line.st.payTo;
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
          <Button variant="ok" icon={BadgeIndianRupeeIcon} onClick={async () => await act((s) => paySalary(s, { staff: line.st.id, period: line.p, ...f }), { action: 'Paid salary', ref: line.st.name, detail: `${line.p} · ${inr(+f.amount)} · ${c.acctOf(f)}` }, 'Salary paid', { ask: { title: `Pay the salary of ${line.st.name}?`, amount: +f.amount, lines: [['Staff', line.st.name], ['Month', periodName(line.p)], ['Amount', inr(+f.amount || 0), true], ['Paid by', c.acctOf(f)], ['Date', fmtDate(f.date)]], backup: `Salary of ${line.st.name}` }, undo: true }) && onClose()}>
            Pay {inr(+f.amount || 0)}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        {periodName(line.p)} · net {inr(line.net)} · paid {inr(line.paid)} · <b className="text-ink">balance {inr(line.balance)}</b>
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount" required hint="A part payment is fine">
          <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus />
        </Field>
        <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
        <AccountField className="col-span-2" label="Paid by" use="salary" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
      </div>
      {to && (to.upi || to.account) && (
        <Callout tone="info" title="Send it to">
          {[to.upi && `UPI ${to.upi}`, to.account && `${to.bank || 'Bank'} ${to.account} ${to.ifsc || ''}`].filter(Boolean).join(' · ')}
        </Callout>
      )}
    </Sheet>
  );
}

/** Pays every approved salary with one press. */
function PayAllSheet({ lines, period, onClose }) {
  const { S, act, user, c } = useStore();
  const [f, setF] = useState({ date: TODAY, ...startVia(S, user, 'salary') });
  const [off, setOff] = useState([]);
  const list = lines.filter((l) => !off.includes(l.st.id));
  const total = list.reduce((a, l) => a + l.balance, 0);
  const have = c.money().total;
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pay all · ${periodName(period)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" icon={BadgeIndianRupeeIcon} disabled={!list.length} onClick={async () => await act((s) => payAllSalaries(s, { period, staff: list.map((l) => l.st.id), ...f }, user), { action: 'Paid all salaries', ref: period, detail: `${list.length} staff · ${inr(total)} · ${c.acctOf(f)}` }, `${list.length} salaries paid`, { ask: { title: `Pay ${list.length} ${list.length === 1 ? 'salary' : 'salaries'}?`, lines: [...list.map((l) => [l.st.name, inr(l.balance)]), ['Together', inr(total), true], ['Paid by', c.acctOf(f)], f.date && ['Date', fmtDate(f.date)]].filter(Boolean), amount: total, text: 'After this the month is locked. It cannot be paid twice.', word: 'PAID', backup: 'Salary paid for all' } }) && onClose()}>
            Pay {inr(total)}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <AccountField className="col-span-2" label="Paid by" use="salary" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} hint={`Money now: ${inr(have)}`} />
          <EntryDate className="col-span-2" value={f.date} onChange={(date) => setF({ ...f, date })} />
        </div>
        {total > have + 0.5 && <Callout tone="warn">That is {inr(total - have)} more than Money now. Untick somebody, or enter the money that came in first.</Callout>}
        <ul className="divide-y divide-line rounded-xl border border-line">
          {lines.map((l) => (
            <li key={l.st.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 text-[13.5px]">
                <input type="checkbox" className="h-5 w-5" checked={!off.includes(l.st.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== l.st.id) : [...off, l.st.id])} />
                <b className="flex-1">{l.st.name}</b>
                <b className="num">{inr(l.balance)}</b>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}

/** One row of the salary sheet. An empty box means "automatic"; the automatic figure is shown inside it. */
function SheetRowForm({ line, onClose }) {
  const { act, user, c } = useStore();
  const s = line.sheet || {};
  const v = (k) => (s[k] == null ? '' : String(s[k]));
  const [f, setF] = useState({ workDays: v('workDays'), present: v('present'), leave: v('leave'), leaveDed: v('leaveDed'), inc: v('inc'), advDed: v('advDed'), plus: +s.plus ? String(s.plus) : '', plusNote: s.plusNote || '', minus: +s.minus ? String(s.minus) : '', minusNote: s.minusNote || '', note: s.note || '' });
  const set = (x) => setF((o) => ({ ...o, ...x }));
  // days: typing one of the two fills the other
  const days = (x) => {
    const n = { ...f, ...x };
    const work = n.workDays === '' ? c.workingDays(line.p) : +n.workDays;
    if ('leave' in x) n.present = x.leave === '' ? '' : String(Math.max(0, work - +x.leave));
    if ('present' in x) n.leave = x.present === '' ? '' : String(Math.max(0, work - +x.present));
    setF(n);
  };
  const box = (k, label, auto, hint, on = (val) => set({ [k]: val })) => (
    <Field label={label} hint={hint}>
      <Input type="number" inputMode="decimal" min="0" step="any" value={f[k]} placeholder={String(auto)} onChange={(e) => on(e.target.value)} />
    </Field>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={`${line.st.name} · ${periodName(line.p)}`}
      sub="Leave a box empty to keep the automatic figure shown in it"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={async () => await act((x) => saveSalarySheet(x, { staff: line.st.id, period: line.p, ...f }, user), { action: 'Changed salary sheet', ref: line.st.name, detail: line.p }, 'Saved as draft', { ask: { title: `Change the salary sheet of ${line.st.name}?`, lines: [['Month', periodName(line.p)]], text: 'It stays a draft until it is approved.', yes: 'Yes, save' } }) && onClose()}>Save draft</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-3">
          {box('workDays', 'Working days', c.workingDays(line.p))}
          {box('present', 'Present', Math.max(0, c.workingDays(line.p) - (line.sheet?.leave == null ? line.leaveDays : 0)), '', (x) => days({ present: x }))}
          {box('leave', 'Leave', line.sheet?.leave == null ? line.leaveDays : 0, '', (x) => days({ leave: x }))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {box('inc', 'Incentive ₹', line.incAuto, `Automatic: ${line.items} bought, target ${line.sal.target}`)}
          {box('leaveDed', 'Leave deduction ₹', s.leaveDed == null ? line.leaveDed : 'auto', 'Leave above the free days')}
          {box('advDed', 'Advance deduction ₹', Math.round(line.advDue), `${inr(line.advDue)} advance is open. The rest goes to next month.`)}
        </div>
        <div className="grid grid-cols-[110px_1fr] gap-3">
          {box('plus', 'Add ₹', 0)}
          <Field label="What for" required={+f.plus > 0}>
            <Input value={f.plusNote} onChange={(e) => set({ plusNote: e.target.value })} placeholder="Festival bonus" />
          </Field>
          {box('minus', 'Deduct ₹', 0)}
          <Field label="What for" required={+f.minus > 0}>
            <Input value={f.minusNote} onChange={(e) => set({ minusNote: e.target.value })} placeholder="Phone bill" />
          </Field>
        </div>
        <Field label="Remark on the payslip">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/** Where the slips of a staff member go: the address on the staff card, else of the own login. */
const slipMail = (S, st) => st.email || (S.users || []).find((u) => u.staffId === st.id && !u.deleted && u.active)?.email || '';
/** Sends a slip again (or later, because the address was added later). */
function MailSlip({ to, slip, ...rest }) {
  const { toast, saveNow } = useStore();
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e.stopPropagation();
    if (!to) return toast('No e-mail address: add it in Payroll → Staff', 'neg');
    setBusy(true);
    try {
      const saved = await saveNow();
      if (saved.error) throw new Error(saved.error);
      const r = await api.mailSlip(slip);
      toast(`Slip sent to ${r.sentTo}`);
    } catch (x) {
      toast(x.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" icon={MailIcon} disabled={busy} onClick={send} {...rest}>
      {busy ? 'Sending…' : 'E-mail'}
    </Button>
  );
}

/** Payslip on screen, the same lines as the PDF. */
function PayslipDialog({ line, onClose }) {
  const { S, c, user, act, toast } = useStore();
  const del = useRemove('salPay');
  const [undoing, setUndoing] = useState(false);
  const { days, rows, payments } = payslipLines(line, c, S);
  const range = c.pRange(line.p);
  const id = `${line.p}|${line.st.id}`;
  const st = stateOf(line);
  const Label = ({ k }) => (
    <>
      {PAYSLIP_WORDS[k][0]} <span lang="ml" className="ml-1 text-[11.5px] font-normal text-muted">{PAYSLIP_WORDS[k][1]}</span>
    </>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={`${line.st.name} · ${periodName(line.p)}`}
      sub={`${fmtDate(range.start)} – ${fmtDate(range.end)}`}
      badge={<Badge tone={STATE[st][1]}>{STATE[st][0]}</Badge>}
      footer={
        <>
          {user.role === 'owner' && line.state === 'approved' && !line.paid && (
            <Button variant="ghost" className="mr-auto" icon={LockOpenIcon} onClick={() => setUndoing(true)}>
              Undo approval
            </Button>
          )}
          <Button variant="secondary" icon={FileTextIcon} onClick={() => downloadPdf('payslip', id).catch((e) => toast(e.message, 'neg'))}>
            PDF
          </Button>
          {can(user, 'payroll', 'full') && <MailSlip to={slipMail(S, line.st)} slip={{ staff: line.st.id, period: line.p }} />}
          <SharePdfButton kind="payslip" id={id} phone={line.st.phone} variant="ok" text={`${S.settings.brand || S.settings.company} — payslip of ${line.st.name} for ${periodName(line.p)}. Net pay ${inr(line.net)}.`} />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {days.map(([k, v]) => (
            <div key={k} className="rounded-xl bg-surface2 px-2 py-2.5">
              <b className="num block font-display text-[19px]">{v ?? '—'}</b>
              <span className="text-[12px]">
                <Label k={k} />
              </span>
            </div>
          ))}
        </div>
        <ul className="divide-y divide-line rounded-xl border border-line text-[13.5px]">
          {rows.map((r) => (
            <li key={r.key} className={cx('flex items-start justify-between gap-3 px-3.5 py-2.5', r.strong && 'bg-surface2 font-bold', r.key === 'net' && 'text-[15px]')}>
              <span className="min-w-0">
                <Label k={r.key} />
                {r.note && <span className="block text-[11.5px] font-normal text-muted">{r.note}</span>}
              </span>
              <span className="num shrink-0">
                {r.sign}
                {inr(r.amount)}
              </span>
            </li>
          ))}
        </ul>
        {payments.length ? (
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <CheckIcon className="h-4 w-4 text-ok" /> <span className="flex-1">Paid {inr(p.amount)} · {p.text}</span>
                {can(user, 'payroll', 'full') && del.allowed && (
                  <Button size="sm" variant="ghost" className="text-neg" onClick={() => del.ask(p.id)}>
                    {del.word}
                  </Button>
                )}
              </li>
            ))}
            {line.balance > 0.5 && <li className="font-bold">Balance {inr(line.balance)}</li>}
          </ul>
        ) : (
          <Hint>{line.state === 'approved' ? `Approved by ${line.sheet.approvedBy}. Not paid yet.` : 'Draft: the figures still follow attendance, purchases and advances until an admin approves them.'}</Hint>
        )}
      </div>
      <PromptDialog
        open={undoing}
        onClose={() => setUndoing(false)}
        title={`Undo the approval of ${line.st.name}?`}
        label="Reason"
        okText="Next"
        onOk={async (reason) => {
          const ok = await act((s) => reopenSalary(s, { period: line.p, staff: line.st.id, reason }, user), { action: 'Undid the approval of a salary', ref: line.st.name, detail: `${line.p} · ${reason}` }, 'Back to draft', { ask: { title: `Undo the approval of ${line.st.name}?`, lines: [['Month', periodName(line.p)], ['Net pay', inr(line.net)], ['Reason', reason]], text: 'The figures are worked out again. No money changes. Possible only until “Salary paid” is pressed.', yes: 'Yes, undo it' } });
          if (ok) (setUndoing(false), onClose());
        }}
      />
      {del.ui}
    </Modal>
  );
}

/** Attendance of the period: everybody is present until a day is tapped. */
function AttendanceCard({ lines, month }) {
  const { S, c, act } = useStore();
  const { start, end } = c.pRange(month);
  const off = { Sunday: 0, Monday: 1, Friday: 5, Saturday: 6 }[S.settings.weeklyOff ?? 'Sunday'];
  const list = [];
  for (const d = new Date(`${start}T00:00:00Z`); d.toISOString().slice(0, 10) <= end; d.setUTCDate(d.getUTCDate() + 1)) list.push({ date: d.toISOString().slice(0, 10), day: d.getUTCDay() });
  const box = useRef(null);
  useEffect(() => {
    // today is in view, the first days are one swipe away
    const col = box.current?.querySelector('[data-today]');
    if (col) box.current.scrollLeft = Math.max(0, col.offsetLeft - box.current.clientWidth + 60);
  }, [month]);
  const leaveOn = (staff, date) => (S.leaves || []).filter((l) => l.staff === staff && l.date === date).reduce((a, l) => a + (+l.days || 0), 0);
  return (
    <Card title="Leave by hand" sub="Until the check in counts: everyone is present. Tap a day: half day, leave, present again." icon={CalendarCheckIcon}>
      <div ref={box} className="scroll-thin relative overflow-x-auto rounded-xl border border-line">
        <table className="border-collapse text-center text-[12px]">
          <thead>
            <tr className="bg-surface2">
              <th className="sticky left-0 z-[1] min-w-[120px] bg-surface2 px-3 py-2 text-left">Staff</th>
              {list.map(({ date, day }) => (
                <th key={date} data-today={date === TODAY || undefined} className={cx('min-w-[40px] px-1 py-1.5 font-semibold', day === off && 'text-neg', date === TODAY && 'bg-brand text-brand-ink')}>
                  {+date.slice(8)}
                  <span className="block text-[10px] font-normal">{'SMTWTFS'[day]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.st.id} className="border-t border-line">
                <th className="sticky left-0 z-[1] bg-surface px-3 text-left text-[13px]">{l.st.name}</th>
                {list.map(({ date, day }) => {
                  const n = leaveOn(l.st.id, date);
                  const locked = l.state === 'approved' || n > 1;
                  return (
                    <td key={date} className="p-0.5">
                      <button
                        type="button"
                        disabled={locked}
                        aria-label={`${l.st.name}, ${fmtDate(date)}: ${n >= 1 ? 'leave' : n ? 'half day' : day === off ? 'day off' : 'present'}`}
                        onClick={() => act((s) => setAttendance(s, { staff: l.st.id, date, days: n === 0 ? 0.5 : n === 0.5 ? 1 : 0 }), { action: 'Attendance', ref: l.st.name, detail: `${fmtDate(date)}: ${n === 0 ? 'half day' : n === 0.5 ? 'leave' : 'present'}` }, '', { ask: { title: `${l.st.name}, ${fmtDate(date)}: ${n === 0 ? 'half day' : n === 0.5 ? 'leave' : 'present'}?`, yes: 'Yes, change it' } })}
                        className={cx('grid h-9 w-9 place-items-center rounded-lg text-[12px] font-bold', n >= 1 ? 'bg-neg-soft text-neg' : n ? 'bg-warn-soft text-warn' : day === off ? 'text-muted/50' : date > TODAY ? 'text-muted/40' : 'text-ok', !locked && 'hover:ring-1 hover:ring-brand')}
                      >
                        {n >= 1 ? 'L' : n ? '½' : day === off ? '–' : date > TODAY ? '·' : '✓'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Hint className="mt-2">Red letters are the weekly day off (Settings → Calculations). You can also type the total days with the pencil in the salary list.</Hint>
    </Card>
  );
}

/** Salary, advances and payments of one person with a running balance. */
function StaffLedger({ staff, onClose }) {
  const { c, toast } = useStore();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(TODAY);
  const L = c.staffLedger(staff.id, from, to);
  const share = `${staff.name}: ${L.closing >= 0 ? `salary balance ${inr(L.closing)}` : `advance open ${inr(-L.closing)}`} on ${fmtDate(to)}`;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Staff ledger · ${staff.name}`}
      sub={L.closing >= 0 ? `We owe ${inr(L.closing)}` : `Advance still open: ${inr(-L.closing)}`}
      footer={
        <Button variant="secondary" onClick={() => navigator.clipboard?.writeText(share).then(() => toast('Copied'))}>
          Copy the balance
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3 sm:w-96">
          <Field label="From">
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <Input type="date" value={to} max={TODAY} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <DataTable
          exportName={`staff-ledger-${staff.name}`}
          rows={[...(from ? [{ id: 'o', date: from, type: 'Balance before', plus: 0, minus: 0, bal: L.opening }] : []), ...L.rows.map((r, i) => ({ ...r, id: `${i}` }))]}
          empty="Nothing yet"
          columns={[
            { key: 'd', label: 'Date', mobile: 'sub', render: (r) => fmtDate(r.date) },
            { key: 't', label: 'Entry', mobile: 'title', render: (r) => (<div><b>{r.type}</b>{(r.note || r.acct) && <div className="text-[11.5px] font-normal text-muted">{[r.note, r.acct].filter(Boolean).join(' · ')}</div>}</div>) },
            { key: 'p', label: 'Earned', num: true, render: (r) => (r.plus ? <span className="text-pos">{inr(r.plus)}</span> : '') },
            { key: 'm', label: 'Given', num: true, render: (r) => (r.minus ? <span className="text-neg">{inr(r.minus)}</span> : '') },
            { key: 'b', label: 'Balance', num: true, mobile: 'amount', render: (r) => <b className={r.bal < -0.5 ? 'text-neg' : ''}>{inr(r.bal)}</b> },
          ]}
          foot={['Total', '', inr(L.earned || 0), inr(L.paid || 0), inr(L.closing)]}
        />
        <Hint>A minus balance is an advance that is still to be taken off.</Hint>
      </div>
    </Modal>
  );
}

// ---------- a whole month from Excel (December 2026, before live payroll starts) ----------
const COLS = [
  ['name', 'Name'],
  ['basic', 'Basic'],
  ['allow', 'Allowance'],
  ['days', 'Days'],
  ['leave', 'Leave'],
  ['inc', 'Incentive'],
  ['advance', 'Advance'],
  ['net', 'Net'],
  ['paidDate', 'Paid date'],
  ['paidFrom', 'Paid from'],
];
const cellDate = (v) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const t = String(v ?? '').trim();
  const m = t.match(/^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3,})[-/. ](\d{2,4})$/);
  if (!m) return t;
  const mon = /\D/.test(m[2]) ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].slice(0, 3).toLowerCase()) / 3 + 1 : +m[2];
  return mon >= 1 && mon <= 12 ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${String(mon).padStart(2, '0')}-${m[1].padStart(2, '0')}` : t;
};

function ExcelSalaries({ period: first, onClose }) {
  const { S, c, act, user, toast } = useStore();
  const [period, setPeriod] = useState(first);
  const [raw, setRaw] = useState(null);
  const [fileName, setFileName] = useState('');
  const [advances, setAdvances] = useState('opening');
  const rows = useMemo(() => (raw ? checkSalaryRows(S, period, raw) : []), [S, period, raw]);
  const bad = rows.filter((r) => r.bad.length);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const shortfall = sum('missingAdvance');
  const template = () => {
    const staff = c.activeStaff().filter((s) => !s.left);
    downloadXlsx(`salary-${period}-template`, [
      { name: `Salary ${period}`, rows: [COLS.map((x) => x[1]), ...(staff.length ? staff : [{ name: 'Example: Nimisha', history: [] }]).map((s) => { const p = c.salaryAt(s, period); return [s.name, p.basic || '', p.allow || '', c.workingDays(period), 0, 0, 0, '', '', 'Bank']; })] },
      { name: 'How to fill', rows: [['Column', 'What to write'], ['Name', 'As in the staff list. A new name is added as new staff.'], ['Basic, Allowance', 'Rupees for the month'], ['Days', 'Working days of the month'], ['Leave', 'Days of leave'], ['Incentive', 'Rupees'], ['Advance', 'Advance taken off this salary'], ['Net', 'What was really paid. Leave it empty to work it out.'], ['Paid date', 'e.g. 05-01-2027. Leave it empty if it is not paid yet.'], ['Paid from', HOW.join('  or  ')]] },
    ]).catch((e) => toast(e.message, 'neg'));
  };
  const read = async ([file]) => {
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Choose the Excel file (.xlsx) made from the template');
      const list = await readXlsx(file);
      const pick = (o, label) => o[Object.keys(o).find((k) => k.replace(/[^a-z]/g, '').startsWith(label.toLowerCase().replace(/[^a-z]/g, '')))];
      const out = list.map((o) => Object.fromEntries(COLS.map(([k, label]) => [k, k === 'paidDate' ? cellDate(pick(o, label)) : (pick(o, label) ?? '')]))).filter((o) => String(o.name).trim() && !/^example:/i.test(o.name));
      if (!out.length) throw new Error('No rows found. Use the template: the first line must have the column names.');
      setRaw(out);
      setFileName(file.name);
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  const save = async () =>
    await act((s) => importSalaries(s, { period, rows: raw, advances }, user), { action: 'Added salaries from Excel', ref: period, detail: `${rows.length} staff · net ${inr(sum('net'))} · ${fileName}` }, `${rows.length} salaries saved · expense and accounts updated`, { ask: { title: `Add ${rows.length} salaries from Excel?`, lines: [['Month', periodName(period)], ['Net pay together', inr(sum('net')), true]], amount: sum('net'), backup: 'Salaries from Excel', word: 'PAID' } }) && onClose();
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Add a month of salaries from Excel"
      sub="For December 2026, or any month before live payroll. Nothing is saved until you press Save."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={CheckIcon} disabled={!rows.length || bad.length > 0} onClick={save}>
            {bad.length ? `${bad.length} row${bad.length === 1 ? '' : 's'} to correct` : rows.length ? `Save ${rows.length} salaries` : 'Save'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
          <Field label="Salary month">
            <Select value={period} onChange={(e) => setPeriod(e.target.value)} options={c.months().slice().reverse().map((m) => [m, `${periodName(m)} · ${periodSpan(m, c.RULES)}`])} />
          </Field>
          <Button variant="secondary" icon={ArrowDownToLineIcon} onClick={template}>
            1. Download the template
          </Button>
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brand-ink">
            <FileSpreadsheetIcon className="h-[18px] w-[18px]" /> 2. Upload the filled Excel
            <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={(e) => (read([...e.target.files]), (e.target.value = ''))} />
          </label>
        </div>
        {rows.length > 0 ? (
          <>
            {bad.length > 0 && <Callout tone="neg" title="Correct these rows in Excel and upload again">{bad.map((r) => `Row ${r.row} ${r.name}: ${r.bad.join(', ')}`).join(' · ')}</Callout>}
            {shortfall > 0 && !bad.length && (
              <Callout tone="warn" title={`${inr(shortfall)} of the advances are not in the book`}>
                <span className="mb-2 block">{rows.filter((r) => r.missingAdvance).map((r) => `${r.name} ${inr(r.missingAdvance)}`).join(', ')}. When were they given?</span>
                <Segmented value={advances} onChange={setAdvances} options={[['opening', 'Before the first day'], ['post', 'In this month']]} />
                <span className="mt-2 block text-[12.5px]">{advances === 'post' ? 'The advance is entered now, and is paid the same way as the salary.' : `It was paid before ${fmtDate(S.settings.openingDate)}, so it is already outside today’s balances.`}</span>
              </Callout>
            )}
            <DataTable
              rows={rows}
              rowKey={(r) => String(r.row)}
              dense
              columns={[
                { key: 'n', label: 'Staff', mobile: 'title', render: (r) => (<span><b>{r.name || '—'}</b> {r.isNew && <Badge tone="accent">New staff</Badge>}{r.bad.length > 0 && <span className="block text-[12px] font-semibold text-neg">{r.bad.join(', ')}</span>}</span>) },
                { key: 'b', label: 'Salary', num: true, render: (r) => inr(r.basic + r.allow) },
                { key: 'd', label: 'Days · leave', num: true, render: (r) => `${r.days || '—'} · ${r.leave}` },
                { key: 'l', label: 'Leave deduction', num: true, render: (r) => (r.leaveDed ? inr(r.leaveDed) : '—') },
                { key: 'i', label: 'Incentive', num: true, render: (r) => (r.inc ? inr(r.inc) : '—') },
                { key: 'a', label: 'Advance', num: true, render: (r) => (r.advance ? inr(r.advance) : '—') },
                { key: 'o', label: 'Other', num: true, render: (r) => (Math.abs(r.diff) >= 0.5 ? <span title="Difference between the net in the file and the sum">{inr(r.diff)}</span> : '—') },
                { key: 'net', label: 'Net', num: true, mobile: 'amount', render: (r) => <b>{inr(r.net)}</b> },
                { key: 'p', label: 'Paid', mobile: 'sub', render: (r) => (r.paidDate ? `${fmtDate(r.paidDate)} · ${r.acctName}` : 'Not paid yet') },
              ]}
              foot={['Total', inr(sum('basic') + sum('allow')), '', inr(sum('leaveDed')), inr(sum('inc')), inr(sum('advance')), inr(sum('diff')), inr(sum('net')), '']}
            />
          </>
        ) : (
          <Empty icon={FileSpreadsheetIcon} text="Download the template, fill one row per staff, then upload it here." />
        )}
      </div>
    </Modal>
  );
}

export function PayrollPage() {
  const { S, c, user, month, act } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(null); // { what, line | staff }
  const own = isOwnOnly(user, 'payroll');
  const full = canAdd(user, 'payroll');
  const admin = isAdmin(user);
  const lines = c.payroll(month).filter((l) => !own || l.st.id === user.staffId);
  const future = month > c.curPeriod();
  const from = S.settings.payrollFrom || '';
  const early = from && month < from;
  const sum = (k) => lines.reduce((a, l) => a + l[k], 0);
  const range = c.pRange(month);
  const drafts = lines.filter((l) => l.state !== 'approved');
  const toPay = lines.filter((l) => l.state === 'approved' && l.balance > 0.5);
  const approve = (list) => act((s) => approveSalaries(s, { period: month, staff: list.map((l) => l.st.id) }, user), { action: 'Approved salaries', ref: month, detail: list.map((l) => `${l.st.name} ${inr(l.net)}`).join(' · ') }, list.length === 1 ? `${list[0].st.name}'s salary approved` : `${list.length} salaries approved`, { ask: { title: list.length === 1 ? `Approve the salary of ${list[0].st.name}?` : `Approve ${list.length} salaries?`, lines: [...list.map((l) => [l.st.name, `${inr(l.earned)}${l.deduct > 0 ? ` − ${inr(l.deduct)} advance` : ''} = ${inr(l.net)}`]), list.length > 1 && ['Net pay together', inr(list.reduce((a, l) => a + l.net, 0)), true]], text: 'This only fixes the figures. No money is paid. The profit does not change. Advances or leave after this go to the next month.', warn: TODAY < range.end ? `The month is not over yet. Advances given until ${fmtDate(range.end)} will not be taken off this month. Approve anyway?` : '', word: list.length > 1 ? 'APPROVE' : undefined, backup: list.length > 1 ? 'Approve all salaries' : undefined, yes: list.length === 1 ? 'Yes, approve' : `Yes, approve ${list.length} salaries` } });
  const show = (what, x) => setOpen({ what, ...x });
  // links from other pages: /payroll?staff=<id> opens that person's account, ?new=1 a new advance
  const wanted = params.get('staff');
  const fresh = params.get('new');
  useEffect(() => {
    if (!wanted && !fresh) return;
    const st = wanted && S.staff.find((x) => x.id === wanted);
    if (st && (!own || st.id === user.staffId)) setOpen({ what: 'ledger', staff: st });
    else if (fresh && full) setOpen({ what: 'advance' });
    setParams({}, { replace: true });
  }, [wanted, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHeader
        title={own ? 'My salary' : `Payroll, ${periodName(month)}`}
        sub={`${fmtDate(range.start)} to ${fmtDate(range.end)}. ${own ? 'Salary, advances and what is still to come' : 'On salary day press “Salary paid”: the advances are taken off and the rest is paid.'}`}
        actions={
          full && (
            <>
              <Button variant="secondary" icon={HandCoinsIcon} onClick={() => show('advance')}>
                Give advance
              </Button>
              <Button variant="secondary" icon={PlusIcon} onClick={() => show('staff', { staff: null })}>
                Add staff
              </Button>
              {admin && (early || drafts.length === lines.length) && (
                <Button variant={early ? 'primary' : 'secondary'} icon={FileSpreadsheetIcon} onClick={() => show('excel')}>
                  Add from Excel
                </Button>
              )}
              {admin && !future && !early && drafts.length > 0 && (
                <Button icon={CheckIcon} onClick={() => approve(drafts)}>
                  Approve {drafts.length === lines.length ? 'all' : `${drafts.length} drafts`}
                </Button>
              )}
              {toPay.length > 0 && !drafts.length && (
                <Button variant="ok" icon={BadgeIndianRupeeIcon} onClick={() => show('payall')}>
                  Pay all {inr(toPay.reduce((a, l) => a + l.balance, 0))}
                </Button>
              )}
            </>
          )
        }
      />
      <PeriodChip />
      {early && !lines.length && (
        <Callout
          tone="info"
          title={`Live payroll starts with ${periodName(from)}`}
          action={
            admin && (
              <Button size="sm" icon={FileSpreadsheetIcon} onClick={() => show('excel')}>
                Add {periodName(month)} from Excel
              </Button>
            )
          }
        >
          {own ? 'Your salary of this month is added by the owner.' : 'Add this month once from the Excel sheet, so that its expense and money entries are complete.'}
        </Callout>
      )}
      {!own && lines.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Salary of the month" value={inr(sum('earned'))} icon={BadgeIndianRupeeIcon} />
          <Stat label="Advance taken off" value={inr(sum('deduct'))} icon={HandCoinsIcon} tone="warn" />
          <Stat label="Net pay" value={inr(sum('net'))} sub={`Due ${fmtDate(range.end)}`} tone="brand" />
          <Stat label="Salary still to pay" value={inr(sum('balance'))} sub="For information. The profit changes only when it is paid" tone={sum('balance') > 0 ? 'neg' : 'ok'} />
        </div>
      )}
      {future && <Callout tone="info">This month has not started. The figures fill in by themselves.</Callout>}
      {(lines.length > 0 || !early) && (
        <Card>
          <DataTable
            exportName={`payroll-${month}`}
            rows={lines}
            rowKey={(l) => l.st.id}
            onRow={(l) => show('slip', { line: l })}
            empty="No staff on payroll in this month. Press “Add staff”."
            hide={[!sum('leaveDed') && 'lv', !sum('inc') && 'inc', !sum('plus') && !sum('minus') && 'o', !sum('paid') && 'acc'].filter(Boolean)}
            columns={[
              { key: 'n', label: 'Staff', mobile: 'title', render: (l) => (<span className="flex items-center gap-2.5"><StaffPhoto staff={l.st} size="h-9 w-9" /><span><b className="block">{l.st.name}</b><span className="block text-[12px] font-normal text-muted">{l.st.designation}</span></span></span>) },
              { key: 'd', label: 'Present · leave', num: true, mobile: 'sub', render: (l) => [`${l.present} of ${l.workDays}`, l.leaveDays && `${l.leaveDays} leave`, l.absent && `${l.absent} absent`, l.lateHalf && `${l.lateHalf} half`].filter(Boolean).join(' · ') },
              { key: 'b', label: 'Salary', num: true, render: (l) => inr(l.sal.basic + l.sal.allow + (l.sal.other || 0)) },
              { key: 'lv', label: 'Leave deduction', num: true, render: (l) => (l.leaveDed ? <span className="text-neg">−{inr(l.leaveDed)}</span> : '—') },
              { key: 'inc', label: 'Incentive', num: true, render: (l) => (l.inc ? <span className="text-pos">+{inr(l.inc)}</span> : '—') },
              { key: 'ad', label: 'Advance', num: true, render: (l) => (l.deduct || l.carryOut ? <span className="text-neg">{l.deduct > 0 && `−${inr(l.deduct)}`}{l.carryOut > 0.5 && <b className="block text-[12px]">Owes {inr(l.carryOut)}</b>}</span> : '—') },
              { key: 'o', label: 'Other', num: true, render: (l) => (l.plus - l.minus ? <span title={[l.plusNote, l.minusNote].filter(Boolean).join(' · ')}>{inr(l.plus - l.minus)}</span> : '—') },
              { key: 'net', label: 'Net pay', num: true, mobile: 'amount', render: (l) => <b>{inr(l.net)}</b> },
              { key: 'acc', label: 'Paid by', render: (l) => [...new Set((S.salPay || []).filter((p) => p.staff === l.st.id && p.period === month).map((p) => c.acctOf(p)))].join(', ') || '—' },
              { key: 'st', label: 'Status', mobile: 'badge', render: (l) => <Badge tone={STATE[stateOf(l)][1]}>{STATE[stateOf(l)][0]}</Badge> },
              {
                key: 'act',
                label: '',
                render: (l) => (
                  <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    {full && l.state !== 'approved' && <Button size="icon-sm" variant="ghost" className="min-h-9 min-w-9" icon={PencilIcon} aria-label="Change this salary" onClick={() => show('row', { line: l })} />}
                    <Button size="icon-sm" variant="ghost" className="min-h-9 min-w-9" icon={ScrollTextIcon} aria-label="Staff ledger" onClick={() => show('ledger', { staff: l.st })} />
                    {full && <Button size="icon-sm" variant="ghost" className="min-h-9 min-w-9" icon={UserIcon} aria-label="Staff profile" onClick={() => show('staff', { staff: l.st })} />}
                    {admin && !future && l.earned > 0 && (l.state !== 'approved' || l.balance > 0.5) && (
                      <Button size="sm" variant="ok" onClick={() => show('paid', { line: l })}>
                        Salary paid
                      </Button>
                    )}
                    {full && !admin && l.state === 'approved' && l.balance > 0.5 && (
                      <Button size="sm" variant="ok" onClick={() => show('pay', { line: l })}>
                        Pay
                      </Button>
                    )}
                    {full && l.state === 'approved' && l.balance > 0.5 && admin && (
                      <Button size="sm" variant="ghost" onClick={() => show('pay', { line: l })}>
                        Pay a part
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
            foot={['Total', '', inr(lines.reduce((a, l) => a + l.sal.basic + l.sal.allow + (l.sal.other || 0), 0)), inr(sum('leaveDed')), inr(sum('inc')), inr(sum('deduct')), inr(sum('plus') - sum('minus')), inr(sum('net')), '', '', '']}
            footMobile={`Net ${inr(sum('net'))} · paid ${inr(sum('paid'))}`}
          />
          <Hint className="mt-3">{admin ? 'Approve fixes the figures. After that, later purchases, leave or advances count in the next month.' : 'An admin approves the salaries, then they can be paid.'} {lines.some((l) => l.carryOut > 0.5) && '“Owes” is taken off the next salary first.'}</Hint>
        </Card>
      )}
      {full && !early && lines.length > 0 && !future && (
        <Callout tone="info" title="Attendance" action={<Button size="sm" variant="secondary" onClick={() => nav('/attendance')}>Open attendance</Button>}>
          Leave, absent days and half days come from the page Attendance.
        </Callout>
      )}
      {full && !early && lines.length > 0 && !future && !S.settings.attendance?.countFrom && <AttendanceCard lines={lines} month={month} />}
      {!own && <AdvancesList onOpen={(staff) => show('ledger', { staff })} />}
      {full && <AllStaff onOpen={(staff) => show('staff', { staff })} onLedger={(staff) => show('ledger', { staff })} />}
      {open?.what === 'advance' && <AdvanceForm onClose={() => setOpen(null)} />}
      {open?.what === 'staff' && <StaffForm staff={open.staff} onClose={() => setOpen(null)} />}
      {open?.what === 'row' && <SheetRowForm line={open.line} onClose={() => setOpen(null)} />}
      {open?.what === 'paid' && <SalaryPaidSheet line={lines.find((l) => l.st.id === open.line.st.id) || open.line} onClose={() => setOpen(null)} />}
      {open?.what === 'pay' && <PaySalaryDialog line={open.line} onClose={() => setOpen(null)} />}
      {open?.what === 'payall' && <PayAllSheet lines={toPay} period={month} onClose={() => setOpen(null)} />}
      {open?.what === 'ledger' && <StaffLedger staff={open.staff} onClose={() => setOpen(null)} />}
      {open?.what === 'excel' && <ExcelSalaries period={early || month <= c.curPeriod() ? month : c.curPeriod()} onClose={() => setOpen(null)} />}
      {open?.what === 'slip' && <PayslipDialog line={lines.find((l) => l.st.id === open.line.st.id) || open.line} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Every staff member, active or left, with the balance of their account. */
function AllStaff({ onOpen, onLedger }) {
  const { S, c } = useStore();
  const [left, setLeft] = useState(false);
  const people = S.staff.filter((s) => !s.office && !!s.left === left);
  const gone = S.staff.filter((s) => !s.office && s.left).length;
  return (
    <Card
      title="Staff"
      sub="Profile, salary and account of each person"
      actions={gone > 0 && <Segmented value={left ? 'left' : 'active'} onChange={(v) => setLeft(v === 'left')} options={[['active', 'Active'], ['left', `Left (${gone})`]]} className="w-52" />}
    >
      <DataTable
        dense
        exportName="staff"
        rows={people}
        onRow={onOpen}
        empty="No staff here"
        columns={[
          { key: 'n', label: 'Name', mobile: 'title', render: (s) => (<span className="flex items-center gap-2.5"><StaffPhoto staff={s} size="h-8 w-8" /><b>{s.name}</b></span>) },
          { key: 'r', label: 'Role · team', mobile: 'sub', render: (s) => [s.designation, teamsOf(S.settings).find((t) => t.id === s.team)?.name].filter(Boolean).join(' · ') || '—' },
          { key: 'p', label: 'Mobile', render: (s) => s.phone || <Badge tone="warn">Add mobile</Badge> },
          { key: 'j', label: s0(left), render: (s) => <span className="whitespace-nowrap">{fmtDate(left ? s.left : s.joined)}</span> },
          { key: 's', label: 'Salary', num: true, mobile: 'amount', render: (s) => { const x = c.salaryAt(s, c.curPeriod()); return inr(x.basic + x.allow + (x.other || 0)); } },
          { key: 'b', label: 'Account', num: true, render: (s) => { const b = c.staffLedger(s.id).closing; return Math.abs(b) < 0.5 ? '—' : b > 0 ? `we owe ${inr(b)}` : <span className="text-neg">advance {inr(-b)}</span>; } },
          { key: 'x', label: '', render: (s) => (<Button size="sm" variant="ghost" icon={ScrollTextIcon} onClick={(e) => (e.stopPropagation(), onLedger(s))}>Ledger</Button>) },
        ]}
      />
    </Card>
  );
}
const s0 = (left) => (left ? 'Left on' : 'Joined');
function AdvancesList({ onOpen }) {
  let { S, c, month, user, toast } = useStore();
  let del = useRemove('advances');
  let r = (S.advances || [])
    .filter((e) => c.pOf(e) === month || c.pDate(e.date) === month)
    .sort((e, t) => t.date.localeCompare(e.date));
  return (
    <Card title="Advances of this month" sub="They are taken off the salary">
      <DataTable
            exportName={`advances-${month}`}
        dense
        rows={r}
        onRow={(e) => onOpen(S.staff.find((x) => x.id === e.staff))}
        pick={del.pick}
        empty="No advances in this month"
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
            render: (e) => <span className="text-muted">{e.note || c.acctOf(e)}</span>,
          },
          {
            key: 'a',
            label: 'Amount',
            num: true,
            mobile: 'amount',
            render: (e) => inr(e.amount),
          },
          {
            key: 'x',
            label: '',
            render: (e) => (
              <span className="flex justify-end gap-1">
                <Button size="sm" variant="ghost" icon={FileTextIcon} onClick={(ev) => (ev.stopPropagation(), downloadPdf('advance', e.id).catch((x) => toast(x.message, 'neg')))}>
                  Slip
                </Button>
                {can(user, 'payroll', 'full') && <MailSlip size="sm" variant="ghost" to={slipMail(S, S.staff.find((x) => x.id === e.staff) || {})} slip={{ advance: e.id }} />}
                {del.allowed && (
                  <Button size="sm" variant="ghost" className="text-neg" onClick={(ev) => (ev.stopPropagation(), del.ask(e.id))}>
                    {del.word}
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      {del.ui}
    </Card>
  );
}
