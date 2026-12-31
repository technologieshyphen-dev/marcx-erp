// "My transactions": all money of the work of one staff login. The server sends only these entries to it (server/policy.js).
import { IndianRupeeIcon, WalletIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, DataTable, Empty, PageHeader, PeriodFilter, Stat, Tabs, periodMatch } from '../components/ui.jsx';
import { canAdd } from '../lib/access.js';
import { fmtDate, inr } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { useOpenRef } from '../lib/openref.js';
import { useStore } from '../store.jsx';

const KINDS = { seller: ['Paid to seller', 'accent'], back: ['Back from seller', 'info'], buyer: ['Received from buyer', 'ok'], refund: ['Given back to buyer', 'warn'], salary: ['My salary', 'ok'], advance: ['My advance', 'warn'] };

/** Every money entry of this login, newest first. */
export function myMoney(S, c) {
  const pay = S.pay
    .filter((p) => p.status !== 'cancelled' && p.type !== 'realloc')
    .map((p) => {
      const pb = c.P(p.doc);
      const kind = pb ? (p.type === 'sellerRefund' ? 'back' : 'seller') : p.type === 'refund' ? 'refund' : 'buyer';
      return { id: p.id, date: p.date, kind, who: c.C(p.contact || pb?.contact || c.SL(p.doc)?.contact).name, ref: p.pf && !p.doc ? p.pf : c.billNo(p.doc), open: p.doc || p.pf, amount: p.amount, how: c.acctOf(p) };
    });
  const own = [
    ...(S.salPay || []).filter((x) => x.status !== 'cancelled').map((x) => ({ id: x.id, date: x.date, kind: 'salary', who: 'Salary', ref: c.pName(x.period), amount: x.amount, how: c.acctOf(x) })),
    ...(S.advances || []).filter((x) => x.status !== 'cancelled').map((x) => ({ id: x.id, date: x.date, kind: 'advance', who: 'Advance', ref: x.note || '', amount: x.amount, how: c.acctOf(x) })),
  ];
  return [...pay, ...own].sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
}

export function MyMoneyPage() {
  const { S, c, user, month } = useStore();
  const openRef = useOpenRef();
  const [tab, setTab] = useFilterParam('all');
  const [period, setPeriod] = useState('all');
  const rows = myMoney(S, c).filter((r) => periodMatch(c, month, period, r));
  const sum = (...kinds) => rows.filter((r) => kinds.includes(r.kind)).reduce((a, r) => a + r.amount, 0);
  const due = c.purchases().filter((p) => c.pbDue(p) > 0.5);
  const list = tab === 'due' ? [] : rows.filter((r) => tab === 'all' || (tab === 'pay' ? ['salary', 'advance'].includes(r.kind) : !['salary', 'advance'].includes(r.kind)));
  return (
    <>
      <PageHeader title="My transactions" ml="Ente idapaadukal" sub="The money of your own work: your purchases, your advances and your salary" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Paid to my sellers" value={inr(sum('seller') - sum('back'))} icon={IndianRupeeIcon} onClick={() => setTab('work')} />
        <Stat label="Still to pay them" value={inr(due.reduce((a, p) => a + c.pbDue(p), 0))} sub={`${due.length} bill${due.length === 1 ? '' : 's'}`} tone={due.length ? 'warn' : 'ok'} onClick={() => setTab('due')} />
        <Stat label="My advances" value={inr(sum('advance'))} icon={WalletIcon} tone="warn" onClick={() => setTab('pay')} />
        <Stat label="My salary paid" value={inr(sum('salary'))} icon={WalletIcon} tone="ok" onClick={() => setTab('pay')} />
      </div>
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Tabs value={tab} onChange={setTab} className="flex-1" items={[['all', 'All'], ['work', canAdd(user, 'sales') ? 'Purchases and sales' : 'Purchases'], ['pay', 'Salary and advances'], ['due', 'Still to pay', due.length]]} />
            {tab !== 'due' && <PeriodFilter value={period} onChange={setPeriod} className="sm:w-60" />}
          </div>
          {tab === 'due' ? (
            <DataTable
              rows={due}
              onRow={(p) => openRef(p.id)}
              empty="Everything is paid"
              columns={[
                { key: 's', label: 'Seller', mobile: 'title', render: (p) => <b>{c.C(p.contact).name}</b> },
                { key: 'b', label: 'Bill', mobile: 'sub', render: (p) => c.billNo(p.id) },
                { key: 'd', label: 'Date', mobile: 'sub', render: (p) => fmtDate(p.date) },
                { key: 't', label: 'Total', num: true, render: (p) => inr(p.total) },
                { key: 'p', label: 'Paid', num: true, render: (p) => inr(c.pbPaid(p)) },
                { key: 'x', label: 'Still to pay', num: true, mobile: 'amount', render: (p) => <b className="text-warn">{inr(c.pbDue(p))}</b> },
              ]}
            />
          ) : list.length ? (
            <DataTable
              rows={list}
              onRow={(r) => r.open && openRef(r.open)}
              columns={[
                { key: 'w', label: 'Name', mobile: 'title', render: (r) => <b>{r.who}</b> },
                { key: 'd', label: 'Date', mobile: 'sub', render: (r) => fmtDate(r.date) },
                { key: 'r', label: 'For', mobile: 'sub', render: (r) => r.ref || '—' },
                { key: 'h', label: 'Paid by', mobile: 'sub', render: (r) => r.how },
                { key: 'k', label: 'What', mobile: 'badge', render: (r) => <Badge tone={KINDS[r.kind][1]}>{KINDS[r.kind][0]}</Badge> },
                { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (r) => <b>{inr(r.amount)}</b> },
              ]}
            />
          ) : (
            <Empty text="Nothing here yet" />
          )}
        </div>
      </Card>
    </>
  );
}
