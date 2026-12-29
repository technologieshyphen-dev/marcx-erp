import { CopyIcon, EyeIcon, EyeOffIcon, FileSpreadsheetIcon, PencilIcon, PlusIcon, RulerIcon, UploadIcon, UsersIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, PageHeader, SearchInput, Select, Sheet, Stat, Tabs, Toggle, cx } from '../components/ui.jsx';
import { isAdmin, teamsOf } from '../lib/access.js';
import { alive, copyPriceList, importPriceList, savePriceRange, saveTeams, setRangeHidden } from '../lib/actions.js';
import { CONDITIONS } from '../lib/constants.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { downloadXlsx, readXlsx } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';

function RangeForm({ row, team, onClose }) {
  const { S, act, user } = useStore();
  const [f, setF] = useState(() => row || { item: '', team, cond: '', min: '', max: '', retail: '', notes: '', from: TODAY, staff: '' });
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const [q, setQ] = useState('');
  const items = alive(S.items).filter((i) => !q || textMatch(q, [i.sku, i.brand, i.model])).slice(0, 60);
  const staffOfTeam = S.staff.filter((s) => !s.office && (s.team === f.team || !s.team));
  return (
    <Sheet
      open
      onClose={onClose}
      title={row ? `Prices of ${row.name}` : 'New price'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act((s) => savePriceRange(s, f, user.name), { action: row ? 'Changed price range' : 'Added price range', ref: S.items.find((i) => i.id === f.item)?.sku, detail: `buy ${inr(+f.min)} – ${inr(+f.max)}${+f.retail ? ` · sell ${inr(+f.retail)}` : ''} · ${f.team}` }, 'Price saved') && onClose()
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {!row && (
          <Field label="Find the item">
            <SearchInput value={q} onChange={setQ} placeholder="Daikin 1 ton" />
          </Field>
        )}
        <Field label="Item" required>
          <Select
            value={f.item}
            disabled={!!row}
            onChange={(e) => set({ item: e.target.value })}
            options={[['', 'Choose the item'], ...(row ? S.items.filter((i) => i.id === row.item) : items).map((i) => [i.id, `${i.sku} — ${i.brand} ${i.model}`])]}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Team">
            <Select value={f.team} onChange={(e) => set({ team: e.target.value })} options={teamsOf(S.settings).map((t) => [t.id, t.name])} />
          </Field>
          <Field label="Condition">
            <Select value={f.cond} onChange={(e) => set({ cond: e.target.value })} options={[['', 'Any condition'], ...CONDITIONS.map((c) => [c, c])]} />
          </Field>
          <Field label="Buy from ₹" required>
            <Input type="number" inputMode="decimal" value={f.min} onChange={(e) => set({ min: e.target.value })} placeholder="25000" />
          </Field>
          <Field label="Buy up to ₹" required>
            <Input type="number" inputMode="decimal" value={f.max} onChange={(e) => set({ max: e.target.value })} placeholder="26500" />
          </Field>
          <Field label="Retail price ₹" hint="The price staff may tell a buyer">
            <Input type="number" inputMode="decimal" value={f.retail ?? ''} onChange={(e) => set({ retail: e.target.value })} placeholder="29500" />
          </Field>
          <Field label="Valid from">
            <Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
          </Field>
          <Field label="Only for one staff member" hint="Leave empty for the whole team">
            <Select value={f.staff || ''} onChange={(e) => set({ staff: e.target.value })} options={[['', 'Whole team'], ...staffOfTeam.map((s) => [s.id, s.name])]} />
          </Field>
        </div>
        <Field label="Notes">
          <Input value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Box + bill needed for the top of the range" />
        </Field>
      </div>
    </Sheet>
  );
}

function CopySheet({ onClose }) {
  const { S, act, user, toast } = useStore();
  const teams = teamsOf(S.settings);
  const [f, setF] = useState({ from: teams[0]?.id, to: teams[1]?.id, pct: 0, overwrite: false });
  return (
    <Sheet
      open
      onClose={onClose}
      title="Copy a team's list"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              let r;
              if (act((s) => (r = copyPriceList(s, f, user.name)), { action: 'Copied price list', detail: `${f.from} → ${f.to} (${f.pct}%)` })) {
                toast(`${r.added} added · ${r.updated} updated · ${r.skipped} kept as they were`);
                onClose();
              }
            }}
          >
            Copy
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="From team">
            <Select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} options={teams.map((t) => [t.id, t.name])} />
          </Field>
          <Field label="To team">
            <Select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} options={teams.map((t) => [t.id, t.name])} />
          </Field>
        </div>
        <Field label="Adjust prices by %" hint="e.g. −5 makes the retail list 5% lower (rounded to ₹100)">
          <Input type="number" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} />
        </Field>
        <Toggle checked={f.overwrite} onChange={(v) => setF({ ...f, overwrite: v })} label="Overwrite ranges the target team already has" />
      </div>
    </Sheet>
  );
}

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
        <Hint>Assign people to a team in Users &amp; roles. Staff see only their own team&apos;s list.</Hint>
      </div>
    </Sheet>
  );
}

