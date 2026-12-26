import { DownloadIcon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { can, teamsOf } from '../lib/access.js';
import {
  Button,
  Callout,
  Card,
  DataTable,
  DefList,
  Hint,
  Money,
  Segmented,
  PageHeader,
  Select,
  Stat,
  Tabs,
  cx,
} from '../components/ui.jsx';
import { alive } from '../lib/actions.js';
import { TODAY, daysBetween, fmtDate, inr } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { periodDays, periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';
const plColumns = (e) => [
  {
    key: 'm',
    label: 'Period',
    mobile: 'title',
    render: (t) => (
      <div>
        <b>{periodName(t.m)}</b>
        <div className="num text-[11.5px] text-muted">
          {periodSpan(t.m, e.RULES)}
          {' · '}
          {periodDays(t.m, e.RULES)}
          {' d'}
        </div>
      </div>
    ),
  },
  {
    key: 'count',
    label: 'Sold',
    num: true,
    mobile: 'sub',
    render: (e) => `${e.count} sold`,
  },
  {
    key: 'turnover',
    label: 'Turnover',
    num: true,
    render: (e) => inr(e.turnover),
  },
  {
    key: 'costs',
    label: 'Cost',
    num: true,
    render: (e) => inr(e.costs),
  },
  {
    key: 'gross',
    label: 'Gross',
    num: true,
    render: (e) => <Money v={e.gross} />,
  },
  {
    key: 'oinc',
    label: 'Other income',
    num: true,
    render: (e) => inr(e.oinc),
  },
  {
    key: 'sexp',
    label: 'Sale exp',
    num: true,
    render: (e) => inr(e.sexp),
  },
  {
    key: 'opex',
    label: 'Office exp',
    num: true,
    render: (e) => inr(e.opex),
  },
  {
    key: 'sal',
    label: 'Salaries',
    num: true,
    render: (e) => inr(e.sal),
  },
  {
    key: 'final',
    label: 'Final',
    num: true,
    mobile: 'amount',
    render: (e) => <Money v={e.final} className="font-bold" />,
  },
  {
    key: 'mg',
    label: 'GST on margin',
    num: true,
    render: (e) => (e.marginGst ? inr(e.marginGst) : '—'),
  },
  {
    key: 'ag',
    label: 'After GST',
    num: true,
    render: (e) => <Money v={Math.round(e.afterGst)} />,
  },
  {
    key: 'bought',
    label: 'Bought',
    num: true,
    render: (e) => e.bought,
  },
];
const plTotals = (e) => {
  let t = (t) => e.reduce((e, n) => e + n[t], 0);
  return [
    'Total',
    t('count'),
    inr(t('turnover')),
    inr(t('costs')),
    <Money key="g" v={t('gross')} />,
    inr(t('oinc')),
    inr(t('sexp')),
    inr(t('opex')),
    inr(t('sal')),
    <Money key="f" v={t('final')} />,
    inr(t('marginGst')),
    <Money key="a" v={Math.round(t('afterGst'))} />,
    t('bought'),
  ];
};
const plCsv = (e, t, n) =>
  downloadExcel(t, [
    [
      'Period',
      'Start',
      'End',
      'Items sold',
      'Turnover',
      'Cost',
      'Gross',
      'Other income',
      'Sale exp',
      'Office exp',
      'Salaries',
      'Final',
      'GST on margin (to pay)',
      'After GST',
      'Items bought',
    ],
    ...n.map((e) => [
      periodName(e.m),
      e.range.start,
      e.range.end,
      e.count,
      Math.round(e.turnover),
      Math.round(e.costs),
      Math.round(e.gross),
      Math.round(e.oinc),
      e.sexp,
      e.opex,
      e.sal,
      Math.round(e.final),
      Math.round(e.marginGst),
      Math.round(e.afterGst),
      e.bought,
    ]),
  ]);
function MonthlyPL() {
  let { c, taxView } = useStore();
  let n = c.months().map(c.monthPL);
  return (
    <Card
      title="Profit & loss by accounting period"
      sub="Period = 6th → 5th (named after the month it starts). Final = turnover − cost − sale exp − office exp − salaries + other income. GST on the margin still has to be paid from it."
      actions={
        <Button
          variant="secondary"
          size="sm"
          icon={DownloadIcon}
          onClick={() => plCsv(c, 'marcx-pl-by-period', n)}
        >
          Excel
        </Button>
      }
    >
      {taxView !== 'all' && (
        <div className="mb-3">
          <Callout tone="info" title="P&L always shows the whole book">
            The tax filter changes lists, not profit. Profit includes every sale.
          </Callout>
        </div>
      )}
      <DataTable
            exportName="profit-by-period"
        rows={n}
        rowKey={(e) => e.m}
        columns={plColumns(c)}
        hide={n.some((x) => x.oinc) ? [] : ['oinc']}
        foot={plTotals(n)}
        footMobile={
          <div className="flex justify-between">
            <span>Total final</span>
            <Money v={((e) => n.reduce((t, n) => t + n[e], 0))('final')} />
          </div>
        }
      />
    </Card>
  );
}
function YearlyPL() {
  let { c } = useStore();
  let t = [...new Set(c.months().map((e) => e.slice(0, 4)))];
  let [n, r] = useState(t.at(-1));
  let i = c.yearPL(n);
  let a = (e) => i.reduce((t, n) => t + n[e], 0);
  let [o] = i;
  let s = i.at(-1);
  return (
    <Card
      title={`Year ${n}`}
      sub={o ? `${fmtDate(o.range.start)} → ${fmtDate(s.range.end)} · the periods named in ${n}` : ''}
      actions={
        <>
          <Select value={n} onChange={(e) => r(e.target.value)} options={t} className="w-28" />
          <Button
            variant="secondary"
            size="sm"
            icon={DownloadIcon}
            onClick={() => plCsv(c, `marcx-year-${n}`, i)}
          >
            Excel
          </Button>
        </>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Turnover" value={inr(a('turnover'))} />
        <Stat label="Gross profit" value={inr(a('gross'))} tone="ok" />
        <Stat label="Expenses + salaries" value={inr(a('opex') + a('sal') + a('sexp'))} tone="warn" />
        <Stat
          label="Final profit"
          value={inr(a('final'))}
          tone={a('final') < 0 ? 'neg' : 'brand'}
          valueTone={a('final') < 0 ? 'text-neg' : 'text-pos'}
        />
      </div>
      <DataTable
            exportName={`profit-${n}`} rows={i} rowKey={(e) => e.m} columns={plColumns(c)} hide={i.some((x) => x.oinc) ? [] : ['oinc']} foot={plTotals(i)} />
      <Hint className="mt-3">
        Changing the period rule later only changes how future dates are grouped — the total of all periods
        always equals the total of all transactions.
      </Hint>
    </Card>
  );
}
/** v3 · M2: days in stock per unit and the money locked in old stock. */
function StockAgeingReport() {
  let { c, user } = useStore();
  let nav = useNavigate();
  let b = c.stockAgeing();
  let cost = can(user, 'partners') || user.role === 'ops';
  let old = b.flatMap((x) => (x.lo >= 16 ? x.units : [])).sort((p, q) => c.unitAge(q) - c.unitAge(p));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {b.map((x, i) => (
          <Card key={x.label}>
            <div className={cx('text-[11.5px] font-bold uppercase tracking-wide', ['text-ok', 'text-ink', 'text-warn', 'text-neg'][i])}>{x.label}</div>
            <div className="num font-display text-[24px] font-extrabold">{x.count}</div>
            {cost && <div className="num text-[12.5px] text-muted">{inr(x.value)} locked</div>}
          </Card>
        ))}
      </div>
      <Card title="Older than 15 days" sub="Sell, send to a dealer, or reprice">
        <DataTable
          exportName="old-stock"
          rows={old}
          onRow={(u) => nav(`/stock?unit=${encodeURIComponent(u.id)}`)}
          empty="Nothing older than 15 days"
          hide={cost ? [] : ['v']}
          columns={[
            { key: 'u', label: 'Unit', mobile: 'title', render: (u) => <b>{c.uname(u)}</b> },
            { key: 's', label: 'Serial', mobile: 'sub', render: (u) => <span className="font-mono text-[12px]">{u.serial}</span> },
            { key: 'st', label: 'Where', render: (u) => (u.status === 'at_dealer' ? `At ${c.C(u.dealer).name}` : u.location || 'Office') },
            { key: 'by', label: 'Bought by', render: (u) => c.staffName(c.P(u.pb)?.staff) },
            { key: 'd', label: 'Days', num: true, mobile: 'badge', render: (u) => <b className="text-neg">{c.unitAge(u)}</b> },
            { key: 'v', label: 'Cost', num: true, mobile: 'amount', render: (u) => inr(c.unitCost(u)) },
          ]}
        />
      </Card>
    </>
  );
}
/** v3 · M2: which models sell fastest, and at what margin. */
function FastMovers() {
  let { c, user } = useStore();
  let [days, setDays] = useState('90');
  let rows = c.fastMovers(+days);
  let cost = can(user, 'partners') || user.role === 'ops';
  return (
    <Card title="Fast-moving models" sub={`Sold in the last ${days} days`} actions={<Segmented value={days} onChange={setDays} options={[['30', '30 d'], ['90', '90 d'], ['365', '1 yr']]} />}>
      <DataTable
        exportName={`fast-movers-${days}d`}
        rows={rows}
        rowKey={(r) => r.key}
        empty="No sales in this time"
        hide={cost ? [] : ['p', 'm']}
        columns={[
          { key: 'n', label: 'Model', mobile: 'title', render: (r) => <b>{r.name}</b> },
          { key: 'k', label: 'SKU', mobile: 'sub', render: (r) => <span className="font-mono text-[12px]">{r.key}</span> },
          { key: 's', label: 'Sold', num: true, mobile: 'badge', render: (r) => r.sold },
          { key: 'd', label: 'Avg days to sell', num: true, render: (r) => r.avgDays.toFixed(1) },
          { key: 'r', label: 'Sales', num: true, render: (r) => inr(r.revenue) },
          { key: 'p', label: 'Profit', num: true, mobile: 'amount', render: (r) => <Money v={r.profit} /> },
          { key: 'm', label: 'Margin', num: true, render: (r) => `${r.marginPct.toFixed(1)}%` },
          { key: 'i', label: 'In stock now', num: true, render: (r) => r.inStock },
        ]}
      />
    </Card>
  );
}
/** v3 · M6: purchases and margin by staff and team, per period. */
function StaffReport() {
  let { c, S, month, user } = useStore();
  let rows = c.staffPerf(month).filter((r) => r.bought || r.sold);
  let team = (st) => teamsOf(S.settings).find((t) => t.id === (st.team || (st.office ? 'wholesale' : '')))?.name || '—';
  let byTeam = {};
  rows.forEach((r) => {
    let k = team(r.st);
    let t = (byTeam[k] ||= { k, bought: 0, boughtVal: 0, sold: 0, profit: 0 });
    t.bought += r.bought;
    t.boughtVal += r.boughtVal;
    t.sold += r.sold;
    t.profit += r.profit;
  });
  let cost = can(user, 'partners') || user.role === 'ops';
  return (
    <>
      <Card title={`By staff · ${c.pName(month)}`} sub="Purchases count & value, items sold from their buying, margin">
        <DataTable
          exportName={`staff-${month}`}
          rows={rows}
          rowKey={(r) => r.st.id}
          empty="No buying or selling this period"
          hide={cost ? [] : ['p', 'm']}
          columns={[
            { key: 'n', label: 'Staff', mobile: 'title', render: (r) => <b>{r.st.name}</b> },
            { key: 't', label: 'Team', mobile: 'sub', render: (r) => team(r.st) },
            { key: 'b', label: 'Bought', num: true, render: (r) => r.bought },
            { key: 'bv', label: 'Bought value', num: true, render: (r) => inr(r.boughtVal) },
            { key: 's', label: 'Sold', num: true, render: (r) => r.sold },
            { key: 'p', label: 'Profit on sold', num: true, mobile: 'amount', render: (r) => <Money v={r.profit} /> },
            { key: 'm', label: 'Margin', num: true, render: (r) => `${r.marginPct.toFixed(1)}%` },
            { key: 'd', label: 'Avg days to sell', num: true, render: (r) => r.daysToSell.toFixed(1) },
            { key: 'u', label: 'Still unsold', num: true, render: (r) => r.unsold },
          ]}
        />
      </Card>
      <Card title="By team">
        <DataTable
            exportName={`team-${month}`}
          dense
          rows={Object.values(byTeam)}
          rowKey={(r) => r.k}
          hide={cost ? [] : ['p']}
          columns={[
            { key: 'k', label: 'Team', mobile: 'title', render: (r) => <b>{r.k}</b> },
            { key: 'b', label: 'Bought', num: true, render: (r) => r.bought },
            { key: 'bv', label: 'Bought value', num: true, render: (r) => inr(r.boughtVal) },
            { key: 's', label: 'Sold', num: true, render: (r) => r.sold },
            { key: 'p', label: 'Profit', num: true, mobile: 'amount', render: (r) => <Money v={r.profit} /> },
          ]}
        />
      </Card>
    </>
  );
}
function BalancePosition() {
  let { c } = useStore();
  let b = c.balanceCheck();
  let ok = Math.abs(b.difference) <= 1;
  let side = (title, rows, total, tone) => (
    <Card title={title}>
      <DefList rows={[...rows.map(([k, v]) => [k, inr(v)]), ['Total', inr(total), true]]} />
    </Card>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className={cx('rounded-2xl p-4 text-white', ok ? 'bg-gradient-to-br from-ok to-[#0f5132]' : 'bg-gradient-to-br from-neg to-[#7a0f1c]')}>
        <div className="text-[11px] font-bold uppercase tracking-[0.12em] opacity-80">Balance check</div>
        <div className="mt-1 font-display text-[20px] font-extrabold">
          Assets {inr(b.totalAssets)} − Liabilities {inr(b.totalLiab)} = {inr(b.netAssets)}
        </div>
        <div className="mt-1 text-[13px]">
          Partners&apos; + investors&apos; capital + retained profit = {inr(b.totalEquity)} ·{' '}
          {ok ? <b>Tallies ✓</b> : <b>Difference {inr(b.difference)} — find the missing entry</b>}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {side('What the business has', b.assets, b.totalAssets)}
        {side('What it owes', b.liabilities, b.totalLiab)}
        {side('Whose money it is', b.equity, b.totalEquity)}
      </div>
      <Hint>
        Cash + bank + stock + receivables + credit given + advances paid − payables − advances received = partners&apos; capital + investors&apos; capital + retained profit. A difference usually means a sale or bill dated before go-live, or an opening balance not entered.
      </Hint>
    </div>
  );
}
function ProfitTrend() {
  let { c } = useStore();
  let t = c.months().map(c.monthPL);
  let n = t.reduce((e, t) => e + t.gst, 0);
  let r = c.closing();
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Closing now" value={inr(r)} />
        <Stat label="Total GST if all billed with tax" value={inr(n)} tone="warn" valueTone="text-neg" />
        <Stat
          label="Closing after paying that GST"
          value={inr(r - n)}
          tone={r - n < 0 ? 'neg' : 'ok'}
          valueTone={r - n < 0 ? 'text-neg' : 'text-pos'}
        />
      </div>
      <Card
        title="GST tax cost — margin scheme"
        sub="Per period: GST = margin × 18 ÷ 118 (tax included). A projection only — it hides or removes nothing."
      >
        <DataTable
            exportName="gst-on-margin"
          rows={t}
          rowKey={(e) => e.m}
          columns={[
            {
              key: 'm',
              label: 'Period',
              mobile: 'title',
              render: (t) => (
                <div>
                  <b>{periodShort(t.m)}</b>
                  <div className="num text-[11.5px] text-muted">{periodSpan(t.m, c.RULES)}</div>
                </div>
              ),
            },
            {
              key: 't',
              label: 'Sales',
              num: true,
              mobile: 'sub',
              render: (e) => inr(e.turnover),
            },
            {
              key: 'mg',
              label: 'Margin',
              num: true,
              render: (e) => inr(e.margin),
            },
            {
              key: 'g',
              label: 'GST payable',
              num: true,
              mobile: 'amount',
              render: (e) => <span className="text-neg">{inr(e.gst)}</span>,
            },
          ]}
          foot={[
            'Total',
            inr(t.reduce((e, t) => e + t.turnover, 0)),
            inr(t.reduce((e, t) => e + t.margin, 0)),
            inr(n),
          ]}
        />
        <div className="mt-3">
          <Callout tone="warn" title="Confirm with your CA">
            Turnover is above ₹40 lakh — confirm GST registration and margin-scheme treatment (Rule 32(5)
            CGST).
          </Callout>
        </div>
      </Card>
    </>
  );
}
function Ageing() {
  const openRef = useOpenRef();
  let { c, S } = useStore();
  let n = [
    [0, 15, '0–15 days'],
    [16, 30, '16–30 days'],
    [31, 60, '31–60 days'],
    [61, 9999, '60+ days'],
  ];
  let r = n.map(([t, n, r]) => {
    let i = c.stockUnits().filter((r) => {
      let i = c.unitAge(r);
      return i >= t && i <= n;
    });
    return {
      l: r,
      n: i.length,
      v: i.reduce((t, n) => t + c.unitCost(n), 0),
    };
  });
  let i = n.map(([t, n, r]) => {
    let i = c
      .sales()
      .filter((r) => c.saleDue(r) > 0 && daysBetween(r.date, TODAY) >= t && daysBetween(r.date, TODAY) <= n);
    return {
      l: r,
      n: i.length,
      v: i.reduce((t, n) => t + c.saleDue(n), 0),
    };
  });
  let a = n.map(([t, n, r]) => {
    let i = c
      .purchases()
      .filter((r) => c.pbDue(r) > 0 && daysBetween(r.date, TODAY) >= t && daysBetween(r.date, TODAY) <= n);
    return {
      l: r,
      n: i.length,
      v: i.reduce((t, n) => t + c.pbDue(n), 0),
    };
  });
  let o = alive(S.contacts)
    .filter((e) => e.types.includes('dealer') || e.types.includes('customer'))
    .map((t) => {
      let n = c.sales().filter((e) => e.contact === t.id);
      return {
        k: t,
        n: n.reduce((e, t) => e + t.lines.length, 0),
        t: n.reduce((t, n) => t + c.saleNet(n), 0),
        p: n.reduce((t, n) => t + c.saleProfit(n), 0),
        due: n.reduce((t, n) => t + c.saleDue(n), 0) + c.openDue(t.id),
      };
    })
    .filter((e) => e.n || e.due)
    .sort((e, t) => t.t - e.t);
  let s = (e, t, n) => (
    <Card title={e}>
      <DataTable
            exportName={e.toLowerCase().replace(/ /g, '-')}
        dense
        rows={t}
        rowKey={(e) => e.l}
        columns={[
          {
            key: 'l',
            label: 'Age',
            mobile: 'title',
            render: (e) => <b>{e.l}</b>,
          },
          {
            key: 'n',
            label: 'Count',
            num: true,
            mobile: 'sub',
            render: (e) => e.n,
          },
          {
            key: 'v',
            label: 'Amount',
            num: true,
            mobile: 'amount',
            render: (e) => <span className={n}>{inr(e.v)}</span>,
          },
        ]}
      />
    </Card>
  );
  return (
    <>
      <div className="grid gap-5 lg:grid-cols-3">
        {s('Stock ageing', r, '')}
        {s('Receivables ageing', i, 'text-pos')}
        {s('Payables ageing', a, 'text-neg')}
      </div>
      <Card title="Dealer / buyer-wise">
        <DataTable
            exportName="dealer-wise"
          rows={o}
          onRow={(e) => openRef(e.k.id)}
          rowKey={(e) => e.k.id}
          columns={[
            {
              key: 'n',
              label: 'Buyer',
              mobile: 'title',
              render: (e) => <b>{e.k.name}</b>,
            },
            {
              key: 'i',
              label: 'Items',
              num: true,
              mobile: 'sub',
              render: (e) => `${e.n} items`,
            },
            {
              key: 't',
              label: 'Sales',
              num: true,
              mobile: 'amount',
              render: (e) => inr(e.t),
            },
            {
              key: 'p',
              label: 'Profit',
              num: true,
              render: (e) => <Money v={e.p} />,
            },
            {
              key: 'd',
              label: 'Due',
              num: true,
              render: (e) => <span className={e.due ? 'text-neg' : 'text-muted'}>{inr(e.due)}</span>,
            },
          ]}
        />
      </Card>
    </>
  );
}
export function ReportsPage() {
  let [e, t] = useFilterParam('pl');
  let { month, c, user } = useStore();
  let full = can(user, 'partners');
  return (
    <>
      <PageHeader
        title="Reports"
        sub={`Selected period ${periodName(month)} (${periodSpan(month, c.RULES)}) · totals on every table`}
        actions={
          <Button variant="secondary" icon={PrinterIcon} onClick={() => window.print()}>
            Print / PDF
          </Button>
        }
      />
      <Tabs
        value={e}
        onChange={t}
        items={[
          ['pl', 'P&L by period'],
          ['year', 'Year report'],
          ...(full ? [['balance', 'Balance check']] : []),
          ['gst', 'GST tax cost'],
          ['ageing', 'Ageing & dealers'],
          ['stock', 'Stock ageing'],
          ['fast', 'Fast movers'],
          ['staff', 'By staff & team'],
        ]}
      />
      <div className="print-area flex flex-col gap-5">
        {e === 'pl' && <MonthlyPL />}
        {e === 'balance' && full && <BalancePosition />}
        {e === 'gst' && <ProfitTrend />}
        {e === 'year' && <YearlyPL />}
        {e === 'ageing' && <Ageing />}
        {e === 'stock' && <StockAgeingReport />}
        {e === 'fast' && <FastMovers />}
        {e === 'staff' && <StaffReport />}
      </div>
    </>
  );
}
