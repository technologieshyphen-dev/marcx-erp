import {
  ArrowUpRightIcon,
  BadgeIndianRupeeIcon,
  BoxesIcon,
  CalendarClockIcon,
  CoinsIcon,
  HandCoinsIcon,
  InfoIcon,
  LaptopIcon,
  PackageCheckIcon,
  PiggyBankIcon,
  ReceiptIcon,
  RefrigeratorIcon,
  ShoppingCartIcon,
  SmartphoneIcon,
  SnowflakeIcon,
  TargetIcon,
  TrendingUpIcon,
  TriangleAlertIcon,
  TruckIcon,
  TvIcon,
  WalletIcon,
  WashingMachineIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PositionCard } from '../components/shared.jsx';
import { StartList } from '../components/realStart.jsx';
import { TodayList } from '../components/today.jsx';
import { MoneyNowCard } from '../components/money.jsx';
import { Button, Card, DataTable, DefList, Empty, Money, PageHeader, PeriodChip, Stat, cx } from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { CATEGORIES } from '../lib/catalog.js';
import { TODAY, daysBetween, fmtDate, inr, inrShort } from '../lib/format.js';
import { monthShort, periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { pendingChanges } from '../lib/approvals.js';
const greeting = () => {
  let e = new Date().getHours();
  return e < 12 ? 'Good morning' : e < 17 ? 'Good afternoon' : 'Good evening';
};
const TODAY_LABEL = new Date().toLocaleDateString('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
function ChartTooltip({ active, payload, label }) {
  return !active || !payload?.length ? null : (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-[12px] shadow-lift">
      <b className="block font-display text-[13px]">{periodShort(label)}</b>
      {payload.map((e) => (
        <div key={e.dataKey} className="num flex justify-between gap-4">
          <span className="text-muted">{e.name}</span>
          <b className={e.value < 0 ? 'text-neg' : ''}>{inr(e.value)}</b>
        </div>
      ))}
    </div>
  );
}
/** v3 · M8: what needs the owner today — overdue dealers, missing bills, old stock, approvals, low cash. */
function AttentionStrip() {
  let { c, S, user, system } = useStore();
  let nav = useNavigate();
  let overdue = c.sales().filter((s) => c.saleDue(s) > 0 && c.overdueDays(s) > 0);
  let noBill = c.unitsWithoutBill();
  let noId = c.purchases().filter((p) => p.contact && !c.kycOf(p.contact).length);
  let old = c.stockUnits().filter((u) => u.status === 'in_stock' && c.unitAge(u) > S.settings.stockDays);
  let pend = pendingChanges(S, user);
  let cash = c.closing();
  let low = c.hasMoney() && !c.money().below.length && cash < (+S.settings.minCash || 0);
  let due = (S.followups || []).filter((f) => f.status === 'open' && f.due <= TODAY);
  let items = [
    ...(system?.alerts || []).map((a) => ({ t: a.t, v: a.lvl === 'crit' ? 'Urgent' : 'Check', s: a.d, go: a.go || '/settings#storage', tone: a.lvl === 'crit' ? 'neg' : 'warn' })),
    overdue.length && { t: 'Dealer payment overdue', v: inr(overdue.reduce((a, s) => a + c.saleDue(s), 0)), s: `${new Set(overdue.map((s) => s.contact)).size} dealer(s) · ${overdue.length} invoice(s)`, go: '/receipts', tone: 'neg' },
    pend.length && { t: 'Pending approvals', v: pend.length, s: 'Edits / voids waiting', go: '/approvals', tone: 'warn' },
    noBill.length && { t: 'Units without bill', v: noBill.length, s: 'Collect from sellers', go: '/bills', tone: 'warn' },
    c.serialPending().length && { t: 'Serial number pending', v: c.serialPending().length, s: 'Look for the sticker', go: '/stock?f=noserial', tone: 'warn' },
    noId.length && { t: 'Purchases without seller ID', v: noId.length, s: 'Aadhaar / PAN photo', go: '/bills?f=kyc', tone: 'warn' },
    old.length && { t: `Older than ${S.settings.stockDays} days`, v: old.length, s: inr(old.reduce((a, u) => a + c.unitCost(u), 0)), go: '/reports?f=stock', tone: 'warn' },
    due.length && { t: 'Follow-ups due', v: due.length, s: 'Today or late', go: '/followups?f=due', tone: 'warn' },
    low && { t: 'Low cash', v: inr(cash), s: `below ${inr(+S.settings.minCash || 0)}`, go: '/banking', tone: 'neg' },
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
      {items.map((x) => (
        <button
          key={x.t}
          type="button"
          onClick={() => nav(x.go)}
          className={cx('min-w-[160px] max-w-[240px] shrink-0 rounded-2xl border px-3.5 py-2.5 text-left transition hover:-translate-y-0.5', x.tone === 'neg' ? 'border-neg/30 bg-neg-soft' : 'border-warn/30 bg-warn-soft')}
        >
          <span className={cx('block text-[11px] font-bold uppercase tracking-wide', x.tone === 'neg' ? 'text-neg' : 'text-warn')}>{x.t}</span>
          <b className="num block font-display text-[19px] leading-tight">{x.v}</b>
          <span className="block text-[11.5px] text-muted">{x.s}</span>
        </button>
      ))}
    </div>
  );
}
function OwnerHome() {
  let { c: e, S, month, user, taxOk, alerts } = useStore();
  let a = useNavigate();
  let o = e.stockUnits();
  let s = e.incomingUnits();
  let c = e.monthPL(month);
  let l = month === e.curPeriod();
  let u = e.sales().reduce((t, n) => t + e.saleDue(n), 0) + e.openDueAll();
  let d = e.purchases().reduce((t, n) => t + e.pbDue(n), 0) + e.openOweAll();
  let f = e.months().map(e.monthPL);
  let p = alerts
    .filter((e) => e.lvl !== 'info')
    .slice(0, 6);
  let m = CATEGORIES.map((t) => {
    let n = o.filter((e) => e.cat === t.key);
    return {
      k: t.key,
      label: t.label,
      n: n.length,
      v: n.reduce((t, n) => t + e.unitCost(n), 0),
    };
  }).filter((e) => e.n);
  let h = Math.max(1, ...m.map((e) => e.v));
  let g = e
    .sales()
    .filter(taxOk)
    .slice()
    .sort((e, t) => t.date.localeCompare(e.date))
    .slice(0, 5);
  let _ = {
    AC: SnowflakeIcon,
    iPhone: SmartphoneIcon,
    Android: SmartphoneIcon,
    Laptop: LaptopIcon,
    TV: TvIcon,
    Fridge: RefrigeratorIcon,
    WM: WashingMachineIcon,
  };
  return (
    <>
      <PageHeader
        main={false}
        title={
          <>
            {greeting()}
            {', '}
            {user.name.split(' ')[0]}{' '}
            <span className="inline-block origin-bottom-right animate-fade-up">👋</span>
          </>
        }
        sub={`${TODAY_LABEL} · ${S.settings.company}`}
        actions={
          <>
            {can(user, 'purchases', 'own') && (
              <Button icon={ShoppingCartIcon} onClick={() => a('/purchases?new=1')}>
                Purchase
              </Button>
            )}
            {can(user, 'sales', 'full') && (
              <Button variant="ok" icon={ReceiptIcon} onClick={() => a('/sales?new=1')}>
                Sale
              </Button>
            )}
            {can(user, 'expenses', 'full') && (
              <Button
                variant="secondary"
                icon={WalletIcon}
                onClick={() => a('/expenses?new=1')}
                className="hidden sm:inline-flex"
              >
                Expense
              </Button>
            )}
            {can(user, 'receipts', 'full') && (
              <Button
                variant="secondary"
                icon={CoinsIcon}
                onClick={() => a('/receipts?new=1')}
                className="hidden sm:inline-flex"
              >
                Dealer receipt
              </Button>
            )}
            {can(user, 'investors', 'full') && (
              <Button
                variant="secondary"
                icon={PiggyBankIcon}
                onClick={() => a('/investors?new=1')}
                className="hidden md:inline-flex"
              >
                Investment
              </Button>
            )}
          </>
        }
      />
      <MoneyNowCard />
      <PeriodChip />
      <StartList />
      <AttentionStrip />
      {user.staffId && <TodayList compact />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat
          label="In stock now"
          value={`${o.length} ${o.length === 1 ? 'item' : 'items'}`}
          sub={`${inr(o.reduce((t, n) => t + e.unitCost(n), 0))} at cost`}
          icon={BoxesIcon}
          onClick={() => a('/stock')}
        />
        <Stat
          label="Incoming · paid, not received"
          value={`${s.length} ${s.length === 1 ? 'item' : 'items'}`}
          sub={`${inr(s.reduce((t, n) => t + e.unitPaid(n), 0))} paid`}
          icon={TruckIcon}
          tone="accent"
          onClick={() => a('/purchases?f=incoming')}
        />
        <Stat
          label="To receive from buyers"
          value={inr(u)}
          sub={`${e.sales().filter((t) => e.saleDue(t) > 0).length} invoices due`}
          icon={ArrowUpRightIcon}
          tone="ok"
          onClick={() => a('/sales?f=due')}
        />
        <Stat
          label="To pay sellers"
          value={inr(d)}
          sub={`${e.purchases().filter((t) => e.pbDue(t) > 0).length} bills`}
          icon={HandCoinsIcon}
          tone="warn"
          valueTone={d ? 'text-neg' : ''}
          onClick={() => a('/purchases?f=due')}
        />
        <Stat
          label={`Final profit · ${periodShort(month)}${l ? ' (so far)' : ''}`}
          value={inr(c.final)}
          sub={`${c.count} sold · gross ${inrShort(c.gross)}`}
          icon={TrendingUpIcon}
          tone={c.final < 0 ? 'neg' : 'brand'}
          valueTone={c.final < 0 ? 'text-neg' : 'text-pos'}
          onClick={() => a('/reports')}
          className="col-span-2 xl:col-span-1"
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card
          title="Period by period"
          sub="Gross and final profit of each accounting period (6th → 5th)"
          className="xl:col-span-2"
          actions={
            <div className="flex items-center gap-3 text-[12px] font-semibold text-muted">
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm bg-brand/30" />
                Gross
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm bg-brand" />
                Final
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm bg-neg" />
                Loss
              </span>
            </div>
          }
        >
          {!f.some((x) => x.gross || x.final) ? (
            <Empty text="The chart starts with the first sale." />
          ) : (
          <div className="h-[260px] w-full sm:h-[300px]">
            <ResponsiveContainer>
              <BarChart
                data={f}
                margin={{
                  top: 8,
                  right: 4,
                  left: -8,
                  bottom: 0,
                }}
                barGap={4}
              >
                <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
                <XAxis
                  dataKey="m"
                  tickFormatter={monthShort}
                  tickLine={false}
                  axisLine={false}
                  tick={{
                    fill: 'rgb(var(--muted))',
                    fontSize: 12,
                  }}
                />
                <YAxis
                  domain={[(min) => Math.min(0, min), (max) => Math.max(0, max)]}
                  tickFormatter={(e) => inrShort(e)}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tick={{
                    fill: 'rgb(var(--muted))',
                    fontSize: 11,
                  }}
                />
                <ReferenceLine y={0} stroke="rgb(var(--muted) / .5)" />
                <Tooltip
                  content={<ChartTooltip />}
                  cursor={{
                    fill: 'rgb(var(--brand) / .06)',
                  }}
                />
                <Bar
                  dataKey="gross"
                  name="Gross"
                  fill="rgb(var(--brand) / .28)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={34}
                />
                <Bar dataKey="final" name="Final" radius={[6, 6, 0, 0]} maxBarSize={34}>
                  {f.map((e) => (
                    <Cell key={e.m} fill={e.final < 0 ? 'rgb(var(--neg))' : 'rgb(var(--brand))'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </Card>
        {can(user, 'partners') && (
          <Card title="Balance check" sub={`${e.partners().map((x) => x.name).join(' · ')} and investors`}>
            <PositionCard />
          </Card>
        )}
      </div>
      <OpsHome />
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <Card
          title="Needs attention"
          sub="Top alerts"
          actions={
            <Button variant="ghost" size="sm" onClick={() => a('/alerts')}>
              View all
            </Button>
          }
        >
          {p.length ? (
            <ul className="flex flex-col gap-2">
              {p.map((e, t) => (
                <li key={t} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                  <span
                    className={cx(
                      'grid h-8 w-8 shrink-0 place-items-center rounded-lg',
                      e.lvl === 'crit' ? 'bg-neg text-white' : 'bg-warn-soft text-warn'
                    )}
                  >
                    {e.lvl === 'crit' ? (
                      <TriangleAlertIcon className="h-4 w-4" />
                    ) : (
                      <InfoIcon className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-[13px]">{e.t}</b>
                    <span className="block truncate text-[12px] text-muted">{e.d}</span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => a(e.go)}>
                    Open
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text="All clear — nothing needs attention." icon={PackageCheckIcon} />
          )}
        </Card>
        <Card
          title="Stock by category"
          sub="Unsold count and cost (agreed price)"
          actions={
            <Button variant="ghost" size="sm" onClick={() => a('/stock')}>
              Stock room
            </Button>
          }
        >
          {!m.length && <Empty text="Nothing in stock yet." />}
          <ul className="flex flex-col gap-3.5">
            {m.map((e) => {
              let T = _[e.k] || BoxesIcon;
              return (
                <li key={e.k} className="flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    <T className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 text-[13px]">
                      <b>{e.label}</b>
                      <span className="num font-semibold">{inr(e.v)}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-brand to-accent"
                          style={{
                            width: `${(e.v / h) * 100}%`,
                          }}
                        />
                      </div>
                      <span className="num w-12 text-right text-[12px] text-muted">
                        {e.n}
                        {' pcs'}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card
          title="Recent sales"
          actions={
            <Button variant="ghost" size="sm" onClick={() => a('/sales')}>
              All sales
            </Button>
          }
          className="lg:col-span-2 xl:col-span-1"
        >
          {!g.length && <Empty text="No sale yet." />}
          <ul className="divide-y divide-line">
            {g.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => a(`/sales?open=${encodeURIComponent(t.id)}`)}
                  className="flex w-full items-center gap-3 py-2.5 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-[13px]">
                      {t.lines.map((t) => e.uname(e.U(t.unit))).join(', ')}
                    </b>
                    <span className="text-[12px] text-muted">
                      {t.id}
                      {' · '}
                      {e.C(t.contact).name}
                      {' · '}
                      {fmtDate(t.date)}
                    </span>
                  </div>
                  <div className="text-right">
                    <b className="num block text-[13.5px]">{inr(e.saleNet(t))}</b>
                    <Money v={e.saleProfit(t)} className="text-[12px]" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
function StaffHome() {
  let { c, S, user, month } = useStore();
  let i = useNavigate();
  let a = c.byId(S.staff, user.staffId);
  if (!a) {
    return <Empty text="Your login is not linked to a staff record yet." />;
  }
  let o = c.payroll(month).find((e) => e.st.id === a.id);
  let s = c.staffPerf().find((e) => e.st.id === a.id);
  return o ? (
    <>
      <PageHeader
        main={false}
        title={`${greeting()}, ${a.name}`}
        sub={TODAY_LABEL}
        actions={
          <>
            <Button icon={ShoppingCartIcon} onClick={() => i('/purchases?new=1')}>
              New purchase
            </Button>
            <Button variant="secondary" icon={BoxesIcon} onClick={() => i('/stock')}>
              Find in stock
            </Button>
          </>
        }
      />
      <TodayList />
      <PeriodChip />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={`Bought · ${periodShort(month)}`}
          value={`${o.items} items`}
          sub={`Target ${o.sal.target}`}
          icon={TargetIcon}
        />
        <Stat
          label="Extra items"
          value={o.extra}
          sub={`Incentive ${inr(o.inc)}`}
          icon={TrendingUpIcon}
          tone="ok"
        />
        <Stat
          label="Still to sell (yours)"
          value={s.unsold}
          sub="from your purchases"
          icon={BoxesIcon}
          tone="accent"
          onClick={() => i('/stock')}
        />
        <Stat
          label="Net pay · this period"
          value={inr(o.net)}
          sub={`${o.status} · due ${fmtDate(c.pRange(month).end)}`}
          icon={WalletIcon}
          tone="warn"
          onClick={() => i('/payroll')}
        />
      </div>
      <Card
        title="Target progress"
        sub={`${o.items} of ${o.sal.target} items · ${periodSpan(month, c.RULES)}`}
      >
        <div className="h-3 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand to-accent"
            style={{
              width: `${Math.min(100, (o.items / Math.max(1, o.sal.target)) * 100)}%`,
            }}
          />
        </div>
        <p className="mt-2 text-[12.5px] text-muted">
          {'Every item above the target earns '}
          {inr(o.sal.rate)}. Purchases on the 1st–5th count in the previous period.
        </p>
      </Card>
    </>
  ) : (
    <Empty text="You are not on payroll in this period." />
  );
}
function InvestorHome() {
  let { c, S, user } = useStore();
  let nav = useNavigate();
  let r = c.byId(S.investors, user.investorId);
  let L = r ? c.capLedger(r.id) : null;
  let mine = (S.closings || []).filter((x) => x.status === 'closed').slice(-6).reverse();
  return (
    <>
      <PageHeader
        main={false} title={`${greeting()}, ${r?.name || user.name}`} sub={`Your investment with ${S.settings.brand || S.settings.company}`} />
      {r ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Your account" sub="Running balance">
            <DefList
              rows={[
                ['Capital put in', inr(L.introduced)],
                ['− Withdrawn', inr(L.withdrawn)],
                ['+ Profit share credited', inr(L.credited)],
                ['− Profit paid to you', inr(L.paid)],
                ['= Balance', inr(L.closing), true],
              ]}
            />
            <Button className="mt-3" variant="secondary" onClick={() => nav('/investors')}>
              Full statement
            </Button>
          </Card>
          <Card title="Recent months" sub="Your share is credited when a month is closed">
            <DataTable
              dense
              rows={mine}
              empty="No month closed yet"
              columns={[
                { key: 'p', label: 'Period', mobile: 'title', render: (x) => periodName(x.id) },
                { key: 'cd', label: 'Your capital-days', num: true, render: (x) => Math.round(x.figures?.capDays || 0).toLocaleString('en-IN') },
                { key: 'm', label: 'Your share', num: true, mobile: 'amount', render: (x) => inr(x.figures?.mine || 0) },
              ]}
            />
          </Card>
        </div>
      ) : (
        <Empty text="Your login is not linked to an investor account yet." />
      )}
    </>
  );
}
function OpsHome() {
  let { c, month } = useStore();
  let n = useNavigate();
  let r = c.payroll(month);
  let i = c.pRange(month);
  let a = r.reduce((e, t) => e + t.net, 0);
  let o = r.reduce((e, t) => e + t.balance, 0);
  let s = daysBetween(TODAY, i.end);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.6fr]">
      <Card
        title="Salary"
        sub={`${periodName(month)} · paid on ${fmtDate(i.end)}`}
        icon={BadgeIndianRupeeIcon}
        actions={
          <Button variant="ghost" size="sm" onClick={() => n('/payroll')}>
            Payroll
          </Button>
        }
      >
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="num font-display text-[26px] font-extrabold leading-none">{inr(o)}</div>
            <div className="mt-1 text-[12px] text-muted">
              {'balance to pay of '}
              {inr(a)}
              {' net'}
            </div>
          </div>
          <div
            className={cx(
              'flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-bold',
              s <= 3 && s >= 0 ? 'bg-warn-soft text-warn' : 'bg-surface2 text-muted'
            )}
          >
            <CalendarClockIcon className="h-4 w-4" />
            {s > 0 ? `${s} days to salary day` : s === 0 ? 'Salary day today' : 'Period closed'}
          </div>
        </div>
      </Card>
      <Card
        title="Staff target status"
        sub="Items bought this period vs target"
        icon={TargetIcon}
        actions={
          <Button variant="ghost" size="sm" onClick={() => n('/performance')}>
            Performance
          </Button>
        }
      >
        {!r.some((e) => e.sal.target > 0) && <Empty text="No staff with a target yet. Set it in Payroll." />}
        <ul className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {r
            .filter((e) => e.sal.target > 0)
            .map((e) => {
              let t = Math.min(100, (e.items / e.sal.target) * 100);
              return (
                <li key={e.st.id}>
                  <div className="flex justify-between text-[12.5px]">
                    <b>{e.st.name}</b>
                    <span
                      className={cx('num font-semibold', e.items >= e.sal.target ? 'text-pos' : 'text-muted')}
                    >
                      {e.items}/{e.sal.target}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
                    <div
                      className={cx(
                        'h-full rounded-full',
                        e.items >= e.sal.target ? 'bg-ok' : 'bg-gradient-to-r from-brand to-accent'
                      )}
                      style={{
                        width: `${t}%`,
                      }}
                    />
                  </div>
                </li>
              );
            })}
        </ul>
      </Card>
    </div>
  );
}
export function HomePage() {
  let { user } = useStore();
  if (user.role === 'investor') {
    return <InvestorHome />;
  }
  if (user.role === 'staff') {
    return <StaffHome />;
  }
  return <OwnerHome />;
}
