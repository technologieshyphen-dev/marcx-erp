import {
  BoxesIcon,
  DownloadIcon,
  LaptopIcon,
  PackageCheckIcon,
  PlusIcon,
  ReceiptIcon,
  RefrigeratorIcon,
  SendIcon,
  SmartphoneIcon,
  SnowflakeIcon,
  TvIcon,
  Undo2Icon,
  WashingMachineIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { UnitStatus } from '../components/status.jsx';
import {
  Button,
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
import { can, seesCost } from '../lib/access.js';
import { markRepaired, receivePurchase, returnFromDealer, sendToDealer } from '../lib/actions.js';
import { CATEGORIES } from '../lib/catalog.js';
import { CONDITIONS } from '../lib/constants.js';
import { fmtDate, inr } from '../lib/format.js';
import { downloadCsv, textMatch, useFilterParam } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
function SendToDealerDialog({ unit, onClose }) {
  let { S, act } = useStore();
  let i = S.contacts.filter((e) => e.types.includes('dealer'));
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
  let { c: r, act, user } = useStore();
  let o = useNavigate();
  let s = r.U(id);
  let c = r.P(s.pb);
  let l = s.sale ? r.SL(s.sale) : null;
  let u = can(user, 'stock', 'full');
  return (
    <Modal
      open
      onClose={onClose}
      title={r.uname(s)}
      sub={`${s.id} · ${s.serial}`}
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
      <DefList
        rows={[
          ['Category · HSN', `${s.cat} · ${s.hsn}`],
          ['Condition', s.cond],
          ['Agreed price', inr(s.price)],
          ['Paid to seller', inr(r.unitPaid(s))],
          ['SKU', s.sku || '—'],
          ['Bought in period', r.pName(r.pOf(r.P(s.pb)))],
          ['Bought on', `${fmtDate(c.date)} · ${c.id}`],
          ['Seller', `${r.C(c.contact).name} · ${r.C(c.contact).phone}`],
          ['Handled by', r.staffName(c.staff)],
          ['Days in stock', s.status === 'sold' ? '—' : `${r.unitAge(s)} days`],
          s.dealer && [
            'At dealer',
            `${r.C(s.dealer).name} since ${fmtDate(s.sentOn)}${s.challan ? ` · ${s.challan}` : ''}`,
          ],
          l && ['Sold', `${l.id} · ${fmtDate(l.date)} · ${r.C(l.contact).name}`],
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
        {l && (
          <Button variant="secondary" size="sm" onClick={() => o(`/sales?open=${encodeURIComponent(l.id)}`)}>
            Open sale invoice
          </Button>
        )}
      </div>
    </Modal>
  );
}
export function StockPage() {
  let { c: e, S: t, act, user } = useStore();
  let i = useNavigate();
  let [a, o] = useFilterParam('in_stock');
  let [s, c] = useState('');
  let [l, u] = useState('');
  let [d, f] = useState('');
  let [p, m] = useState('');
  let [h, g] = useState(null);
  let [_, y] = useState('');
  let b = can(user, 'stock', 'full');
  let x = {
    in_stock: t.units.filter((e) => e.status === 'in_stock'),
    at_dealer: t.units.filter((e) => e.status === 'at_dealer'),
    incoming: e.incomingUnits(),
    sold: t.units.filter((e) => e.status === 'sold'),
    damaged: t.units.filter((e) => e.status === 'damaged'),
    returned: t.units.filter((e) => e.returnedFrom || e.status === 'returned' || e.status === 'sent_back'),
  };
  let S = (x[a] || [])
    .filter((n) => {
      let r = e.P(n.pb);
      if ((l && n.cat !== l) || (d && n.cond !== d)) {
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
        n.cat,
        n.cond,
        e.C(r.contact).name,
        e.staffName(r.staff),
        e.C(n.dealer).name,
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
        sub="Every unit, by SKU and serial / IMEI. Value = agreed purchase price."
        actions={
          <>
            <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadCsv('marcx-stock', [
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
              Export
            </Button>
            {can(user, 'purchases', 'own') && (
              <Button icon={PlusIcon} onClick={() => i('/purchases?new=1')}>
                Purchase
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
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
                <span className="block truncate text-[12px] font-semibold text-muted">{t.label}</span>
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
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
            <SearchInput value={s} onChange={c} placeholder="Search model, IMEI, seller, staff, stock no…" />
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
              ['returned', 'Returned', x.returned.length],
            ]}
          />
          <DataTable
            rows={S}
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
                  <div>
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
                render: (e) => <span className="font-mono text-[12px]">{e.serial}</span>,
              },
              {
                key: 'cond',
                label: 'Condition',
                render: (e) => e.cond,
              },
              {
                key: 'from',
                label: 'From',
                render: (t) => {
                  let n = e.P(t.pb);
                  return (
                    <div>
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
          />
          <Hint>
            Items enter the Stock room only when the purchase is marked received. Tap a unit on the phone to
            see its actions and history.
          </Hint>
        </div>
      </Card>
      {h && <SendToDealerDialog unit={h} onClose={() => g(null)} />}
      {_ && (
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
