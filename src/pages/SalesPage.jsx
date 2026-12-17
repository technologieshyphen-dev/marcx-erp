import {
  ArrowLeftRightIcon,
  BanIcon,
  CheckIcon,
  CircleArrowRightIcon,
  CircleMinusIcon,
  CirclePauseIcon,
  CirclePlusIcon,
  DownloadIcon,
  FilePenLineIcon,
  FileTextIcon,
  IndianRupeeIcon,
  LockIcon,
  PackageCheckIcon,
  PencilIcon,
  PlusIcon,
  Share2Icon,
  TruckIcon,
  Undo2Icon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ContactPicker, Panel, PaymentDialog, PaymentFields, StepRow } from '../components/shared.jsx';
import { PayStatus, SaleStatus, TAX_LABELS } from '../components/status.jsx';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  DefList,
  Field,
  Hint,
  Input,
  Modal,
  Money,
  PageHeader,
  PeriodFilter,
  PeriodTag,
  PromptDialog,
  SearchInput,
  Segmented,
  Select,
  Sheet,
  Steps,
  Tabs,
  cx,
  periodMatch,
} from '../components/ui.jsx';
import { can, isAdmin, seesCost } from '../lib/access.js';
import { BillBadge, ShareDocsSheet } from '../components/documents.jsx';
import {
  cancelSale,
  convertProforma,
  createNote,
  createSalesReturn,
  createProforma,
  createSale,
  deliverSale,
  recordPayment,
  setLineHold,
  shipSale,
} from '../lib/actions.js';
import { TODAY, daysBetween, fmtDate, inr, waLink } from '../lib/format.js';
import { downloadCsv, textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
import { useChange } from '../lib/useChange.js';
function SaleForm({ open, onClose, preset, onSaved, proforma }) {
  let { S: a, c, act, user } = useStore();
  let taxOnly = user.role === 'billing';
  let costs = seesCost(user);
  let [ask, setAsk] = useState(false);
  let [billOk, setBillOk] = useState(false);
  let needBill = +a.settings.billRequiredAbove || 0;
  let [l, u] = useState(() => {
    let e = preset && c.U(preset);
    let t =
      e?.status === 'at_dealer'
        ? {
            ...c.C(e.dealer),
            _filled: e.dealer,
            type: 'dealer',
          }
        : {
            phone: '',
            type: 'dealer',
          };
    return {
      kind: proforma ? 'proforma' : 'invoice',
      date: TODAY,
      buyer: t,
      tax: 'margin',
      picked: preset
        ? {
            [preset]: '',
          }
        : {},
      exp: '',
      comm: '',
      recvNow: '',
      mode: 'UPI',
      ref: '',
    };
  });
  let [d, f] = useState('');
  let p = (e) =>
    u((t) => ({
      ...t,
      ...e,
    }));
  let m = a.units
    .filter((e) => e.status === 'in_stock' || e.status === 'at_dealer')
    .filter((e) => textMatch(d, [e.id, e.sku, c.uname(e), e.serial, e.cat, c.C(e.dealer).name]));
  let h = (e) =>
    u((t) => {
      let n = {
        ...t.picked,
      };
      if (e in n) {
        delete n[e];
      } else {
        n[e] = '';
      }
      return {
        ...t,
        picked: n,
      };
    });
  let g = Object.entries(l.picked).map(([e, t]) => ({
    unit: e,
    price: t,
  }));
  let _ = g.reduce((e, t) => e + (+t.price || 0), 0);
  let y = g.reduce((e, t) => e + c.unitCost(c.U(t.unit)), 0);
  let b = _ - y - (+l.exp || 0) - (+l.comm || 0);
  let x = useMemo(() => {
    let e = g.reduce((e, t) => e + c.unitCost(c.U(t.unit)), 0);
    let t = Math.max(0, _ - e);
    return l.tax === 'margin' ? (t * 18) / 118 : l.tax === 'full' ? _ - _ / 1.18 : 0;
  }, [g, _, l.tax, c]);
  let S = l.buyer.state && l.buyer.state !== a.settings.state;
  let doSave = (tax) => {
    let e = '';
    let data = { ...l, tax, lines: g, byAdmin: isAdmin(user), billOverride: isAdmin(user) && billOk };
    let ok =
      l.kind === 'proforma'
        ? act((t) => (e = createProforma(t, data)), { action: 'Created proforma', detail: `${g.length} item(s) · ${inr(_)}` }, 'Proforma saved — convert it to an invoice when confirmed')
        : act(
            (t) => (e = createSale(t, data, user.id)),
            { action: tax === 'bos' ? 'Created bill of supply' : 'Created tax invoice', detail: `${g.length} item(s) · ${inr(_)}` },
            tax === 'bos' ? 'Bill of supply saved and locked' : 'Tax invoice saved and locked'
          );
    setAsk(false);
    if (ok) {
      onSaved?.(e);
      onClose();
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={l.kind === 'proforma' ? 'New proforma (quotation)' : 'New sale invoice'}
      sub="Pick units from the Stock room · buyer mobile is required"
      footer={
        <>
          <div className="mr-auto flex items-baseline gap-3 text-[13px]">
            <span>
              <span className="text-muted">Total</span>{' '}
              <b className="num font-display text-[18px]">{inr(_)}</b>
            </span>
            {costs && (
              <span className={cx('num font-bold', b < 0 ? 'text-neg' : 'text-pos')}>
                {b < 0 ? 'Loss' : 'Profit'} {inr(b)}
              </span>
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" onClick={() => (l.kind === 'invoice' ? setAsk(true) : doSave(l.tax))}>
            {l.kind === 'proforma' ? 'Save proforma' : 'Save invoice'}
          </Button>
          {needBill > 0 &&
            g.some((x) => {
              let u = c.U(x.unit);
              return u && +u.price >= needBill && c.billStatusOf(u) !== 'received';
            }) &&
            (isAdmin(user) ? (
              <label className="mr-auto flex items-center gap-2 text-[12.5px] font-semibold text-warn">
                <input type="checkbox" checked={billOk} onChange={(e) => setBillOk(e.target.checked)} /> Sell without the original bill (admin override)
              </label>
            ) : (
              <span className="mr-auto text-[12.5px] font-semibold text-warn">Original bill missing — attach it or ask an admin</span>
            ))}
          {ask && <TaxConfirm tax={l.tax} taxOnly={taxOnly} total={_} onClose={() => setAsk(false)} onPick={(tax) => (p({ tax }), doSave(tax))} />}
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <Segmented
          value={l.kind}
          onChange={(e) =>
            p({
              kind: e,
            })
          }
          options={[
            ['invoice', 'Tax invoice / bill (locked after save)'],
            ['proforma', 'Proforma (editable quotation)'],
          ]}
        />
        <section>
          <StepRow n={1}>Buyer</StepRow>
          <ContactPicker
            kind="buyer"
            showGstin
            showType
            value={l.buyer}
            onChange={(e) =>
              p({
                buyer: e,
              })
            }
          />
        </section>
        <section>
          <StepRow n={2}>Invoice</StepRow>
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <Field label="Sale date" hint="All reports use this date">
              <Input
                type="date"
                value={l.date}
                max={TODAY}
                onChange={(e) =>
                  p({
                    date: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Tax type">
              <Segmented
                value={l.tax}
                onChange={(e) =>
                  p({
                    tax: e,
                  })
                }
                options={[
                  ['margin', 'Margin scheme'],
                  ['full', 'Full GST'],
                  ...(taxOnly ? [] : [['bos', 'Bill of supply']]),
                ]}
              />
            </Field>
          </div>
          <Hint className="mt-2">
            {l.tax === 'margin'
              ? 'Used goods: GST only on the margin (sale − purchase) × 18 ÷ 118. Tax is included, nothing added on top.'
              : l.tax === 'full'
                ? 'New / open-box goods bought with GST: tax on full value.'
                : 'Genuinely exempt supply — no GST. Still in the one book.'}{' '}
            {S ? <b className="text-warn">Buyer outside Kerala → IGST.</b> : 'Kerala buyer → CGST + SGST.'}
          </Hint>
        </section>
        <section>
          <StepRow
            n={3}
            right={
              <Badge tone="brand">
                {g.length}
                {' picked'}
              </Badge>
            }
          >
            Items from stock room
          </StepRow>
          <SearchInput value={d} onChange={f} placeholder="Search model, IMEI, stock no…" />
          <ul className="scroll-thin mt-2 flex max-h-[300px] flex-col gap-1.5 overflow-y-auto rounded-2xl border border-line bg-surface2/40 p-1.5">
            {m.map((e) => {
              let t = e.id in l.picked;
              return (
                <li
                  key={e.id}
                  className={cx(
                    'flex flex-wrap items-center gap-3 rounded-xl border bg-surface px-3 py-2.5 transition sm:flex-nowrap',
                    t ? 'border-brand ring-2 ring-brand/15' : 'border-transparent'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => h(e.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={cx(
                        'grid h-5 w-5 shrink-0 place-items-center rounded-md border-2',
                        t ? 'border-brand bg-brand text-brand-ink' : 'border-line'
                      )}
                    >
                      {t && <CheckIcon className="h-3.5 w-3.5" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0">
                      <b className="block truncate text-[13px]">{c.uname(e)}</b>
                      <span className="block truncate text-[11.5px] text-muted">
                        {e.sku}
                        {' · '}
                        {e.serial}
                        {costs && ` · cost ${inr(c.unitCost(e))}`}
                        {' · '}
                        {daysBetween(c.P(e.pb).receivedOn || c.P(e.pb).date, TODAY)}
                        {'d '}
                        {e.status === 'at_dealer' && (
                          <b className="text-warn">
                            {'· at '}
                            {c.C(e.dealer).name}
                          </b>
                        )}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        <BillBadge unit={e} short />
                        {e.warrantyTill && <Badge tone={e.warrantyTill >= TODAY ? 'ok' : 'muted'}>Warranty {fmtDate(e.warrantyTill)}</Badge>}
                        {e.qc && <Badge tone={e.qc.working === false ? 'neg' : 'ok'}>Checked{e.qc.damage ? ' · damage noted' : ''}</Badge>}
                      </span>
                    </span>
                  </button>
                  {t && (
                    <Input
                      type="number"
                      inputMode="decimal"
                      autoFocus={!l.picked[e.id]}
                      value={l.picked[e.id]}
                      onChange={(t) =>
                        u((n) => ({
                          ...n,
                          picked: {
                            ...n.picked,
                            [e.id]: t.target.value,
                          },
                        }))
                      }
                      placeholder="Sell price ₹"
                      className="h-10 !py-0 sm:w-36"
                    />
                  )}
                </li>
              );
            })}
            {!m.length && <li className="p-6 text-center text-[13px] text-muted">No unsold unit matches.</li>}
          </ul>
        </section>
        <section>
          <StepRow n={4}>Expenses & payment</StepRow>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sale expenses (delivery, packing)">
              <Input
                type="number"
                value={l.exp}
                onChange={(e) =>
                  p({
                    exp: e.target.value,
                  })
                }
                placeholder="0"
              />
            </Field>
            <Field label="Commission">
              <Input
                type="number"
                value={l.comm}
                onChange={(e) =>
                  p({
                    comm: e.target.value,
                  })
                }
                placeholder="0"
              />
            </Field>
          </div>
          {l.kind === 'invoice' && (
            <div className="mt-3">
              <PaymentFields
                label="Received now"
                amount={l.recvNow}
                mode={l.mode}
                refNo={l.ref}
                max={_}
                onChange={(e) =>
                  p({
                    ...(e.amount != null && {
                      recvNow: e.amount,
                    }),
                    ...(e.mode && {
                      mode: e.mode,
                    }),
                    ...(e.ref != null && {
                      ref: e.ref,
                    }),
                  })
                }
              />
            </div>
          )}
        </section>
        <Panel>
          <DefList
            className="bg-surface"
            rows={[
              ['Sell total', inr(_)],
              ['− Unit cost (agreed price)', inr(y)],
              ['− Sale expenses + commission', inr((+l.exp || 0) + (+l.comm || 0))],
              [
                '= Profit on this sale',
                <span className={b < 0 ? 'text-neg' : 'text-pos'}>{inr(b)}</span>,
                true,
              ],
              ['GST in this invoice', `${inr(x)} ${l.tax === 'bos' ? '' : S ? '(IGST)' : '(CGST+SGST)'}`],
            ]}
          />
        </Panel>
      </div>
    </Modal>
  );
}
function SaleDetail({ id, onClose }) {
  let { c: n, S: r, act, user } = useStore();
  let change = useChange();
  let [voiding, setVoiding] = useState(null);
  let [retype, setRetype] = useState(false);
  let [sharing, setSharing] = useState(false);
  let o = useNavigate();
  let [s, c] = useState(false);
  let [l, u] = useState(false);
  let [d, f] = useState(null);
  let [p, m] = useState(null);
  let h = n.SL(id);
  if (!h) {
    return null;
  }
  let g = n.notesOf(h.id);
  let _ = n.C(h.contact);
  let y = n.saleDue(h);
  let b = n.gstMarginNet(h);
  let st = n.saleState(h);
  let x = n.isInterState(h.contact);
  let S = r.pay.filter((e) => e.doc === h.id);
  let C = can(user, 'sales', 'full');
  let w = st.stage === 'confirmed' ? 0 : st.stage === 'shipped' ? 1 : 2;
  let T = `${r.settings.brand} — Invoice ${h.id}\nDate ${fmtDate(h.date)}\n${h.lines.map((e) => `${n.uname(n.U(e.unit))} (${n.U(e.unit).serial}) ${inr(e.price)}`).join('\n')}\nTotal ${inr(n.saleNet(h))}\nReceived ${inr(n.docPaid(h.id))}\nBalance ${inr(y)}\nUPI: ${r.settings.upi}`;
  return (
    <Modal
      open
      onClose={onClose}
      title={h.id}
      sub={`${fmtDate(h.date)} · ${_.name} · ${_.phone}`}
      badge={
        <>
          <SaleStatus s={h} />
          {h.status !== 'cancelled' && <PayStatus status={n.salePay(h)} />}
          {h.locked !== false && h.status !== 'cancelled' && (
            <Badge tone="muted">
              <LockIcon className="h-3 w-3" />
              Locked
            </Badge>
          )}
        </>
      }
      footer={
        h.status !== 'cancelled' &&
        C && (
          <>
            <Button variant="ghost" icon={BanIcon} onClick={() => u(true)} className="mr-auto text-neg">
              Cancel
            </Button>
            <a href={waLink(_.phone, T)} target="_blank" rel="noreferrer">
              <Button variant="secondary" icon={Share2Icon}>
                WhatsApp
              </Button>
            </a>
            <Button
              variant="secondary"
              icon={CircleMinusIcon}
              onClick={() =>
                f({
                  kind: 'credit',
                })
              }
            >
              Credit note
            </Button>
            <Button
              variant="secondary"
              icon={Undo2Icon}
              onClick={() =>
                f({
                  kind: 'credit',
                  ret: true,
                })
              }
            >
              Sales return
            </Button>
            <Button
              variant="secondary"
              icon={CirclePlusIcon}
              onClick={() =>
                f({
                  kind: 'debit',
                })
              }
              className="hidden sm:inline-flex"
            >
              Debit note
            </Button>
            <Button
              variant="secondary"
              icon={FileTextIcon}
              onClick={() => o(`/docs?open=${encodeURIComponent(`INV:${h.id}`)}`)}
            >
              Invoice
            </Button>
            <Button variant="secondary" icon={Share2Icon} onClick={() => setSharing(true)}>
              Share bill
            </Button>
            <Button variant="ghost" icon={ArrowLeftRightIcon} onClick={() => setRetype(true)} className="hidden sm:inline-flex">
              {h.tax === 'bos' ? 'Make tax invoice' : 'Make bill of supply'}
            </Button>
            {y > 0 && (
              <Button variant="secondary" icon={IndianRupeeIcon} onClick={() => c(true)}>
                Record payment
              </Button>
            )}
            {h.status === 'confirmed' && (
              <Button
                icon={TruckIcon}
                onClick={() =>
                  act(
                    (e) => shipSale(e, h.id),
                    {
                      action: 'Marked shipped',
                      ref: h.id,
                    },
                    'Marked shipped · delivery challan made'
                  )
                }
              >
                Mark shipped
              </Button>
            )}
            {h.status === 'shipped' && (
              <Button
                variant="ok"
                icon={PackageCheckIcon}
                onClick={() =>
                  act(
                    (e) => deliverSale(e, h.id),
                    {
                      action: 'Marked delivered',
                      ref: h.id,
                    },
                    'Marked delivered'
                  )
                }
              >
                Mark delivered
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {h.status === 'cancelled' ? (
          <div className="rounded-xl bg-surface2 p-3 text-[13px]">
            <b>Cancelled.</b>
            {' Reason: '}
            {h.cancelReason}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Steps steps={['Confirmed', 'Shipped', 'Delivered']} reached={w} />
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
              Payment: <PayStatus status={st.pay} />
              {st.pay === 'Refund due' && <span>{inr(st.refundDue)} received more than the net value — refund it or keep it as advance.</span>}
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <DefList
            rows={[
              ['Invoice total', inr(n.saleTotal(h)), true],
              ...(g.length
                ? [
                    ['− Credit notes / + debit notes', inr(n.debitsOf(h.id) - n.creditsOf(h.id))],
                    ['Net value', inr(n.saleNet(h)), true],
                  ]
                : []),
              ['Accounting period', <PeriodTag rec={h} />],
              ['Received', inr(n.docPaid(h.id))],
              ['Due', <span className={y ? 'text-neg' : ''}>{inr(y)}</span>],
              ['Shipped', h.shippedOn ? fmtDate(h.shippedOn) + (h.challan ? ` · ${h.challan}` : '') : '—'],
              ['Delivered', h.deliveredOn ? fmtDate(h.deliveredOn) : '—'],
            ]}
          />
          <DefList
            rows={[
              ...(seesCost(user)
                ? [
                    ['Unit cost', inr(n.saleCost(h))],
                    ['Sale exp + commission', inr(h.exp + h.comm)],
                    ['Profit', <Money v={n.saleProfit(h)} />, true],
                  ]
                : []),
              [TAX_LABELS[h.tax], ''],
              [
                h.tax === 'bos' ? 'GST if it were a tax invoice (net margin × 18/118)' : 'GST on net margin (× 18/118)',
                `${inr(b.tax)} ${x ? 'IGST' : 'CGST+SGST'}`,
              ],
            ]}
          />
        </div>
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Items</h3>
          <DataTable
            dense
            rows={h.lines}
            hide={seesCost(user) ? [] : ['cost', 'p']}
            rowKey={(e) => e.unit}
            columns={[
              {
                key: 'item',
                label: 'Item',
                mobile: 'title',
                render: (e) => (
                  <div>
                    <b>{n.uname(n.U(e.unit))}</b> {n.isReturned(h, e) && <Badge tone="muted">Returned</Badge>}{' '}
                    {e.hold && <Badge tone="warn">On hold{e.holdNote ? ` · ${e.holdNote}` : ''}</Badge>}
                    <div className="font-mono text-[11px] text-muted">{n.U(e.unit).sku}</div>
                  </div>
                ),
              },
              {
                key: 'serial',
                label: 'Serial / IMEI',
                mobile: 'sub',
                render: (e) => <span className="font-mono text-[12px]">{n.U(e.unit).serial}</span>,
              },
              {
                key: 'h',
                label: '',
                render: (e) =>
                  C &&
                  h.status !== 'cancelled' &&
                  !n.isReturned(h, e) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={CirclePauseIcon}
                      onClick={(t) => {
                        t.stopPropagation();
                        if (e.hold) {
                          act(
                            (t) => setLineHold(t, h.id, e.unit, false),
                            {
                              action: 'Released hold',
                              ref: h.id,
                            },
                            'Hold released'
                          );
                        } else {
                          m(e);
                        }
                      }}
                    >
                      {e.hold ? 'Release' : 'Hold'}
                    </Button>
                  ),
              },
              {
                key: 'cost',
                label: 'Cost',
                num: true,
                render: (e) => inr(n.unitCost(n.U(e.unit))),
              },
              {
                key: 'p',
                label: 'Profit',
                num: true,
                render: (e) => <Money v={n.lineProfit(h, e)} />,
              },
              {
                key: 'price',
                label: 'Sell price',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.price),
              },
            ]}
          />
        </div>
        {g.length > 0 && (
          <div>
            <h3 className="mb-2 text-[13.5px] font-bold">Credit / debit notes</h3>
            <DataTable
              dense
              rows={g}
              columns={[
                {
                  key: 'id',
                  label: 'No',
                  mobile: 'title',
                  render: (e) => <b>{e.id}</b>,
                },
                {
                  key: 'd',
                  label: 'Date',
                  mobile: 'sub',
                  render: (e) => fmtDate(e.date),
                },
                {
                  key: 'k',
                  label: 'Type',
                  mobile: 'badge',
                  render: (e) => (
                    <Badge tone={e.kind === 'credit' ? 'neg' : 'ok'}>
                      {e.kind === 'credit'
                        ? e.units?.length
                          ? 'Sales return'
                          : 'Credit note'
                        : 'Debit note'}
                      {e.history?.length ? ' · edited' : ''}
                    </Badge>
                  ),
                },
                {
                  key: 'r',
                  label: 'Reason',
                  render: (e) => <span className="text-muted">{e.reason}</span>,
                },
                {
                  key: 'act',
                  label: '',
                  render: (e) =>
                    C && (
                      <span className="flex justify-end gap-1">
                        {!e.units?.length && (
                          <Button size="sm" variant="ghost" icon={PencilIcon} onClick={() => f({ kind: e.kind, note: e })}>
                            Edit
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" icon={BanIcon} className="text-neg" onClick={() => setVoiding(e)}>
                          Void
                        </Button>
                      </span>
                    ),
                },
                {
                  key: 'a',
                  label: 'Amount',
                  num: true,
                  mobile: 'amount',
                  render: (e) => (
                    <span className={e.kind === 'credit' ? 'text-neg' : ''}>
                      {e.kind === 'credit' ? '−' : '+'}
                      {inr(e.amount)}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        )}
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Payments received</h3>
          <DataTable
            dense
            rows={S}
            empty="Nothing received yet"
            columns={[
              {
                key: 'id',
                label: 'No',
                mobile: 'title',
              },
              {
                key: 'date',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'mode',
                label: 'Mode',
                render: (e) => `${e.mode}${e.ref ? ` · ${e.ref}` : ''}`,
              },
              {
                key: 'amt',
                label: 'Amount',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.amount),
              },
            ]}
          />
        </div>
      </div>
      <PaymentDialog
        open={s}
        onClose={() => c(false)}
        title={`Receive payment · ${h.id}`}
        max={y}
        onSave={(e) =>
          act(
            (t) =>
              recordPayment(t, {
                kind: 'in',
                doc: h.id,
                ...e,
              }),
            {
              action: 'Payment received',
              ref: h.id,
              detail: inr(e.amount),
            },
            'Payment received · cash updated'
          ) && c(false)
        }
      />
      {d && <NoteForm s={h} {...d} onClose={() => f(null)} />}
      <PromptDialog
        open={!!p}
        onClose={() => m(null)}
        title="Put this line on hold?"
        label="Why (e.g. disputed — panel line)"
        okText="Hold"
        hint="Held lines are skipped when a dealer lump sum is allocated oldest-first."
        onOk={(e) =>
          act(
            (t) => setLineHold(t, h.id, p.unit, true, e),
            {
              action: 'Put line on hold',
              ref: h.id,
              detail: e,
            },
            'Line on hold'
          ) && m(null)
        }
      />
      <PromptDialog
        open={l}
        onClose={() => u(false)}
        title={`Cancel ${h.id}?`}
        label="Reason (kept in the audit log)"
        type="textarea"
        okText="Cancel invoice"
        tone="danger"
        hint="The number is kept — the invoice stays in the book marked cancelled; units go back to stock."
        onOk={(e) => change('cancelSale', { id: h.id, reason: e }, { ref: h.id, okMessage: 'Invoice cancelled' }) && u(false)}
      />
      <PromptDialog
        open={!!voiding}
        onClose={() => setVoiding(null)}
        title={`Void ${voiding?.id}?`}
        label="Reason (kept in the audit log)"
        type="textarea"
        okText="Void"
        tone="danger"
        hint={voiding?.units?.length ? 'The returned units go back to “sold” (only if they are still in stock). A refund paid on it is voided too.' : 'The note stays in the book marked void.'}
        onOk={(e) => change('voidNote', { id: voiding.id, reason: e }, { ref: voiding.id, okMessage: 'Voided' }) && setVoiding(null)}
      />
      {sharing && <ShareDocsSheet unitIds={h.lines.map((x) => x.unit)} phone={n.C(h.contact).phone} title={`Share bills with ${n.C(h.contact).name}`} onClose={() => setSharing(false)} />}
      {retype && (
        <RetypeDialog
          s={h}
          onClose={() => setRetype(false)}
          onSave={(tax, reason) =>
            change('reissueSale', { id: h.id, tax, reason }, { ref: h.id, summary: `${TAX_LABELS[h.tax]} → ${TAX_LABELS[tax]}`, okMessage: 'Re-issued in the correct series' }) && setRetype(false)
          }
        />
      )}
    </Modal>
  );
}
function NoteForm({ s: e, kind, ret, note, onClose }) {
  let { c: i, act } = useStore();
  let change = useChange();
  let [mode, setMode] = useState(ret ? 'return' : 'note');
  let [s, c] = useState({
    amount: note ? String(note.amount) : '',
    reason: note ? note.reason : '',
    date: note ? note.date : TODAY,
    purpose: '',
  });
  if (mode === 'return') {
    return <SalesReturnForm s={e} onClose={onClose} />;
  }
  let l = kind === 'credit' ? 'Credit note' : 'Debit note';
  let net = i.saleNet(e) + (note && note.kind === 'credit' ? note.amount : 0);
  let full = kind === 'credit' && +s.amount >= net - 0.5 && +s.amount > 0;
  let save = () => {
    if (note) {
      return change('editNote', { id: note.id, ...s }, { ref: note.id, summary: `${inr(note.amount)} → ${inr(+s.amount)}`, okMessage: `${l} updated` }) && onClose();
    }
    return (
      act(
        (r) =>
          createNote(r, {
            kind: kind,
            invoice: e.id,
            ...s,
            units: [],
          }),
        {
          action: `Issued ${l.toLowerCase()}`,
          ref: e.id,
          detail: s.reason,
        },
        `${l} saved`
      ) && onClose()
    );
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={`${note ? `Edit ${note.id}` : l} · ${e.id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={full && !note && s.purpose !== 'price'}>
            {note ? 'Save change' : `Save ${l.toLowerCase()}`}
          </Button>
        </>
      }
    >
      <Callout tone="info">
        {'The invoice itself is locked. '}
        {kind === 'credit'
          ? 'A credit note reduces what the buyer owes (discount, price fall). On a margin-scheme invoice GST can only drop by the margin, never below zero.'
          : 'A debit note increases what the buyer owes.'}
      </Callout>
      <div className="mt-3 grid gap-3">
        <Field label="Amount" hint={kind === 'credit' ? `Net value now ${inr(net)}` : ''}>
          <Input
            type="number"
            value={s.amount}
            onChange={(t) =>
              c({
                ...s,
                amount: t.target.value,
              })
            }
            autoFocus
          />
        </Field>
        {full && !note && (
          <div className="rounded-xl border border-warn/30 bg-warn-soft p-3 text-[13px]">
            <b className="text-warn">This credits the whole invoice. What happened?</b>
            <div className="mt-2 grid gap-2">
              <label className="flex items-start gap-2">
                <input type="radio" name="purpose" checked={s.purpose === 'price'} onChange={() => c({ ...s, purpose: 'price' })} />
                <span>
                  <b>Price reduction</b> — the item stays sold (given free / written off). Cost stays in profit.
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="radio" name="purpose" checked={false} onChange={() => setMode('return')} />
                <span>
                  <b>Sales return</b> — the item comes back to stock (or Damaged); cost and profit are reversed.
                </span>
              </label>
            </div>
          </div>
        )}
        <Field label="Reason (prints on the note)">
          <Input
            value={s.reason}
            onChange={(t) =>
              c({
                ...s,
                reason: t.target.value,
              })
            }
            placeholder="Discount agreed after delivery"
          />
        </Field>
        <Field label="Date">
          <Input
            type="date"
            value={s.date}
            onChange={(t) =>
              c({
                ...s,
                date: t.target.value,
              })
            }
          />
        </Field>
      </div>
    </Sheet>
  );
}
/** Asked before every invoice is saved: the series cannot be changed later without an approval. */
function TaxConfirm({ tax, taxOnly, total, onClose, onPick }) {
  let scheme = tax === 'bos' ? 'margin' : tax;
  return (
    <Sheet open onClose={onClose} title="Save as tax invoice or bill of supply?">
      <p className="text-[13px] text-muted">
        Total {inr(total)}. The number series cannot be changed after saving — a wrong choice needs a re-issue with approval.
      </p>
      <div className="mt-3 grid gap-2">
        <button
          type="button"
          onClick={() => onPick(scheme)}
          className={cx('rounded-2xl border-2 p-4 text-left transition hover:border-brand', tax !== 'bos' ? 'border-brand bg-brand-soft/50' : 'border-line')}
        >
          <b className="block text-[15px]">TAX INVOICE · INV/</b>
          <span className="text-[12.5px] text-muted">{TAX_LABELS[scheme]} — GST is charged and goes into GSTR-1</span>
        </button>
        {!taxOnly && (
          <button
            type="button"
            onClick={() => onPick('bos')}
            className={cx('rounded-2xl border-2 p-4 text-left transition hover:border-brand', tax === 'bos' ? 'border-brand bg-brand-soft/50' : 'border-line')}
          >
            <b className="block text-[15px]">BILL OF SUPPLY · BOS/</b>
            <span className="text-[12.5px] text-muted">No GST charged on the bill — still in the full book the CA sees</span>
          </button>
        )}
      </div>
    </Sheet>
  );
}
function RetypeDialog({ s, onClose, onSave }) {
  let [tax, setTax] = useState(s.tax === 'bos' ? 'margin' : 'bos');
  let [reason, setReason] = useState('');
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Wrong document type · ${s.id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(tax, reason)}>Re-issue</Button>
        </>
      }
    >
      <Callout tone="warn">
        {s.id} will be cancelled with your reason and a new number is issued in the {tax === 'bos' ? 'BOS/' : 'INV/'} series. Payments move to the new number. Both are linked in the audit log.
      </Callout>
      <div className="mt-3 grid gap-3">
        <Field label="Correct type">
          <Select
            value={tax}
            onChange={(e) => setTax(e.target.value)}
            options={(s.tax === 'bos' ? ['margin', 'full'] : ['bos']).map((k) => [k, TAX_LABELS[k]])}
          />
        </Field>
        <Field label="Reason">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Saved as bill of supply by mistake" />
        </Field>
      </div>
    </Sheet>
  );
}
export function SalesReturnForm({ s: e, onClose }) {
  let { c: i, act } = useStore();
  let open = e.lines.filter((t) => !i.isReturned(e, t));
  let [f, setF] = useState({
    units: open.length === 1 ? { [open[0].unit]: 'good' } : {},
    reason: '',
    date: TODAY,
    refundMode: 'adjust',
    refund: '',
  });
  let picked = Object.keys(f.units);
  let value = open.filter((t) => f.units[t.unit]).reduce((a, t) => a + t.price, 0);
  let st = i.saleState(e);
  let canRefund = Math.max(0, st.received - Math.max(0, st.net - value));
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Sales return · ${e.id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!picked.length}
            onClick={() =>
              act(
                (r) =>
                  createSalesReturn(r, {
                    invoice: e.id,
                    units: picked.map((u) => ({ unit: u, cond: f.units[u] })),
                    reason: f.reason,
                    date: f.date,
                    refund: { mode: f.refundMode, amount: f.refundMode === 'adjust' ? 0 : +f.refund || canRefund },
                  }),
                { action: 'Sales return', ref: e.id, detail: f.reason },
                'Sales return saved · units back in stock'
              ) && onClose()
            }
          >
            Save sales return
          </Button>
        </>
      }
    >
      <Callout tone="info">Units come back to stock (or Damaged). Their cost and profit are reversed and the buyer&apos;s balance drops. Number series SR/.</Callout>
      <div className="mt-3 grid gap-3">
        <Field label="Units coming back">
          <div className="flex flex-col gap-1.5">
            {open.map((t) => (
              <div key={t.unit} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-[13px]">
                <label className="flex flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!f.units[t.unit]}
                    onChange={(x) => {
                      let u = { ...f.units };
                      if (x.target.checked) u[t.unit] = 'good';
                      else delete u[t.unit];
                      setF({ ...f, units: u });
                    }}
                  />
                  <span>
                    {i.uname(i.U(t.unit))} · <span className="font-mono text-[12px]">{i.U(t.unit).serial}</span> · {inr(t.price)}
                  </span>
                </label>
                {f.units[t.unit] && (
                  <Segmented
                    className="w-48"
                    value={f.units[t.unit]}
                    onChange={(v) => setF({ ...f, units: { ...f.units, [t.unit]: v } })}
                    options={[
                      ['good', 'Good'],
                      ['damaged', 'Damaged'],
                    ]}
                  />
                )}
              </div>
            ))}
          </div>
        </Field>
        <Field label="Refund" hint={`Return value ${inr(value)} · received above the new value: ${inr(canRefund)}`}>
          <Segmented
            value={f.refundMode}
            onChange={(v) => setF({ ...f, refundMode: v })}
            options={[
              ['adjust', 'Adjust in balance'],
              ['Cash', 'Cash refund'],
              ['Bank', 'Bank refund'],
            ]}
          />
        </Field>
        {f.refundMode !== 'adjust' && (
          <Field label="Refund amount">
            <Input type="number" value={f.refund} placeholder={String(Math.round(canRefund))} onChange={(x) => setF({ ...f, refund: x.target.value })} />
          </Field>
        )}
        <Field label="Reason (prints on the return)">
          <Input value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} placeholder="Cooling issue" />
        </Field>
        <Field label="Date">
          <Input type="date" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} />
        </Field>
      </div>
    </Sheet>
  );
}
function ProformaDetail({ id, onClose, onConverted }) {
  let { c: r, S, act, user } = useStore();
  let [askTax, setAskTax] = useState(false);
  let s = (S.proformas || []).find((t) => t.id === id);
  if (!s) {
    return null;
  }
  let c = s.lines.reduce((e, t) => e + t.price, 0);
  let l = s.lines.every((e) => ['in_stock', 'at_dealer'].includes(r.U(e.unit)?.status));
  return (
    <Modal
      open
      onClose={onClose}
      title={s.id}
      sub={`Proforma · ${fmtDate(s.date)} · ${r.C(s.contact).name}`}
      badge={
        <Badge tone={s.status === 'draft' ? 'accent' : 'ok'}>
          {s.status === 'draft' ? 'Draft · editable' : `Converted → ${s.invoice}`}
        </Badge>
      }
      footer={
        s.status === 'draft' &&
        can(user, 'sales', 'full') && (
          <>
            <Button variant="ok" icon={CircleArrowRightIcon} disabled={!l} onClick={() => setAskTax(true)}>
              Convert to invoice
            </Button>
            {askTax && (
              <TaxConfirm
                tax={s.tax}
                taxOnly={user.role === 'billing'}
                total={s.lines.reduce((a, x) => a + x.price, 0)}
                onClose={() => setAskTax(false)}
                onPick={(tax) => {
                  let e = '';
                  setAskTax(false);
                  if (
                    act(
                      (t) => {
                        t.proformas.find((x) => x.id === s.id).tax = tax;
                        e = convertProforma(t, s.id, user.id);
                      },
                      { action: 'Converted proforma to invoice', ref: s.id, detail: tax === 'bos' ? 'Bill of supply' : 'Tax invoice' },
                      'Invoice created and locked'
                    )
                  ) {
                    onConverted(e);
                  }
                }}
              />
            )}
          </>
        )
      }
    >
      <DefList
        rows={[
          ['Total', inr(c), true],
          ['Tax', TAX_LABELS[s.tax]],
          ['Note', s.note || '—'],
        ]}
      />
      {!l && (
        <div className="mt-3">
          <Callout tone="warn">A unit on this proforma is no longer in stock.</Callout>
        </div>
      )}
      <DataTable
        dense
        rows={s.lines}
        rowKey={(e) => e.unit}
        columns={[
          {
            key: 'i',
            label: 'Item',
            mobile: 'title',
            render: (e) => <b>{r.uname(r.U(e.unit))}</b>,
          },
          {
            key: 's',
            label: 'Serial',
            mobile: 'sub',
            render: (e) => r.U(e.unit).serial,
          },
          {
            key: 'p',
            label: 'Price',
            num: true,
            mobile: 'amount',
            render: (e) => inr(e.price),
          },
        ]}
      />
      <Hint className="mt-3">
        A proforma does not touch stock, profit or GST. It becomes a numbered, locked invoice when converted.
      </Hint>
    </Modal>
  );
}
export function SalesPage() {
  let { c: e, S: t, user, month, taxOk } = useStore();
  let [a, o] = useFilterParam('all');
  let [s, c] = useState('');
  let [l, u] = useState('all');
  let [d, f] = useState('');
  let [p, m] = useState(false);
  let { isNew, setNew, openId, setOpenId, preset } = useOpenParams();
  let x = e
    .sales()
    .filter((t) => taxOk(t) && periodMatch(e, month, l, t))
    .sort((e, t) => t.date.localeCompare(e.date));
  let S = (t.proformas || []).slice().sort((e, t) => t.date.localeCompare(e.date));
  let C = {
    all: x,
    confirmed: x.filter((e) => e.status === 'confirmed'),
    shipped: x.filter((e) => e.status === 'shipped'),
    delivered: x.filter((e) => e.status === 'delivered'),
    due: x.filter((t) => e.saleDue(t) > 0),
    cancelled: t.sales.filter((e) => e.status === 'cancelled'),
  };
  if (a === 'proforma') {
    return (
      <SalesActions setNew={setNew} setNewPf={m} user={user}>
        <Card>
          <DataTable
            rows={S}
            onRow={(e) => f(e.id)}
            empty="No proformas"
            columns={[
              {
                key: 'id',
                label: 'Proforma',
                mobile: 'sub',
                render: (e) => <b className="text-brand">{e.id}</b>,
              },
              {
                key: 'd',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.date),
              },
              {
                key: 'to',
                label: 'For',
                mobile: 'title',
                render: (t) => <b>{e.C(t.contact).name}</b>,
              },
              {
                key: 'n',
                label: 'Items',
                render: (e) => e.lines.length,
              },
              {
                key: 't',
                label: 'Total',
                num: true,
                mobile: 'amount',
                render: (e) => inr(e.lines.reduce((e, t) => e + t.price, 0)),
              },
              {
                key: 's',
                label: 'Status',
                mobile: 'badge',
                render: (e) => (
                  <Badge tone={e.status === 'draft' ? 'accent' : 'ok'}>
                    {e.status === 'draft' ? 'Draft' : `Invoiced ${e.invoice}`}
                  </Badge>
                ),
              },
            ]}
          />
        </Card>
        <Tabs
          value={a}
          onChange={o}
          items={[
            ['all', 'Back to invoices'],
            ['proforma', 'Proformas', S.length],
          ]}
        />
        {d && (
          <ProformaDetail
            id={d}
            onClose={() => f('')}
            onConverted={(e) => {
              f('');
              o('all');
              setOpenId(e);
            }}
          />
        )}
        {p && <SaleForm open proforma onClose={() => m(false)} onSaved={(e) => f(e)} />}
        {isNew && (
          <SaleForm
            open
            onClose={() => setNew(false)}
            onSaved={(e) => {
              o('all');
              setOpenId(e);
            }}
          />
        )}
      </SalesActions>
    );
  }
  let w = (C[a] || x).filter((t) =>
    textMatch(s, [
      t.id,
      e.C(t.contact).name,
      e.C(t.contact).phone,
      ...t.lines.map((t) => `${e.uname(e.U(t.unit))} ${e.U(t.unit).serial} ${e.U(t.unit).sku}`),
    ])
  );
  let T = (e) => w.reduce((t, n) => t + e(n), 0);
  return (
    <>
      <PageHeader
        title="Sales"
        sub="Proforma → invoice (locked) → delivery challan → receipts. Changes after invoicing go through credit / debit notes."
        actions={
          <>
            <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadCsv('marcx-sales', [
                  [
                    'Invoice',
                    'Date',
                    'Buyer',
                    'Phone',
                    'Items',
                    'Net value',
                    'Cost',
                    'Profit',
                    'GST (margin, net)',
                    'Received',
                    'Due',
                    'Status',
                  ],
                  ...w.map((t) => [
                    t.id,
                    t.date,
                    e.C(t.contact).name,
                    e.C(t.contact).phone,
                    t.lines.map((t) => e.uname(e.U(t.unit))).join(' | '),
                    e.saleNet(t),
                    Math.round(e.saleCost(t)),
                    Math.round(e.saleProfit(t)),
                    Math.round(e.gstMarginNet(t).tax),
                    e.docPaid(t.id),
                    e.saleDue(t),
                    t.status,
                  ]),
                ])
              }
              className="hidden sm:inline-flex"
            >
              Export
            </Button>
            {can(user, 'sales', 'full') && (
              <>
                <Button
                  variant="secondary"
                  icon={FilePenLineIcon}
                  onClick={() => m(true)}
                  className="hidden sm:inline-flex"
                >
                  Proforma
                </Button>
                <Button variant="ok" icon={PlusIcon} onClick={() => setNew(true)}>
                  New invoice
                </Button>
              </>
            )}
          </>
        }
      />
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput
              value={s}
              onChange={c}
              placeholder="Search invoice, buyer, phone, model, IMEI, SKU…"
              className="flex-1"
            />
            <PeriodFilter value={l} onChange={u} className="sm:w-60" />
          </div>
          <Tabs
            value={a}
            onChange={o}
            items={[
              ['all', 'All', C.all.length],
              ['proforma', 'Proformas', S.filter((e) => e.status === 'draft').length],
              ['confirmed', 'Confirmed', C.confirmed.length],
              ['shipped', 'Shipped', C.shipped.length],
              ['delivered', 'Delivered', C.delivered.length],
              ['due', 'Payment due', C.due.length, 'neg'],
              ['cancelled', 'Cancelled', C.cancelled.length],
            ]}
          />
          <DataTable
            rows={w}
            exportName="sales"
            hide={seesCost(user) ? [] : ['cost', 'profit', 'gst']}
            onRow={(e) => setOpenId(e.id)}
            empty="No sales here"
            columns={[
              {
                key: 'id',
                label: 'Invoice',
                mobile: 'sub',
                render: (e) => <span className="font-semibold text-brand">{e.id}</span>,
              },
              {
                key: 'date',
                label: 'Sale date',
                mobile: 'sub',
                render: (e) => (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    {fmtDate(e.date)} <PeriodTag rec={e} />
                  </span>
                ),
              },
              {
                key: 'to',
                label: 'Sold to',
                render: (t) => <b>{e.C(t.contact).name}</b>,
              },
              {
                key: 'items',
                label: 'Items',
                mobile: 'title',
                render: (t) => (
                  <span className="line-clamp-1 max-w-[220px]">
                    {t.lines.map((t) => e.uname(e.U(t.unit))).join(', ')}
                  </span>
                ),
              },
              {
                key: 'total',
                label: 'Total',
                num: true,
                mobile: 'amount',
                render: (t) => (
                  <span title={TAX_LABELS[t.tax]}>
                    {inr(e.saleNet(t))}
                    {t.tax === 'bos' && <span className="ml-1 text-[10px] font-bold text-muted">BOS</span>}
                  </span>
                ),
              },
              {
                key: 'cost',
                label: 'Cost',
                num: true,
                render: (t) => inr(e.saleCost(t)),
              },
              {
                key: 'profit',
                label: 'Profit',
                num: true,
                render: (t) => <Money v={e.saleProfit(t)} />,
              },
              {
                key: 'gst',
                label: 'GST*',
                num: true,
                render: (t) => <span className="text-muted">{inr(e.gstMarginNet(t).tax)}</span>,
              },
              {
                key: 'recv',
                label: 'Received',
                num: true,
                render: (t) => inr(e.docPaid(t.id)),
              },
              {
                key: 'due',
                label: 'Due',
                num: true,
                render: (t) => (
                  <span className={e.saleDue(t) ? 'font-bold text-neg' : 'text-muted'}>
                    {inr(e.saleDue(t))}
                  </span>
                ),
              },
              {
                key: 'st',
                label: 'Status',
                mobile: 'badge',
                render: (t) => (
                  <span className="inline-flex flex-wrap gap-1">
                    <SaleStatus s={t} />
                    {t.status !== 'cancelled' && <PayStatus status={e.salePay(t)} />}
                  </span>
                ),
              },
            ]}
            foot={[
              `${w.length} invoices`,
              '',
              '',
              '',
              inr(T(e.saleNet)),
              inr(T(e.saleCost)),
              <Money key="p" v={T(e.saleProfit)} />,
              inr(T((t) => e.gstMarginNet(t).tax)),
              inr(T((t) => e.docPaid(t.id))),
              inr(T(e.saleDue)),
              '',
            ]}
            footMobile={
              <div className="flex justify-between gap-2">
                <span>
                  {w.length}
                  {' invoices'}
                </span>
                <span className="num">
                  {'Total '}
                  {inr(T(e.saleTotal))}
                  {' · Profit '}
                  <Money v={T(e.saleProfit)} />
                </span>
              </div>
            }
          />
          <Hint>
            GST* = margin × 18 ÷ 118 (margin scheme). The period comes from the sale date: a sale on 1st–5th
            counts in the previous period.
          </Hint>
        </div>
      </Card>
      {p && (
        <SaleForm
          open
          proforma
          onClose={() => m(false)}
          onSaved={(e) => {
            o('proforma');
            f(e);
          }}
        />
      )}
      {isNew && <SaleForm open preset={preset} onClose={() => setNew(false)} onSaved={(e) => setOpenId(e)} />}
      {openId && <SaleDetail id={openId} onClose={() => setOpenId('')} />}
    </>
  );
}
function SalesActions({ children, setNew, setNewPf, user }) {
  return (
    <>
      <PageHeader
        title="Sales · proformas"
        sub="Quotations. Editable until converted to a numbered, locked invoice."
        actions={
          can(user, 'sales', 'full') && (
            <>
              <Button variant="secondary" icon={FilePenLineIcon} onClick={() => setNewPf(true)}>
                New proforma
              </Button>
              <Button variant="ok" icon={PlusIcon} onClick={() => setNew(true)}>
                New invoice
              </Button>
            </>
          )
        }
      />
      {children}
    </>
  );
}
