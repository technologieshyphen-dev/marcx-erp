import { DownloadIcon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { can } from '../lib/access.js';
import {
  Button,
  Callout,
  Card,
  DataTable,
  DefList,
  Hint,
  Money,
  PageHeader,
  Select,
  Stat,
  Tabs,
  cx,
} from '../components/ui.jsx';
import { TODAY, daysBetween, fmtDate, inr } from '../lib/format.js';
import { downloadCsv, useFilterParam } from '../lib/hooks.js';
import { periodDays, periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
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
    inr(t('sexp')),
    inr(t('opex')),
    inr(t('sal')),
    <Money key="f" v={t('final')} />,
    t('bought'),
  ];
};
const plCsv = (e, t, n) =>
  downloadCsv(t, [
    [
      'Period',
      'Start',
      'End',
      'Items sold',
      'Turnover',
      'Cost',
      'Gross',
      'Sale exp',
      'Office exp',
      'Salaries',
      'Final',
      'Items bought',
    ],
    ...n.map((e) => [
      periodName(e.m),
      e.range.start,
      e.range.end,
      e.count,
      e.turnover,
      Math.round(e.costs),
      Math.round(e.gross),
      e.sexp,
      e.opex,
      e.sal,
      Math.round(e.final),
      e.bought,
    ]),
  ]);
function MonthlyPL() {
  let { c, taxView } = useStore();
  let n = c.months().map(c.monthPL);
  return (
    <Card
      title="Profit & loss by accounting period"
      sub="Period = 6th → 5th (named after the month it starts). Before Nov 2026: calendar months. Final = turnover − cost − sale exp − office exp − salaries"
      actions={
        <Button
          variant="secondary"
          size="sm"
          icon={DownloadIcon}
          onClick={() => plCsv(c, 'marcx-pl-by-period', n)}
        >
          Excel (CSV)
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
        rows={n}
        rowKey={(e) => e.m}
        columns={plColumns(c)}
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
            CSV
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
      <DataTable rows={i} rowKey={(e) => e.m} columns={plColumns(c)} foot={plTotals(i)} />
      <Hint className="mt-3">
        Changing the period rule later only changes how future dates are grouped — the total of all periods
        always equals the total of all transactions.
      </Hint>
    </Card>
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
  let o = S.contacts
    .filter((e) => e.types.includes('dealer') || e.types.includes('customer'))
    .map((t) => {
      let n = c.sales().filter((e) => e.contact === t.id);
      return {
        k: t,
        n: n.reduce((e, t) => e + t.lines.length, 0),
        t: n.reduce((t, n) => t + c.saleNet(n), 0),
        p: n.reduce((t, n) => t + c.saleProfit(n), 0),
        due: n.reduce((t, n) => t + c.saleDue(n), 0),
      };
    })
    .filter((e) => e.n)
    .sort((e, t) => t.t - e.t);
  let s = (e, t, n) => (
    <Card title={e}>
      <DataTable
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
          rows={o}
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
        ]}
      />
      <div className="print-area flex flex-col gap-5">
        {e === 'pl' && <MonthlyPL />}
        {e === 'balance' && full && <BalancePosition />}
        {e === 'gst' && <ProfitTrend />}
        {e === 'year' && <YearlyPL />}
        {e === 'ageing' && <Ageing />}
      </div>
    </>
  );
}
