import { DownloadIcon, HandIcon, ImagesIcon, ListOrderedIcon, PlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Hint,
  Logo,
  Modal,
  Money,
  PageHeader,
  PeriodTag,
  Stat,
} from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { DealerReceiptForm, ManyScreenshots, ReceiptDetail, SharePdfButton } from '../components/receipts.jsx';
import { fmtDate, inr } from '../lib/format.js';
import { downloadPdf } from '../sync/client.js';
import { downloadCsv, useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
import { useOpenRef } from '../lib/openref.js';
function LedgerDialog({ id, onClose }) {
  const openRef = useOpenRef();
  let { c, S, toast } = useStore();
  let i = c.C(id);
  let a = c.ledger(id);
  let o = `${S.settings.brand} — statement for ${i.name}\nBalance due ${inr(a.balance)}${a.hold ? `\nOn hold (disputed) ${inr(a.hold)}` : ''}\nUPI ${S.settings.upi}`;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Ledger · ${i.name}`}
      sub={`${i.place || ''} · ${i.phone}`}
      footer={
        <>
          <SharePdfButton kind="statement" id={id} phone={i.phone} text={o} />
          <Button
            variant="secondary"
            icon={DownloadIcon}
            onClick={() =>
              downloadCsv(`statement-${i.name}`, [
                ['Date', 'Type', 'Ref', 'Debit', 'Credit', 'Balance'],
                ...a.rows.map((e) => [e.date, e.type, e.ref, e.debit, e.credit, e.bal]),
              ])
            }
          >
            CSV
          </Button>
          <Button icon={DownloadIcon} onClick={() => downloadPdf('statement', id).catch((e) => toast(e.message, 'neg'))}>
            PDF
          </Button>
        </>
      }
    >
      <div className="print-area flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <Logo paper size="sm" />
          <Badge tone="brand">Dealer statement</Badge>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Balance due" value={inr(a.balance)} tone={a.balance > 0 ? 'neg' : 'ok'} />
          <Stat label="On hold" value={inr(a.hold)} tone="warn" />
          <Stat label="Advance (unallocated)" value={inr(a.advance)} tone="accent" />
        </div>
        <DataTable
          dense
          rows={a.rows}
          rowKey={(e, t) => e.type + e.ref + e.date}
          onRow={(e) => (onClose(), openRef(e.ref))}
          columns={[
            {
              key: 'd',
              label: 'Date',
              mobile: 'sub',
              render: (e) => fmtDate(e.date),
            },
            {
              key: 't',
              label: 'Type',
              mobile: 'badge',
              render: (e) => (
                <Badge tone={e.type === 'Invoice' ? 'brand' : e.type === 'Receipt' ? 'ok' : 'warn'}>
                  {e.type}
                </Badge>
              ),
            },
            {
              key: 'r',
              label: 'Ref',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.ref}</b>
                  {e.payers?.length > 0 && (
                    <div className="text-[11px] text-muted">{e.payers.map((e) => e.name).join(', ')}</div>
                  )}
                  {e.hold > 0 && (
                    <div className="text-[11px] text-warn">
                      {inr(e.hold)}
                      {' on hold'}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'dr',
              label: 'Debit',
              num: true,
              render: (e) => (e.debit ? inr(e.debit) : ''),
            },
            {
              key: 'cr',
              label: 'Credit',
              num: true,
              render: (e) => (e.credit ? <span className="text-pos">{inr(e.credit)}</span> : ''),
            },
            {
              key: 'b',
              label: 'Balance',
              num: true,
              mobile: 'amount',
              render: (e) => <b>{inr(e.bal)}</b>,
            },
          ]}
        />
      </div>
    </Modal>
  );
}
export function ReceiptsPage() {
  let { S, c: t, user } = useStore();
  let { isNew, setNew, openId, setOpenId } = useOpenParams();
  let del = useRemove('receipts');
  // a line of the bank statement that is entered from “Bank check”
  let [fromBank, setFromBank] = useState(null);
  let place = useLocation();
  let nav = useNavigate();
  useEffect(() => {
    if (!place.state?.receipt) return;
    setFromBank(place.state.receipt);
    nav(place.pathname, { replace: true, state: null });
  }, [place, nav]);
  let [a, o] = useState('');
  let [s, c] = useState('');
  let [many, setMany] = useState(false);
  let [rid, setRid] = useState('');
  let l = S.contacts
    .filter((e) => e.types.includes('dealer') || e.types.includes('customer'))
    .map((e) => ({
      k: e,
      ...t.ledger(e.id),
      overdue: t.sales().filter((n) => n.contact === e.id && t.saleDue(n) > 0 && t.overdueDays(n) > 0).length,
    }))
    .filter((e) => e.rows.length)
    .sort((e, t) => t.balance - e.balance);
  let u = (S.receipts || [])
    .slice()
    .sort((e, t) => t.date.localeCompare(e.date))
    .slice(0, 60);
  let d = (e) => l.reduce((t, n) => t + n[e], 0);
  return (
    <>
      <PageHeader
        title="Dealer receipts & ledger"
        sub="Type the payment or upload the screenshot — amount and UTR are read for you. Oldest invoice is paid first."
        actions={
          can(user, 'receipts', 'full') && (
            <>
            <Button variant="secondary" icon={ImagesIcon} onClick={() => setMany(true)}>
              Many screenshots
            </Button>
            <Button
              variant="ok"
              icon={PlusIcon}
              onClick={() => {
                c('');
                setNew(true);
              }}
            >
              Receive payment
            </Button>
            </>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total due from dealers" value={inr(d('balance'))} tone="ok" icon={ListOrderedIcon} />
        <Stat label="On hold (disputed)" value={inr(d('hold'))} tone="warn" icon={HandIcon} />
        <Stat label="Advances not allocated" value={inr(d('advance'))} tone="accent" />
        <Stat label="Dealers with overdue bills" value={l.filter((e) => e.overdue).length} tone="neg" />
      </div>
      <Card title="Dealer balances">
        <DataTable
          rows={l}
          rowKey={(e) => e.k.id}
          onRow={(e) => o(e.k.id)}
          columns={[
            {
              key: 'n',
              label: 'Dealer',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.k.name}</b>
                  <div className="text-[11.5px] text-muted">
                    {e.k.place}
                    {' · '}
                    {e.k.days}
                    {' days credit'}
                  </div>
                </div>
              ),
            },
            {
              key: 'o',
              label: 'Overdue bills',
              num: true,
              mobile: 'badge',
              render: (e) =>
                e.overdue ? (
                  <Badge tone="neg">
                    {e.overdue}
                    {' overdue'}
                  </Badge>
                ) : (
                  <Badge tone="ok">OK</Badge>
                ),
            },
            {
              key: 'h',
              label: 'On hold',
              num: true,
              render: (e) => (e.hold ? <span className="text-warn">{inr(e.hold)}</span> : '—'),
            },
            {
              key: 'a',
              label: 'Advance',
              num: true,
              render: (e) => (e.advance ? inr(e.advance) : '—'),
            },
            {
              key: 'b',
              label: 'Balance due',
              num: true,
              mobile: 'amount',
              render: (e) => <Money v={e.balance} plain className="font-bold" />,
            },
            {
              key: 'x',
              label: '',
              render: (e) =>
                can(user, 'receipts', 'full') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(t) => {
                      t.stopPropagation();
                      c(e.k.id);
                      setNew(true);
                    }}
                  >
                    Receive
                  </Button>
                ),
            },
          ]}
          foot={['Total', '', inr(d('hold')), inr(d('advance')), inr(d('balance')), '']}
        />
      </Card>
      <Card title="Recent receipts">
        <DataTable
          dense
          rows={u}
          pick={del.pick}
          exportName="receipts"
          onRow={(e) => setRid(e.id)}
          empty="No receipts yet"
          columns={[
            {
              key: 'id',
              label: 'Receipt',
              mobile: 'title',
              render: (e) => <b>{e.id}</b>,
            },
            {
              key: 'd',
              label: 'Date',
              mobile: 'sub',
              render: (e) => (
                <span className="inline-flex items-center gap-1.5">
                  {fmtDate(e.date)} <PeriodTag rec={e} />
                </span>
              ),
            },
            {
              key: 'k',
              label: 'Dealer',
              mobile: 'sub',
              render: (e) => t.C(e.contact).name,
            },
            {
              key: 'p',
              label: 'UTR · paid by',
              mobile: 'sub',
              render: (e) => (
                <span className="text-[12px] text-muted">
                  {[e.utr, e.payer || (e.payers || []).map((e) => e.name).join(', ')].filter(Boolean).join(' · ') || e.mode}
                  {e.shot?.id && ' · 📷'}
                </span>
              ),
            },
            {
              key: 'al',
              label: 'Allocation',
              mobile: 'badge',
              render: (e) => (e.status === 'cancelled' ? <Badge tone="muted">Void</Badge> : <Badge tone="brand">{{ manual: 'Invoices', units: 'Units', invoice: 'One invoice' }[e.alloc] || 'Oldest first'}</Badge>),
            },
            {
              key: 'a',
              label: 'Amount',
              num: true,
              mobile: 'amount',
              render: (e) => inr(e.amount),
            },
          ]}
        />
        <Hint className="mt-3">
          Each receipt is split across invoices in the Payments list (same receipt number); anything left over
          stays as the dealer's advance.
        </Hint>
      </Card>
      {!l.length && <Callout tone="info">No dealer activity yet.</Callout>}
      {isNew && <DealerReceiptForm dealer={s} onClose={() => setNew(false)} />}
      {fromBank && <DealerReceiptForm first={fromBank} onClose={() => setFromBank(null)} />}
      {many && <ManyScreenshots onClose={() => setMany(false)} />}
      {del.ui}
      {(rid || openId) && <ReceiptDetail id={rid || openId} onClose={() => (setRid(''), setOpenId(''))} />}
      {a && <LedgerDialog id={a} onClose={() => o('')} />}
    </>
  );
}
