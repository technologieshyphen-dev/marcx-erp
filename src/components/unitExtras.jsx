// v3 · M1 checklist, M3 locations, M4 repair job cards, M7 labels — pieces used on the unit page.
import { EntryDate } from './entry.jsx';
import { BanIcon, MapPinIcon, PrinterIcon, WrenchIcon } from 'lucide-react';
import { useState } from 'react';
import { JOB_STATUS, QC_ITEMS, addSerial, locationOf, locationsOf, moveUnits, needsEway, saveChecklist, saveJob } from '../lib/actions.js';
import { seesCost } from '../lib/access.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';
import { useRemove } from './remove.jsx';
import { AccountField, startVia } from './money.jsx';
import { ScanButton } from './scan.jsx';
import { Badge, Button, Callout, DataTable, Field, Hint, Input, Segmented, Select, Sheet, cx } from './ui.jsx';

/** Read-only summary of the quality checklist (shown on the sale side too). */
export function ChecklistSummary({ unit }) {
  const q = unit?.qc;
  if (!q) return <Hint>No quality checklist yet.</Hint>;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
      {QC_ITEMS.map(([k, label]) =>
        q[k] == null ? null : (
          <Badge key={k} tone={q[k] ? 'ok' : 'neg'}>
            {q[k] ? '✓' : '✗'} {label}
          </Badge>
        )
      )}
      {q.damage && <Badge tone="warn">Damage: {q.damage}</Badge>}
      <span className="text-[11.5px] text-muted">
        {q.by} · {fmtDate(q.at?.slice(0, 10))}
      </span>
    </div>
  );
}

export function ChecklistSheet({ unit, onClose }) {
  const { act, user, c } = useStore();
  const [checks, setChecks] = useState(() => Object.fromEntries(QC_ITEMS.map(([k]) => [k, unit.qc?.[k] ?? null])));
  const [damage, setDamage] = useState(unit.qc?.damage || '');
  const [note, setNote] = useState(unit.qc?.note || '');
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Quality check · ${c.tag(unit)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => act((s) => saveChecklist(s, { unit: unit.id, checks, damage, note }, user), { action: 'Saved quality checklist', ref: c.mx(unit) }, 'Checklist saved') && onClose()}>Save checklist</Button>
        </>
      }
    >
      <div className="grid gap-2">
        {QC_ITEMS.map(([k, label]) => (
          <div key={k} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
            <span className="text-[13.5px] font-semibold">{label}</span>
            <Segmented
              className="w-48"
              value={checks[k] === true ? 'y' : checks[k] === false ? 'n' : '-'}
              onChange={(v) => setChecks({ ...checks, [k]: v === 'y' ? true : v === 'n' ? false : null })}
              options={[
                ['y', 'Yes'],
                ['n', 'No'],
                ['-', 'N/A'],
              ]}
            />
          </div>
        ))}
        <Field label="Visible damage">
          <Input value={damage} onChange={(e) => setDamage(e.target.value)} placeholder="Scratch on the left side" />
        </Field>
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Hint>Add condition photos with “Add file → Product photo / condition”.</Hint>
      </div>
    </Sheet>
  );
}

