import {
  BoxesIcon,
  MapPinIcon,
  DownloadIcon,
  LaptopIcon,
  PackageCheckIcon,
  PlusIcon,
  ReceiptIcon,
  RefrigeratorIcon,
  SendIcon,
  SmartphoneIcon,
  SnowflakeIcon,
  TruckIcon,
  TvIcon,
  Undo2Icon,
  WashingMachineIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { UnitStatus } from '../components/status.jsx';
import {
  Button,
  Callout,
  Card,
  DataTable,
  DefList,
  Field,
  Hint,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Sheet,
  Tabs,
  cx,
} from '../components/ui.jsx';
import { can, canAdd, seesCost } from '../lib/access.js';
import { alive, locationOf, locationsOf, markRepaired, receivePurchase, returnFromDealer, sendToDealer } from '../lib/actions.js';
import { BillBadge, DocsPanel } from '../components/documents.jsx';
import { ModelList, rateText } from '../components/prices.jsx';
import { pricesFor } from '../lib/prices.js';
import { ScanButton } from '../components/scan.jsx';
import { AddSerialSheet, ChecklistSheet, ChecklistSummary, JobsList, LabelButton, MoveSheet, MovesList, SerialTag } from '../components/unitExtras.jsx';
import { CATEGORIES } from '../lib/catalog.js';
import { CONDITIONS } from '../lib/constants.js';
import { fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { useRemove } from '../components/remove.jsx';
/** Today's prices of an item, for its details. The wholesale price is in the data only when this login may see it. */
const priceLines = (st, u) => {
  const p = pricesFor(st, { item: u.item, cond: u.cond });
  return [p.max > 0 && ['Buying rate today', rateText(p)], p.wholesale > 0 && ['Wholesale price today', inr(p.wholesale)], p.retail > 0 && ['Retail price today', inr(p.retail)]].filter(Boolean);
};
function SendToDealerDialog({ unit, onClose }) {
  let { S, act } = useStore();
  let i = alive(S.contacts).filter((e) => e.types.includes('dealer'));
  let [a, o] = useState(i[0]?.id || '');
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Send ${unit.id} to dealer`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={SendIcon}
            onClick={() =>
              act(
                (t) => sendToDealer(t, unit.id, a),
                {
                  action: 'Sent to dealer',
                  ref: unit.id,
                  detail: i.find((e) => e.id === a)?.name,
                },
                'Sent · delivery challan made'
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
      sub={`${s.id} · ${s.serial}${s.noSerial ? ' (temporary)' : ''}`}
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
                    'Received — now in stock'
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
                    'Back in stock'
                  )
                }
              >
                Back from dealer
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
          title="Serial pending"
          action={
            canWork && (
              <Button size="sm" onClick={() => setAdding(true)}>
                Add serial
              </Button>
            )
          }
        >
          {s.serial} is a temporary number. Reason: {s.noSerial.reason}. Add the real serial when you find it.
        </Callout>
      )}
      <DefList
        rows={[
          ['Kind', s.cat],
          ['HSN (goods code on GST bills)', s.hsn],
          ['Condition', s.cond],
          ...(s.tempId ? [['Temporary number before', `${s.tempId}${s.serialAdded ? ` · serial added by ${s.serialAdded.by}` : ''}`]] : []),
          ...(seesCost(user)
            ? [
                ['Agreed price', inr(s.price)],
                ['Paid to seller', inr(r.unitPaid(s))],
                ...(r.repairCost(s.id) ? [['Repair cost added', inr(r.repairCost(s.id))]] : []),
              ]
            : []),
          ...priceLines(st, s),
          ['Location', locationOf(s, st.settings)],
          ['Original bill', <BillBadge unit={s} />],
          ...(ob && (ob.shop || ob.billNo) ? [['Bought new from', [ob.shop, ob.billNo && `#${ob.billNo}`, ob.billDate && fmtDate(ob.billDate)].filter(Boolean).join(' · ')]] : []),
          ...(s.warrantyTill ? [['Warranty till', fmtDate(s.warrantyTill)]] : []),
          ['SKU', s.sku || '—'],
          ['Bought in', r.pName(r.pOf(r.P(s.pb)))],
          ['Bought on', `${fmtDate(c.date)} · ${c.id}`],
          ...(c.contact ? [['Seller', `${r.C(c.contact).name} · ${r.C(c.contact).phone}`]] : []),
          ...(c.staff ? [['Handled by', r.staffName(c.staff)]] : []),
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
export function StockPage() {
  let { c: e, S: t, act, user } = useStore();
  let i = useNavigate();
  let [a, o] = useFilterParam('in_stock');
  let [s, c] = useState('');
  let [l, u] = useState(() => new URLSearchParams(window.location.search).get('cat') || '');
  let [d, f] = useState('');
  let [p, m] = useState('');
  let [h, g] = useState(null);
  let [_, y] = useState(() => new URLSearchParams(window.location.search).get('unit') || '');
  let [loc, setLoc] = useState('');
  let [moving, setMoving] = useState(null);
  let del = useRemove('units');
  let [serialFor, setSerialFor] = useState(null);
  let b = can(user, 'stock', 'full');
  let x = {
    in_stock: t.units.filter((e) => e.status === 'in_stock'),
    at_dealer: t.units.filter((e) => e.status === 'at_dealer'),
    incoming: e.incomingUnits(),
    sold: t.units.filter((e) => e.status === 'sold'),
    damaged: t.units.filter((e) => e.status === 'damaged'),
    returned: t.units.filter((e) => e.returnedFrom || e.status === 'returned' || e.status === 'sent_back'),
    repair: t.units.filter((u) => (t.jobs || []).some((j) => j.unit === u.id && ['Pending', 'At shop'].includes(j.status))),
    nobill: e.unitsWithoutBill(),
    noserial: e.serialPending(),
  };
  let S = (x[a] || [])
    .filter((n) => {
      let r = e.P(n.pb) || {};
      if ((l && n.cat !== l) || (d && n.cond !== d) || (loc && locationOf(n, t.settings) !== loc)) {
        return false;
      }
      if (p && a !== 'sold') {
        let r = e.unitAge(n);
        if (p === 'old' ? r <= t.settings.stockDays : r > t.settings.stockDays) {
          return false;
        }
      }
      return textMatch(s, [
        n.id,
        n.sku,
        e.uname(n),
        n.serial,
        n.tempId,
        n.cat,
        n.cond,
        e.C(r.contact).name,
        e.staffName(r.staff),
        e.C(n.dealer).name,
        ...e.docsOf(n.pb, n.id).flatMap((d) => [d.original?.billNo, d.original?.shop]),
      ]);
    })
    .sort((t, n) => e.unitAge(n) - e.unitAge(t));
  let C = e.stockUnits();
  let w = {
    AC: SnowflakeIcon,
    iPhone: SmartphoneIcon,
    Android: SmartphoneIcon,
    Laptop: LaptopIcon,
    TV: TvIcon,
    Fridge: RefrigeratorIcon,
    WM: WashingMachineIcon,
  };
  return (
    <>
      <PageHeader
        title="Stock room"
        sub={`Every item with its serial number or IMEI${seesCost(user) ? ', at purchase price' : ''}`}
        actions={
          <>
            {seesCost(user) && <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadExcel('marcx-stock', [
                  [
                    'Stock no',
                    'SKU',
                    'Item',
                    'Category',
                    'Serial',
                    'Condition',
                    'From',
                    'Staff',
                    'Days',
                    'Cost (agreed)',
                    'Status',
                  ],
                  ...S.map((t) => {
                    let n = e.P(t.pb);
                    return [
                      t.id,
                      t.sku,
                      e.uname(t),
                      t.cat,
                      t.serial,
                      t.cond,
                      e.C(n.contact).name,
                      e.staffName(n.staff),
                      e.unitAge(t),
                      Math.round(e.unitCost(t)),
                      t.status,
                    ];
                  }),
                ])
              }
              className="hidden sm:inline-flex"
            >
              Excel, all details
            </Button>}
            {canAdd(user, 'purchases') && (
              <Button icon={PlusIcon} onClick={() => i('/purchases?new=1')}>
                Purchase
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
        {CATEGORIES.map((t) => {
          let n = C.filter((e) => e.cat === t.key);
          let R = w[t.key] || BoxesIcon;
          let i = l === t.key;
          return (
            <button
              key={t.key}
              onClick={() => u(i ? '' : t.key)}
              className={cx(
                'flex items-center gap-3 rounded-2xl border bg-surface p-4 text-left shadow-card transition hover:-translate-y-0.5',
                i ? 'border-brand ring-4 ring-brand/10' : 'border-line'
              )}
            >
              <span
                className={cx(
                  'grid h-11 w-11 shrink-0 place-items-center rounded-xl',
                  i ? 'bg-brand text-brand-ink' : 'bg-brand-soft text-brand'
                )}
              >
                <R className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[12px] font-semibold leading-snug text-muted">{t.label}</span>
                <b className="num block font-display text-[20px] leading-tight">{n.length}</b>
                {seesCost(user) && (
                  <span className="num block truncate text-[12px] text-muted">
                    {inr(n.reduce((t, n) => t + e.unitCost(n), 0))}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <Card>
        <div className="flex flex-col gap-3">
          <div className="grid gap-2 sm:grid-cols-4 2xl:grid-cols-[1fr_auto_auto_auto_auto]">
            <div className="flex gap-2 sm:col-span-4 2xl:col-span-1">
              <SearchInput value={s} onChange={c} placeholder="Search model, IMEI, seller, staff, stock no…" className="flex-1" />
              <ScanButton onRead={(v) => c(v)} className="shrink-0" />
            </div>
            <Select
              value={l}
              onChange={(e) => u(e.target.value)}
              options={[['', 'All categories'], ...CATEGORIES.map((e) => [e.key, e.label])]}
            />
            <Select
              value={d}
              onChange={(e) => f(e.target.value)}
              options={[['', 'Any condition'], ...CONDITIONS]}
            />
            <Select
              value={p}
              onChange={(e) => m(e.target.value)}
              options={[
                ['', 'Any age'],
                ['new', `≤ ${t.settings.stockDays} days`],
                ['old', `> ${t.settings.stockDays} days (old)`],
              ]}
            />
            <Select value={loc} onChange={(e) => setLoc(e.target.value)} options={[['', 'All locations'], ...locationsOf(t.settings)]} />
          </div>
          <Tabs
            value={a}
            onChange={o}
            items={[
              ['in_stock', 'In stock', x.in_stock.length],
              ['at_dealer', 'At dealer · price pending', x.at_dealer.length],
              ['incoming', 'Incoming · paid, not received', x.incoming.length],
              ['sold', 'Sold', x.sold.length],
              ['damaged', 'Damaged', x.damaged.length, 'neg'],
              ['repair', 'In repair', x.repair.length],
              ['nobill', 'Bill pending', x.nobill.length, 'neg'],
              ['noserial', 'Serial pending', x.noserial.length, 'neg'],
              ['returned', 'Returned', x.returned.length],
              ['models', 'All models', t.items.filter((q) => !q.deleted).length],
            ]}
          />
          {a === 'models' && <ModelList q={s} cat={l} />}
          {S.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {b && ['in_stock', 'damaged', 'nobill'].includes(a) && (
                <Button size="sm" variant="secondary" icon={TruckIcon} onClick={() => setMoving([])}>
                  Move a lot
                </Button>
              )}
              <LabelButton units={S.slice(0, 60)}>{`Print labels (${Math.min(S.length, 60)})`}</LabelButton>
            </div>
          )}
          {a !== 'models' && <DataTable
            rows={S}
            pick={del.pick}
            exportName="stock"
            hide={seesCost(user) ? [] : ['paid', 'cost']}
            onRow={(e) => y(e.id)}
            empty="No units here"
            columns={[
              {
                key: 'id',
                label: 'Stock no',
                mobile: 'sub',
                render: (e) => <span className="font-mono text-[12px] font-semibold text-brand">{e.id}</span>,
              },
              {
                key: 'item',
                label: 'Item',
                mobile: 'title',
                render: (t) => (
                  <div className="md:min-w-[150px]">
                    <b>{e.uname(t)}</b>
                    <div className="font-mono text-[11px] text-muted">
                      {t.sku}
                      {' · '}
                      {t.cat}
                      {t.returnedFrom ? ` · returned from ${t.returnedFrom}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'serial',
                label: 'Serial / IMEI',
                render: (e) => <SerialTag unit={e} onAdd={() => setSerialFor(e)} />,
              },
              {
                key: 'cond',
                label: 'Condition',
                render: (e) => e.cond,
              },
              {
                key: 'loc',
                label: 'Location · bill',
                render: (n) => (
                  <div className="flex flex-col items-start gap-1">
                    <span className="text-[12px]">{locationOf(n, t.settings)}</span>
                    <BillBadge unit={n} short />
                  </div>
                ),
              },
              {
                key: 'from',
                label: 'From',
                render: (t) => {
                  let n = e.P(t.pb);
                  return (
                    <div className="md:min-w-[90px]">
                      <span>{e.C(n.contact).name}</span>
                      <div className="text-[11.5px] text-muted">
                        {'by '}
                        {e.staffName(n.staff)}
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'days',
                label: 'Days',
                num: true,
                render: (n) => {
                  if (n.status === 'sold') {
                    return '—';
                  }
                  let r = e.unitAge(n);
                  return <span className={r > t.settings.stockDays ? 'font-bold text-neg' : ''}>{r}</span>;
                },
              },
              {
                key: 'paid',
                label: 'Cost',
                num: true,
                mobile: 'amount',
                render: (t) => {
                  let n = e.unitPaid(t);
                  return (
                    <div>
                      {inr(e.unitCost(t))}
                      {n < t.price - 1 && (
                        <div className="text-[11px] font-medium text-muted">
                          {'paid '}
                          {inr(n)}
                        </div>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'st',
                label: 'Status',
                mobile: 'badge',
                render: (e) => <UnitStatus u={e} />,
              },
              {
                key: 'act',
                label: '',
                mobile: 'hide',
                render: (e) =>
                  b && (
                    <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {e.status === 'incoming' && (
                        <Button
                          size="sm"
                          variant="soft"
                          icon={PackageCheckIcon}
                          onClick={() =>
                            act(
                              (t) => receivePurchase(t, e.pb),
                              {
                                action: 'Marked goods received',
                                ref: e.pb,
                              },
                              'Received — now in stock'
                            )
                          }
                        >
                          Received
                        </Button>
                      )}
                      {e.status === 'in_stock' && (
                        <Button size="sm" variant="secondary" icon={SendIcon} onClick={() => g(e)}>
                          Dealer
                        </Button>
                      )}
                      {['in_stock', 'damaged'].includes(e.status) && (
                        <Button size="sm" variant="ghost" icon={MapPinIcon} aria-label="Move" onClick={() => setMoving(e.id)} />
                      )}
                      {e.status === 'damaged' && (
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() => act((t) => markRepaired(t, e.id), { action: 'Marked repaired', ref: e.serial }, 'Back in stock')}
                        >
                          Repaired
                        </Button>
                      )}
                      {e.status === 'at_dealer' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Undo2Icon}
                          onClick={() =>
                            act(
                              (t) => returnFromDealer(t, e.id),
                              {
                                action: 'Returned from dealer',
                                ref: e.id,
                              },
                              'Back in stock'
                            )
                          }
                          aria-label="Return from dealer"
                        />
                      )}
                      {(e.status === 'in_stock' || e.status === 'at_dealer') &&
                        can(user, 'sales', 'full') && (
                          <Button
                            size="sm"
                            variant="ok"
                            icon={ReceiptIcon}
                            onClick={() => i(`/sales?new=1&unit=${e.id}`)}
                          >
                            Sell
                          </Button>
                        )}
                    </div>
                  ),
              },
            ]}
            footMobile={
              <div className="flex justify-between">
                <span>
                  {S.length}
                  {' units'}
                </span>
                <span className="num">{inr(S.reduce((t, n) => t + e.unitCost(n), 0))}</span>
              </div>
            }
          />}
          <Hint>
            Items enter the Stock room only when the purchase is marked received. Tap a unit on the phone to
            see its actions and history.
          </Hint>
        </div>
      </Card>
      {del.ui}
      {serialFor && <AddSerialSheet unit={serialFor} onClose={() => setSerialFor(null)} />}
      {h && <SendToDealerDialog unit={h} onClose={() => g(null)} />}
      {moving && <MoveSheet unitIds={[].concat(moving)} onClose={() => setMoving(null)} />}
      {_ && e.U(_) && (
        <UnitDetail
          id={_}
          onClose={() => y('')}
          onSend={(e) => {
            y('');
            g(e);
          }}
        />
      )}
    </>
  );
}
