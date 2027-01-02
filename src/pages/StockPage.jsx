import { ChevronDownIcon, ChevronRightIcon, MapPinIcon, PackageCheckIcon, PlusIcon, ReceiptIcon, SendIcon, TruckIcon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Chip, FilterChip } from '../components/chips.jsx';
import { UnitStatus } from '../components/status.jsx';
import { Badge, Button, Callout, Card, DefList, Empty, Field, Hint, Modal, PageHeader, SearchInput, Select, Sheet, TableExport, Tabs, cx } from '../components/ui.jsx';
import { can, canAdd, seesCost, seesRetail, seesWholesale } from '../lib/access.js';
import { alive, locationOf, markRepaired, receivePurchase, returnFromDealer, sendToDealer } from '../lib/actions.js';
import { BillBadge, DocsPanel } from '../components/documents.jsx';
import { pricesFor, rangeText } from '../lib/prices.js';
import { DAY_STEPS, HERE, daysText, groupBySku, wordsIn } from '../lib/stocklist.js';
import { ScanButton } from '../components/scan.jsx';
import { AddSerialSheet, ChecklistSheet, ChecklistSummary, JobsList, LabelButton, MoveSheet, MovesList } from '../components/unitExtras.jsx';
import { categoryOf } from '../lib/catalog.js';
import { codesOf } from '../lib/sku.js';
import { fmtDate, inr } from '../lib/format.js';
import { useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
/** Today's prices of an item, for its details. The wholesale price is in the data only when this login may see it. */
const priceLines = (st, u) => {
  const p = pricesFor(st, { item: u.item, cond: u.cond });
  return [p.retail > 0 && ['Retail price today', rangeText(p.retailMin, p.retail)], p.wholesale > 0 && ['Wholesale price today', rangeText(p.wholesaleMin, p.wholesale)]].filter(Boolean);
};
function SendToDealerDialog({ unit, onClose }) {
  let { S, c, act } = useStore();
  let i = alive(S.contacts).filter((e) => e.types.includes('dealer'));
  let [a, o] = useState(i[0]?.id || '');
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Send ${c.mx(unit)} to a dealer`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={SendIcon}
            onClick={async () =>
              await act(
                (t) => sendToDealer(t, unit.id, a),
                {
                  action: 'Sent to dealer',
                  ref: unit.id,
                  detail: i.find((e) => e.id === a)?.name,
                },
                'Sent · delivery challan made', { ask: { title: `Send ${c.tag(unit)} to ${i.find((e) => e.id === a)?.name}?`, text: 'A delivery challan is made. It is not sold yet.', yes: 'Yes, it is sent' } }
              ) && onClose()
            }
          >
            Send
          </Button>
        </>
      }
    >
      <Field label="Dealer" hint="The item keeps its stock value until it is sold (price pending).">
        <Select
          value={a}
          onChange={(e) => o(e.target.value)}
          options={i.map((e) => [e.id, `${e.name} · ${e.place}`])}
        />
      </Field>
    </Sheet>
  );
}
function UnitDetail({ id, onClose, onSend }) {
  let { c: r, S: st, act, user } = useStore();
  let o = useNavigate();
  let s = r.U(id);
  let c = r.P(s.pb);
  let l = s.sale ? r.SL(s.sale) : null;
  let u = can(user, 'stock', 'full');
  let [tab, setTab] = useState('details');
  let [qc, setQc] = useState(false);
  let [move, setMove] = useState(false);
  let canWork = u || can(user, 'purchases', 'own');
  let ob = r.originalBill(s);
  let del = useRemove('units', { onDone: onClose });
  let [adding, setAdding] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={r.uname(s)}
      sub={r.tag(s)}
      badge={<UnitStatus u={s} />}
      footer={
        u &&
        s.status !== 'sold' &&
        s.status !== 'returned' && (
          <>
            {s.status === 'incoming' && (
              <Button
                icon={PackageCheckIcon}
                onClick={() =>
                  act(
                    (e) => receivePurchase(e, s.pb),
                    {
                      action: 'Marked goods received',
                      ref: s.pb,
                    },
                    'Received — now in stock', { ask: { title: 'Are these goods here?', text: 'Then they are in stock.', yes: 'Yes, received' } }
                  )
                }
              >
                Mark received
              </Button>
            )}
            {s.status === 'in_stock' && (
              <Button variant="secondary" icon={SendIcon} onClick={() => onSend(s)}>
                Send to dealer
              </Button>
            )}
            {s.status === 'at_dealer' && (
              <Button
                variant="secondary"
                icon={Undo2Icon}
                onClick={() =>
                  act(
                    (e) => returnFromDealer(e, s.id),
                    {
                      action: 'Returned from dealer',
                      ref: s.id,
                    },
                    'Back in stock', { ask: { title: `Is ${r.tag(s)} back from the dealer?`, yes: 'Yes, it is back' } }
                  )
                }
              >
                Back from dealer
              </Button>
            )}
            {s.status === 'damaged' && (
              <Button variant="soft" onClick={() => act((e) => markRepaired(e, s.id), { action: 'Marked repaired', ref: r.mx(s) }, 'Back in stock', { ask: { title: `Is ${r.tag(s)} repaired?`, text: 'Then it can be sold again.', yes: 'Yes, repaired' } })}>
                Repaired
              </Button>
            )}
            {(s.status === 'in_stock' || s.status === 'at_dealer') && can(user, 'sales', 'full') && (
              <Button variant="ok" icon={ReceiptIcon} onClick={() => o(`/sales?new=1&unit=${s.id}`)}>
                Sell
              </Button>
            )}
          </>
        )
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['details', 'Details'],
          ['docs', 'Documents', r.docsOf(s.pb, s.id).length],
          ['qc', 'Checklist'],
          ['repair', 'Repairs', (st.jobs || []).filter((j) => j.unit === s.id && j.status !== 'cancelled').length],
          ['moves', 'Location'],
        ]}
      />
      {tab === 'docs' && <DocsPanel pb={s.pb} unit={s.id} compact />}
      {tab === 'qc' && (
        <div className="flex flex-col gap-3">
          <ChecklistSummary unit={s} />
          {canWork && (
            <Button size="sm" variant="secondary" className="self-start" onClick={() => setQc(true)}>
              {s.qc ? 'Edit checklist' : 'Fill checklist'}
            </Button>
          )}
        </div>
      )}
      {tab === 'repair' && <JobsList unit={s} />}
      {tab === 'moves' && (
        <div className="flex flex-col gap-3">
          <p className="text-[13px]">
            Now at <b>{locationOf(s, st.settings)}</b>
          </p>
          <MovesList unit={s} />
          {canWork && ['in_stock', 'damaged', 'incoming'].includes(s.status) && (
            <Button size="sm" variant="secondary" icon={MapPinIcon} className="self-start" onClick={() => setMove(true)}>
              Move
            </Button>
          )}
        </div>
      )}
      {qc && <ChecklistSheet unit={s} onClose={() => setQc(false)} />}
      {move && <MoveSheet unitIds={[s.id]} onClose={() => setMove(false)} />}
      {adding && <AddSerialSheet unit={s} onClose={() => setAdding(false)} />}
      {del.ui}
      {tab === 'details' && (
      <>
      {s.noSerial && (
        <Callout
          tone="warn"
          title={`No serial yet · ${r.mx(s)}`}
          action={
            canWork && (
              <Button size="sm" onClick={() => setAdding(true)}>
                Add serial
              </Button>
            )
          }
        >
          Reason: {s.noSerial.reason}. Add the serial when you find it.
        </Callout>
      )}
      <DefList
        rows={[
          ['Item number', <b key="mx">{r.mx(s)}</b>],
          ['SKU', <b key="sku" className="font-mono">{s.sku || '—'}</b>],
          ['Category', categoryOf(s.cat).label],
          ['HSN (goods code on GST bills)', s.hsn],
          ['Condition', s.cond],
          ...(s.color ? [['Colour', s.color]] : []),
          ...(s.serialAdded ? [['Serial added', `${s.serialAdded.by || ''} · ${fmtDate(String(s.serialAdded.at).slice(0, 10))}`]] : []),
          ...(seesCost(user)
            ? [
                ['Agreed price', inr(s.price)],
                ['Paid to seller', inr(r.unitPaid(s))],
                ...(r.repairCost(s.id) ? [['Repair cost added', inr(r.repairCost(s.id))]] : []),
              ]
            : []),
          ...priceLines(st, s),
          ['Location', locationOf(s, st.settings)],
          ['Seller’s bill', <BillBadge unit={s} />],
          ...(ob && (ob.shop || ob.billNo) ? [['Bought new from', [ob.shop, ob.billNo && `#${ob.billNo}`, ob.billDate && fmtDate(ob.billDate)].filter(Boolean).join(' · ')]] : []),
          ...(s.warrantyTill ? [['Warranty till', fmtDate(s.warrantyTill)]] : []),
          ...(c ? [['Bought in', r.pName(r.pOf(c))], ['Bought on', `${fmtDate(c.date)} · ${r.billNo(c.id)}`]] : []),
          ...(c?.contact ? [['Seller', `${r.C(c.contact).name} · ${r.C(c.contact).phone}`]] : []),
          ...(c?.staff ? [['Handled by', r.staffName(c.staff)]] : []),
          ['Days in stock', s.status === 'sold' ? '—' : `${r.unitAge(s)} days`],
          s.dealer && [
            'At dealer',
            `${r.C(s.dealer).name} since ${fmtDate(s.sentOn)}${s.challan ? ` · ${s.challan}` : ''}`,
          ],
          l?.id && l.contact && ['Sold', `${r.billNo(l.id)} · ${fmtDate(l.date)} · ${r.C(l.contact).name}`],
        ]}
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!c}
          onClick={() => o(`/purchases?open=${encodeURIComponent(c.id)}`)}
        >
          Open purchase bill
        </Button>
        {l?.id && (
          <Button variant="secondary" size="sm" onClick={() => o(`/sales?open=${encodeURIComponent(l.id)}`)}>
            Open sale invoice
          </Button>
        )}
        <LabelButton units={[s]} />
        {del.allowed && s.status !== 'sold' && (
          <Button variant="ghost" size="sm" className="text-neg" onClick={() => del.ask(s.id)}>
            {del.word}
          </Button>
        )}
      </div>
      </>
      )}
    </Modal>
  );
}
/** The views of the Stock room. The first ones are always there, the others wait behind "More". */
const VIEWS = [['in_stock', 'In stock'], ['reserved', 'Reserved'], ['sold', 'Sold']];
const MORE = [['incoming', 'On the way'], ['damaged', 'Damaged'], ['repair', 'In repair'], ['nobill', 'Seller’s bill not added'], ['noserial', 'No serial yet'], ['returned', 'Returned'], ['models', 'All SKUs']];
const QTY = { in_stock: 'in stock', reserved: 'reserved', sold: 'sold', incoming: 'on the way', damaged: 'damaged', repair: 'in repair', nobill: 'without bill', noserial: 'without serial', returned: 'returned', models: 'in stock' };
const SORTS = [['sku', 'Category and name'], ['many', 'Most in stock'], ['old', 'Longest in stock']];