export function MoveSheet({ unitIds: first, onClose }) {
  const { c, S, act, user } = useStore();
  const [unitIds, setIds] = useState(first);
  const [q, setQ] = useState('');
  const [eway, setEway] = useState('');
  const locs = locationsOf(S.settings).filter((l, i) => i !== 3);
  const [to, setTo] = useState(locs[1] || locs[0]);
  const [date, setDate] = useState(TODAY);
  const [note, setNote] = useState('');
  const movable = S.units.filter((u) => ['in_stock', 'damaged', 'incoming'].includes(u.status) && !unitIds.includes(u.id) && locationOf(u, S.settings) !== to);
  const found = q.trim() ? movable.filter((u) => textMatch(q, [u.id, c.mx(u), u.serial, c.skuWords(u), c.uname(u)])).slice(0, 8) : [];
  // Goods sent together count as one consignment. Staff logins do not carry the cost, so the bill price is used when it is there.
  const worth = unitIds.reduce((a, id) => a + (+c.unitCost(c.U(id)) || 0), 0);
  const ewayNeeded = needsEway(S, worth) && /transit|chennai/i.test(to);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Move ${unitIds.length} unit${unitIds.length === 1 ? '' : 's'}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={MapPinIcon}
            disabled={!unitIds.length}
            onClick={async () =>
              await act((s) => moveUnits(s, { units: unitIds, to, date, note: [note, eway && `E-way bill ${eway}`].filter(Boolean).join(' · ') }, user), { action: 'Stock transfer', ref: unitIds.map((u) => c.mx(u)).join(', '), detail: `→ ${to}${note ? ` · ${note}` : ''}` }, `Moved to ${to}`, { ask: { title: `Move ${unitIds.length} item${unitIds.length === 1 ? '' : 's'} to ${to}?`, lines: unitIds.slice(0, 8).map((u) => [c.tag(u), c.uname(c.U(u))]), yes: 'Yes, move' } }) && onClose()
            }
          >
            Move
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Units in this lot">
          <div className="flex flex-col gap-2">
            {unitIds.length > 0 && (
              <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
                {unitIds.map((id) => (
                  <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate">
                      <b>{c.uname(c.U(id))}</b> <span className="font-mono text-muted">{c.tag(id)}</span>
                    </span>
                    <span className="shrink-0 text-muted">{locationOf(c.U(id), S.settings)}</span>
                    <button type="button" className="text-muted hover:text-neg" aria-label="Take out of the lot" onClick={() => setIds(unitIds.filter((x) => x !== id))}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a unit: serial, stock no or model" autoComplete="off" />
            {found.length > 0 && (
              <ul className="flex flex-col rounded-xl border border-line">
                {found.map((u) => (
                  <li key={u.id}>
                    <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12.5px] hover:bg-surface2" onClick={() => (setIds([...unitIds, u.id]), setQ(''))}>
                      <b className="min-w-0 flex-1 truncate">{c.uname(u)}</b>
                      <span className="font-mono text-muted">{c.tag(u)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Field>
        {ewayNeeded && (
          <Callout tone="warn" title="E-way bill needed">
            This lot is worth {inr(worth)} at cost, above {inr(+S.settings.ewayAbove || 50000)}. Make the e-way bill before the vehicle leaves.
            <Input className="mt-2" inputMode="numeric" value={eway} onChange={(e) => setEway(e.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="E-way bill number (12 digits)" />
          </Callout>
        )}
        <Field label="To">
          <Select value={to} onChange={(e) => setTo(e.target.value)} options={locs} />
        </Field>
        <EntryDate value={date} onChange={setDate} />
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lorry number / who takes it" />
        </Field>
        <Hint>“With dealer” is set by Send to dealer; “Damaged / Repair” by a job card or a damaged return.</Hint>
      </div>
    </Sheet>
  );
}

export function JobSheet({ unit, job, onClose }) {
  const { act, user, S, c } = useStore();
  const [f, setF] = useState(() => (job ? { ...job, ...startVia(S, user, 'expense') } : { unit: unit.id, problem: '', shop: '', estimate: '', status: 'Pending', note: '', date: TODAY, cost: '', ...startVia(S, user, 'expense'), backTo: locationsOf(S.settings)[0] }));
  const set = (o) => setF((x) => ({ ...x, ...o }));
  return (
    <Sheet
      open
      onClose={onClose}
      title={job ? `Job card ${job.id}` : `New repair job · ${c.tag(unit)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={WrenchIcon} onClick={async () => await act((s) => saveJob(s, f, user), { action: job ? 'Updated job card' : 'Opened job card', ref: unit.serial, detail: `${f.problem} · ${f.status}${f.status === 'Done' ? ` · ${inr(+f.cost || 0)}` : ''}` }, 'Job card saved', { ask: { title: job ? 'Save this job card?' : 'Open this job card?', lines: [f.problem, ['Status', f.status], +f.cost > 0 && ['Cost', inr(+f.cost)]].filter(Boolean), ...(f.status === 'Done' && +f.cost > 0 ? { amount: +f.cost } : { yes: 'Yes, save' }) } }) && onClose()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Problem">
          <Input value={f.problem} onChange={(e) => set({ problem: e.target.value })} placeholder="Not cooling / gas leak" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Technician / shop">
            <Input value={f.shop} onChange={(e) => set({ shop: e.target.value })} />
          </Field>
          <Field label="Estimate">
            <Input type="number" value={f.estimate ?? ''} onChange={(e) => set({ estimate: e.target.value })} />
          </Field>
        </div>
        <Field label="Status">
          <Segmented value={f.status} onChange={(v) => set({ status: v })} options={JOB_STATUS.map((s) => [s, s])} />
        </Field>
        {f.status === 'Done' && (
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-surface2 p-3">
            <Field label="Final repair cost">
              <Input type="number" value={f.cost} onChange={(e) => set({ cost: e.target.value })} />
            </Field>
            <AccountField label="Paid by" use="expense" acct={f.acct} mode={f.mode} onChange={set} />
            <Field label="Unit goes back to" className="col-span-2">
              <Select value={f.backTo} onChange={(e) => set({ backTo: e.target.value })} options={locationsOf(S.settings).filter((_, i) => i < 3)} />
            </Field>
            <Hint className="col-span-2">The cost adds to this unit&apos;s cost (profit stays right) and goes out of Cash & Bank. A finished job card is locked.</Hint>
          </div>
        )}
        <Field label="Note">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
    </Sheet>
  );
}

export function JobsList({ unit }) {
  const { S, user } = useStore();
  const [open, setOpen] = useState(null);
  const del = useRemove('jobs');
  const jobs = (S.jobs || []).filter((j) => j.unit === unit.id);
  const cost = seesCost(user);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-end">
        {['in_stock', 'damaged', 'at_dealer'].includes(unit.status) && (
          <Button size="sm" icon={WrenchIcon} onClick={() => setOpen({})}>
            New job card
          </Button>
        )}
      </div>
      <DataTable
        dense
        rows={jobs}
        empty="No repairs"
        onRow={(j) => !['Done', 'cancelled'].includes(j.status) && setOpen(j)}
        hide={cost ? [] : ['cost']}
        columns={[
          { key: 'id', label: 'Job', mobile: 'sub', render: (j) => <b>{j.id}</b> },
          { key: 'd', label: 'Date', render: (j) => fmtDate(j.date) },
          { key: 'p', label: 'Problem', mobile: 'title', render: (j) => `${j.problem}${j.shop ? ` · ${j.shop}` : ''}` },
          { key: 'cost', label: 'Cost', num: true, render: (j) => (j.status === 'Done' ? inr(j.cost) : j.estimate ? `est. ${inr(j.estimate)}` : '') },
          { key: 's', label: 'Status', mobile: 'badge', render: (j) => <Badge tone={j.status === 'Done' ? 'ok' : j.status === 'cancelled' ? 'muted' : 'warn'}>{j.status}</Badge> },
          {
            key: 'x',
            label: '',
            render: (j) =>
              j.status !== 'cancelled' && (
                <Button size="icon-sm" variant="ghost" icon={BanIcon} className="text-neg" aria-label={del.word} onClick={(e) => (e.stopPropagation(), del.ask(j.id))} />
              ),
          },
        ]}
      />
      {open && <JobSheet unit={unit} job={open.id ? open : null} onClose={() => setOpen(null)} />}
      {del.ui}
    </div>
  );
}

/** Small stick-on labels with a QR code that opens the unit on a phone. */
export async function printLabels(c, units) {
  const QR = (await import('qrcode')).default;
  const origin = window.location.origin;
  const items = await Promise.all(
    units.map(async (u) => ({
      u,
      qr: await QR.toDataURL(`${origin}/stock?unit=${encodeURIComponent(u.id)}`, { margin: 0, width: 160, errorCorrectionLevel: 'M' }),
    }))
  );
  const w = window.open('', '_blank', 'width=800,height=700');
  if (!w) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]);
  w.document.write(`<!doctype html><html><head><title>Labels</title><style>
    @page{size:auto;margin:6mm}body{font:10px system-ui,sans-serif;margin:0}
    .grid{display:flex;flex-wrap:wrap;gap:3mm}.l{width:62mm;height:29mm;border:1px dashed #999;border-radius:2mm;padding:2mm;box-sizing:border-box;display:flex;gap:2mm;page-break-inside:avoid}
    img{width:24mm;height:24mm}b{font-size:11px;display:block}.m{font-family:monospace;font-size:10.5px}</style></head><body><div class="grid">
    ${items
      .map(
        ({ u, qr }) =>
          `<div class="l"><img src="${qr}"><div><b style="font-size:15px">${esc(c.mx(u))}</b><b>${esc(c.uname(u))}</b><div class="m">${esc(c.sn(u))}</div><div>SKU ${esc(u.sku || '—')}</div><div>${esc(u.cond || '')}</div></div></div>`
      )
      .join('')}</div></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 400);
}

export function LabelButton({ units, size = 'sm', children = 'Print label' }) {
  const { c } = useStore();
  return (
    <Button size={size} variant="secondary" icon={PrinterIcon} onClick={() => printLabels(c, units)}>
      {children}
    </Button>
  );
}

export function MovesList({ unit }) {
  const moves = unit.moves || [];
  if (!moves.length) return <Hint>Not moved yet.</Hint>;
  return (
    <ul className="flex flex-col gap-1 text-[12.5px]">
      {moves
        .slice()
        .reverse()
        .map((m, i) => (
          <li key={i} className={cx('flex flex-wrap gap-2', i === 0 && 'font-semibold')}>
            <span className="text-muted">{fmtDate(m.at)}</span>
            <span>
              {m.from} → {m.to}
            </span>
            <span className="text-muted">
              {m.by}
              {m.note ? ` · ${m.note}` : ''}
            </span>
          </li>
        ))}
    </ul>
  );
}

/** Serial number on a list; a temporary number has a badge and a way to add the real one. */
export function SerialTag({ unit, onAdd }) {
  if (!unit) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {unit.noSerial ? <Badge tone="warn">No serial yet</Badge> : <span className="font-mono text-[12px]">{unit.serial}</span>}
      {unit.noSerial && onAdd && (
        <Button
          size="sm"
          variant="soft"
          onClick={(e) => {
            e.stopPropagation();
            onAdd();
          }}
        >
          Add serial
        </Button>
      )}
    </span>
  );
}

/** The serial number is found: it takes the place of the temporary number. */
export function AddSerialSheet({ unit, onClose }) {
  const { act, user, c } = useStore();
  const change = useChange();
  const [v, setV] = useState('');
  const sold = unit.status === 'sold';
  const save = async () => {
    const ok = sold
      ? await change('addSerial', { unit: unit.id, serial: v, reason: `Serial of ${c.mx(unit)} found` }, { ref: c.mx(unit), summary: `${c.sn(unit)} → ${v}`, okMessage: 'Serial number added' })
      : await act((s) => addSerial(s, { unit: unit.id, serial: v }, user), { action: 'Added serial number', ref: c.mx(unit), detail: `${v} · ${c.uname(unit)}` }, 'Serial number added', { ask: { title: 'Save this serial number?', lines: [['Item', `${c.mx(unit)} ${c.uname(unit)}`], ['Serial', v, true]], yes: 'Yes, save' } });
    if (ok) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Add serial · ${c.mx(unit)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!v.trim()} onClick={save}>
            Save serial
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[13px]">
          <b>{c.uname(unit)}</b> <span className="text-muted">· no serial because: {unit.noSerial?.reason}</span>
        </p>
        <Field label="Serial number / IMEI on the machine" required>
          <div className="flex gap-2">
            <Input autoFocus className="min-w-0 flex-1 font-mono" value={v} onChange={(e) => setV(e.target.value.toUpperCase())} />
            <ScanButton onRead={(x) => setV(x.toUpperCase())} className="shrink-0" />
          </div>
        </Field>
        <Hint>{sold ? 'The unit is already sold, so an admin approves the change. The sale bill then shows the real serial.' : 'It is written to the audit log. No approval is needed.'}</Hint>
      </div>
    </Sheet>
  );
}
