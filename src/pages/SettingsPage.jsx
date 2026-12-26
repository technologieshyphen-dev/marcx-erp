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
} from '../components/ui.jsx';
import { addPeriodRule, removePeriodRule, saveSettings } from '../lib/actions.js';
import { StartRealCard } from '../components/realStart.jsx';
import { MoneyAccountsCard } from '../components/money.jsx';
import { ResetDemoCard } from '../components/remove.jsx';
import { StorageCard } from '../components/storage.jsx';
import { STATE_CODES, TODAY, fmtDate } from '../lib/format.js';
import { periodName, periodOf, periodSpan, shiftPeriod } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
export function SettingsPage() {
  let { S, act, toast, health, mode } = useStore();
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
  let [i, a] = useState({
    ...S.settings,
  });
  let c = (e) =>
    a((t) => ({
      ...t,
      ...e,
    }));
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
  return (
    <>
      <PageHeader
        title="Settings"
        sub="Entered once, used everywhere — documents, alerts and calculations."
        actions={
          <Button
            icon={SaveIcon}
            onClick={() =>
              act(
                (e) => saveSettings(e, i),
                {
                  action: 'Changed settings',
                },
                'Settings saved'
              )
            }
          >
            Save settings
          </Button>
        }
      />
      <StartRealCard />
      <div id="money" className="scroll-mt-36 sm:scroll-mt-24">
        <MoneyAccountsCard />
      </div>
      <StorageCard />
      <PeriodRulesCard />
      <ResetDemoCard Card={Card} />
      <div id="company" className="grid scroll-mt-36 gap-5 sm:scroll-mt-24 xl:grid-cols-2">
        <Card title="Company" sub="Prints on every invoice, voucher and challan" icon={BuildingComplexIcon}>
          <div className="grid gap-3 sm:grid-cols-2">
            {l('company', 'Legal name')}
            {l('brand', 'Brand / short name')}
            {l('phone', 'Phone')}
            {l('cin', 'CIN')}
            <div className="sm:col-span-2">{l('address', 'Address')}</div>
            <Field label="Company GSTIN" required hint={i.gstin ? '15 characters · prints on every document' : 'Needed before the first GST bill'}>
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
        </Card>
        <div className="flex flex-col gap-5">
          <Card title="Calculations" icon={CalculatorIcon}>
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
                'Paid leave days per period',
                'Leave above this is deducted (basic + allowance ÷ 30 per day)',
                'number'
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Weekly day off" hint="Not counted as a working day">
                  <Select value={i.weeklyOff ?? 'Sunday'} onChange={(e) => c({ weeklyOff: e.target.value })} options={[['', 'No day off'], 'Sunday', 'Friday', 'Saturday', 'Monday']} />
                </Field>
                {l('payrollFrom', 'Live payroll starts in', 'Earlier months are added from Excel (Payroll)', 'month')}
              </div>
              {l('openingDate', 'Books start on', 'Opening balances are entered in Money accounts above', 'date')}
            </div>
          </Card>
          <Card title="Selling & GST" sub="Rules for every sale" icon={CalculatorIcon}>
            <div className="grid grid-cols-2 gap-3">
              {l('minProfit', 'Minimum profit per unit ₹', 'Below cost + this: reason and approval', 'number')}
              {l('retypeAbove', 'Type the amount again from ₹', 'Receipts read from a screenshot', 'number')}
              {l('ewayAbove', 'E-way bill reminder above ₹', 'Goods sent in one lot', 'number')}
              <Field label="Normal bill number series" hint="Ask your CA before changing it">
                <Select value={i.normalSeries || 'BOS'} onChange={(e) => c({ normalSeries: e.target.value })} options={[['BOS', 'BOS/ (as now)'], ['NB', 'NB/ – Normal bill'], ['CM', 'CM/ – Cash memo'], ['SB', 'SB/ – Sale bill']]} />
              </Field>
              <Field label="GST returns" hint="As the CA files them">
                <Select value={i.gstCycle || 'monthly'} onChange={(e) => c({ gstCycle: e.target.value })} options={[['monthly', 'Every calendar month'], ['quarterly', 'Every quarter (QRMP)']]} />
              </Field>
              {l('kycAbove', 'Seller ID needed for purchases above ₹', '0 = every purchase · a reason is needed to skip it', 'number')}
            </div>
          </Card>
          <Card title="Alert thresholds" icon={BellRingIcon}>
            <div className="grid grid-cols-2 gap-3">
              {l('minCash', 'Low cash below ₹', '', 'number')}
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
          </Card>
          <Card title="Claude (AI) connection" icon={ShieldCheckIcon}>
            <div className="flex flex-col gap-2 text-[13px]">
              <p>
                Work by chat: “add purchase: Daikin 1 ton 3 star from Anil Thrissur ₹25,800 cash”, “what does this dealer still owe?”, “export this month&apos;s sales”.
              </p>
              <ol className="list-decimal pl-5 text-muted">
                <li>In Claude: Settings → Connectors → Add custom connector.</li>
                <li>
                  Paste this URL: <b className="select-all font-mono text-ink">{window.location.origin}/api/mcp</b>
                </li>
                <li>Sign in with your MARCX login. Claude can do only what your role can do.</li>
              </ol>
              <Hint>Everything Claude enters waits as a draft (Approvals → Confirm & post) or a proforma. The audit log marks it “via Claude”.</Hint>
            </div>
          </Card>
          <div id="security" className="scroll-mt-36 sm:scroll-mt-24">
          <Card title="Security" icon={ShieldCheckIcon}>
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
              <Toggle
                checked={!!i.twoStep && !mailOff}
                onChange={(e) => {
                  if (e && mailOff) return toast('Turn on e-mail codes first (button above)', 'neg');
                  c({
                    twoStep: e,
                  });
                }}
                label="Two-step sign-in for owner, admins & CA"
                hint="A 6-digit code is e-mailed to their login e-mail after the password"
              />
              <Toggle
                checked={i.loginList === true}
                onChange={(e) =>
                  c({
                    loginList: e,
                  })
                }
                label="Show login cards on the sign-in page"
                hint="Off is safer: anyone who opens the site can read the names. Passwords are never shown."
              />
              <Callout tone="info">
                Issued bills are cancelled with a reason, never deleted. Other records can be deleted by an admin with
                an e-mailed code and wait 30 days in the recycle bin. Every change goes to the audit log and Google Drive. Use the Drive button in the top bar for backups.
              </Callout>
            </div>
          </Card>
          </div>
        </div>
      </div>
    </>
  );
}
function PeriodRulesCard() {
  let { S, c: t, act } = useStore();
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
      title="Accounting period (salary cycle)"
      sub="Salary is paid on the 5th. Month = 6th → 5th, named after the month it starts in. Dates use India time."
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
                  e.from > TODAY && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      icon={TrashIcon}
                      aria-label="Remove future rule"
                      onClick={() =>
                        act(
                          (t) => removePeriodRule(t, e.from),
                          {
                            action: 'Removed future period rule',
                            detail: e.from,
                          },
                          'Rule removed'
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
                onClick={() =>
                  act(
                    (e) => addPeriodRule(e, i),
                    {
                      action: 'Added period rule',
                      detail: `${i.from} start day ${i.startDay}`,
                    },
                    'Period rule saved'
                  ) &&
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
              Only today or later. Past periods and their totals never move — only the grouping of future
              dates changes.
            </Hint>
          </div>
        </div>
        <div>
          <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.1em] text-muted">
            Check: date → period{o ? ' (with your new rule)' : ''}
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
