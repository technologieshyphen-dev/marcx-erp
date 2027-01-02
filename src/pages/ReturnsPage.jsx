import { EntryDate } from '../components/entry.jsx';
import { BanIcon, FileTextIcon, PlusIcon, Share2Icon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Badge, Button, Callout, Card, DataTable, Field, Input, PageHeader, PeriodFilter, SearchInput, Segmented, Select, Sheet, Stat, Tabs, periodMatch } from '../components/ui.jsx';
import { AccountField, startVia } from '../components/money.jsx';
import { can } from '../lib/access.js';
import { createPurchaseReturn } from '../lib/actions.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
import { No } from '../components/shared.jsx';
import { SalesReturnForm } from './SalesPage.jsx';

export function PurchaseReturnForm({ pb: pbId, onClose }) {
  const { S, c, act, user } = useStore();
  const [pickId, setPickId] = useState(pbId || '');
  const pb = c.P(pickId);
  const open = pb ? pb.lines.map((u) => c.U(u)).filter((u) => ['in_stock', 'damaged', 'incoming'].includes(u.status)) : [];
  const [f, setF] = useState({ units: [], reason: '', date: TODAY, refundMode: 'adjust', refund: '', ...startVia(S, user, 'in') });
  const value = open.filter((u) => f.units.includes(u.id)).reduce((a, u) => a + (u.price || 0), 0);
  const over = pb ? Math.max(0, c.pbPaid(pb) - Math.max(0, c.pbNet(pb) - value)) : 0;
  const bills = c.purchases().filter((p) => p.lines.some((u) => ['in_stock', 'damaged', 'incoming'].includes(c.U(u)?.status)));
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Purchase return${pb ? ` · ${c.billNo(pb.id)}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!f.units.length}
            onClick={async () =>
              await act(
                (s) => createPurchaseReturn(s, { pb: pb.id, units: f.units, reason: f.reason, date: f.date, refund: f.refundMode === 'adjust' ? { mode: 'adjust', amount: 0 } : { acct: f.acct, mode: f.mode, amount: +f.refund || over } }),
                { action: 'Purchase return', ref: pb.id, detail: f.reason },
                'Purchase return saved · units left stock', { ask: { title: `Return ${f.units.length} item${f.units.length === 1 ? '' : 's'} to the seller?`, amount: value, lines: [['Seller', c.C(pb.contact).name], ['Bill', c.billNo(pb.id)], ...f.units.map((u) => ['Item', `${c.mx(u)} ${c.uname(c.U(u))}`]), ['Price of the items', inr(value), true], f.refundMode !== 'adjust' ? ['Money back from the seller', `${inr(+f.refund || over)} · ${c.acctOf(f)}`] : ['Money back', over > 0.5 ? `Not now, he still gives ${inr(over)}` : 'None, we owe him less'], ['Date', fmtDate(f.date)], ['Reason', f.reason]], text: 'The items leave the stock.' } }
              ) && onClose()
            }
          >
            Save purchase return
          </Button>
        </>
      }
    >
      <Callout tone="info">We give the unit(s) back to the seller / dealer. They leave stock and the bill value drops.</Callout>
      <div className="mt-3 grid gap-3">
        {!pbId && (
          <Field label="Purchase bill">
            <Select
              value={pickId}
              onChange={(e) => (setPickId(e.target.value), setF({ ...f, units: [] }))}
              options={[['', 'Choose the bill…'], ...bills.map((p) => [p.id, `${c.billNo(p.id)} · ${c.C(p.contact).name} · ${fmtDate(p.date)}`])]}
            />
          </Field>
        )}
        {pb && (
          <Field label="Units going back">
            <div className="flex flex-col gap-1.5">
              {open.map((u) => (
                <label key={u.id} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-[13px]">
                  <input type="checkbox" checked={f.units.includes(u.id)} onChange={(e) => setF({ ...f, units: e.target.checked ? [...f.units, u.id] : f.units.filter((x) => x !== u.id) })} />
                  <b>{c.mx(u)}</b> {c.uname(u)} · <span className="font-mono text-[12px]">{c.sn(u)}</span> · {inr(u.price)} {u.status === 'damaged' && <Badge tone="warn">Damaged</Badge>}
                </label>
              ))}
              {!open.length && <span className="text-[12.5px] text-muted">No unit of this bill is in stock.</span>}
            </div>
          </Field>
        )}
        <Field label="Money" hint={pb ? `Return value ${inr(value)} · paid above the new bill value: ${inr(over)}` : ''}>
          <Segmented
            value={f.refundMode}
            onChange={(v) => setF({ ...f, refundMode: v })}
            options={[
              ['adjust', 'Adjust against what we owe'],
              ['money', 'They pay us back'],
            ]}
          />
        </Field>
        {f.refundMode !== 'adjust' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Refund received">
              <Input type="number" inputMode="decimal" value={f.refund} placeholder={String(Math.round(over))} onChange={(e) => setF({ ...f, refund: e.target.value })} />
            </Field>
            <AccountField label="Received by" use="in" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
          </div>
        )}
        <Field label="Reason">
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Board fault found on testing" />
        </Field>
        <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
      </div>
    </Sheet>
  );
}

function PickInvoice({ onPick, onClose }) {
  const { c } = useStore();
  const [q, setQ] = useState('');
  const list = c
    .sales()
    .filter((s) => s.lines.some((l) => !c.isReturned(s, l)))
    .filter((s) => textMatch(q, [s.id, c.billNo(s.id), c.C(s.contact).name, c.C(s.contact).phone, ...s.lines.flatMap((l) => [c.mx(l.unit), c.U(l.unit)?.serial])]))
    .slice(-40)
    .reverse();
  return (
    <Sheet open onClose={onClose} title="Sales return · choose the invoice">
      <SearchInput value={q} onChange={setQ} placeholder="Invoice no, buyer, phone or IMEI" />
      <ul className="mt-3 flex flex-col gap-1.5">
        {list.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onPick(s)} className="w-full rounded-xl border border-line px-3 py-2 text-left text-[13px] hover:border-brand">
              <b>{c.billNo(s.id)}</b> · {c.C(s.contact).name} · {fmtDate(s.date)} · {inr(c.saleNet(s))}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function ReturnsPage() {
  const { S, c, user, month } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useFilterParam('sales');
  const [per, setPer] = useState('sel');
  const [q, setQ] = useState('');
  const [pickSale, setPickSale] = useState(false);
  const [saleFor, setSaleFor] = useState(null);
  const delSale = useRemove('notes');
  const delBuy = useRemove('purchaseReturns');
  const newPurchase = params.get('new') === 'purchase';
  const canEdit = can(user, 'returns', 'full');
  const salesRet = (S.notes || []).filter((n) => n.kind === 'credit' && n.units?.length);
  const purRet = S.purchaseReturns || [];
  const inPeriod = (r) => periodMatch(c, month, per, r);
  const sr = salesRet.filter(inPeriod).filter((r) => textMatch(q, [r.id, r.invoice, c.billNo(r.invoice), c.C(c.SL(r.invoice)?.contact).name, r.reason]));
  const pr = purRet.filter(inPeriod).filter((r) => textMatch(q, [r.id, r.pb, c.billNo(r.pb), c.C(r.contact).name, r.reason]));
  const live = (r) => r.status !== 'cancelled';
  const share = (r, kind) => {
    const party = kind === 'sale' ? c.C(c.SL(r.invoice)?.contact) : c.C(r.contact);
    const units = r.units.map((u) => `${c.uname(c.U(u))} (${c.tag(u)})`).join('\n');
    return waLink(party.phone, `${S.settings.brand} — ${kind === 'sale' ? 'Sales return' : 'Purchase return'} ${r.id}\nDate ${fmtDate(r.date)}\nFor bill ${c.billNo(kind === 'sale' ? r.invoice : r.pb)}\n${units}\nValue ${inr(r.amount)}\nReason: ${r.reason}`);
  };
  const actions = (r, kind) => (
    <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      <Button size="icon-sm" variant="ghost" icon={FileTextIcon} aria-label="Print" onClick={() => nav(`/docs?open=${encodeURIComponent(`${kind === 'sale' ? 'SR' : 'PRN'}:${r.id}`)}`)} />
      <a href={share(r, kind)} target="_blank" rel="noreferrer" aria-label="WhatsApp">
        <Button size="icon-sm" variant="ghost" icon={Share2Icon} />
      </a>
      {canEdit && live(r) && <Button size="icon-sm" variant="ghost" icon={BanIcon} className="text-neg" aria-label="Cancel this return" onClick={() => (kind === 'sale' ? delSale : delBuy).ask(r.id)} />}
    </span>
  );
  return (
    <>
      <PageHeader
        title="Returns"
        sub="Goods that a buyer brought back, and goods we gave back to a seller"
        actions={
          canEdit && (
            <>
              <Button variant="secondary" icon={Undo2Icon} onClick={() => setPickSale(true)}>
                Sales return
              </Button>
              {can(user, 'purchases', 'full') && (
                <Button icon={PlusIcon} onClick={() => setParams({ f: 'purchases', new: 'purchase' })}>
                  Purchase return
                </Button>
              )}
            </>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Came back from buyers" value={sr.filter(live).length} sub={inr(sr.filter(live).reduce((a, r) => a + r.amount, 0))} />
        <Stat label="Given back to sellers" value={pr.filter(live).length} sub={inr(pr.filter(live).reduce((a, r) => a + r.amount, 0))} tone="warn" />
        <Stat label="Damaged items in stock" value={S.units.filter((u) => u.status === 'damaged').length} onClick={() => nav('/stock?f=damaged')} tone="neg" />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              ['sales', 'Sales returns', sr.length],
              ['purchases', 'Purchase returns', pr.length],
            ]}
          />
          <PeriodFilter value={per} onChange={setPer} className="ml-auto" />
          <SearchInput value={q} onChange={setQ} placeholder="Number, party, reason" />
        </div>
        {tab === 'sales' ? (
          <DataTable
            exportName="sales-returns"
            rows={sr}
            empty="No sales returns"
            onRow={(r) => nav(`/sales?open=${encodeURIComponent(r.invoice)}`)}
            columns={[
              { key: 'id', label: 'Return', mobile: 'sub', render: (r) => <No id={r.id} /> },
              { key: 'date', label: 'Date', mobile: 'sub', render: (r) => fmtDate(r.date) },
              { key: 'inv', label: 'Bill', render: (r) => c.billNo(r.invoice) },
              { key: 'party', label: 'Buyer', mobile: 'title', render: (r) => c.C(c.SL(r.invoice)?.contact).name },
              { key: 'units', label: 'Items', render: (r) => r.units.map((u) => `${c.mx(u)} ${c.uname(c.U(u))}${r.conds?.[u] === 'damaged' ? ' (damaged)' : ''}`).join(', ') },
              { key: 'refund', label: 'Refund', render: (r) => (r.refundMode === 'adjust' ? 'Adjusted' : r.refundMode || 'Adjusted') },
              { key: 'reason', label: 'Reason', render: (r) => <span className="text-muted">{r.reason}</span> },
              { key: 'amt', label: 'Value', num: true, mobile: 'amount', render: (r) => <span className={live(r) ? '' : 'line-through'}>{inr(r.amount)}</span> },
              { key: 'st', label: '', mobile: 'badge', render: (r) => (live(r) ? <Badge tone="ok">Done</Badge> : <Badge tone="muted">Cancelled</Badge>) },
              { key: 'act', label: '', render: (r) => actions(r, 'sale') },
            ]}
          />
        ) : (
          <DataTable
            exportName="purchase-returns"
            rows={pr}
            empty="No purchase returns"
            onRow={(r) => nav(`/purchases?open=${encodeURIComponent(r.pb)}`)}
            columns={[
              { key: 'id', label: 'Return', mobile: 'sub', render: (r) => <No id={r.id} /> },
              { key: 'date', label: 'Date', mobile: 'sub', render: (r) => fmtDate(r.date) },
              { key: 'pb', label: 'Bill', render: (r) => c.billNo(r.pb) },
              { key: 'party', label: 'Seller / dealer', mobile: 'title', render: (r) => c.C(r.contact).name },
              { key: 'units', label: 'Items', render: (r) => r.units.map((u) => `${c.mx(u)} ${c.uname(c.U(u))}`).join(', ') },
              { key: 'refund', label: 'Money', render: (r) => (r.refundMode === 'adjust' ? 'Adjusted' : `${r.refundMode} back`) },
              { key: 'reason', label: 'Reason', render: (r) => <span className="text-muted">{r.reason}</span> },
              { key: 'amt', label: 'Value', num: true, mobile: 'amount', render: (r) => <span className={live(r) ? '' : 'line-through'}>{inr(r.amount)}</span> },
              { key: 'st', label: '', mobile: 'badge', render: (r) => (live(r) ? <Badge tone="ok">Done</Badge> : <Badge tone="muted">Cancelled</Badge>) },
              { key: 'act', label: '', render: (r) => actions(r, 'purchase') },
            ]}
          />
        )}
      </Card>
      {pickSale && <PickInvoice onClose={() => setPickSale(false)} onPick={(s) => (setPickSale(false), setSaleFor(s))} />}
      {saleFor && <SalesReturnForm s={saleFor} onClose={() => setSaleFor(null)} />}
      {newPurchase && <PurchaseReturnForm pb={params.get('pb') || ''} onClose={() => setParams({ f: 'purchases' })} />}
      {delSale.ui}
      {delBuy.ui}
    </>
  );
}
