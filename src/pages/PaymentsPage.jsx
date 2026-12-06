import { ArrowDownLeftIcon, ArrowUpRightIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Card, DataTable, PageHeader, SearchInput, Stat, Tabs } from '../components/ui.jsx';
import { fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { periodName } from '../lib/periods.js';
import { useStore } from '../store.jsx';
export function PaymentsPage() {
  let { c: e, S, month } = useStore();
  let r = useNavigate();
  let [i, a] = useFilterParam('all');
  let [o, s] = useState('');
  let c = S.pay.slice().sort((e, t) => t.date.localeCompare(e.date) || t.id.localeCompare(e.id));
  let l = (t) => e.C(t.contact || (t.kind === 'in' ? e.SL(t.doc) : e.P(t.doc))?.contact);
  let u = c.filter(
    (e) => (i === 'all' || e.kind === i) && textMatch(o, [e.id, e.doc, l(e).name, l(e).phone, e.mode, e.ref])
  );
  let d = S.pay.filter((t) => t.kind === 'in' && e.pOf(t) === month).reduce((e, t) => e + t.amount, 0);
  let f = S.pay.filter((t) => t.kind === 'out' && e.pOf(t) === month).reduce((e, t) => e + t.amount, 0);
  return (
    <>
      <PageHeader
        title="Payments"
        sub="Payments made to sellers (PM/26-27/…) and received from dealers (PR/26-27/…). Each posts to Cash & Bank automatically."
      />
      <div className="grid grid-cols-2 gap-3">
        <Stat label={`Received · ${periodName(month)}`} value={inr(d)} icon={ArrowDownLeftIcon} tone="ok" />
        <Stat label={`Paid · ${periodName(month)}`} value={inr(f)} icon={ArrowUpRightIcon} tone="warn" />
      </div>
      <Card>
        <div className="flex flex-col gap-3">
          <SearchInput value={o} onChange={s} placeholder="Search number, bill, party, mode, reference…" />
          <Tabs
            value={i}
            onChange={a}
            items={[
              ['all', 'All', c.length],
              ['in', 'Received', c.filter((e) => e.kind === 'in').length],
              ['out', 'Made', c.filter((e) => e.kind === 'out').length],
            ]}
          />
          <DataTable
            rows={u}
            onRow={(e) =>
              e.doc
                ? r((e.kind === 'in' ? '/sales?open=' : '/purchases?open=') + encodeURIComponent(e.doc))
                : r('/receipts')
            }
            columns={[
              {
                key: 'id',
                label: 'No',
                mobile: 'sub',
                render: (e) => <span className="font-semibold">{e.id}</span>,
              },
              {
                key: 'date',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'party',
                label: 'Party',
                mobile: 'title',
                render: (e) => <b>{l(e).name}</b>,
              },
              {
                key: 'doc',
                label: 'Against',
                render: (e) => <span className="text-brand">{e.doc || 'Advance'}</span>,
              },
              {
                key: 'mode',
                label: 'Mode',
                mobile: 'badge',
                render: (e) => (
                  <Badge tone={e.kind === 'in' ? 'ok' : 'warn'}>
                    {e.mode}
                    {e.ref ? ` · ${e.ref}` : ''}
                  </Badge>
                ),
              },
              {
                key: 'in',
                label: 'In',
                num: true,
                render: (e) => (e.kind === 'in' ? <span className="text-pos">{inr(e.amount)}</span> : ''),
              },
              {
                key: 'out',
                label: 'Out',
                num: true,
                render: (e) => (e.kind === 'out' ? <span className="text-neg">{inr(e.amount)}</span> : ''),
              },
              {
                key: 'amt',
                label: '',
                mobile: 'amount',
                className: 'md:hidden',
                render: (e) => (
                  <span className={e.kind === 'in' ? 'text-pos' : 'text-neg'}>
                    {e.kind === 'in' ? '+' : '−'}
                    {inr(e.amount)}
                  </span>
                ),
              },
            ]}
          />
        </div>
      </Card>
    </>
  );
}