/** One unit under its SKU: serial number, condition, place, days, who bought it. */
function UnitRow({ u, onOpen, ticked, onTick }) {
  const { c, S, user } = useStore();
  const pb = c.P(u.pb) || {};
  const days = c.unitAge(u);
  const old = u.status !== 'sold' && days > S.settings.stockDays;
  const by = pb.staff ? c.staffName(pb.staff) : '';
  return (
    <li className="flex items-stretch">
      {onTick && (
        <label className="grid w-12 shrink-0 cursor-pointer place-items-center">
          <input type="checkbox" className="h-5 w-5" aria-label={`Select ${c.mx(u)}`} checked={ticked} onChange={(e) => onTick(e.target.checked)} />
        </label>
      )}
      <button type="button" onClick={onOpen} className={cx('flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2.5 pr-3 text-left hover:bg-brand-soft/50', onTick ? 'pl-0' : 'pl-4')}>
        <span className="min-w-0 flex-1">
          <span className="block break-all text-[13.5px] leading-snug">
            <b className="text-brand">{c.mx(u)}</b> <b className="font-mono">{c.sn(u)}</b>
          </span>
          <span className="block text-[12.5px] leading-snug text-muted">{[u.cond, locationOf(u, S.settings), by && `by ${by}`].filter(Boolean).join(' · ')}</span>
          {u.status !== 'sold' && <span className={cx('block text-[12.5px] leading-snug', old ? 'font-bold text-neg' : 'text-muted')}>{days ? `${daysText([days])} in stock` : 'Came today'}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <UnitStatus u={u} />
          {seesCost(user) && <span className="num text-[13px] font-semibold">{inr(c.unitCost(u))}</span>}
        </span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" />
      </button>
    </li>
  );
}

/** One SKU with its count; a tap shows each unit. */
function SkuGroup({ g, view, open, onToggle, onUnit, tick, prices, cols }) {
  const { c, S, user } = useStore();
  const n = g.units.length;
  const days = view === 'sold' ? [] : g.units.map(c.unitAge);
  const old = days.some((d) => d > S.settings.stockDays);
  const value = g.units.reduce((a, u) => a + c.unitCost(u), 0);
  const badge = <Badge tone={!n ? 'muted' : { sold: 'ok', reserved: 'warn', damaged: 'neg', incoming: 'accent', nobill: 'warn', noserial: 'warn', returned: 'muted' }[view] || 'info'}>{n ? `${n} ${QTY[view]}` : 'no stock'}</Badge>;
  const p = pricesFor(S, { item: g.item.id });
  const price = prices.retail ? rangeText(p.retailMin, p.retail) : '';
  const whole = prices.whole ? rangeText(p.wholesaleMin, p.wholesale) : '';
  return (
    <li className={cx('overflow-hidden rounded-2xl border bg-surface transition', open ? 'border-brand/50 shadow-card' : 'border-line')}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="w-full px-4 py-3.5 text-left hover:bg-brand-soft/30">
        {/* phone */}
        <span className="flex items-center gap-3 xl:hidden">
          <span className="min-w-0 flex-1">
            <b className="block break-words font-mono text-[15px] leading-snug">{g.sku || '—'}</b>
            <span className="block text-[14px] leading-snug">{g.name}</span>
            <span className="block text-[12.5px] leading-snug text-muted">{[g.cat, g.conds].filter(Boolean).join(' · ')}</span>
            {(days.length > 0 || price || whole) && (
              <span className="mt-0.5 block text-[12.5px] leading-snug">
                {days.length > 0 && <span className={old ? 'font-bold text-neg' : 'text-muted'}>{daysText(days)}</span>}
                {price && <span className="font-semibold text-ok">{days.length > 0 && <span className="font-normal text-muted"> · </span>}Retail {price}</span>}
                {whole && <span className="font-semibold text-brand">{(days.length > 0 || price) && <span className="font-normal text-muted"> · </span>}Wholesale {whole}</span>}
              </span>
            )}
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            {badge}
            {seesCost(user) && n > 0 && <span className="num text-[13.5px] font-bold">{inr(value)}</span>}
          </span>
          <ChevronDownIcon className={cx('h-4 w-4 shrink-0 text-muted transition', open && 'rotate-180')} />
        </span>
        {/* computer */}
        <span className="hidden items-center gap-3 text-[13.5px] xl:grid" style={{ gridTemplateColumns: cols }}>
          <span className="min-w-0">
            <b className="block break-words font-mono text-[14px] leading-snug">{g.sku || '—'}</b>
            <span className="block text-[13px] leading-snug text-muted">{g.name}</span>
          </span>
          <span className="text-muted">{g.cat}</span>
          <span>{g.conds || '—'}</span>
          <span className={cx('num', old ? 'font-bold text-neg' : 'text-muted')}>{daysText(days) || '—'}</span>
          {prices.retail && <span className="num text-right font-semibold">{price || '—'}</span>}
          {prices.whole && <span className="num text-right">{whole || '—'}</span>}
          {seesCost(user) && view !== 'models' && <span className="num text-right font-semibold">{n ? inr(value) : '—'}</span>}
          <span className="justify-self-end">{badge}</span>
          <ChevronDownIcon className={cx('h-4 w-4 text-muted transition', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line bg-surface2/50">
          {g.units.map((u) => (
            <UnitRow key={u.id} u={u} onOpen={() => onUnit(u.id)} ticked={tick?.ids.includes(u.id)} onTick={tick && ((on) => tick.onChange(on ? [...tick.ids, u.id] : tick.ids.filter((x) => x !== u.id)))} />
          ))}
          {!n && <li className="px-4 py-4 text-[13.5px] text-muted">Nothing in stock of this SKU.</li>}
        </ul>
      )}
    </li>
  );
}

export function StockPage() {
  const { c, S, user } = useStore();
  const nav = useNavigate();
  const [f, setF] = useFilterParam('in_stock');
  const view = f === 'at_dealer' ? 'reserved' : f;
  const [q, setQ] = useState('');
  const [by, setBy] = useState(() => ({ cat: new URLSearchParams(window.location.search).get('cat') || '', brand: '', cond: '', staff: '', days: '', place: '' }));
  const [sort, setSort] = useState('sku');
  const [opened, setOpened] = useState({});
  const [picking, setPicking] = useState(false);
  const [unitId, setUnitId] = useState(() => new URLSearchParams(window.location.search).get('unit') || '');
  const [toDealer, setToDealer] = useState(null);
  const [moving, setMoving] = useState(null);
  const del = useRemove('units');
  const full = seesCost(user);
  const canMove = can(user, 'stock', 'full');
  const put = (o) => setBy((x) => ({ ...x, ...o }));

  const units = (st) => S.units.filter((u) => u.status === st);
  const lists = {
    in_stock: units('in_stock'),
    reserved: S.units.filter((u) => u.status === 'at_dealer' || c.onHold(u)),
    incoming: c.incomingUnits(),
    sold: units('sold'),
    damaged: units('damaged'),
    returned: S.units.filter((u) => u.returnedFrom || u.status === 'returned' || u.status === 'sent_back'),
    repair: S.units.filter((u) => (S.jobs || []).some((j) => j.unit === u.id && ['Pending', 'At shop'].includes(j.status))),
    nobill: c.unitsWithoutBill(),
    noserial: c.serialPending(),
    models: S.units.filter((u) => HERE.includes(u.status)),
  };
  const all = lists[view] || lists.in_stock;
  const items = alive(S.items);
  const itemOf = new Map(S.items.map((i) => [i.id, i]));
  const brandOf = (u) => itemOf.get(u.item)?.brand || u.brand;
  const step = DAY_STEPS.find(([k]) => k === by.days);
  const fits = (u) => {
    const age = by.days ? c.unitAge(u) : 0;
    return (!by.cat || u.cat === by.cat) && (!by.brand || brandOf(u) === by.brand) && (!by.cond || u.cond === by.cond) && (!by.staff || c.P(u.pb)?.staff === by.staff) && (!by.place || locationOf(u, S.settings) === by.place) && (!step || (u.status !== 'sold' && age >= step[2] && age <= step[3]));
  };
  const unitWords = (u) => {
    const pb = c.P(u.pb) || {};
    return [u.id, c.mx(u), u.serial, u.tempId, u.pb, c.billNo(u.pb), u.cond, c.C(pb.contact).name, pb.staff && c.staffName(pb.staff), u.dealer && c.C(u.dealer).name, ...c.docsOf(u.pb, u.id).flatMap((d) => [d.original?.billNo, d.original?.shop])].filter(Boolean).join(' ');
  };
  let hit = false; // the search found single units (a serial number), so they are shown at once
  let groups = groupBySku(S, all.filter(fits)).map((g) => {
    const t = `${g.words || g.sku} ${g.name} ${g.cat}`;
    if (!q.trim() || wordsIn(q, t)) return g;
    const some = g.units.filter((u) => wordsIn(q, `${t} ${unitWords(u)}`));
    if (some.length) hit = true;
    return { ...g, units: some };
  }).filter((g) => g.units.length);
  if (view === 'models' && !by.cond && !by.staff && !by.days && !by.place) {
    const there = new Set(groups.map((g) => g.item.id));
    const none = items.filter((i) => !there.has(i.id) && (!by.cat || i.cat === by.cat) && (!by.brand || i.brand === by.brand)).map((i) => ({ key: i.id, item: i, sku: i.sku, words: codesOf(i).join(' '), name: `${i.brand} ${i.model}`, cat: categoryOf(i.cat).label, units: [], conds: '' }));
    groups = [...groups, ...none.filter((g) => !q.trim() || wordsIn(q, `${g.words} ${g.name} ${g.cat}`))];
  }
  const oldest = (g) => Math.max(0, ...g.units.map(c.unitAge));
  if (sort === 'many') groups = [...groups].sort((a, b) => b.units.length - a.units.length);
  if (sort === 'old') groups = [...groups].sort((a, b) => oldest(b) - oldest(a));
  const shown = groups.flatMap((g) => g.units);
  const value = shown.reduce((a, u) => a + c.unitCost(u), 0);

  // the choices of the chips: only what is in this view
  const count = (list, key) => list.reduce((m, u) => (key(u) ? { ...m, [key(u)]: (m[key(u)] || 0) + 1 } : m), {});
  const opts = (words, m, name = (k) => k) => [['', words], ...Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, name(k), ...(full ? [n] : [])])]; // how much there is in all is not for office and billing
  const cats = opts('All categories', view === 'models' ? count(items, (i) => i.cat) : count(all, (u) => u.cat), (k) => categoryOf(k).label);
  const brands = opts('All brands', view === 'models' ? count(items.filter((i) => !by.cat || i.cat === by.cat), (i) => i.brand) : count(all.filter((u) => !by.cat || u.cat === by.cat), brandOf));
  const conds = opts('Any condition', count(all, (u) => u.cond));
  const staff = opts('All staff', count(all, (u) => c.P(u.pb)?.staff), (k) => (k === user.staffId ? 'Bought by me' : c.staffName(k)));
  const places = opts('All places', count(all, (u) => locationOf(u, S.settings)));
  const filtered = Object.values(by).some(Boolean) || !!q.trim();
  const extra = MORE.find(([k]) => k === view);

  const prices = { whole: seesWholesale(user), retail: seesRetail(user) };
  const cost = full && view !== 'models';
  const cols = ['minmax(130px,2.2fr)', 'minmax(80px,1fr)', 'minmax(58px,1fr)', 'minmax(62px,80px)', prices.retail && 'minmax(122px,136px)', prices.whole && 'minmax(122px,136px)', cost && '78px', 'minmax(92px,106px)', '16px'].filter(Boolean).join(' ');
  const heads = ['SKU', 'Category', 'Condition', 'Days', prices.retail && ['Retail'], prices.whole && ['Wholesale'], cost && ['Cost'], ['Quantity'], ''].filter((x) => x !== false);
  const table = () => [
    ['SKU', 'Item', 'Category', 'Condition', 'Serial / IMEI', 'Item number', 'Status', 'Days in stock', 'Place', 'Bought by', ...(prices.retail ? ['Retail min', 'Retail max'] : []), ...(prices.whole ? ['Wholesale min', 'Wholesale max'] : []), ...(full ? ['Seller', 'Cost'] : [])],
    ...groups.flatMap((g) => {
      const p = pricesFor(S, { item: g.item.id });
      const money = [...(prices.retail ? [p.retailMin || '', p.retail || ''] : []), ...(prices.whole ? [p.wholesaleMin || '', p.wholesale || ''] : [])];
      if (!g.units.length) return [[g.sku, g.name, g.cat, '', '', '', 'No stock', '', '', '', ...money, ...(full ? ['', ''] : [])]];
      return g.units.map((u) => {
        const pb = c.P(u.pb) || {};
        return [g.sku, g.name, g.cat, u.cond, c.sn(u), c.mx(u), { in_stock: c.onHold(u) ? `On hold ${c.onHold(u) === true ? '' : c.onHold(u)}`.trim() : 'In stock', at_dealer: 'Reserved', sold: 'Sold', incoming: 'On the way', damaged: 'Damaged', sent_back: 'Sent back' }[u.status] || 'Returned', u.status === 'sold' ? '' : c.unitAge(u), locationOf(u, S.settings), pb.staff ? c.staffName(pb.staff) : '', ...money, ...(full ? [c.C(pb.contact).name, Math.round(c.unitCost(u))] : [])];
      });
    }),
  ];
  return (
    <>
      <PageHeader
        title="Stock room"
        sub={full ? `${c.stockUnits().length} items here, ${inr(c.stockUnits().reduce((a, u) => a + c.unitCost(u), 0))} at purchase price` : 'Tap a SKU to see each one'}
        actions={
          canAdd(user, 'purchases') && (
            <Button icon={PlusIcon} onClick={() => nav('/purchases?new=1')}>
              Purchase
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <SearchInput value={q} onChange={setQ} placeholder="SKU, model, serial / IMEI" className="flex-1 [&_input]:h-12 [&_input]:text-[16px]" />
            <ScanButton onRead={(v) => setQ(v)} className="shrink-0" />
          </div>
          <div className="grid grid-cols-[auto_auto_auto_minmax(0,1fr)] gap-1.5 max-[359px]:grid-cols-2 sm:flex sm:flex-wrap sm:gap-2" role="group" aria-label="Which items">
            {VIEWS.map(([k, t]) => (
              <Chip key={k} on={view === k} count={full ? lists[k].length : undefined} onClick={() => (setF(k), setOpened({}))}>
                {t}
              </Chip>
            ))}
            <FilterChip label="More" value={extra ? view : ''} on={!!extra} onChange={(k) => (setF(k), setOpened({}))} options={MORE.map(([k, t]) => [k, t, ...(full ? [k === 'models' ? items.length : lists[k].length] : [])])} />
          </div>
          <div className="grid grid-cols-3 gap-1.5 border-t border-line pt-3 sm:flex sm:flex-wrap sm:gap-2" role="group" aria-label="Filters">
            <FilterChip label="Category" value={by.cat} onChange={(cat) => put({ cat, brand: '' })} options={cats} />
            <FilterChip label="Brand" value={by.brand} onChange={(brand) => put({ brand })} options={brands} />
            <FilterChip label="Condition" value={by.cond} onChange={(cond) => put({ cond })} options={conds} />
            {staff.length > 1 && <FilterChip label="Bought by" short="Staff" value={by.staff} onChange={(x) => put({ staff: x })} options={staff} />}
            {view !== 'sold' && <FilterChip label="Days in stock" short="Days" value={by.days} onChange={(days) => put({ days })} options={[['', 'Any number of days'], ...DAY_STEPS.map(([k, t, lo, hi]) => [k, t, ...(full ? [all.filter((u) => u.status !== 'sold' && c.unitAge(u) >= lo && c.unitAge(u) <= hi).length] : [])])]} />}
            {places.length > 2 && <FilterChip label="Place" value={by.place} onChange={(place) => put({ place })} options={places} />}
            <FilterChip label="Sort" value={sort} on={sort !== 'sku'} onChange={setSort} options={SORTS} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="mr-auto text-[13.5px]" aria-live="polite">
              {full && (
                <>
                  <b>{groups.length} SKU{groups.length === 1 ? '' : 's'}</b> · {shown.length} {QTY[view] || 'items'}
                  {shown.length > 0 && <span className="num text-muted"> · {inr(value)}</span>}
                </>
              )}
            </p>
            {filtered && (
              <button type="button" className="-my-2 min-h-11 px-2 text-[13.5px] font-semibold text-brand underline md:min-h-9" onClick={() => (setQ(''), setBy({ cat: '', brand: '', cond: '', staff: '', days: '', place: '' }))}>
                Clear
              </button>
            )}
            {groups.length > 0 && <TableExport name="stock" exportRows={table} className="!mb-0 max-sm:hidden" />}
          </div>
          {groups.length ? (
            <div>
              <div className="hidden gap-3 px-[17px] pb-1.5 text-[12px] font-semibold text-muted xl:grid" style={{ gridTemplateColumns: cols }}>
                {heads.map((h, i) => (Array.isArray(h) ? <span key={i} className="text-right">{h[0]}</span> : <span key={i}>{h}</span>))}
              </div>
              <ul className="flex flex-col gap-2">
                {groups.map((g) => {
                  const open = opened[g.key] ?? (hit || (!!q.trim() && groups.length === 1));
                  return <SkuGroup key={g.key} g={g} view={view} open={open} onToggle={() => setOpened({ ...opened, [g.key]: !open })} onUnit={setUnitId} tick={picking ? del.pick : null} prices={prices} cols={cols} />;
                })}
              </ul>
            </div>
          ) : (
            <Empty text={filtered ? 'Nothing fits. Clear the filters or search the last digits of the serial number.' : 'Nothing here'} />
          )}
          {shown.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <Button size="sm" variant="secondary" onClick={() => setOpened(Object.fromEntries(groups.map((g) => [g.key, !groups.every((x) => opened[x.key])])))}>
                {groups.every((g) => opened[g.key]) ? 'Close all' : 'Open all'}
              </Button>
              {canMove && ['in_stock', 'damaged', 'nobill'].includes(view) && (
                <Button size="sm" variant="secondary" icon={TruckIcon} onClick={() => setMoving([])}>
                  Move a lot
                </Button>
              )}
              <TableExport name="stock" exportRows={table} className="!mb-0 sm:hidden" />
              <LabelButton units={shown.slice(0, 60)}>{`Print labels (${Math.min(shown.length, 60)})`}</LabelButton>
              {del.allowed && view !== 'sold' && (
                <Button size="sm" variant="ghost" onClick={() => (picking && del.pick.onChange([]), !picking && setOpened(Object.fromEntries(groups.map((g) => [g.key, true]))), setPicking(!picking))}>
                  {picking ? 'Stop selecting' : 'Select many'}
                </Button>
              )}
            </div>
          )}
          <Hint>An item comes here when its purchase is marked received. Reserved: a dealer has it, or it is on hold for a proforma.</Hint>
        </div>
      </Card>
      {del.ui}
      {toDealer && <SendToDealerDialog unit={toDealer} onClose={() => setToDealer(null)} />}
      {moving && <MoveSheet unitIds={[].concat(moving)} onClose={() => setMoving(null)} />}
      {unitId && c.U(unitId) && (
        <UnitDetail
          id={unitId}
          onClose={() => setUnitId('')}
          onSend={(u) => {
            setUnitId('');
            setToDealer(u);
          }}
        />
      )}
    </>
  );
}
