import { FileSpreadsheetIcon, PencilIcon, PlusIcon, UploadIcon, UsersIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { NewItemForm, PriceForm, PriceSheetCard, rateText } from '../components/prices.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Hint, Input, PageHeader, SearchInput, Select, Sheet, Stat, Tabs } from '../components/ui.jsx';
import { isAdmin, seesWholesale, teamsOf } from '../lib/access.js';
import { saveTeams } from '../lib/actions.js';
import { CATEGORIES } from '../lib/catalog.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { importPrices, priceRows, priceTable, pricedToday, readPriceTable } from '../lib/prices.js';
import { downloadXlsx, readTable } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';

function TeamsSheet({ onClose }) {
  const { S, act } = useStore();
  const [teams, setTeams] = useState(() => teamsOf(S.settings).map((t) => ({ ...t })));
  return (
    <Sheet
      open
      onClose={onClose}
      title="Teams"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => saveTeams(s, teams), { action: 'Changed teams', detail: teams.map((t) => t.name).join(', ') }, 'Teams saved') && onClose()}>Save teams</Button>
        </>
      }
    >
      <div className="grid gap-2">
        {teams.map((t, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr] gap-2">
            <Input value={t.name} onChange={(e) => setTeams(teams.map((x, n) => (n === i ? { ...x, name: e.target.value, id: x.id || e.target.value } : x)))} placeholder="Team name" />
            <Input value={t.note || ''} onChange={(e) => setTeams(teams.map((x, n) => (n === i ? { ...x, note: e.target.value } : x)))} placeholder="Who / buys from" />
          </div>
        ))}
        <Button variant="soft" size="sm" icon={PlusIcon} onClick={() => setTeams([...teams, { id: '', name: '', note: '' }])}>
          Add team
        </Button>
        <Hint>Assign people to a team in Users &amp; roles. The price list is the same for every team.</Hint>
      </div>
    </Sheet>
  );
}

