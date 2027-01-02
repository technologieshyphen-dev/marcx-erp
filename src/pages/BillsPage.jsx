import { BellPlusIcon, CameraIcon, FileCheckIcon, MessageCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AddDocSheet, BillBadge, KycBadge } from '../components/documents.jsx';
import { inr } from '../lib/format.js';
import { Button, Card, DataTable, PageHeader, SearchInput, Select, Stat, Tabs } from '../components/ui.jsx';
import { isAdmin, ownWorkOnly, seesCost, teamsOf } from '../lib/access.js';
import { addFollowup, setBillStatus } from '../lib/actions.js';
import { TODAY, fmtDate, waLink } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { ByFilter } from '../components/entry.jsx';

const plusDays = (n) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Seller's original bills: which units still need one, reminders for staff, and the "no bill" list. */
export function BillsPage() {
  const { c, S, act, user } = useStore();
  const nav = useNavigate();
  const [tab, setTab] = useFilterParam('pending');
  const [q, setQ] = useState('');
  const [team, setTeam] = useState('');
  const [who, setWho] = useState('');
  const [adding, setAdding] = useState(null);
  const [kyc, setKyc] = useState(null);
  /** WhatsApp to the seller; the message never asks for the full Aadhaar number. */
  const askForId = (p) =>
    `Hello ${c.C(p.contact).name}, thank you for selling ${p.lines.map((u) => c.uname(c.U(u))).join(', ')} to ${S.settings.brand || S.settings.company} on ${fmtDate(p.date)} (${c.billNo(p.id)}). Please send a photo of your Aadhaar or PAN card for our purchase record. You may cover the first 8 digits of the Aadhaar number.`;
  const units = S.units
    .filter((u) => !['returned', 'sent_back'].includes(u.status))
    .filter((u) => c.P(u.pb)?.contact !== '' || isAdmin(user))
    .filter((u) => (!team || c.P(u.pb)?.team === team) && (!who || c.enteredBy(c.P(u.pb) || {}) === who));
  const by = (st) => units.filter((u) => c.billStatusOf(u) === st);
  // The same count as the Stock room and the dashboard: units still with us. Sold ones are shown apart.
  const withUs = (u) => ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status);
  const pendingHere = by('pending').filter(withUs);
  const pendingSold = by('pending').filter((u) => !withUs(u));
  const noId = c
    .purchases()
    .filter((p) => p.contact && !c.kycOf(p.contact).length && (!team || p.team === team) && (!who || c.enteredBy(p) === who))
    .filter((p) => textMatch(q, [p.id, c.billNo(p.id), c.C(p.contact).name, c.C(p.contact).phone, c.staffName(p.staff)]))
    .sort((a, b) => b.date.localeCompare(a.date));
  const idByStaff = Object.entries(noId.reduce((m, p) => ({ ...m, [p.staff]: (m[p.staff] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const rows = (tab === 'all' ? units : tab === 'pending' ? pendingHere : tab === 'sold' ? pendingSold : by(tab)).filter((u) => {
    const pb = c.P(u.pb);
    const ob = c.originalBill(u);
    return textMatch(q, [u.serial, u.id, c.mx(u), c.uname(u), c.skuWords(u), pb?.id, c.billNo(u.pb), c.C(pb?.contact).name, c.C(pb?.contact).phone, ob?.shop, ob?.billNo]);
  });
  const open = (S.followups || []).filter((f) => f.status === 'open' && f.kind === 'bill');
  const remind = (u) => {
    const pb = c.P(u.pb);
    act(
      (s) => addFollowup(s, { party: pb.contact, kind: 'bill', unit: u.id, doc: pb.id, note: `Get original bill for ${c.uname(u)} (${c.tag(u)})`, due: plusDays(2) }, user),
      { action: 'Follow-up: collect bill', ref: c.mx(u), detail: c.C(pb.contact).name },
      'Reminder added to Follow-ups'
    );
  };
  return (
    <>
      <PageHeader title="Seller bills & ID" sub="The customer's original bill (shop / Amazon / Flipkart invoice, warranty card) for every unit we buy — dealers ask for it when we sell." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Seller’s bill not added" value={pendingHere.length} sub={pendingSold.length ? `+ ${pendingSold.length} already sold` : ''} tone="warn" onClick={() => setTab('pending')} />
        <Stat label="Bill received" value={by('received').length} tone="ok" onClick={() => setTab('received')} />
        <Stat label="Seller has no bill" value={by('none').length} onClick={() => setTab('none')} />
        <Stat label="Purchases without seller ID" value={noId.length} tone={noId.length ? 'neg' : 'ok'} sub={ownWorkOnly(user) ? '' : `${open.length} open reminders`} onClick={() => setTab('kyc')} />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              ['pending', 'Seller’s bill not added', pendingHere.length, 'neg'],
              ...(pendingSold.length ? [['sold', 'Sold without bill', pendingSold.length]] : []),
              ['none', 'No bill', by('none').length],
              ['received', 'Received', by('received').length],
              ['all', 'All', units.length],
              ['kyc', 'Without seller ID', noId.length, 'neg'],
            ]}
          />
        </div>
        <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <SearchInput value={q} onChange={setQ} placeholder="Serial, seller, original bill no, shop" />
          {isAdmin(user) && <ByFilter rows={S.purchases} value={who} onChange={setWho} />}
          {isAdmin(user) && <Select aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)} options={[['', 'All teams'], ...teamsOf(S.settings).map((t) => [t.id, t.name])]} />}
        </div>
        {tab === 'kyc' ? (
          <>
            {idByStaff.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2 text-[12.5px]">
                {idByStaff.map(([id, n]) => (
                  <span key={id} className="rounded-xl bg-surface2 px-3 py-1.5">
                    {c.staffName(id)} <b>{n}</b>
                  </span>
                ))}
              </div>
            )}
            <DataTable
              exportName="purchases-without-seller-id"
              rows={noId}
              onRow={(p) => nav(`/purchases?open=${encodeURIComponent(p.id)}`)}
              empty="Every seller's ID is on file"
              columns={[
                { key: 'k', label: 'Seller', mobile: 'title', render: (p) => <b>{c.C(p.contact).name}</b> },
                { key: 'ph', label: 'Mobile', mobile: 'sub', render: (p) => c.C(p.contact).phone },
                { key: 'pb', label: 'Bill', mobile: 'sub', render: (p) => `${c.billNo(p.id)} · ${fmtDate(p.date)}` },
                { key: 's', label: 'Bought by', render: (p) => c.staffName(p.staff) },
                { key: 'r', label: 'Why', render: (p) => p.kycSkip?.reason || '' },
                { key: 'st', label: 'ID', mobile: 'badge', render: (p) => <KycBadge contact={p.contact} /> },
                ...(seesCost(user) ? [{ key: 'v', label: 'Value', num: true, mobile: 'amount', render: (p) => (p.total == null ? '' : inr(p.total)) }] : []),
                {
                  key: 'x',
                  label: '',
                  render: (p) => (
                    <span className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <a href={waLink(c.C(p.contact).phone, askForId(p))} target="_blank" rel="noreferrer" onClick={() => act(() => {}, { action: 'Reminded seller for ID', ref: p.id, detail: c.C(p.contact).name })}>
                        <Button size="sm" variant="secondary" icon={MessageCircleIcon}>
                          Remind
                        </Button>
                      </a>
                      <Button size="sm" icon={CameraIcon} onClick={() => setKyc(p)}>
                        Attach
                      </Button>
                    </span>
                  ),
                },
              ]}
            />
          </>
        ) : (
        <DataTable
          exportName={`units-${tab}-bill`}
          rows={rows}
          onRow={(u) => nav(`/stock?unit=${encodeURIComponent(u.id)}`)}
          empty="Nothing here"
          columns={[
            { key: 'u', label: 'Unit', mobile: 'title', render: (u) => <b>{c.uname(u)}</b> },
            { key: 'mx', label: 'Item no', mobile: 'sub', render: (u) => <b className="text-brand">{c.mx(u)}</b> },
            { key: 'sn', label: 'Serial / IMEI', mobile: 'sub', render: (u) => <span className="font-mono text-[12px]">{c.sn(u)}</span> },
            { key: 'pb', label: 'Bought', render: (u) => fmtDate(c.P(u.pb)?.date) },
            { key: 'seller', label: 'Seller', render: (u) => `${c.C(c.P(u.pb)?.contact).name} · ${c.C(c.P(u.pb)?.contact).phone || ''}` },
            { key: 'staff', label: 'Bought by', render: (u) => c.staffName(c.P(u.pb)?.staff) },
            { key: 'ob', label: 'Original bill', render: (u) => { const ob = c.originalBill(u); return ob ? [ob.shop, ob.billNo && `#${ob.billNo}`, ob.billDate && fmtDate(ob.billDate)].filter(Boolean).join(' · ') || '✓' : ''; } },
            { key: 'w', label: 'Warranty till', render: (u) => (u.warrantyTill ? fmtDate(u.warrantyTill) : '') },
            { key: 'st', label: 'Status', mobile: 'badge', render: (u) => <BillBadge unit={u} /> },
            {
              key: 'x',
              label: '',
              render: (u) =>
                c.billStatusOf(u) !== 'received' &&
                (c.P(u.pb)?.contact || isAdmin(user)) && (
                  <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    <Button size="sm" icon={CameraIcon} onClick={() => setAdding(u)}>
                      Add photo
                    </Button>
                    <Button size="sm" variant="ghost" icon={BellPlusIcon} className={ownWorkOnly(user) ? 'hidden' : ''} onClick={() => remind(u)}>
                      Remind
                    </Button>
                    {c.billStatusOf(u) === 'pending' && (
                      <Button size="sm" variant="ghost" onClick={() => act((s) => setBillStatus(s, { units: [u.id], status: 'none' }), { action: 'Marked: seller has no bill', ref: c.mx(u) }, 'Marked “no bill”', { ask: { title: `The seller has no bill for ${c.mx(u)}?`, text: 'You can still add a bill later.', yes: 'Yes, mark it' } })}>
                        Seller has no bill
                      </Button>
                    )}
                  </span>
                ),
            },
          ]}
        />
        )}
      </Card>
      {kyc && <AddDocSheet pb={kyc.id} kycOnly onClose={() => setKyc(null)} />}
      {adding && <AddDocSheet pb={adding.pb} unit={adding.id} first="bill" onClose={() => setAdding(null)} />}
      <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted">
        <FileCheckIcon className="h-4 w-4" /> Adding a file never needs approval and is logged. Only the owner can delete a file.
      </div>
    </>
  );
}
