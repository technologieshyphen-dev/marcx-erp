import { DownloadIcon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { can, isPartner, teamsOf } from '../lib/access.js';
import {
  Button,
  Callout,
  Card,
  DataTable,
  Money,
  Segmented,
  PageHeader,
  Select,
  Stat,
  Tabs,
  cx,
} from '../components/ui.jsx';
import { alive, discountsGiven } from '../lib/actions.js';
import { TODAY, daysBetween, fmtDate, inr } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';
import { CompareMonths, MonthReport, SavedReports } from '../components/monthReport.jsx';
const plColumns = (e) => [
  {
    key: 'm',
    label: 'Month',
    mobile: 'title',
    render: (t) => (
      <div>
        <b>{periodName(t.m)}</b>
        <div className="num text-[11.5px] text-muted">
          {periodSpan(t.m, e.RULES)}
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
    label: 'Sales',
    num: true,
    render: (e) => inr(e.turnover),
  },
  {
    key: 'costs',
    label: 'Bought for',
    num: true,
    render: (e) => inr(e.costs),
  },
  {
    key: 'gross',
    label: 'Profit from sales',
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
    label: 'Delivery, commission',
    num: true,
    render: (e) => inr(e.sexp),
  },
  {
    key: 'opex',
    label: 'Expenses',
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
    label: 'Profit',
    num: true,
    mobile: 'amount',
    render: (e) => <Money v={e.final} className="font-bold" />,
  },
  {
    key: 'mg',
    label: 'GST to pay',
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
  let { c, taxView, setMonth, user } = useStore();
  let nav = useNavigate();
  let openMonth = (m) => (setMonth(m), nav(can(user, 'partners') ? '/profit' : '/sales'));
  let n = c.months().map(c.monthPL);
  return (
    <Card
      title="Profit month by month"
      sub="Sales − purchase price of the sold items − delivery − expenses − salaries. The GST still has to be paid from it."
      actions={
        <Button
          variant="secondary"
          size="sm"
          icon={DownloadIcon}
          onClick={() => plCsv(c, 'marcx-profit-by-month', n)}
        >
          Excel
        </Button>
      }
    >
      {taxView !== 'all' && (
        <div className="mb-3">
          <Callout tone="info" title="The profit always counts every sale">
            The filter “GST bills / Normal bills” changes only the lists.
          </Callout>
        </div>
      )}
      <DataTable
            exportName="profit-by-month"
        rows={n}
        onRow={(x) => openMonth(x.m)}
        rowKey={(e) => e.m}
        columns={plColumns(c)}
        hide={n.some((x) => x.oinc) ? [] : ['oinc']}
        foot={plTotals(n)}
        footMobile={
          <div className="flex justify-between">
            <span>All months</span>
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
      sub={o ? `${fmtDate(o.range.start)} to ${fmtDate(s.range.end)}` : ''}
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
        <Stat label="Sales" value={inr(a('turnover'))} />
        <Stat label="Profit from sales" value={inr(a('gross'))} tone="ok" />
        <Stat label="Expenses + salaries" value={inr(a('opex') + a('sal') + a('sexp'))} tone="warn" />
        <Stat
          label="Profit after expenses"
          value={inr(a('final'))}
          tone={a('final') < 0 ? 'neg' : 'brand'}
          valueTone={a('final') < 0 ? 'text-neg' : 'text-pos'}
        />
      </div>
      <DataTable
            exportName={`profit-${n}`} rows={i} rowKey={(e) => e.m} columns={plColumns(c)} hide={i.some((x) => x.oinc) ? [] : ['oinc']} foot={plTotals(i)} />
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
            { key: 'u', label: 'Item', mobile: 'title', render: (u) => <b>{c.uname(u)}</b> },
            { key: 's', label: 'Serial', mobile: 'sub', render: (u) => <span className="text-[12px]"><b className="text-brand">{c.mx(u)}</b> <span className="font-mono">{c.sn(u)}</span></span> },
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
          { key: 'k', label: 'Code', mobile: 'sub', render: (r) => <span className="font-mono text-[12px]">{r.key}</span> },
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
          empty="Nothing bought or sold in this month"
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
function ProfitTrend() {
  let { c } = useStore();
  let t = c.months().map(c.monthPL);
  let n = t.reduce((e, t) => e + t.gst, 0);
  let r = c.closing();
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Money now" value={inr(r)} />
        <Stat label="GST of all months" value={inr(n)} tone="warn" valueTone="text-neg" />
        <Stat
          label="Left after paying it"
          value={inr(r - n)}
          tone={r - n < 0 ? 'neg' : 'ok'}
          valueTone={r - n < 0 ? 'text-neg' : 'text-pos'}
        />
      </div>
      <Card
        title="GST to pay, month by month"
        sub="GST is the government’s tax on your profit from sales: profit × 18 ÷ 118"
      >
        <DataTable
            exportName="gst-on-margin"
          rows={t}
          rowKey={(e) => e.m}
          columns={[
            {
              key: 'm',
              label: 'Month',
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
              label: 'Profit from these sales',
              num: true,
              render: (e) => inr(e.margin),
            },
            {
              key: 'g',
              label: 'GST to pay',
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
            Ask your CA to confirm the GST registration and the tax on the profit only (margin scheme, Rule 32(5) CGST).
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
  let nav = useNavigate();
  let s = (e, t, n, to) => (
    <Card title={e}>
      <DataTable
            exportName={e.toLowerCase().replace(/ /g, '-')}
        dense
        rows={t}
        onRow={() => nav(to)}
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
        {s('How old is the stock', r, '', '/stock')}
        {s('Dealers owe us', i, 'text-pos', '/dues')}
        {s('We owe sellers', a, 'text-neg', '/dues?f=sellers')}
      </div>
      <Card title="Every buyer">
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
/** Bills that were closed with less: the dealer paid less and the item stayed sold. */
function Discounts() {
  const openRef = useOpenRef();
  const { c, S } = useStore();
  const rows = discountsGiven(S).map((n) => ({ ...n, sale: c.SL(n.invoice) }));
  const total = rows.reduce((a, n) => a + n.amount, 0);
  return (
    <Card title="Discounts given" sub="The dealer paid less, or the price was lowered after the bill. The item stayed sold. Each one is already taken off the profit.">
      <DataTable
        exportName="discounts-given"
        rows={rows}
        onRow={(n) => openRef(n.invoice)}
        empty="No discount was given"
        columns={[
          { key: 'd', label: 'Date', mobile: 'sub', render: (n) => fmtDate(n.date) },
          { key: 'k', label: 'Dealer', mobile: 'title', render: (n) => <b>{c.C(n.sale?.contact).name}</b> },
          { key: 'b', label: 'Bill', render: (n) => c.billNo(n.invoice) },
          { key: 'i', label: 'Item', render: (n) => (n.item ? c.mx(c.U(n.item)) : 'Whole bill') },
          { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (n) => inr(n.amount) },
          { key: 'r', label: 'Reason', render: (n) => n.reason },
          { key: 'by', label: 'Approved by', render: (n) => n.by || c.enteredBy(n) },
          { key: 'n', label: 'Number', render: (n) => n.id },
        ]}
        foot={rows.length ? ['Total', '', '', '', inr(total), '', '', ''] : undefined}
        footMobile={
          <div className="flex justify-between">
            <span>Together</span>
            <b className="num">{inr(total)}</b>
          </div>
        }
      />
    </Card>
  );
}
export function ReportsPage() {
  let [e, t] = useFilterParam('report');
  let { user, S } = useStore();
  let staffReport = user.role === 'owner' || (user.role === 'admin' && S.settings.staffProfitPartners);
  return (
    <>
      <PageHeader
        title="Reports"
        sub="Every report for a month or for any days. Tap a line to open the entry."
        actions={
          <Button variant="secondary" icon={PrinterIcon} onClick={() => window.print()}>
            Print
          </Button>
        }
      />
      <Tabs
        value={e}
        onChange={t}
        items={[
          ['report', 'Month report'],
          ['compare', 'Compare two months'],
          ...(isPartner(user) ? [] : [['saved', 'Saved in Drive']]),
          ['pl', 'Month by month'],
          ['year', 'Year'],
          ['gst', 'GST'],
          ['ageing', 'Dues & buyers'],
          ['discounts', 'Discounts given'],
          ['stock', 'Old stock'],
          ['fast', 'Fast sellers'],
          ...(staffReport ? [['staff', 'Staff & teams']] : []),
        ]}
      />
      <div className={cx('flex flex-col gap-5', e !== 'report' && 'print-area')}>
        {e === 'report' && <MonthReport onSaved={() => t('saved')} />}
        {e === 'compare' && <CompareMonths />}
        {e === 'saved' && <SavedReports />}
        {e === 'pl' && <MonthlyPL />}
        {e === 'gst' && <ProfitTrend />}
        {e === 'year' && <YearlyPL />}
        {e === 'ageing' && <Ageing />}
        {e === 'discounts' && <Discounts />}
        {e === 'stock' && <StockAgeingReport />}
        {e === 'fast' && <FastMovers />}
        {e === 'staff' && staffReport && <StaffReport />}
      </div>
    </>
  );
}