/** Rows of the file that could not be read, and what was done with the others. */
function ImportResult({ res, onClose }) {
  return (
    <Sheet open onClose={onClose} title="Prices from Excel" footer={<Button onClick={onClose}>OK</Button>}>
      <div className="grid gap-3 text-[13.5px]">
        <p>
          <b>{res.updated}</b> changed, <b>{res.added}</b> new, <b>{res.same}</b> already the same.
        </p>
        {res.errors.length > 0 && (
          <Callout tone="warn" title={`${res.errors.length} line${res.errors.length === 1 ? '' : 's'} left out`}>
            <ul className="list-disc pl-4">
              {res.errors.slice(0, 30).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </Callout>
        )}
      </div>
    </Sheet>
  );
}

export function PricesPage() {
  const openRef = useOpenRef();
  const { S, c, act, user, toast } = useStore();
  const owner = user.role === 'owner';
  const admin = isAdmin(user);
  const whole = seesWholesale(user);
  const [tab, setTab] = useFilterParam('all');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [edit, setEdit] = useState(null);
  const [adding, setAdding] = useState(null);
  const [teamSheet, setTeamSheet] = useState(false);
  const [res, setRes] = useState(null);
  const fileRef = useRef(null);
  const searchBox = useRef(null);
  const all = useMemo(() => priceRows(S), [S]);
  const none = all.filter((r) => !r.retail);
  const today = all.filter(pricedToday);
  const over = useMemo(() => (admin ? c.purchases().filter((p) => p.range?.over?.length) : []), [c, admin]);
  const list = (tab === 'none' ? none : tab === 'today' ? today : all).filter((r) => (!cat || r.item.cat === cat) && textMatch(q, [r.item.sku, r.item.brand, r.item.model, r.rec?.notes]));
  const open = (r) => owner && setEdit(r);
  const next = () => {
    const at = list.findIndex((r) => r.id === edit.id);
    // after one search result the next thing is another search
    if (q || !list[at + 1]) {
      setEdit(null);
      setQ('');
      setTimeout(() => searchBox.current?.querySelector('input')?.focus(), 50);
    } else setEdit(list[at + 1]);
  };
  const exportList = () => downloadXlsx(`marcx-prices-${TODAY}`, [{ name: 'Prices', rows: priceTable(S, { wholesale: whole, rows: list }) }]);
  const importFile = async (file) => {
    try {
      const rows = readPriceTable(await readTable(file));
      if (!rows.length) throw new Error('The file has no lines with a SKU');
      let out;
      if (act((s) => (out = importPrices(s, rows, user.name)), { action: 'Prices from Excel', detail: file.name }, 'Prices saved')) setRes(out);
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  return (
    <>
      <PageHeader
        title="Prices"
        ml="Vila"
        sub={owner ? 'Every item with today’s prices. Search, tap the item, change, save.' : 'Today’s prices, set by Hawas. Buy inside the buying rate; more needs an approval.'}
        actions={
          owner && (
            <>
              <Button variant="secondary" icon={UsersIcon} onClick={() => setTeamSheet(true)}>
                Teams
              </Button>
              <Button icon={PlusIcon} onClick={() => setAdding('')}>
                New SKU
              </Button>
            </>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Items in the list" value={all.length} onClick={() => setTab('all')} />
        <Stat label="Changed today" value={today.length} tone="ok" onClick={() => setTab('today')} />
        <Stat label="No retail price yet" value={none.length} tone={none.length ? 'warn' : 'ok'} onClick={() => setTab('none')} />
        {admin && <Stat label="Bought for more" value={over.length} sub={`${over.filter((p) => p.range.status === 'pending').length} waiting`} tone="warn" onClick={() => setTab('over')} />}
      </div>
      <Card>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[['all', 'All items', all.length], ['today', 'Changed today', today.length], ['none', 'No retail price', none.length], ...(admin ? [['over', 'Bought for more', over.length, 'neg']] : [])]}
        />
        {tab === 'over' && admin ? (
          <DataTable
            exportName="bought-for-more"
            rows={over}
            onRow={(p) => openRef(p.id)}
            empty="Nothing was bought for more than the buying rate"
            columns={[
              { key: 'id', label: 'Bill', mobile: 'sub', render: (p) => <b className="text-brand">{p.id}</b> },
              { key: 'date', label: 'Date', render: (p) => fmtDate(p.date) },
              { key: 'by', label: 'Bought by', render: (p) => c.staffName(p.staff) },
              { key: 'items', label: 'Items', mobile: 'title', render: (p) => p.range.over.map((x) => `${x.sku} ${inr(x.price)} (up to ${inr(x.max)})`).join(' · ') },
              { key: 'extra', label: 'More by', num: true, mobile: 'amount', render: (p) => inr(p.range.over.reduce((a, x) => a + x.price - x.max, 0)) },
              { key: 'reason', label: 'Reason', render: (p) => <span className="text-muted">{p.range.reason}</span> },
              { key: 'st', label: 'Status', mobile: 'badge', render: (p) => <Badge tone={p.range.status === 'approved' ? 'ok' : 'warn'}>{p.range.status === 'approved' ? 'Approved' : 'Waiting'}</Badge> },
            ]}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <form ref={searchBox} className="min-w-[230px] flex-1" onSubmit={(e) => (e.preventDefault(), list.length && open(list[0]))}>
                <SearchInput value={q} onChange={setQ} placeholder="SKU or model, e.g. Daikin 1.5" className="[&_input]:h-12 [&_input]:text-[15px]" />
              </form>
              <Select value={cat} onChange={(e) => setCat(e.target.value)} options={[['', 'All categories'], ...CATEGORIES.map((x) => [x.key, x.label])]} className="!w-auto" aria-label="Category" />
              <Button variant="secondary" size="sm" icon={FileSpreadsheetIcon} onClick={exportList}>
                Excel
              </Button>
              {owner && (
                <>
                  <Button variant="secondary" size="sm" icon={UploadIcon} onClick={() => fileRef.current?.click()}>
                    Prices from Excel
                  </Button>
                  <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden aria-label="Excel file with prices" onChange={(e) => (e.target.files[0] && importFile(e.target.files[0]), (e.target.value = ''))} />
                </>
              )}
            </div>
            {list.length ? (
              <DataTable
                rows={list.slice(0, 400)}
                onRow={owner ? open : undefined}
                hide={[!whole && 'w'].filter(Boolean)}
                columns={[
                  { key: 'm', label: 'SKU', mobile: 'title', render: (r) => (<span><b className="block font-mono text-[13.5px]">{r.item.sku}</b><span className="text-[13px] font-normal text-muted">{r.item.brand} {r.item.model}</span></span>) },
                  { key: 's', label: 'In stock', num: true, mobile: 'badge', render: (r) => (r.stock ? <Badge tone="ok">{r.stock} in stock</Badge> : <span className="text-muted">no stock</span>) },
                  { key: 'b', label: 'Buying rate', num: true, mobile: 'sub', render: (r) => (rateText(r) ? <span className="whitespace-nowrap">{rateText(r)}</span> : <span className="text-muted">no buying rate</span>) },
                  { key: 'w', label: 'Wholesale', num: true, render: (r) => (r.wholesale ? inr(r.wholesale) : '—') },
                  { key: 'r', label: 'Retail', num: true, mobile: 'amount', render: (r) => (r.retail ? <b>{inr(r.retail)}</b> : '—') },
                  { key: 'u', label: 'Updated', render: (r) => (r.rec ? <span className="whitespace-nowrap text-[12px] text-muted">{r.rec.from === TODAY ? <b className="text-ok">today</b> : fmtDate(r.rec.from)} · {r.rec.by}</span> : <span className="text-[12px] text-muted">never</span>) },
                  ...(owner ? [{ key: 'e', label: '', render: (r) => <Button size="icon-sm" variant="ghost" className="min-h-10 min-w-10" icon={PencilIcon} aria-label={`Change the prices of ${r.item.sku}`} onClick={() => open(r)} /> }] : []),
                ]}
                footMobile={`${list.length} items`}
              />
            ) : (
              <Empty
                text={q ? `“${q}” is not in the list` : 'Nothing here'}
                action={owner && q && <Button size="sm" icon={PlusIcon} onClick={() => setAdding(q)}>New SKU</Button>}
              />
            )}
            {list.length > 400 && <Hint>The first 400 are shown. Search to see the others.</Hint>}
            {owner && <Hint>Excel: download the list, change the prices, upload it again. Items are found by their SKU and updated. A line with a new SKU, category, brand and model becomes a new item.</Hint>}
          </div>
        )}
      </Card>
      {owner && <PriceSheetCard />}
      {edit && <PriceForm key={edit.id} row={all.find((r) => r.id === edit.id) || edit} onClose={() => setEdit(null)} onNext={next} />}
      {adding !== null && <NewItemForm start={adding} onClose={() => setAdding(null)} />}
      {teamSheet && <TeamsSheet onClose={() => setTeamSheet(false)} />}
      {res && <ImportResult res={res} onClose={() => setRes(null)} />}
    </>
  );
}
