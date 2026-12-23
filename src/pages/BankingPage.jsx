import { ArrowDownLeftIcon, ArrowUpRightIcon, DownloadIcon, LandmarkIcon, WalletIcon } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Hint,
  PageHeader,
  PeriodChip,
  SearchInput,
  Segmented,
  Stat,
  Tabs,
} from '../components/ui.jsx';
import { fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { periodShort } from '../lib/periods.js';
import { useStore } from '../store.jsx';
const CASH_TONES = {
  Sale: 'ok',
  Purchase: 'warn',
  Expense: 'neg',
  Investor: 'brand',
  Credit: 'accent',
  Payroll: 'muted',
  Opening: 'muted',
};
export function BankingPage() {
  let { c: e, month } = useStore();
  let [n, r] = useFilterParam('all');
  let [i, a] = useState('');
  let [o, s] = useState('month');
  let c = e.cashEntries();
  let l = e.pRange(month);
  let u = o === 'month' ? c.filter((e) => e.date >= l.start && e.date <= l.end) : c;
  let d = o === 'month' ? c.filter((e) => e.date < l.start) : [];
  let f = e.accountBalances();
  let p = d.length ? d[d.length - 1].bal : 0;
  let m = u.reduce((e, t) => e + t.inn, 0);
  let h = u.reduce((e, t) => e + t.out, 0);
  let g = u
    .filter((e) => (n === 'all' || e.src === n) && textMatch(i, [e.desc, e.ref, e.mode, e.src]))
    .slice()
    .reverse();
  return (
    <>
      <PageHeader
        title="Cash & Bank book"
        sub="Posts automatically from payments, expenses, salary, investor money and credit. Nobody types the closing."
        actions={
          <>
            <Segmented
              value={o}
              onChange={s}
              options={[
                ['month', periodShort(month)],
                ['all', 'All time'],
              ]}
              className="w-56"
            />
            <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadExcel('marcx-cashbook', [
                  ['Date', 'Entry', 'Source', 'Ref', 'Mode', 'In', 'Out', 'Balance'],
                  ...u.map((e) => [e.date, e.desc, e.src, e.ref, e.mode, e.inn, e.out, Math.round(e.bal)]),
                ])
              }
            >
              Excel, all details
            </Button>
          </>
        }
      />
      {o === 'month' && <PeriodChip />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={o === 'month' ? `Opening · ${fmtDate(l.start)}` : 'Opening'}
          value={inr(p)}
          icon={WalletIcon}
          tone="muted"
        />
        <Stat label="Money in" value={inr(m)} icon={ArrowDownLeftIcon} tone="ok" valueTone="text-pos" />
        <Stat label="Money out" value={inr(h)} icon={ArrowUpRightIcon} tone="warn" valueTone="text-neg" />
        <Stat label="Net closing = opening + in − out" value={inr(p + m - h)} icon={LandmarkIcon} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {Object.entries(f).map(([e, t]) => (
          <Stat
            key={e}
            label={`${e} account · today`}
            value={inr(t)}
            icon={e === 'Cash' ? WalletIcon : LandmarkIcon}
            tone={e === 'Cash' ? 'accent' : 'brand'}
          />
        ))}
      </div>
      <Card>
        <div className="flex flex-col gap-3">
          <SearchInput value={i} onChange={a} placeholder="Search entry, reference, mode…" />
          <Tabs
            value={n}
            onChange={r}
            items={[
              ['all', 'All', u.length],
              ...['Sale', 'Purchase', 'Expense', 'Investor', 'Credit', 'Payroll'].map((e) => [
                e,
                e,
                u.filter((t) => t.src === e).length,
              ]),
            ]}
          />
          <DataTable
            exportName="cash-and-bank"
            rows={g}
            rowKey={(e) => e.date + e.desc + e.inn + e.out + e.bal}
            dense
            columns={[
              {
                key: 'date',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'desc',
                label: 'Entry',
                mobile: 'title',
                render: (e) => (
                  <div>
                    <b className="font-semibold">{e.desc}</b>
                    {e.ref && <span className="ml-1.5 text-[11.5px] text-muted">{e.ref}</span>}
                  </div>
                ),
              },
              {
                key: 'src',
                label: 'Source',
                mobile: 'badge',
                render: (e) => (
                  <Badge tone={CASH_TONES[e.src]}>
                    {e.src}
                    {e.mode ? ` · ${e.mode}` : ''}
                  </Badge>
                ),
              },
              {
                key: 'acct',
                label: 'Account',
                render: (e) => <span className="text-[12px] font-semibold text-muted">{e.acct}</span>,
              },
              {
                key: 'in',
                label: 'In',
                num: true,
                render: (e) => (e.inn ? <span className="text-pos">{inr(e.inn)}</span> : ''),
              },
              {
                key: 'out',
                label: 'Out',
                num: true,
                render: (e) => (e.out ? <span className="text-neg">{inr(e.out)}</span> : ''),
              },
              {
                key: 'amt',
                label: '',
                mobile: 'amount',
                className: 'md:hidden',
                render: (e) =>
                  e.inn ? (
                    <span className="text-pos">+{inr(e.inn)}</span>
                  ) : (
                    <span className="text-neg">−{inr(e.out)}</span>
                  ),
              },
              {
                key: 'bal',
                label: 'Balance',
                num: true,
                render: (e) => <b>{inr(e.bal)}</b>,
              },
            ]}
          />
          <Hint>
            Credit given lowers cash but is not an expense — it comes back. Dealer money is cash-in on the day
            it arrives.
          </Hint>
        </div>
      </Card>
    </>
  );
}
