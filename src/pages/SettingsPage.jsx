import {
  BellRingIcon,
  BuildingComplexIcon,
  CalculatorIcon,
  CalendarRangeIcon,
  LockIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  ShieldCheckIcon,
  TrashIcon,
} from 'lucide-react';
import { useState } from 'react';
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
  Sheet,
  Toggle,
} from '../components/ui.jsx';
import { addPeriodRule, removePeriodRule, saveSettings } from '../lib/actions.js';
import { STATE_CODES, TODAY, fmtDate } from '../lib/format.js';
import { periodName, periodOf, periodSpan, shiftPeriod } from '../lib/periods.js';
import { useStore } from '../store.jsx';
export function SettingsPage() {
  let { S, act, resetDemo, toast } = useStore();
  let [i, a] = useState({
    ...S.settings,
  });
  let [o, s] = useState(false);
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
      <PeriodRulesCard />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Company" sub="Prints on every invoice, voucher and challan" icon={BuildingComplexIcon}>
          <div className="grid gap-3 sm:grid-cols-2">
            {l('company', 'Legal name')}
            {l('brand', 'Brand / short name')}
            {l('phone', 'Phone')}
            {l('cin', 'CIN')}
            <div className="sm:col-span-2">{l('address', 'Address')}</div>
            <Field label="Company GSTIN" hint="15 characters · prints on every document">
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
                hint="v4: agreed purchase price (even if the seller is not fully paid yet)"
              >
                <Segmented
                  value={i.costBasis}
                  onChange={(e) =>
                    c({
                      costBasis: e,
                    })
                  }
                  options={[
                    ['agreed', 'Agreed price (v4)'],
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
                {l('opening', 'Opening balance on go-live', 'October closing from Excel', 'number')}
                {l('openingDate', 'Go-live date', '', 'date')}
              </div>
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
            </div>
          </Card>
          <Card title="Security" icon={ShieldCheckIcon}>
            <div className="flex flex-col gap-3">
              <Toggle
                checked={!!i.twoStep}
                onChange={(e) =>
                  c({
                    twoStep: e,
                  })
                }
                label="Two-step sign-in for owners & accountant"
                hint="6-digit code to their mobile after the password"
              />
              <Callout tone="info">
                Records are cancelled with a reason, never deleted. Every change goes to the audit log. Daily
                backups on the live system.
              </Callout>
            </div>
          </Card>
          <Card title="Demo data">
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 text-[12.5px] text-muted">
                Data is saved in this browser. Owners can connect a private Drive-synced folder using Backup
                in the top bar. Reset brings back sample data (users and passwords too).
              </p>
              <Button variant="danger-soft" icon={RotateCcwIcon} onClick={() => s(true)}>
                Reset demo data
              </Button>
            </div>
          </Card>
        </div>
      </div>
      <Sheet
        open={o}
        onClose={() => s(false)}
        title="Reset all demo data?"
        footer={
          <>
            <Button variant="secondary" onClick={() => s(false)}>
              Keep my data
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                resetDemo();
                s(false);
                toast('Demo data reset');
              }}
            >
              Reset
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">
          Everything you entered in this browser is replaced by the sample data. You will stay signed in if
          your user exists in the sample.
        </p>
      </Sheet>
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
