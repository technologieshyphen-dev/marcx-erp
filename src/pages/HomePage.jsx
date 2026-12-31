import {
  BadgeIndianRupeeIcon,
  BoxesIcon,
  CoinsIcon,
  InfoIcon,
  LaptopIcon,
  PackageCheckIcon,
  ReceiptIcon,
  RefrigeratorIcon,
  ScaleIcon,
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
import { CheckCard } from '../components/attendance.jsx';
import { StartList } from '../components/realStart.jsx';
import { HoldCard } from '../components/proforma.jsx';
import { TodayList } from '../components/today.jsx';
import { TargetBar } from './StaffProfitPage.jsx';
import { MyAccount } from './InvestorsPage.jsx';
import { MoneyNowCard } from '../components/money.jsx';
import { MoneyLines } from '../components/entry.jsx';
import { Button, Card, Empty, Money, PageHeader, PeriodChip, Stat, cx } from '../components/ui.jsx';
import { can, canAdd, seesCost } from '../lib/access.js';
import { CATEGORIES } from '../lib/catalog.js';
import { TODAY, fmtDate, inr, inrShort } from '../lib/format.js';
import { monthShort, periodName, periodShort } from '../lib/periods.js';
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
  let full = seesCost(user);
  let overdue = full ? c.sales().filter((s) => c.saleDue(s) > 0 && c.overdueDays(s) > 0) : [];
  let noBill = c.unitsWithoutBill();
  let noId = c.purchases().filter((p) => p.contact && !c.kycOf(p.contact).length);
  let old = c.stockUnits().filter((u) => u.status === 'in_stock' && c.unitAge(u) > S.settings.stockDays);
  let pend = pendingChanges(S, user);
  let cash = c.closing();
  let low = full && c.hasMoney() && !c.money().below && cash < (+S.settings.minCash || 0);
  let due = (S.followups || []).filter((f) => f.status === 'open' && f.due <= TODAY);
  let items = [
    ...(system?.alerts || []).map((a) => ({ t: a.t, v: a.lvl === 'crit' ? 'Urgent' : 'Check', s: a.d, go: a.go || '/settings#storage', tone: a.lvl === 'crit' ? 'neg' : 'warn' })),
    overdue.length && { t: 'Dealer payment overdue', v: inr(overdue.reduce((a, s) => a + c.saleDue(s), 0)), s: `${new Set(overdue.map((s) => s.contact)).size} dealer(s) · ${overdue.length} bill(s)`, go: '/dues', tone: 'neg' },
    pend.length && { t: 'Pending approvals', v: pend.length, s: 'Edits / voids waiting', go: '/approvals', tone: 'warn' },
    noBill.length && { t: 'Items without bill', v: noBill.length, s: 'Collect from sellers', go: '/bills', tone: 'warn' },
    c.serialPending().length && { t: 'Serial number pending', v: c.serialPending().length, s: 'Look for the sticker', go: '/stock?f=noserial', tone: 'warn' },
    noId.length && { t: 'Purchases without seller ID', v: noId.length, s: 'Aadhaar / PAN photo', go: '/bills?f=kyc', tone: 'warn' },
    old.length && { t: `Older than ${S.settings.stockDays} days`, v: old.length, s: full ? inr(old.reduce((a, u) => a + c.unitCost(u), 0)) : 'Offer them first', go: full ? '/reports?f=stock' : '/stock', tone: 'warn' },
    due.length && { t: 'Follow-ups due', v: due.length, s: 'Today or late', go: '/followups?f=due', tone: 'warn' },
    low && { t: 'Money now is low', v: inr(cash), s: `below ${inr(+S.settings.minCash || 0)}`, go: '/banking', tone: 'neg' },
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
  let { c: e, S, month, setMonth, user, taxOk, alerts } = useStore();
  let a = useNavigate();
  let o = e.stockUnits();
  let s = e.incomingUnits();
  let c = e.monthPL(month);
  let boughtNow = e.purchases().filter((p) => e.pOf(p) === month).reduce((n, p) => n + p.lines.length, 0);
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
  let full = seesCost(user);
  let h = Math.max(1, ...m.map((e) => (full ? e.v : e.n)));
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
            {canAdd(user, 'purchases') && (
              <Button icon={ShoppingCartIcon} onClick={() => a('/purchases?new=1')}>
                Purchase
              </Button>
            )}
            {canAdd(user, 'sales') && (
              <Button variant="ok" icon={ReceiptIcon} onClick={() => a('/sales?new=1')}>
                Sale
              </Button>
            )}
            {canAdd(user, 'expenses') && (
              <Button
                variant="secondary"
                icon={WalletIcon}
                onClick={() => a('/expenses?new=1')}
                className="hidden sm:inline-flex"
              >
                Expense
              </Button>
            )}
            {canAdd(user, 'receipts') && (
              <Button
                variant="secondary"
                icon={CoinsIcon}
                onClick={() => a('/receipts?new=1')}
                className="hidden sm:inline-flex"
              >
                Dealer receipt
              </Button>
            )}
          </>
        }
      />
      <CheckCard />
      {can(user, 'banking') && <MoneyNowCard />}
      <ProfitCards />
      <DuesCards />
      <PeriodChip />
      <StartList />
      <AttentionStrip />
      {can(user, 'sales') && <HoldCard onOpen={() => a('/sales?f=proforma')} />}
      {user.staffId && <TodayList compact />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="In stock now" value={`${o.length} ${o.length === 1 ? 'item' : 'items'}`} sub={seesCost(user) ? `${inr(o.reduce((t, n) => t + e.unitCost(n), 0))} at purchase price` : ''} icon={BoxesIcon} onClick={() => a('/stock')} />
        <Stat label="Paid, still to come" value={`${s.length} ${s.length === 1 ? 'item' : 'items'}`} sub={seesCost(user) ? `${inr(s.reduce((t, n) => t + e.unitPaid(n), 0))} paid` : ''} icon={TruckIcon} tone="accent" onClick={() => a('/purchases?f=incoming')} />
        {full && <Stat label={`Sold in ${periodShort(month)}`} value={`${c.count} ${c.count === 1 ? 'item' : 'items'}`} sub={`Profit from sales ${inrShort(c.gross)}`} icon={ReceiptIcon} tone="ok" onClick={() => a('/sales')} />}
        <Stat label={`Bought in ${periodShort(month)}`} value={`${boughtNow} ${boughtNow === 1 ? 'item' : 'items'}`} sub="All staff together" icon={ShoppingCartIcon} tone="warn" onClick={() => a(can(user, 'staffprofit', 'full') ? '/staff-profit' : '/purchases')} />
      </div>
      {full && <div className="grid gap-5 xl:grid-cols-3">
        <Card
          title="Month by month"
          sub="Profit from sales, and what is left after expenses"
          className={can(user, 'partners') ? 'xl:col-span-2' : 'xl:col-span-3'}
          actions={
            <div className="flex items-center gap-3 text-[12px] font-semibold text-muted">
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm bg-brand/30" />
                From sales
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm bg-brand" />
                Left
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
                onClick={(x) => x?.activeLabel && can(user, 'partners') && (setMonth(x.activeLabel), a('/profit'))}
                className="cursor-pointer"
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
                  name="Profit from sales"
                  fill="rgb(var(--brand) / .28)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={34}
                />
                <Bar dataKey="final" name="Left after costs" radius={[6, 6, 0, 0]} maxBarSize={34}>
                  {f.map((e) => (
                    <Cell key={e.m} fill={e.final < 0 ? 'rgb(var(--neg))' : 'rgb(var(--brand))'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </Card>
        {can(user, 'partners') && <OwnMoneyCard />}
      </div>}
      {user.role !== 'billing' && <OpsHome />}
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
          title="Stock by kind"
          sub={full ? 'Not sold yet, at purchase price' : 'Not sold yet'}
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
                <li key={e.k}>
                 <button type="button" onClick={() => a(`/stock?cat=${encodeURIComponent(e.k)}`)} className="flex w-full items-center gap-3 rounded-xl text-left hover:bg-brand-soft/40">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    <T className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 text-[13px]">
                      <b>{e.label}</b>
                      {full && <span className="num font-semibold">{inr(e.v)}</span>}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-brand to-accent"
                          style={{
                            width: `${((full ? e.v : e.n) / h) * 100}%`,
                          }}
                        />
                      </div>
                      <span className="num w-12 text-right text-[12px] text-muted">
                        {e.n}
                        {' pcs'}
                      </span>
                    </div>
                  </div>
                 </button>
                </li>
              );
            })}
          </ul>
        </Card>
        {full && <Card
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
                      {e.billNo(t.id)}
                      {' · '}
                      {e.C(t.contact).name}
                      {' · '}
                      {fmtDate(t.date)}
                    </span>
                  </div>
                  <div className="text-right">
                    <b className="num block text-[13.5px]">{inr(e.saleNet(t))}</b>
                    {seesCost(user) && <Money v={e.saleProfit(t)} className="text-[12px]" />}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Card>}
      </div>
    </>
  );
}
/** "This month" and "till today" beside each other; both open the page behind them. */
function ProfitCards() {
  const { c, user } = useStore();
  const nav = useNavigate();
  if (!can(user, 'partners')) return null;
  const cur = c.curPeriod();
  const m = c.monthPL(cur);
  const t = c.totalProfit();
  const forInvestors = c.monthProfit(cur).investorTotal;
  const wrong = Math.abs(t.difference) > 1;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Stat label={`Profit of ${periodName(cur)}, till today`} value={`${m.final < 0 ? '− ' : ''}${inr(Math.abs(m.final))}`} valueTone={m.final < 0 ? 'text-neg' : 'text-pos'} tone={m.final < 0 ? 'neg' : 'brand'} sub={forInvestors > 0 ? `${inr(forInvestors)} of it is for outside investors` : 'Profit from sales, minus expenses'} icon={TrendingUpIcon} onClick={() => nav('/profit')} />
      <Stat label="Total profit till today" value={`${t.profit < 0 ? '− ' : ''}${inr(Math.abs(t.profit))}`} valueTone={t.profit < 0 ? 'text-neg' : 'text-pos'} tone={wrong || t.profit < 0 ? 'neg' : 'ok'} sub={wrong ? `The two ways differ by ${inr(Math.abs(t.difference))}. Tap to look` : `${inr(t.B)} there, ${inr(t.A)} put in`} icon={ScaleIcon} onClick={() => nav('/profit?t=total')} />
    </div>
  );
}