export function PricesPage() {
  const openRef = useOpenRef();
  const { S, c, act, user, toast } = useStore();
  const admin = isAdmin(user);
  const teams = teamsOf(S.settings);
  const [tab, setTab] = useFilterParam(admin ? teams[0]?.id || 'all' : 'mine');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(undefined);
  const [copy, setCopy] = useState(false);
  const [teamSheet, setTeamSheet] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const fileRef = useRef(null);
  const teamName = (id) => teams.find((t) => t.id === id)?.name || id;
  const list = (S.priceList || []).filter((r) => r.status !== 'cancelled');
  const rows = list
    .filter((r) => !admin || tab === 'all' || tab === 'over' || r.team === tab)
    .filter((r) => showHidden || !r.hidden)
    .filter((r) => textMatch(q, [r.sku, r.name, r.cond, r.notes]))
    .sort((a, b) => a.name.localeCompare(b.name) || (a.cond || '').localeCompare(b.cond || ''));
  const overBills = useMemo(() => c.purchases().filter((p) => p.range?.over?.length), [c]);

  const exportList = () =>
    downloadXlsx(`price-ranges-${tab}-${TODAY}`, [
      {
        name: tab === 'all' ? 'All teams' : teamName(tab),
        rows: [
          ['sku', 'model', 'condition', 'min', 'max', 'retail', 'notes', 'team', 'valid from', 'updated by', 'hidden'],
          ...rows.map((r) => [r.sku, r.name, r.cond, r.min, r.max, r.retail || '', r.notes, teamName(r.team), r.from, r.by, r.hidden ? 'yes' : '']),
        ],
      },
    ]);
  const importFile = async (file) => {
    try {
      const data = await readXlsx(file);
      let res;
      if (act((s) => (res = importPriceList(s, data, tab === 'all' ? teams[0].id : tab, user.name)), { action: 'Imported price list', detail: `${file.name} → ${tab}` })) {
        toast(`${res.added} ranges saved${res.errors.length ? ` · ${res.errors.length} rows skipped: ${res.errors.slice(0, 3).join('; ')}` : ''}`, res.errors.length ? 'neg' : 'ok');
      }
    } catch (e) {
      toast(`Could not read the file: ${e.message}`, 'neg');
    }
  };

  return (
    <>
      <PageHeader
        title="Prices"
        sub={
          admin
            ? 'What we pay for each model, and the retail price. Staff see the list of their own team. A higher purchase price needs an approval.'
            : `${teamName(user.team) ? `${teamName(user.team)}. ` : ''}Buy inside these prices. More needs an approval of Hawas or Rifan.`
        }
        actions={
          admin && (
            <>
              <Button variant="secondary" icon={UsersIcon} onClick={() => setTeamSheet(true)}>
                Teams
              </Button>
              <Button variant="secondary" icon={CopyIcon} onClick={() => setCopy(true)}>
                Copy list
              </Button>
              <Button icon={PlusIcon} onClick={() => setEdit(null)}>
                Add price
              </Button>
            </>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {teams.map((t) => (
          <Stat key={t.id} label={t.name} value={list.filter((r) => r.team === t.id && !r.hidden).length} sub="prices" icon={RulerIcon} onClick={admin ? () => setTab(t.id) : undefined} />
        ))}
        {admin && <Stat label="Bought for more" value={overBills.length} sub={`${overBills.filter((p) => p.range.status === 'pending').length} waiting`} tone="warn" onClick={() => setTab('over')} />}
      </div>
      <Card>
        {admin && (
          <Tabs
            value={tab}
            onChange={setTab}
            items={[...teams.map((t) => [t.id, t.name, list.filter((r) => r.team === t.id).length]), ['all', 'All teams', list.length], ['over', 'Bought for more', overBills.length, 'neg']]}
          />
        )}
        {tab === 'over' && admin ? (
          <DataTable
            exportName="bought-above-range"
            rows={overBills}
            onRow={(p) => openRef(p.id)}
            empty="Nothing was bought for more than allowed"
            columns={[
              { key: 'id', label: 'Bill', mobile: 'sub', render: (p) => <b className="text-brand">{p.id}</b> },
              { key: 'date', label: 'Date', render: (p) => fmtDate(p.date) },
              { key: 'by', label: 'Bought by', render: (p) => c.staffName(p.staff) },
              { key: 'team', label: 'Team', render: (p) => teamName(p.team) },
              {
                key: 'items',
                label: 'Items above max',
                mobile: 'title',
                render: (p) => p.range.over.map((x) => `${x.sku} ${inr(x.price)} (max ${inr(x.max)})`).join(' · '),
              },
              { key: 'extra', label: 'Above max by', num: true, mobile: 'amount', render: (p) => inr(p.range.over.reduce((a, x) => a + x.price - x.max, 0)) },
              { key: 'reason', label: 'Reason', render: (p) => <span className="text-muted">{p.range.reason}</span> },
              { key: 'st', label: 'Status', mobile: 'badge', render: (p) => <Badge tone={p.range.status === 'approved' ? 'ok' : 'warn'}>{p.range.status === 'approved' ? 'Approved' : 'Waiting'}</Badge> },
            ]}
          />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <SearchInput value={q} onChange={setQ} placeholder="Model, e.g. Daikin 1 ton" className="min-w-[240px] flex-1 [&_input]:h-12 [&_input]:text-[15px]" />
              {admin && (
                <>
                  <Button variant="ghost" size="sm" icon={showHidden ? EyeOffIcon : EyeIcon} onClick={() => setShowHidden(!showHidden)}>
                    {showHidden ? 'Hide hidden' : 'Show hidden'}
                  </Button>
                  <Button variant="secondary" size="sm" icon={FileSpreadsheetIcon} onClick={exportList}>
                    Export Excel
                  </Button>
                  <Button variant="secondary" size="sm" icon={UploadIcon} onClick={() => fileRef.current?.click()} disabled={tab === 'all'}>
                    Import Excel
                  </Button>
                  <input ref={fileRef} type="file" accept=".xlsx,.xls" hidden onChange={(e) => (e.target.files[0] && importFile(e.target.files[0]), (e.target.value = ''))} />
                </>
              )}
            </div>
            {admin && tab !== 'all' && <Hint className="mb-2">Import: an .xlsx with columns sku, condition, min, max, retail, notes (same as Export). Rows go to {teamName(tab)}.</Hint>}
            {rows.length ? (
              <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {rows.map((r) => (
                  <li key={r.id} className={cx('rounded-2xl border border-line bg-surface p-3.5 shadow-card', r.hidden && 'opacity-50')}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <b className="block truncate text-[14px]">{r.name}</b>
                        <span className="font-mono text-[11.5px] text-muted">{r.sku}</span>
                      </div>
                      <Badge tone="muted">{r.cond || 'Any'}</Badge>
                    </div>
                    <span className="mt-2.5 block text-[12px] font-semibold text-muted">Buy between</span>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="num rounded-lg bg-warn-soft px-2 py-1 text-[13px] font-bold text-warn">{inr(r.min)}</span>
                      <span className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-warn via-ok to-neg" />
                      <span className="num rounded-lg bg-neg-soft px-2 py-1 text-[13px] font-bold text-neg">{inr(r.max)}</span>
                    </div>
                    {+r.retail > 0 && (
                      <p className="mt-2.5 flex items-baseline justify-between rounded-lg bg-ok-soft px-2.5 py-1.5 text-[13px] font-semibold text-ok">
                        Retail price <b className="num text-[15px]">{inr(r.retail)}</b>
                      </p>
                    )}
                    {r.notes && <p className="mt-2 text-[12px] text-muted">{r.notes}</p>}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11.5px] text-muted">
                      <span>
                        {admin && `${teamName(r.team)} · `}
                        {r.staff ? `only ${c.staffName(r.staff)} · ` : ''}from {fmtDate(r.from)} · {r.by}
                      </span>
                      {admin && (
                        <span className="flex gap-1">
                          <Button size="icon-sm" variant="ghost" icon={PencilIcon} aria-label="Edit" onClick={() => setEdit(r)} />
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            icon={r.hidden ? EyeIcon : EyeOffIcon}
                            aria-label={r.hidden ? 'Show to team' : 'Hide from team'}
                            onClick={() => act((s) => setRangeHidden(s, r.id, !r.hidden), { action: r.hidden ? 'Showed price range' : 'Hid price range', ref: r.sku })}
                          />
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={RulerIcon} text={q ? `No range for “${q}”` : 'No ranges yet'} />
            )}
          </>
        )}
      </Card>
      {!admin && (
        <div className="mt-4">
          <Callout>If a seller will not come down, write the reason when you save the bill. Hawas or Rifan approves it.</Callout>
        </div>
      )}
      {edit !== undefined && <RangeForm row={edit} team={tab === 'all' || tab === 'over' ? teams[0].id : tab} onClose={() => setEdit(undefined)} />}
      {copy && <CopySheet onClose={() => setCopy(false)} />}
      {teamSheet && <TeamsSheet onClose={() => setTeamSheet(false)} />}
    </>
  );
}
