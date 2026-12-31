import {
  BellRingIcon,
  BuildingComplexIcon,
  CalculatorIcon,
  CalendarRangeIcon,
  LockIcon,
  PlusIcon,
  SaveIcon,
  ShieldCheckIcon,
  TrashIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Field,
  Hint,
  Input,
  PageHeader,
  Segmented,
  Select,
  Toggle,
  cx,
} from '../components/ui.jsx';
import { MailLogCard, MailsCard } from '../components/mails.jsx';
import { BillNumberCard, BottomPagesCard, HolidayCard, LiveCard, OfficeTimesCard, PurchaseNumberCard, ReportSettingsCard, VisibilityCard } from '../components/settings.jsx';
import { isAdmin } from '../lib/access.js';
import { isLive } from '../lib/live.js';
import { addPeriodRule, removePeriodRule, saveSettings } from '../lib/actions.js';
import { StartRealCard } from '../components/realStart.jsx';
import { BankNoteCard, MoneyPoolCard } from '../components/money.jsx';
import { BrandCodesCard } from '../components/sku.jsx';
import { ResetDemoCard } from '../components/remove.jsx';
import { StorageCard } from '../components/storage.jsx';
import { AiCard } from '../components/ai.jsx';
import { AssistantsCard } from '../components/assistants.jsx';
import { WhatsAppCard } from '../components/whatsapp.jsx';
import { STATE_CODES, TODAY, fmtDate, isDemoPhone } from '../lib/format.js';
import { periodName, periodOf, periodSpan, shiftPeriod } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
export function SettingsPage() {
  let { S, act, toast, health, mode, user } = useStore();
  const admin = isAdmin(user);
  useEffect(() => {
    const at = window.location.hash.slice(1);
    if (at) setTimeout(() => document.getElementById(at)?.scrollIntoView({ behavior: 'smooth' }), 300);
  }, []);
  const mailOff = mode === 'server' && health && !health.mail;
  const [fixing, setFixing] = useState(false);
  const fixMail = async () => {
    setFixing(true);
    try {
      const { authUrl } = await api.googleConnect({});
      window.location.href = authUrl;
    } catch (e) {
      toast(e.message, 'neg');
      setFixing(false);
    }
  };
  // Only the changed boxes are saved, so this page never puts back an older value of another setting.
  let [patch, setPatch] = useState({});
  let i = { ...S.settings, ...patch };
  let c = (e) => setPatch((t) => ({ ...t, ...e }));
  let changed = Object.keys(patch).length > 0;
  let l = (e, t, n, r = 'text') => (
    <Field label={t} hint={n}>
      <Input
        type={r}
        value={i[e] ?? ''}
        onChange={(t) =>
          c({
            [e]: t.target.value,
          })
        }
      />
    </Field>
  );
  // One page for everything that can be set. A new setting is one more card in this list.
  const SECTIONS = [
    { id: 'live', label: 'Live & approvals', show: admin, cards: [<LiveCard key="live" />] },
    { id: 'reports', label: 'Month & reports', wide: true, cards: [<ReportSettingsCard key="rep" />, <PeriodRulesCard key="rule" />] },
    { id: 'bills', label: 'Bills', cards: [<PurchaseNumberCard key="buyno" />, <BillNumberCard key="no" />,
          <Card key="sell" title="Selling and GST" sub="Rules for every sale" icon={CalculatorIcon}>
            <div className="grid grid-cols-2 gap-3">
              {l('minProfit', 'Minimum profit per item ₹', 'A sale with less needs a reason and an approval', 'number')}
              {l('retypeAbove', 'Type the amount again from ₹', 'Receipts read from a screenshot', 'number')}
              {l('proformaDays', 'Proforma valid for (days)', 'The items stay on hold that long, 7 days if empty', 'number')}
              {l('ewayAbove', 'E-way bill reminder above ₹', 'Goods sent in one lot', 'number')}
              <Field label="GST returns" hint="How often the CA files them">
                <Select value={i.gstCycle || 'monthly'} onChange={(e) => c({ gstCycle: e.target.value })} options={[['monthly', 'Every calendar month'], ['quarterly', 'Every 3 months']]} />
              </Field>
              {l('kycAbove', 'Seller ID needed for purchases above ₹', '0 = every purchase · a reason is needed to skip it', 'number')}
            </div>
          </Card>,
    ] },
    { id: 'attendance', label: 'Staff & leave', cards: [<OfficeTimesCard key="office" />, <HolidayCard key="hol" />, <VisibilityCard key="see" />] },
    { id: 'smart', label: 'AI & WhatsApp', wide: true, show: admin, cards: [<AssistantsCard key="chat" />, <AiCard key="ai2" />, <WhatsAppCard key="wa" />] },
    { id: 'mails', label: 'E-mails', wide: true, show: user.role === 'owner', cards: [<MailsCard key="mails" />, <MailLogCard key="maillog" />] },
    { id: 'sku', label: 'SKU', wide: true, cards: [<BrandCodesCard key="sku" />] },
    { id: 'money', label: 'Money', wide: true, cards: [<MoneyPoolCard key="money" />, <BankNoteCard key="note" />] },
    { id: 'menu', label: 'Bottom bar', wide: true, cards: [<BottomPagesCard key="bar" />] },
    { id: 'company', label: 'Company', cards: [
        <Card key="company" title="Company" sub="Prints on every invoice, voucher and challan" icon={BuildingComplexIcon}>
          <div className="grid gap-3 sm:grid-cols-2">
            {l('company', 'Legal name')}
            {l('brand', 'Brand / short name')}
            {l('phone', 'Phone', isDemoPhone(i.phone) ? 'This is the number of the demo. It is not printed; enter the real one' : '')}
            {l('cin', 'CIN')}
            <div className="sm:col-span-2">{l('address', 'Address')}</div>
            <Field label="GST number of the company" required hint={i.gstin ? 'Printed on every bill' : 'Needed before the first GST bill'}>
              <Input
                value={i.gstin}
                onChange={(e) =>
                  c({
                    gstin: e.target.value.toUpperCase().slice(0, 15),
                  })
                }
                className="font-mono"
                placeholder="32ABCDE1234F1Z5"
              />
            </Field>
            <Field label="State" hint="IGST when buyer state differs">
              <Select
                value={i.state}
                onChange={(e) =>
                  c({
                    state: e.target.value,
                  })
                }
                options={STATE_CODES.map((e) => e[1])}
              />
            </Field>
            {l('pan', 'PAN')}
            {l('email', 'Email', '', 'email')}
            <div className="sm:col-span-2">{l('bank', 'Bank details (on invoices)')}</div>
            {l('upi', 'UPI ID')}
          </div>
        </Card>,
          <Card key="calc" title="Calculations" icon={CalculatorIcon}>
            <div className="flex flex-col gap-3">
              <Field
                label="Cost basis for profit"
                hint="Agreed price: counts the full purchase price, even if the seller is not fully paid yet"
              >
                <Segmented
                  value={i.costBasis}
                  onChange={(e) =>
                    c({
                      costBasis: e,
                    })
                  }
                  options={[
                    ['agreed', 'Agreed price'],
                    ['paid', 'Amount paid'],
                  ]}
                />
              </Field>
              {l(
                'paidLeave',
                'Paid leave days a month',
                'More leave than this is taken off: salary ÷ 30 for each day',
                'number'
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Weekly day off" hint="Not counted as a working day">
                  <Select value={i.weeklyOff ?? 'Sunday'} onChange={(e) => c({ weeklyOff: e.target.value })} options={[['', 'No day off'], 'Sunday', 'Friday', 'Saturday', 'Monday']} />
                </Field>
                {l('payrollFrom', 'Live payroll starts in', 'Earlier months are added from Excel (Payroll)', 'month')}
              </div>
              {l('openingDate', 'Books start on', 'What was there on that day is entered under Money above', 'date')}
            </div>
          </Card>,
    ] },
    { id: 'limits', label: 'Reminders', wide: true, cards: [
          <Card key="alerts" title="When to remind" icon={BellRingIcon}>
            <div className="grid grid-cols-2 gap-3">
              {l('minCash', 'Tell me when Money now is below ₹', '', 'number')}
              {l('stockDays', 'In stock longer than (days)', '', 'number')}
              {l('pendDays', 'At dealer, price pending > days', '', 'number')}
              {l('recvDays', 'Paid, not received > days', '', 'number')}
              {l('shipDays', 'Shipped, not delivered > days', '', 'number')}
              {l('sellerDays', 'Seller unpaid after receipt > days', '', 'number')}
              {l('expenseLimit', 'Expense approval above ₹', '0 = no approval needed', 'number')}
              {l('billRequiredAbove', 'Original bill required to sell above ₹', '0 = off · soft rule, an admin can override', 'number')}
              <Field label="Stock locations" hint="One per line · 4th = with dealer, 5th = damaged / repair">
                <textarea
                  className="field min-h-[110px] py-2"
                  value={(i.locations || ['Office', 'Godown', 'In transit to Chennai', 'With dealer (on approval)', 'Damaged / Repair']).join('\n')}
                  onChange={(e) => c({ locations: e.target.value.split('\n') })}
                />
              </Field>
            </div>
          </Card>,
    ] },
    { id: 'security', label: 'Security', cards: [
          <Card key="sec" title="Security" icon={ShieldCheckIcon}>
            <div className="flex flex-col gap-3">
              {mailOff && (
                <Callout
                  tone="warn"
                  title="E-mail codes are off"
                  action={
                    health?.googleSource === 'app' && (
                      <Button size="sm" disabled={fixing} onClick={fixMail}>
                        {fixing ? 'Opening Google…' : 'Turn on e-mail codes'}
                      </Button>
                    )
                  }
                >
                  Google was connected without permission to send e-mail, so two-step codes cannot be sent. Press the
                  button, sign in as {health?.googleAccount || 'the Drive account'} and tick <b>“Send email on your behalf”</b>.
                </Callout>
              )}
              <SecurityToggles mailOff={mailOff} />
              <Callout tone="info">
                Issued bills are cancelled with a reason, never deleted. Only the owner can delete other records, with the code from the company mailbox. A copy with all details goes into the Google Sheet “MARCX deleted records” first, and the record waits 30 days in the recycle bin. Every change goes to the audit log and Google Drive. Use the Drive button in the top bar for backups.
              </Callout>
            </div>
          </Card>,
    ] },
    { id: 'drive', label: 'Google Drive', wide: true, cards: [<StorageCard key="drive" />, !isLive(S.settings) && !S.settings.startedOn && <ResetDemoCard key="reset" Card={Card} />] },
  ].filter((x) => x.show !== false);
  const save = async () => {
    const lines = Object.keys(patch).map((k) => [SETTING_WORDS[k] || k, `${short(S.settings[k])} → ${short(patch[k])}`]);
    if (await act((e) => saveSettings(e, patch), { action: 'Changed settings', detail: Object.keys(patch).join(', ') }, 'Settings saved', { ask: { title: 'Save these settings?', lines, yes: 'Yes, save' } })) setPatch({});
  };
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  return (
    <>
      <PageHeader
        title="Settings"
        sub="Everything that can be set, on one page"
      />
      <nav aria-label="Parts of the settings" className="no-scrollbar sticky top-16 z-20 -mx-4 flex gap-2 overflow-x-auto bg-bg/95 px-4 py-2 sm:mx-0 sm:px-0">
        {SECTIONS.map((x) => (
          <button key={x.id} type="button" onClick={() => jump(x.id)} className="min-h-10 shrink-0 whitespace-nowrap rounded-xl border border-line bg-surface px-3.5 text-[13px] font-semibold hover:border-brand/40 hover:text-brand">
            {x.label}
          </button>
        ))}
      </nav>
      {!isLive(S.settings) && <StartRealCard />}
      {SECTIONS.map((x) => (
        <section key={x.id} id={x.id} aria-label={x.label} className="scroll-mt-36">
          <h2 className="mb-3 font-display text-[18px] font-bold">{x.label}</h2>
          <div className={cx('grid items-start gap-5 [&>*]:min-w-0', !x.wide && 'xl:grid-cols-2')}>{x.cards}</div>
        </section>
      ))}
      {changed && (
        <div className="fixed inset-x-0 bottom-20 z-30 mx-auto flex w-fit items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-lift lg:bottom-6">
          <span className="text-[13.5px] font-semibold">Not saved yet</span>
          <Button size="sm" variant="ghost" onClick={() => setPatch({})}>
            Undo
          </Button>
          <Button size="sm" icon={SaveIcon} onClick={save}>
            Save settings
          </Button>
        </div>
      )}
    </>
  );
}
const SETTING_WORDS = {
  company: 'Legal name', brand: 'Brand', phone: 'Phone', cin: 'CIN', address: 'Address', gstin: 'GST number', state: 'State', pan: 'PAN', email: 'E-mail', bank: 'Bank details', upi: 'UPI', costBasis: 'Cost basis', paidLeave: 'Paid leave days', weeklyOff: 'Day off', payrollFrom: 'Live payroll from', openingDate: 'Books start on',
  minProfit: 'Minimum profit ₹', retypeAbove: 'Type again from ₹', ewayAbove: 'E-way bill above ₹', gstCycle: 'GST returns', kycAbove: 'Seller ID above ₹', proformaDays: 'Proforma valid (days)', minCash: 'Money now below ₹', stockDays: 'In stock longer than', pendDays: 'Price pending', recvDays: 'Not received', shipDays: 'Not delivered', sellerDays: 'Seller unpaid', expenseLimit: 'Expense approval above ₹', billRequiredAbove: 'Original bill above ₹', locations: 'Stock locations',
};
const short = (v) => (v === '' || v == null ? 'nothing' : Array.isArray(v) ? v.join(', ') : String(v)).slice(0, 80);

/** Two-step sign-in and the names on the sign-in page: the owner, with the code from the company mailbox. */
function SecurityToggles({ mailOff }) {
  const { S, user, toast, confirm, syncNow, health } = useStore();
  const owner = user.role === 'owner';
  const flip = (key, on, label, warn) => {
    if (key === 'twoStep' && on && mailOff) return toast('Turn on e-mail codes first (button above)', 'neg');
    confirm({
      title: `${label}: switch it ${on ? 'on' : 'off'}?`,
      warn,
      money: false,
      code: health?.mail ? 'security' : undefined,
      yes: `Yes, switch it ${on ? 'on' : 'off'}`,
      run: async (mail) => {
        await api.security({ patch: { [key]: on }, ...mail });
        await syncNow();
        toast(`${label} is ${on ? 'on' : 'off'}`);
      },
    });
  };
  return (
    <>
      <Toggle checked={!!S.settings.twoStep && !mailOff} disabled={!owner} onChange={(v) => owner && flip('twoStep', v, 'Two-step sign-in', v ? '' : 'Without the code, a stolen password is enough to open the whole book.')} label="Two-step sign-in for owner, admins & CA" hint="A 6-digit code is e-mailed after the password. On a phone they chose to remember it is asked again after 30 days" />
      <Toggle checked={S.settings.loginList === true} disabled={!owner} onChange={(v) => owner && flip('loginList', v, 'Names on the sign-in page', v ? 'Anyone who opens the site can read the names of your logins.' : '')} label="Show login cards on the sign-in page" hint="Off is safer: anyone who opens the site can read the names. Passwords are never shown." />
      {!owner && <Hint>Only the owner can change these.</Hint>}
    </>
  );
}
function PeriodRulesCard() {
  let { S, c: t, act, user } = useStore();
  let owner = user.role === 'owner';
  let r = S.settings.periodRules || [];
  let [i, a] = useState({
    from: '',
    startDay: 6,
    note: '',
  });
  let o = i.from
    ? [
        ...r,
        {
          from: i.from,
          startDay: +i.startDay,
        },
      ]
    : null;
  let s = [
    '2026-10-15',
    '2026-11-30',
    '2026-12-04',
    '2026-12-05',
    '2026-12-06',
    '2027-01-05',
    '2027-01-06',
    '2027-03-03',
  ];
  let c = shiftPeriod(t.curPeriod(), 1);
  return (
    <Card
      title="Month start day"
      sub="The month runs from the 6th to the 5th and has the name of the month it starts in. Salary is paid on the last day."
      icon={CalendarRangeIcon}
    >
      <div className="grid gap-5 xl:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-3">
          <DataTable
            dense
            rows={[
              {
                from: '',
                startDay: 1,
                note: 'Calendar months (history)',
                base: true,
              },
              ...r,
            ]}
            rowKey={(e) => e.from || 'base'}
            columns={[
              {
                key: 'f',
                label: 'From',
                mobile: 'title',
                render: (e) => <b>{e.base ? 'Start of books' : fmtDate(e.from)}</b>,
              },
              {
                key: 'd',
                label: 'Month runs',
                mobile: 'sub',
                render: (e) =>
                  e.startDay === 1 ? '1st → end of month' : `${e.startDay}th → ${e.startDay - 1}th`,
              },
              {
                key: 's',
                label: '',
                mobile: 'badge',
                render: (e) =>
                  e.base || e.from <= TODAY ? (
                    <Badge tone="muted">
                      <LockIcon className="h-3 w-3" />
                      In use · history
                    </Badge>
                  ) : (
                    <Badge tone="accent">Future</Badge>
                  ),
              },
              {
                key: 'x',
                label: '',
                render: (e) =>
                  !e.base &&
                  e.from > TODAY && owner && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      icon={TrashIcon}
                      aria-label="Remove future rule"
                      onClick={() =>
                        act(
                          (t) => removePeriodRule(t, e.from),
                          {
                            action: 'Removed a future month start day',
                            detail: e.from,
                          },
                          'Rule removed',
                          { ask: { title: 'Remove this month rule?', lines: [['From', fmtDate(e.from)]], word: 'CHANGE', yes: 'Yes, remove it' } }
                        )
                      }
                    />
                  ),
              },
            ]}
          />
          <div className="rounded-2xl border border-line p-3.5">
            <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.1em] text-muted">
              Change the rule from a future date
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_120px_auto] sm:items-end">
              <Field label="New rule starts on">
                <Input
                  type="date"
                  min={TODAY}
                  value={i.from}
                  onChange={(e) =>
                    a({
                      ...i,
                      from: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Start day">
                <Input
                  type="number"
                  min="1"
                  max="28"
                  value={i.startDay}
                  onChange={(e) =>
                    a({
                      ...i,
                      startDay: e.target.value,
                    })
                  }
                />
              </Field>
              <Button
                icon={PlusIcon}
                disabled={!owner}
                onClick={async () =>
                  (await act(
                    (e) => addPeriodRule(e, i),
                    {
                      action: 'Changed the month start day',
                      detail: `${i.from} start day ${i.startDay}`,
                    },
                    'Saved',
                    { ask: { title: 'Change the month rule?', lines: [['From', fmtDate(i.from)], ['Month starts on the', `${i.startDay}.`]], text: 'Profit, salaries and reports from that day on follow the new month. Months that are over stay as they are.', word: 'CHANGE', yes: 'Yes, change the month' } }
                  )) &&
                  a({
                    from: '',
                    startDay: 6,
                    note: '',
                  })
                }
              >
                Add
              </Button>
            </div>
            <Hint className="mt-2">
              {owner ? 'Only from today on. Months that are over never change.' : 'Only the owner can change the month rule.'}
            </Hint>
          </div>
        </div>
        <div>
          <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.1em] text-muted">
            Which day belongs to which month{o ? ' (with your new rule)' : ''}
          </div>
          <ul className="divide-y divide-line rounded-xl border border-line text-[13px]">
            {s.map((e) => {
              let t = periodOf(e, o || r);
              return (
                <li key={e} className="flex justify-between gap-3 px-3 py-2">
                  <span className="num">{fmtDate(e)}</span>
                  <b>{periodName(t)}</b>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 grid gap-1.5 text-[12.5px]">
            {[t.curPeriod(), c].map((e) => (
              <div key={e} className="flex justify-between rounded-lg bg-surface2 px-3 py-1.5">
                <b>{periodName(e)}</b>
                <span className="num text-muted">{periodSpan(e, o || r)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