const SHOW_DUES = 4;
function DuesCard({ title, side, list, tone }) {
  const nav = useNavigate();
  const total = list.reduce((a, x) => a + x.due, 0);
  const page = `/dues${side === 'sellers' ? '?f=sellers' : ''}`;
  const one = (id) => `/dues?${side === 'sellers' ? 'f=sellers&' : ''}who=${encodeURIComponent(id)}`;
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <button type="button" onClick={() => nav(page)} className="flex min-h-14 w-full items-baseline justify-between gap-3 px-4 py-3.5 text-left hover:bg-brand-soft/40">
        <span className="text-[14px] font-bold">{title}</span>
        <b className={cx('num font-display text-[22px]', tone)}>{inr(total)}</b>
      </button>
      {list.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {list.slice(0, SHOW_DUES).map((x) => (
            <li key={x.k.id}>
              <button type="button" onClick={() => nav(one(x.k.id))} className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-brand-soft/40">
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[13.5px]">{x.k.name}</b>
                  <span className="block truncate text-[12px] text-muted">{x.lines.map((l) => l.what || l.bill).join(', ')}</span>
                </span>
                <b className="num shrink-0 text-[14px]">{inr(x.due)}</b>
              </button>
            </li>
          ))}
          {list.length > SHOW_DUES && (
            <li>
              <button type="button" onClick={() => nav(page)} className="min-h-11 w-full px-4 text-left text-[13px] font-semibold text-brand hover:bg-brand-soft/40">
                All {list.length}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
function DuesCards() {
  const { c, user } = useStore();
  if (!can(user, 'dues')) return null;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <DuesCard title="Dealers owe us" side="dealers" list={c.dealersOwe()} tone="text-pos" />
      <DuesCard title="We owe sellers" side="sellers" list={c.weOwe()} tone="text-neg" />
    </div>
  );
}

/** Where the partners' and investors' money is now. */
function OwnMoneyCard() {
  const { c } = useStore();
  const nav = useNavigate();
  const t = c.totalProfit();
  const words = { money: ['Money now', '/banking'], credit: ['Credit given (Kadam)', '/credit'], dealers: ['Dealers owe us', '/dues'], stock: ['Stock at purchase price', '/stock'], sellers: ['We owe sellers', '/dues?f=sellers'] };
  return (
    <Card title="Where the money is" sub="Today">
      <MoneyLines rows={[...t.has.map((h) => ({ key: h.id, label: words[h.id][0], amount: h.amount, onClick: () => nav(words[h.id][1]) })), { label: 'Together', amount: t.B, strong: true, onClick: () => nav('/profit?t=total') }]} />
    </Card>
  );
}

/** A staff login: only its own work, attendance and pay. The server sends nothing else to it. */
function StaffHome() {
  const { c, S, user, month } = useStore();
  const nav = useNavigate();
  const me = c.byId(S.staff, user.staffId);
  if (!me) return <Empty text="Your login is not linked to a staff member yet. Ask the owner." />;
  const pay = c.payroll(month).find((l) => l.st.id === me.id);
  const buys = c.purchases();
  const items = (list) => list.reduce((a, p) => a + p.lines.length, 0);
  const money = (list) => list.reduce((a, p) => a + (+p.total || 0), 0);
  const today = buys.filter((p) => p.date === TODAY);
  const now = buys.filter((p) => c.pOf(p) === month);
  const sold = buys.flatMap((p) => p.lines).filter((u) => c.U(u)?.status === 'sold').length;
  return (
    <>
      <PageHeader
        main={false}
        title={`${greeting()}, ${me.name}`}
        sub={TODAY_LABEL}
        actions={
          <>
            {canAdd(user, 'purchases') && (
              <Button icon={ShoppingCartIcon} onClick={() => nav('/purchases?new=1')}>
                Purchase
              </Button>
            )}
            {canAdd(user, 'sales') && (
              <Button variant="ok" icon={ReceiptIcon} onClick={() => nav('/sales?new=1')}>
                Sale
              </Button>
            )}
          </>
        }
      />
      <CheckCard />
      <PeriodChip />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="I bought today" value={items(today)} sub={inr(money(today))} icon={ShoppingCartIcon} onClick={() => nav('/purchases')} />
        <Stat label={`I bought in ${periodShort(month)}`} value={items(now)} sub={inr(money(now))} icon={ShoppingCartIcon} tone="accent" onClick={() => nav('/purchases')} />
        <Stat label="Sold of my items" value={sold} sub={`of ${items(buys)} I bought`} icon={BoxesIcon} tone="ok" onClick={() => nav('/purchases')} />
        {pay && !pay.inactive && <Stat label="My salary this month" value={inr(pay.net)} sub={pay.paid ? `${inr(pay.paid)} paid` : `On ${fmtDate(c.pRange(month).end)}`} icon={WalletIcon} tone="warn" onClick={() => nav('/payroll')} />}
      </div>
      <Card title="My last purchases" actions={<Button variant="ghost" size="sm" onClick={() => nav('/my-transactions')}>My transactions</Button>}>
        {buys.length ? (
          <ul className="divide-y divide-line">
            {[...buys]
              .sort((a, b) => b.date.localeCompare(a.date) || String(b.enteredAt || '').localeCompare(String(a.enteredAt || '')))
              .slice(0, 6)
              .map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => nav(`/purchases?open=${encodeURIComponent(p.id)}`)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[14px]">{p.lines.map((u) => c.uname(c.U(u))).join(', ')}</b>
                      <span className="block truncate text-[12.5px] text-muted">{[fmtDate(p.date), c.C(p.contact).name, c.billNo(p.id)].join(' · ')}</span>
                    </span>
                    <b className="num">{inr(p.total)}</b>
                  </button>
                </li>
              ))}
          </ul>
        ) : (
          <Empty text="No purchase yet. Press “Purchase” to enter the first one." />
        )}
      </Card>
    </>
  );
}
function InvestorHome() {
  const { c, S, user } = useStore();
  const r = c.byId(S.investors, user.investorId);
  return (
    <>
      <PageHeader main={false} title={`${greeting()}, ${r?.name || user.name}`} sub={S.settings.company} />
      {r ? <MyAccount /> : <Empty text="Your login is not linked to an account yet. Ask the owner." />}
    </>
  );
}
function OpsHome() {
  const { c, month, user } = useStore();
  const nav = useNavigate();
  const lines = c.payroll(month);
  const pay = can(user, 'payroll');
  const left = lines.reduce((e, t) => e + t.balance, 0);
  const net = lines.reduce((e, t) => e + t.net, 0);
  const profit = c.staffProfit(month).list.filter((r) => r.target > 0).sort((a, b) => b.bought / b.target - a.bought / a.target);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.6fr]">
      {pay && (
        <Card
          title="Salaries"
          sub={`${periodName(month)}, paid on ${fmtDate(c.pRange(month).end)}`}
          icon={BadgeIndianRupeeIcon}
          actions={
            <Button variant="ghost" size="sm" onClick={() => nav('/payroll')}>
              Payroll
            </Button>
          }
        >
          <button type="button" onClick={() => nav('/payroll')} className="block w-full rounded-xl text-left hover:bg-brand-soft/40">
            <span className="num block font-display text-[26px] font-extrabold leading-none">{inr(left)}</span>
            <span className="mt-1.5 block text-[13px] text-muted">still to pay of {inr(net)}</span>
          </button>
        </Card>
      )}
      <Card
        title="Purchase target"
        sub={`Items bought in ${periodName(month)}`}
        icon={TargetIcon}
        className={pay ? '' : 'lg:col-span-2'}
        actions={
          can(user, 'staffprofit', 'full') && (
            <Button variant="ghost" size="sm" onClick={() => nav('/staff-profit')}>
              Staff profit
            </Button>
          )
        }
      >
        {!profit.length && <Empty text="No target yet. Set it on the page Staff profit report." />}
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {profit.map((r) => (
            <li key={r.st.id}>
              <button type="button" onClick={() => nav(can(user, 'staffprofit', 'full') ? '/staff-profit' : '/purchases')} className="w-full rounded-xl px-1 py-0.5 text-left hover:bg-brand-soft/40">
                <b className="block text-[13.5px]">{r.st.name}</b>
                <TargetBar r={r} />
              </button>
            </li>
          ))}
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
