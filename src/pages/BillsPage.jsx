import { BellPlusIcon, CameraIcon, FileCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AddDocSheet, BillBadge } from '../components/documents.jsx';
import { Button, Card, DataTable, PageHeader, SearchInput, Select, Stat, Tabs } from '../components/ui.jsx';
import { isAdmin, teamsOf } from '../lib/access.js';
import { addFollowup, setBillStatus } from '../lib/actions.js';
import { TODAY, fmtDate } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';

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
  const [adding, setAdding] = useState(null);
  const units = S.units
    .filter((u) => !['returned', 'sent_back'].includes(u.status))
    .filter((u) => c.P(u.pb)?.contact !== '' || isAdmin(user))
    .filter((u) => !team || c.P(u.pb)?.team === team);
  const by = (st) => units.filter((u) => c.billStatusOf(u) === st);
  const rows = (tab === 'all' ? units : by(tab)).filter((u) => {
    const pb = c.P(u.pb);
    const ob = c.originalBill(u);
    return textMatch(q, [u.serial, u.id, c.uname(u), pb?.id, c.C(pb?.contact).name, c.C(pb?.contact).phone, ob?.shop, ob?.billNo]);
  });
  const open = (S.followups || []).filter((f) => f.status === 'open' && f.kind === 'bill');
  const remind = (u) => {
    const pb = c.P(u.pb);
    act(
      (s) => addFollowup(s, { party: pb.contact, kind: 'bill', unit: u.id, doc: pb.id, note: `Get original bill for ${c.uname(u)} (${u.serial})`, due: plusDays(2) }, user),
      { action: 'Follow-up: collect bill', ref: u.serial, detail: c.C(pb.contact).name },
      'Reminder added to Follow-ups'
    );
  };
  return (
    <>
      <PageHeader title="Seller bills" sub="The customer's original bill (shop / Amazon / Flipkart invoice, warranty card) for every unit we buy — dealers ask for it when we sell." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Bill pending" value={by('pending').length} tone="warn" onClick={() => setTab('pending')} />
        <Stat label="Bill received" value={by('received').length} tone="ok" onClick={() => setTab('received')} />
        <Stat label="Seller has no bill" value={by('none').length} onClick={() => setTab('none')} />
        <Stat label="Open reminders" value={open.length} onClick={() => nav('/followups')} />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              ['pending', 'Bill pending', by('pending').length, 'neg'],
              ['none', 'No bill', by('none').length],
              ['received', 'Received', by('received').length],
              ['all', 'All', units.length],
            ]}
          />
          {isAdmin(user) && <Select value={team} onChange={(e) => setTeam(e.target.value)} options={[['', 'All teams'], ...teamsOf(S.settings).map((t) => [t.id, t.name])]} className="ml-auto" />}
          <SearchInput value={q} onChange={setQ} placeholder="Serial, seller, original bill no, shop" />
        </div>
        <DataTable
          exportName={`units-${tab}-bill`}
          rows={rows}
          onRow={(u) => nav(`/stock?unit=${encodeURIComponent(u.id)}`)}
          empty="Nothing here"
          columns={[
            { key: 'u', label: 'Unit', mobile: 'title', render: (u) => <b>{c.uname(u)}</b> },
            { key: 'sn', label: 'Serial / IMEI', mobile: 'sub', render: (u) => <span className="font-mono text-[12px]">{u.serial}</span> },
            { key: 'pb', label: 'Bought', render: (u) => `${fmtDate(c.P(u.pb)?.date)} · ${u.pb}` },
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
                      Attach
                    </Button>
                    <Button size="sm" variant="ghost" icon={BellPlusIcon} onClick={() => remind(u)}>
                      Remind
                    </Button>
                    {c.billStatusOf(u) === 'pending' && (
                      <Button size="sm" variant="ghost" onClick={() => act((s) => setBillStatus(s, { units: [u.id], status: 'none' }), { action: 'Marked: seller has no bill', ref: u.serial }, 'Marked “no bill”')}>
                        No bill
                      </Button>
                    )}
                  </span>
                ),
            },
          ]}
        />
      </Card>
      {adding && <AddDocSheet pb={adding.pb} unit={adding.id} onClose={() => setAdding(null)} />}
      <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted">
        <FileCheckIcon className="h-4 w-4" /> Adding a file never needs approval and is logged. Removing a file needs Hawas or Rifan.
      </div>
    </>
  );
}
