import { CheckIcon, DownloadIcon, FileSpreadsheetIcon, PencilIcon, PlusIcon, UploadIcon, UsersIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { NewItemForm, PriceForm, PriceSheetCard } from '../components/prices.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Hint, Input, Modal, PageHeader, SearchInput, Select, Sheet, Stat, Tabs } from '../components/ui.jsx';
import { isAdmin, ownWorkOnly, priceShown, seesRetail, seesWholesale, teamsOf } from '../lib/access.js';
import { saveTeams } from '../lib/actions.js';
import { CATEGORIES } from '../lib/catalog.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { PRICE_LABELS, SELL_FIELDS, applyImport, checkImport, priceRows, priceTable, priceTemplate, pricedToday, rangeText, readPriceTable, splitChanges } from '../lib/prices.js';
import { brandList } from '../lib/sku.js';
import { wordsIn } from '../lib/stocklist.js';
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
          <Button onClick={async () => await act((s) => saveTeams(s, teams), { action: 'Changed teams', detail: teams.map((t) => t.name).join(', ') }, 'Teams saved', { ask: { title: 'Save the teams?', lines: teams.map((t) => t.name), effect: false, money: false, yes: 'Yes, save' } }) && onClose()}>Save teams</Button>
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

const show = (v) => (typeof v === 'number' ? (v ? inr(v) : 'none') : v || 'empty');
const newPrices = (p) => [['Retail', p.retailMin, p.retail], ['Wholesale', p.wholesaleMin, p.wholesale]].filter((x) => x[2]).map(([w, a, b]) => `${w} ${rangeText(a, b)}`).join(' · ');
/** What the file would change. Nothing is saved until "Confirm import". */
function ImportPreview({ file, plan, onClose, onSave }) {
  const { added, changed, same, errors } = plan;
  const { priced, rest } = splitChanges(changed);
  const lists = { errors, changed: priced, rest, added };
  const first = errors.length ? 'errors' : priced.length ? 'changed' : added.length ? 'added' : rest.length ? 'rest' : 'changed';
  const [tab, setTab] = useState(first);
  const n = added.length + changed.length;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Look before you save"
      sub={`${file} · nothing is saved yet`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={CheckIcon} disabled={!n} onClick={onSave}>
            {n ? `Confirm import (${n})` : 'Nothing to save'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="New SKUs" value={added.length} tone="ok" onClick={() => setTab('added')} />
          <Stat label="Price changes" value={priced.length} onClick={() => setTab('changed')} />
          <Stat label="Mistakes" value={errors.length} tone={errors.length ? 'neg' : 'muted'} valueTone={errors.length ? 'text-neg' : ''} onClick={() => setTab('errors')} />
          <Stat label="Already the same" value={same} tone="muted" />
        </div>
        {errors.length > 0 && n > 0 && <Callout tone="warn">The {errors.length === 1 ? 'line' : `${errors.length} lines`} with a mistake {errors.length === 1 ? 'is' : 'are'} left out. Correct {errors.length === 1 ? 'it' : 'them'} in the file and import it again, the other lines will not be saved twice.</Callout>}
        <Tabs value={tab} onChange={setTab} items={[['errors', 'Mistakes', errors.length, 'neg'], ['changed', 'Price changes', priced.length], ['added', 'New SKUs', added.length], ...(rest.length ? [['rest', 'Only the note', rest.length]] : [])]} />
        <ul className="divide-y divide-line rounded-2xl border border-line text-[13.5px]">
          {tab === 'errors' &&
            errors.map((x, i) => (
              <li key={i} className="px-4 py-3">
                <b>Row {x.row}</b> {x.sku && <span className="font-mono">{x.sku}</span>}
                <span className="block text-neg">{x.text}</span>
              </li>
            ))}
          {['changed', 'rest'].includes(tab) &&
            lists[tab].map((x) => (
              <li key={x.item} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <span className="min-w-0">
                  <b className="block break-words font-mono">{x.sku}</b>
                  <span className="text-[12.5px] text-muted">
                    {x.name}
                    {x.file.toUpperCase() !== x.sku.toUpperCase() && ` · in the file: ${x.file}`}
                  </span>
                </span>
                <span className="grid gap-0.5">
                  {x.changes.map((d) => (
                    <span key={d.label} className="num">
                      <span className="text-muted">{d.label}: {show(d.was)} → </span>
                      <b>{show(d.now)}</b>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          {tab === 'added' &&
            added.map((x) => (
              <li key={x.sku} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                <span className="min-w-0">
                  <b className="block break-words font-mono">{x.sku}</b>
                  <span className="text-[12.5px] text-muted">{x.name}</span>
                </span>
                <span className="num text-muted">{newPrices(x.prices) || 'no price yet'}</span>
              </li>
            ))}
          {!lists[tab].length && <li className="px-4 py-8 text-center text-muted">{tab === 'errors' ? 'No mistake in the file' : 'None'}</li>}
        </ul>
      </div>
    </Modal>
  );
}

/** On the phone: retail and wholesale beside each other, from – up to. */
function PhonePrices({ r, retail, whole }) {
  return (
    <span className="mt-1 grid grid-cols-2 gap-x-3 text-[13.5px]">
      {[retail && ['Retail', r.retailMin, r.retail], whole && ['Wholesale', r.wholesaleMin, r.wholesale]].filter(Boolean).map(([name, low, high]) => (
        <span key={name}>
          <span className="block text-[11.5px] text-muted">{name}</span>
          <b className="num text-ink">{rangeText(low, high) || '—'}</b>
        </span>
      ))}
    </span>
  );
}

/** Staff: what we pay somebody we buy from. The retail price of the list, by category, only for reading. */
function PurchasePrices() {
  const { S } = useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const rows = useMemo(() => priceRows(S).filter((r) => !r.item.off), [S]);
  const list = rows.filter((r) => (!cat || r.item.cat === cat) && wordsIn(q, [r.item.sku, ...(r.item.codes || []), r.item.brand, r.item.model].join(' ')));
  const groups = CATEGORIES.map((k) => [k, list.filter((r) => r.item.cat === k.key)]).filter(([, l]) => l.length);
  const here = CATEGORIES.filter((k) => rows.some((r) => r.item.cat === k.key));
  return (
    <>
      <PageHeader title="Purchase price" ml="Vaangunna vila" sub="What we pay a customer when we buy from them. The owner changes the prices" />
      <Card>
        <div className="flex flex-col gap-3">
          <SearchInput value={q} onChange={setQ} placeholder="Model or SKU, e.g. Daikin 1.5" className="[&_input]:h-12 [&_input]:text-[15px]" />
          <Tabs value={cat} onChange={setCat} items={[['', 'All'], ...here.map((k) => [k.key, k.label])]} />
        </div>
      </Card>
      {groups.map(([k, l]) => (
        <Card key={k.key} title={k.label}>
          <ul className="divide-y divide-line">
            {l.map((r) => (
              <li key={r.id} className="flex min-h-[60px] items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <b className="block text-[14.5px] leading-snug">{r.item.brand} {r.item.model}</b>
                  <span className="block break-words font-mono text-[12.5px] text-muted">{r.item.sku}</span>
                  {S.inStock?.[r.id] && <Badge tone="ok" className="mt-1">In stock</Badge>}
                </span>
                <span className="shrink-0 text-right">
                  <b className="num block text-[15px]">{rangeText(r.retailMin, r.retail) || <span className="text-[13px] font-semibold text-muted">No price yet</span>}</b>
                  {r.retail > 0 && <span className="block text-[12px] text-muted">{r.rec.from === TODAY ? 'updated today' : `updated ${fmtDate(r.rec.from)}`}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {!groups.length && <Empty text={q ? `“${q}” is not in the list` : 'No price in the list yet'} />}
    </>
  );
}

export function PricesPage() {
  const { user } = useStore();
  return ownWorkOnly(user) ? <PurchasePrices /> : <PriceList />;
}
function PriceList() {
  const openRef = useOpenRef();
  const { S, c, act, user, toast } = useStore();
  const owner = user.role === 'owner';
  const admin = isAdmin(user);
  const whole = seesWholesale(user);
  const retail = seesRetail(user);
  const [tab, setTab] = useFilterParam('all');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [edit, setEdit] = useState(null);
  const [adding, setAdding] = useState(null);
  const [teamSheet, setTeamSheet] = useState(false);
  const [res, setRes] = useState(null);
  const fileRef = useRef(null);
  const searchBox = useRef(null);
  const every = useMemo(() => priceRows(S), [S]);
  const all = every.filter((r) => !r.item.off);
  const idle = every.filter((r) => r.item.off);
  const none = all.filter((r) => !(retail ? r.retail : r.wholesale));
  const today = all.filter(pricedToday);
  const over = useMemo(() => (admin ? c.purchases().filter((p) => p.range?.over?.length) : []), [c, admin]);
  const list = (tab === 'none' ? none : tab === 'today' ? today : tab === 'off' && owner ? idle : all).filter((r) => (!cat || r.item.cat === cat) && textMatch(q, [r.item.sku, ...(r.item.codes || []), r.item.brand, r.item.model, r.rec?.notes]));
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
  const save = (name, sheets) => downloadXlsx(name, sheets).catch((e) => toast(e.message, 'neg'));
  // the owner gets every SKU in the columns of the template; everybody else what is on the screen
  const exportList = () => save(`marcx-prices-${TODAY}`, [{ name: 'Prices', rows: owner ? priceTable(S) : priceTable(S, { shown: priceShown(user), owner: false, rows: list }) }]);
  const template = () => save('MARCX prices bulk template', priceTemplate(brandList(S.settings.brandCodes, S.items)));
  const importFile = async (file) => {
    try {
      const rows = readPriceTable(await readTable(file));
      if (!rows.length) throw new Error('The file has no lines to import');
      setRes({ file: file.name, plan: checkImport(S, rows), rows });
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  const confirm = async () => {
    let out;
    const { plan, rows, file } = res;
    const { priced, rest } = splitChanges(plan.changed);
    const ok = await act((s) => (out = applyImport(s, checkImport(s, rows), user.name)), { action: 'Prices from Excel', ref: file, detail: `${priced.length} changed, ${plan.added.length} new${plan.errors.length ? `, ${plan.errors.length} left out` : ''}`, prices: true }, 'Prices saved', { ask: { title: 'Save these prices?', lines: [['New SKUs', String(plan.added.length), true], ['Price changes', String(priced.length), true], rest.length > 0 && ['Only the note or “Active”', String(rest.length)], plan.errors.length > 0 && ['Left out, with a mistake', String(plan.errors.length)]], effect: false, money: false, backup: 'Prices from Excel', yes: 'Yes, confirm the import' } });
    if (ok && out) setRes(null);
  };
  return (
    <>
      <PageHeader
        title="Prices"
        ml="Vila"
        sub={owner ? 'Every item with today’s prices. Search, tap the item, change, save.' : 'Today’s prices, set by the owner. The retail price is also what we pay when we buy.'}
        actions={
          owner && (
            <>
              <Button variant="secondary" icon={UsersIcon} onClick={() => setTeamSheet(true)}>
                Teams
              </Button>
              <Button variant="secondary" icon={DownloadIcon} onClick={template}>
                Download template
              </Button>
              <Button variant="secondary" icon={UploadIcon} onClick={() => fileRef.current?.click()}>
                Import
              </Button>
              <Button variant="secondary" icon={FileSpreadsheetIcon} onClick={exportList}>
                Download Excel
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
        <Stat label={retail ? 'No retail price yet' : 'No price yet'} value={none.length} tone={none.length ? 'warn' : 'ok'} onClick={() => setTab('none')} />
        {admin && <Stat label="Bought for more" value={over.length} sub={`${over.filter((p) => p.range.status === 'pending').length} waiting`} tone="warn" onClick={() => setTab('over')} />}
      </div>
      <Card>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[['all', 'All items', all.length], ['today', 'Changed today', today.length], ['none', retail ? 'No retail price' : 'No price', none.length], ...(owner && idle.length ? [['off', 'Not active', idle.length]] : []), ...(admin ? [['over', 'Bought for more', over.length, 'neg']] : [])]}
        />
        {tab === 'over' && admin ? (
          <DataTable
            exportName="bought-for-more"
            rows={over}
            onRow={(p) => openRef(p.id)}
            empty="Nothing was bought for more than the purchase price"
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
              {!owner && (
                <Button variant="secondary" size="sm" icon={FileSpreadsheetIcon} onClick={exportList}>
                  Excel
                </Button>
              )}
            </div>
            {list.length ? (
              <DataTable
                rows={list.slice(0, 400)}
                onRow={owner ? open : undefined}
                hide={[...(whole ? [] : ['wholesaleMin', 'wholesale']), ...(retail ? [] : ['retailMin', 'retail'])]}
                columns={[
                  { key: 'm', label: 'SKU', mobile: 'title', render: (r) => (<span><b className="block font-mono text-[13.5px] md:whitespace-nowrap">{r.item.sku}</b><span className="text-[13px] font-normal text-muted">{r.item.brand} {r.item.model}</span></span>) },
                  { key: 's', label: 'In stock', num: true, mobile: 'badge', render: (r) => (r.stock ? <Badge tone="ok">{r.stock} in stock</Badge> : <span className="text-muted">no stock</span>) },
                  ...SELL_FIELDS.map((k) => ({ key: k, label: PRICE_LABELS[k], num: true, mobile: 'none', className: k === 'wholesaleMin' && retail ? 'border-l border-line' : '', render: (r) => (r[k] ? <b className={k.endsWith('Min') ? 'font-medium' : ''}>{inr(r[k])}</b> : '—') })),
                  { key: 'p', label: '', mobile: 'sub', className: 'md:hidden', render: (r) => <PhonePrices r={r} retail={retail} whole={whole} /> },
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
            {owner && <Hint>Many prices at once: press Download Excel, change the prices in the file, then Import. You see every change before it is saved. An empty cell changes nothing.</Hint>}
          </div>
        )}
      </Card>
      {owner && <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden aria-label="Excel file with prices" onChange={(e) => (e.target.files[0] && importFile(e.target.files[0]), (e.target.value = ''))} />}
      {owner && <PriceSheetCard />}
      {edit && <PriceForm key={edit.id} row={every.find((r) => r.id === edit.id) || edit} onClose={() => setEdit(null)} onNext={next} />}
      {adding !== null && <NewItemForm start={adding} onClose={() => setAdding(null)} />}
      {teamSheet && <TeamsSheet onClose={() => setTeamSheet(false)} />}
      {res && <ImportPreview file={res.file} plan={res.plan} onClose={() => setRes(null)} onSave={confirm} />}
    </>
  );
}
