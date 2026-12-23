import { ArrowLeftIcon, BellPlusIcon, DownloadIcon, HandCoinsIcon, ImageIcon, PencilIcon, PhoneIcon, PrinterIcon, TrashIcon, Undo2Icon } from 'lucide-react';
import { DocsPanel, KycCard } from '../components/documents.jsx';
import { ContactForm } from './ContactsPage.jsx';
import { FollowupForm, FollowupsTable } from './FollowupsPage.jsx';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { printTable } from '../components/capital.jsx';
import { PayStatus, SaleStatus } from '../components/status.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Input, Money, PageHeader, PromptDialog, Stat, Tabs } from '../components/ui.jsx';
import { can, isAdmin, seesCost, seesDues } from '../lib/access.js';
import { deleteRecord, restoreRecord } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { downloadPdf } from '../sync/client.js';
import { useFilterParam } from '../lib/hooks.js';
import { partyBook } from '../lib/party.js';
import { useStore } from '../store.jsx';
import { DealerReceiptForm, ReceiptDetail, SharePdfButton } from '../components/receipts.jsx';

/** A dealer's (or any party's) own room: totals, ageing, every document and one combined statement. */
export function PartyPage() {
  const { id } = useParams();
  const { c, S, user, act, toast } = useStore();
  const nav = useNavigate();
  const dues = seesDues(user);
  const [tabWanted, setTab] = useFilterParam('statement');
  const tab = dues || ['purchases', 'docs', 'follow'].includes(tabWanted) ? tabWanted : 'purchases';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(TODAY);
  const [receive, setReceive] = useState(false);
  const [follow, setFollow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [rid, setRid] = useState('');
  const k = S.contacts.find((x) => x.id === id);
  if (!k) return <Empty text="Contact not found" />;
  const B = partyBook(c, S, id, from, to);
  const partyDocs = (S.docs || []).filter((d) => d.status !== 'removed' && B.bills.some((b) => b.id === d.pb));
  const partyFollow = (S.followups || []).filter((f) => f.party === id).sort((a, b) => a.due.localeCompare(b.due));
  const both = B.sales.length > 0 && B.bills.length > 0;
  const statementText = `${S.settings.brand} — Statement · ${k.name}\n${from ? `From ${fmtDate(from)} ` : ''}to ${fmtDate(to)}\n${B.rows
    .slice(-12)
    .map((r) => `${fmtDate(r.date)} ${r.type} ${r.ref} ${r.debit ? `+${inr(r.debit)}` : `−${inr(r.credit)}`}`)
    .join('\n')}\nYou owe us: ${inr(B.theyOwe)}${B.weOwe ? `\nWe owe you: ${inr(B.weOwe)}\nNet: ${inr(B.net)}` : ''}${B.advance ? `\nAdvance with us: ${inr(B.advance)}` : ''}${S.settings.upi ? `\nUPI: ${S.settings.upi}` : ''}`;
  const print = () =>
    printTable(
      `Statement · ${k.name}`,
      `${S.settings.company} · ${k.phone} · ${from ? fmtDate(from) : 'start'} to ${fmtDate(to)}`,
      ['Date', 'Type', 'Ref', 'Debit', 'Credit', 'Balance'],
      [['', 'Opening balance', '', '', '', inr(B.opening)], ...B.rows.map((r) => [fmtDate(r.date), r.type, r.ref, r.debit ? inr(r.debit) : '', r.credit ? inr(r.credit) : '', inr(r.bal)])],
      ['', both ? 'Net (they owe − we owe)' : 'Balance', '', '', '', inr(B.net)]
    );
  const docRow = (go) => (r) => go && nav(go(r));
  return (
    <>
      <PageHeader
        title={k.name}
        sub={`${(k.types || []).join(' · ')}${k.place ? ` · ${k.place}` : ''}${k.gstin ? ` · GSTIN ${k.gstin}` : ''}`}
        actions={
          <>
            <Button variant="ghost" icon={ArrowLeftIcon} onClick={() => nav(-1)}>
              Back
            </Button>
            {can(user, 'contacts', 'full') && !k.deleted && (
              <Button variant="secondary" icon={PencilIcon} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {isAdmin(user) && !k.deleted && <Button variant="ghost" className="text-neg" icon={TrashIcon} aria-label="Delete contact" onClick={() => setRemoving(true)} />}
            <a href={`tel:${k.phone}`}>
              <Button variant="secondary" icon={PhoneIcon}>
                {k.phone}
              </Button>
            </a>
            {can(user, 'receipts', 'full') && (
              <Button variant="ok" icon={HandCoinsIcon} onClick={() => setReceive(true)}>
                Receive money
              </Button>
            )}
          </>
        }
      />
      {k.deleted && (
        <Callout
          tone="warn"
          title="This contact is deleted"
          action={
            isAdmin(user) && (
              <Button size="sm" icon={Undo2Icon} onClick={() => act((s) => restoreRecord(s, { collection: 'contacts', id }), { action: 'Restored contact', ref: k.name }, 'Contact restored')}>
                Restore
              </Button>
            )
          }
        >
          {k.deletedReason}
        </Callout>
      )}
      {dues && <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Total business" value={inr(B.business)} sub={`sold ${inr(B.soldTo)} · bought ${inr(B.boughtFrom)}`} />
        <Stat label="They owe us" value={inr(B.theyOwe)} tone="warn" valueTone={B.theyOwe ? 'text-neg' : ''} />
        <Stat label="Overdue" value={inr(B.overdue)} tone="neg" valueTone={B.overdue ? 'text-neg' : ''} sub={`credit ${k.days || 15} days`} />
        <Stat label="Advance with us" value={inr(B.advance)} tone="ok" sub="used on the next invoice" />
        {B.weOwe > 0 && <Stat label="We owe them" value={inr(B.weOwe)} tone="warn" />}
        <Stat label={both ? 'Net (they − we − advance)' : 'Net balance'} value={inr(B.net)} tone="brand" />
      </div>}
      {(k.types || []).includes('seller') && user.role !== 'billing' && (
        <div className="mb-4">
          <KycCard contact={id} />
        </div>
      )}
      {dues && <Card title="Ageing of what they owe" className="mb-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['0–30 days', B.ageing.a, 'bg-ok-soft text-ok'],
            ['31–60 days', B.ageing.b, 'bg-warn-soft text-warn'],
            ['60+ days', B.ageing.c, 'bg-neg-soft text-neg'],
          ].map(([l, v, tone]) => (
            <div key={l} className={`rounded-xl p-3 ${tone}`}>
              <div className="text-[11.5px] font-bold uppercase tracking-wide">{l}</div>
              <div className="num font-display text-[18px] font-extrabold">{inr(v)}</div>
            </div>
          ))}
        </div>
      </Card>}
      <Card>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ...(dues ? [['statement', 'Statement', B.rows.length], ['sales', 'Sales', B.sales.length]] : []),
            ['purchases', 'Purchases', B.bills.length],
            ...(dues ? [['returns', 'Returns', B.notes.filter((n) => n.units?.length).length + B.pret.length],
            ['notes', 'Credit / debit notes', B.notes.filter((n) => !n.units?.length).length],
            ['money', 'Receipts / payments', B.rows.filter((r) => /Receipt|Paid|Refund/.test(r.type)).length]] : []),
            ['docs', 'Documents', partyDocs.length],
            ['follow', 'Follow-ups', partyFollow.filter((f) => f.status === 'open').length],
          ]}
        />
        {tab === 'docs' && (
          <div className="flex flex-col gap-4">
            {B.bills.length ? (
              B.bills.map((b) => (
                <div key={b.id}>
                  <h4 className="mb-1.5 text-[13px] font-bold">
                    {b.id} · {fmtDate(b.date)} · {b.lines.map((u) => c.uname(c.U(u))).join(', ')}
                  </h4>
                  <DocsPanel pb={b.id} />
                </div>
              ))
            ) : (
              <p className="text-[13px] text-muted">Documents are kept on purchases from this party — none yet.</p>
            )}
          </div>
        )}
        {tab === 'follow' && (
          <>
            <div className="mb-2 flex justify-end">
              <Button size="sm" icon={BellPlusIcon} onClick={() => setFollow(true)}>
                Follow-up
              </Button>
            </div>
            <FollowupsTable rows={partyFollow} />
          </>
        )}
        {tab === 'statement' && (
          <>
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <Field label="From">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="To">
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
              <span className="ml-auto flex gap-2">
                <SharePdfButton kind="statement" id={id} range={{ from, to }} phone={k.phone} text={statementText} />
                <Button variant="secondary" icon={PrinterIcon} aria-label="Print" onClick={print} />
                <Button icon={DownloadIcon} onClick={() => downloadPdf('statement', id, { from, to }).catch((e) => toast(e.message, 'neg'))}>
                  PDF
                </Button>
              </span>
            </div>
            <DataTable
              exportName={`statement-${k.name}`}
              rows={[{ id: 'open', date: from, type: 'Opening balance', ref: '', debit: 0, credit: 0, bal: B.opening }, ...B.rows.map((r, i) => ({ ...r, id: `${r.ref}-${i}` }))]}
              onRow={(r) => (r.rcpt && (S.receipts || []).some((x) => x.id === r.rcpt) ? setRid(r.rcpt) : r.go && nav(r.go))}
              columns={[
                { key: 'date', label: 'Date', mobile: 'sub', render: (r) => (r.date ? fmtDate(r.date) : '') },
                { key: 'type', label: 'Type', mobile: 'title', render: (r) => <b>{r.type}</b> },
                { key: 'ref', label: 'Ref', mobile: 'sub', render: (r) => <span className="font-mono text-[12px]">{r.ref}</span> },
                { key: 'mode', label: 'Mode · UTR', mobile: 'sub', render: (r) => (<span className="inline-flex items-center gap-1.5">{[r.mode, r.utr].filter(Boolean).join(' · ')}{r.shot && <ImageIcon className="h-3.5 w-3.5 text-brand" aria-label="Screenshot saved" />}</span>) },
                { key: 'dr', label: 'Debit', num: true, render: (r) => (r.debit ? inr(r.debit) : '') },
                { key: 'cr', label: 'Credit', num: true, render: (r) => (r.credit ? inr(r.credit) : '') },
                { key: 'bal', label: 'Balance', num: true, mobile: 'amount', render: (r) => <b>{inr(r.bal)}</b> },
              ]}
            />
          </>
        )}
        {tab === 'sales' && (
          <DataTable
            exportName={`sales-${k.name}`}
            rows={B.sales}
            onRow={docRow((s) => `/sales?open=${encodeURIComponent(s.id)}`)}
            columns={[
              { key: 'id', label: 'Invoice', mobile: 'sub', render: (s) => <b className="text-brand">{s.id}</b> },
              { key: 'd', label: 'Date', render: (s) => fmtDate(s.date) },
              { key: 'n', label: 'Net value', num: true, mobile: 'amount', render: (s) => inr(c.saleNet(s)) },
              { key: 'r', label: 'Received', num: true, render: (s) => inr(c.docPaid(s.id)) },
              { key: 'due', label: 'Due', num: true, render: (s) => <span className={c.saleDue(s) ? 'text-neg' : 'text-muted'}>{inr(c.saleDue(s))}</span> },
              ...(seesCost(user) ? [{ key: 'p', label: 'Profit', num: true, render: (s) => <Money v={c.saleProfit(s)} /> }] : []),
              {
                key: 'st',
                label: 'Status',
                mobile: 'badge',
                render: (s) => (
                  <span className="inline-flex gap-1">
                    <SaleStatus s={s} />
                    <PayStatus status={c.salePay(s)} />
                  </span>
                ),
              },
            ]}
          />
        )}
        {tab === 'purchases' && (
          <DataTable
            exportName={`purchases-${k.name}`}
            rows={B.bills}
            onRow={docRow((b) => `/purchases?open=${encodeURIComponent(b.id)}`)}
            columns={[
              { key: 'id', label: 'Bill', mobile: 'sub', render: (b) => <b className="text-brand">{b.id}</b> },
              { key: 'd', label: 'Date', render: (b) => fmtDate(b.date) },
              { key: 'i', label: 'Items', mobile: 'title', render: (b) => b.lines.map((u) => c.uname(c.U(u))).join(', ') },
              { key: 'n', label: 'Net value', num: true, mobile: 'amount', render: (b) => inr(c.pbNet(b)) },
              { key: 'p', label: 'Paid', num: true, render: (b) => inr(c.pbPaid(b)) },
              { key: 'due', label: 'We owe', num: true, render: (b) => inr(c.pbDue(b)) },
            ]}
          />
        )}
        {tab === 'returns' && (
          <DataTable
            rows={[...B.notes.filter((n) => n.units?.length).map((n) => ({ ...n, kindL: 'Sales return', against: n.invoice })), ...B.pret.map((r) => ({ ...r, kindL: 'Purchase return', against: r.pb }))]}
            empty="No returns"
            columns={[
              { key: 'id', label: 'No', mobile: 'sub', render: (r) => <b>{r.id}</b> },
              { key: 'k', label: 'Kind', mobile: 'title', render: (r) => r.kindL },
              { key: 'd', label: 'Date', render: (r) => fmtDate(r.date) },
              { key: 'a', label: 'Against', render: (r) => r.against },
              { key: 'u', label: 'Units', render: (r) => r.units.map((u) => c.U(u)?.serial).join(', ') },
              { key: 'v', label: 'Value', num: true, mobile: 'amount', render: (r) => inr(r.amount) },
            ]}
          />
        )}
        {tab === 'notes' && (
          <DataTable
            rows={B.notes.filter((n) => !n.units?.length)}
            empty="No credit or debit notes"
            columns={[
              { key: 'id', label: 'Note', mobile: 'sub', render: (n) => <b>{n.id}</b> },
              { key: 'k', label: 'Kind', mobile: 'badge', render: (n) => <Badge tone={n.kind === 'credit' ? 'neg' : 'ok'}>{n.kind === 'credit' ? 'Credit note' : 'Debit note'}</Badge> },
              { key: 'd', label: 'Date', render: (n) => fmtDate(n.date) },
              { key: 'i', label: 'Invoice', mobile: 'title', render: (n) => n.invoice },
              { key: 'r', label: 'Reason', render: (n) => <span className="text-muted">{n.reason}</span> },
              { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (n) => inr(n.amount) },
            ]}
          />
        )}
        {tab === 'money' && (
          <DataTable
            rows={B.rows.filter((r) => /Receipt|Paid|Refund/.test(r.type)).map((r, i) => ({ ...r, id: `${r.ref}-${i}` }))}
            empty="No money in or out yet"
            onRow={(r) => (r.rcpt && (S.receipts || []).some((x) => x.id === r.rcpt) ? setRid(r.rcpt) : r.go && nav(r.go))}
            columns={[
              { key: 'd', label: 'Date', mobile: 'sub', render: (r) => fmtDate(r.date) },
              { key: 't', label: 'Type', mobile: 'title', render: (r) => r.type },
              { key: 'ref', label: 'Ref', render: (r) => r.ref },
              { key: 'm', label: 'Mode · UTR', mobile: 'sub', render: (r) => [r.mode, r.utr].filter(Boolean).join(' · ') },
              { key: 'a', label: 'Amount', num: true, mobile: 'amount', render: (r) => inr(r.debit || r.credit) },
            ]}
          />
        )}
      </Card>
      {editing && <ContactForm contact={k} onClose={() => setEditing(false)} />}
      {rid && <ReceiptDetail id={rid} onClose={() => setRid('')} />}
      <PromptDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={`Delete ${k.name}?`}
        label="Reason"
        okText="Delete"
        tone="danger"
        hint="Only possible when this contact has no bills or payments. It can be restored from Contacts → Deleted."
        onOk={(reason) => act((s) => deleteRecord(s, { collection: 'contacts', id, reason }, user), { action: 'Deleted contact', ref: k.name, detail: reason }, 'Contact deleted') && (setRemoving(false), nav('/contacts'))}
      />
      {receive && <DealerReceiptForm dealer={id} onClose={() => setReceive(false)} />}
      {follow && <FollowupForm party={id} kind={B.theyOwe > 0 ? 'payment' : 'bill'} onClose={() => setFollow(false)} />}
    </>
  );
}
