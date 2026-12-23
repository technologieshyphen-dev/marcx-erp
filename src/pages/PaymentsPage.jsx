import { ArrowDownLeftIcon, ArrowUpRightIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Badge, Button, Card, DataTable, PageHeader, PromptDialog, SearchInput, Stat, Tabs } from '../components/ui.jsx';
import { ReceiptDetail } from '../components/receipts.jsx';
import { canAsk } from '../lib/access.js';
import { isApprover } from '../lib/approvals.js';
import { useChange } from '../lib/useChange.js';
import { fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { periodName } from '../lib/periods.js';
import { useStore } from '../store.jsx';
export function PaymentsPage() {
  let { c: e, S, month, user } = useStore();
  let r = useNavigate();
  let change = useChange();
  let [voiding, setVoiding] = useState(null);
  let [rid, setRid] = useState('');
  let live = (t) => t.status !== 'cancelled' && t.type !== 'realloc';
  let TYPE = { refund: 'Refund to buyer', sellerRefund: 'Refund from seller', realloc: 'Moved between invoices' };
  let [i, a] = useFilterParam('all');
  let [o, s] = useState('');
  let c = S.pay.filter((t) => t.type !== 'realloc').sort((e, t) => t.date.localeCompare(e.date) || t.id.localeCompare(e.id));
  let l = (t) => e.C(t.contact || (e.SL(t.doc) || e.P(t.doc))?.contact);
  let u = c.filter(
    (e) => (i === 'all' || e.kind === i) && textMatch(o, [e.id, e.doc, l(e).name, l(e).phone, e.mode, e.ref, e.utr])
  );
  let d = S.pay.filter((t) => live(t) && t.kind === 'in' && e.pOf(t) === month).reduce((e, t) => e + t.amount, 0);
  let f = S.pay.filter((t) => live(t) && t.kind === 'out' && e.pOf(t) === month).reduce((e, t) => e + t.amount, 0);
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
          <SearchInput value={o} onChange={s} placeholder="Search number, bill, party, mode, UTR…" />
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
            exportName="payments"
            onRow={(t) =>
              t.rcpt && (S.receipts || []).some((x) => x.id === t.rcpt)
                ? setRid(t.rcpt)
                : t.doc
                ? r((e.SL(t.doc) ? '/sales?open=' : '/purchases?open=') + encodeURIComponent(t.doc))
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
                render: (e) => (
                  <span>
                    <span className="text-brand">{e.doc || 'Advance'}</span>
                    {TYPE[e.type] && <span className="block text-[11.5px] text-muted">{TYPE[e.type]}</span>}
                    {e.status === 'cancelled' && <Badge tone="muted">Void · {e.cancelReason}</Badge>}
                  </span>
                ),
              },
              {
                key: 'mode',
                label: 'Mode',
                mobile: 'badge',
                render: (e) => (
                  <Badge tone={e.kind === 'in' ? 'ok' : 'warn'}>
                    {e.mode}
                    {e.utr || e.ref ? ` · ${e.utr || e.ref}` : ''}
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
                key: 'x',
                label: '',
                render: (t) =>
                  canAsk(user, 'payments') &&
                  t.status !== 'cancelled' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-neg"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setVoiding(t);
                      }}
                    >
                      {isApprover(user) ? 'Void' : 'Ask to void'}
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
      <PromptDialog
        open={!!voiding}
        onClose={() => setVoiding(null)}
        title={`Void ${voiding?.rcpt && voiding.rcpt !== voiding.id ? `receipt ${voiding.rcpt}` : voiding?.id}?`}
        label="Reason (kept in the audit log)"
        okText={isApprover(user) ? 'Void' : 'Send for approval'}
        tone="danger"
        hint={voiding?.rcpt ? 'The whole receipt (all its allocations) is voided; invoices become due again.' : 'The payment stays in the book marked void; the bill becomes due again.'}
        onOk={(reason) => change('voidPayment', { id: voiding.id, rcpt: voiding.rcpt, reason }, { ref: voiding.rcpt || voiding.id, okMessage: 'Payment voided' }) && setVoiding(null)}
      />
    </>
  );
}
