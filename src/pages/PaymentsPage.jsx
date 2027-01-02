import { isOpenDoc } from '../lib/actions.js';
import { ArrowDownLeftIcon, ArrowUpRightIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Button, Card, DataTable, PageHeader, SearchInput, Stat, Tabs } from '../components/ui.jsx';
import { ReceiptDetail } from '../components/receipts.jsx';
import { can } from '../lib/access.js';
import { fmtDate, inr, byNo } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { periodName } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
import { No } from '../components/shared.jsx';
import { ByFilter } from '../components/entry.jsx';
export function PaymentsPage() {
  let { c: e, S, month, user } = useStore();
  let r = useNavigate();
  let del = useRemove('pay');
  let [rid, setRid] = useState('');
  let live = (t) => t.status !== 'cancelled' && t.type !== 'realloc';
  let TYPE = { refund: 'Refund to buyer', sellerRefund: 'Refund from seller', realloc: 'Moved between invoices' };
  let [i, a] = useFilterParam('all');
  let [o, s] = useState('');
  let [by, setBy] = useState('');
  let c = S.pay.filter((t) => t.type !== 'realloc').sort((e, t) => t.date.localeCompare(e.date) || byNo(t.id, e.id));
  let acctName = (x) => e.acctOf(x);
  let paidFor = (x) => e.paidFor(x);
  let billOf = (id) => e.billNo(id);
  let l = (t) => e.C(t.contact || (e.SL(t.doc) || e.P(t.doc))?.contact);
  let u = c.filter(
    (x) => (i === 'all' || x.kind === i) && (!by || e.enteredBy(x) === by) && textMatch(o, [x.id, x.doc, billOf(x.doc), l(x).name, l(x).phone, x.mode, acctName(x), x.ref, x.utr, String(x.amount)])
  );
  let d = S.pay.filter((t) => live(t) && t.kind === 'in' && e.pOf(t) === month).reduce((e, t) => e + t.amount, 0);
  let f = S.pay.filter((t) => live(t) && t.kind === 'out' && e.pOf(t) === month).reduce((e, t) => e + t.amount, 0);
  return (
    <>
      <PageHeader
        title="Payments"
        sub="Money paid to sellers (P-…) and received from dealers (R-…), each with its bill. Cash & Bank changes by itself."
        actions={
          can(user, 'receipts', 'full') && (
            <Button variant="ok" icon={PlusIcon} onClick={() => r('/receipts?new=1')}>
              Receive payment
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <Stat label={`Received · ${periodName(month)}`} value={inr(d)} icon={ArrowDownLeftIcon} tone="ok" />
        <Stat label={`Paid · ${periodName(month)}`} value={inr(f)} icon={ArrowUpRightIcon} tone="warn" />
      </div>
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={o} onChange={s} placeholder="Search number, bill, party, mode, UTR…" className="flex-1" />
            <ByFilter rows={c} value={by} onChange={setBy} className="sm:w-48" />
          </div>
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
            pick={del.pick}
            exportName="payments"
            onRow={(t) =>
              t.rcpt && (S.receipts || []).some((x) => x.id === t.rcpt)
                ? setRid(t.rcpt)
                : isOpenDoc(t.doc)
                ? r(`/party/${encodeURIComponent(t.contact)}`)
                : t.doc
                ? r((e.SL(t.doc) ? '/sales?open=' : '/purchases?open=') + encodeURIComponent(t.doc))
                : r('/receipts')
            }
            columns={[
              {
                key: 'id',
                label: 'No',
                mobile: 'sub',
                render: (e) => <No id={e.rcpt || e.id} />,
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
                render: (e) => (
                  <span>
                    <span className="text-brand">{paidFor(e)}</span>
                    {TYPE[e.type] && <span className="block text-[11.5px] text-muted">{TYPE[e.type]}</span>}
                    {e.status === 'cancelled' && <Badge tone="muted">Void · {e.cancelReason}</Badge>}
                  </span>
                ),
              },
              {
                key: 'mode',
                label: 'How · reference',
                mobile: 'badge',
                render: (e) => (
                  <Badge tone={e.kind === 'in' ? 'ok' : 'warn'}>
                    {acctName(e)}
                    {e.utr || e.ref ? ` · ${e.utr || e.ref}` : ''}
                  </Badge>
                ),
              },
              { key: 'by', label: 'Entered by', render: (x) => <span className="text-muted">{e.enteredBy(x) || '—'}</span> },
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
                key: 'x',
                label: '',
                render: (t) =>
                  del.allowed && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-neg"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        del.ask(t.id);
                      }}
                    >
                      {del.word}
                    </Button>
                  ),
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
      {rid && <ReceiptDetail id={rid} onClose={() => setRid('')} />}
      {del.ui}
    </>
  );
}
