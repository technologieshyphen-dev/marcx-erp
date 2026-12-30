import {
  ChevronDownIcon,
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
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccountField, startVia } from '../components/money.jsx';
import { FilesPanel } from '../components/documents.jsx';
import { RemarkLine, RemarkSheet, RemarksField } from '../components/remarks.jsx';
import { useRemove } from '../components/remove.jsx';
import { SerialTag } from '../components/unitExtras.jsx';
import { ContactPicker, Panel, PaymentDialog, PaymentFields, StepRow } from '../components/shared.jsx';
import { ScanButton } from '../components/scan.jsx';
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
  MoreActions,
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
import { ByFilter, EnteredBy, EntryDate, Info, WhoField } from '../components/entry.jsx';
import { nextSaleName } from '../lib/series.js';
import { priceShown, can, canAdd, isAdmin, seesCost, seesDues } from '../lib/access.js';
import { BillBadge, ShareDocsSheet } from '../components/documents.jsx';
import {
  belowFloor,
  confirmPriceNote,
  convertProforma,
  needsEway,
  setEway,
  createNote,
  createSalesReturn,
  createProforma,
  createSale,
  deliverSale,
  recordPayment,
  setLineHold,
  shipSale,
} from '../lib/actions.js';
import { listPrice, offList, rangeText } from '../lib/prices.js';
import { groupBySku, wordsIn } from '../lib/stocklist.js';
import { SkuLine } from '../components/skupicker.jsx';
import { ReadWithAi } from '../components/ai.jsx';
import { requestChange } from '../lib/approvals.js';
import { SharePdfButton } from '../components/receipts.jsx';
import { GSTIN_RE, TODAY, daysBetween, fmtDate, inr, stateFromGstin } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { downloadExcel } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { useChange } from '../lib/useChange.js';
import { useOpenRef } from '../lib/openref.js';
function SaleForm({ open, onClose, preset, onSaved, proforma }) {
  let { S: a, c, act, user } = useStore();
  let taxOnly = user.role === 'billing';
  let costs = seesCost(user);
  let toast = useStore().toast;
  let [billOk, setBillOk] = useState(false);
  let [floorReason, setFloorReason] = useState('');
  let needBill = +a.settings.billRequiredAbove || 0;
  let admin = isAdmin(user);
  // Another price than the one of the list: only a request, for logins that are not admins.
  let [asking, setAsking] = useState(false);
  let [ai, setAi] = useState({});
  let ownPrice = priceShown(user) || 'retail';
  let listOf = (unit) => listPrice(a, unit, { admin, team: user.team, shown: ownPrice });
  /** The price stands: not an admin, and the list has one price, not from – up to. */
  let locked = (unit) => !admin && !asking && listOf(unit).price > 0 && listOf(unit).low >= listOf(unit).price;
  /** null = the price of today's list; '' = there is none, type it. */
  let startPrice = (id) => (listOf(c.U(id)).price > 0 ? null : '');
  let [l, u] = useState(() => {
    let e = preset && c.U(preset);
    let t =
      e?.status === 'at_dealer' && e.dealer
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
      bill: taxOnly ? 'gst' : '', // 'gst' | 'normal' — chosen with the big switch
      scheme: 'margin', // for a GST bill: 'margin' | 'full'
      picked: preset ? { [preset]: startPrice(preset) } : {},
      exp: '',
      comm: '',
      recvNow: '',
      ...startVia(a, user, 'in'),
      expAcct: startVia(a, user, 'expense').acct,
      expMode: '',
      ref: '',
      remark: '',
      remarkPrint: true,
      staff: user.staffId || '',
    };
  });
  let [d, f] = useState('');
  let p = (e) =>
    u((t) => ({
      ...t,
      ...e,
    }));
  let S0 = a.units.filter((e) => e.status === 'in_stock' || e.status === 'at_dealer');
  let m = S0.filter((e) => wordsIn(d, [e.id, c.skuWords(e), c.uname(e), e.serial, e.tempId, e.cat, c.C(e.dealer).name].filter(Boolean).join(' ')));
  let groups = groupBySku(a, m);
  let [openSku, setOpenSku] = useState({});
  let h = (e) =>
    u((t) => {
      let n = {
        ...t.picked,
      };
      if (e in n) {
        delete n[e];
      } else {
        n[e] = startPrice(e);
      }
      return {
        ...t,
        picked: n,
      };
    });
  let tax = l.bill === 'normal' ? 'bos' : l.bill === 'gst' ? l.scheme : '';
  let onTop = tax === 'full';
  // The list says what the buyer pays. With GST on top, the price before GST is typed, so 18% is taken out first.
  let shown = (id) => l.picked[id] ?? String(onTop ? Math.round((listOf(c.U(id)).price / 1.18) * 100) / 100 : listOf(c.U(id)).price);
  let g = Object.keys(l.picked).map((e) => ({ unit: e, price: shown(e) }));
  let others = offList(a, g.map((x) => ({ unit: x.unit, price: onTop ? x.price * 1.18 : +x.price })), { admin, team: user.team, shown: ownPrice });
  let mustAsk = !admin && others.length > 0;
  let _ = g.reduce((e, t) => e + (+t.price || 0), 0); // before tax
  let top = onTop ? Math.round(_ * 18) / 100 : 0;
  let total = _ + top;
  let y = g.reduce((e, t) => e + c.unitCost(c.U(t.unit)), 0);
  let buyTotal = g.reduce((e, t) => e + (+c.U(t.unit)?.price || 0), 0);
  let b = _ - y - (+l.exp || 0) - (+l.comm || 0);
  let marginGst = !onTop && _ > 0 ? (Math.max(0, _ - buyTotal) * 18) / 118 : 0;
  let gstinState = GSTIN_RE.test(l.buyer.gstin || '') ? stateFromGstin(l.buyer.gstin) : '';
  let pos = gstinState || l.buyer.state || a.settings.state;
  let S = pos !== a.settings.state;
  let minProfit = +a.settings.minProfit || 0;
  let floorOf = (u) => c.unitCost(u) + minProfit;
  let low = costs && tax && g.length ? belowFloor(a, { lines: g, tax, gstOnTop: true }) : [];
  let eway = needsEway(a, total);
  let base = () => ({ ...l, tax, gstOnTop: true, lines: g, byAdmin: isAdmin(user), billOverride: isAdmin(user) && billOk, floorReason });
  let pickExact = (scanned) => {
    // scanner / Enter: tick the unit whose serial was scanned
    let q = (scanned || d).trim().toUpperCase();
    let hit = (scanned ? S0 : m).find((u) => u.serial.toUpperCase() === q || u.id.toUpperCase() === q) || (!scanned && m.length === 1 ? m[0] : null);
    if (!q) return;
    if (!hit) return toast(`No unit in stock with ${q}`, 'neg');
    if (!(hit.id in l.picked)) h(hit.id);
    f('');
  };
  /** A photo fills the buyer and ticks the items with these serial numbers. Fields that are filled already stay. */
  let fillFrom = ({ fields: r, by }) => {
    let mark = {};
    let buyer = { ...l.buyer };
    if (r.buyerPhone && !buyer.phone) (buyer.phone = r.buyerPhone), (mark.phone = true);
    for (let [k, v] of [['name', r.buyerName], ['place', r.buyerPlace], ['gstin', r.gstin]]) if (v && !buyer[k]) (buyer[k] = v), (mark[k] = true);
    let picked = { ...l.picked };
    let lost = [];
    for (let x of r.items.filter((i) => i.serial)) {
      let unit = S0.find((q) => q.serial.toUpperCase().replace(/\s/g, '') === x.serial);
      if (!unit) lost.push(x.serial);
      else if (!(unit.id in picked)) picked[unit.id] = admin && x.price > 0 ? String(x.price) : startPrice(unit.id);
    }
    p({ buyer, picked });
    setAi(mark);
    let found = Object.keys(picked).length - Object.keys(l.picked).length;
    toast(`${by === 'ai' ? 'Read by AI' : 'Read by the simple reader'}. ${found ? `${found} item${found === 1 ? '' : 's'} ticked. ` : ''}${lost.length ? `Not in stock: ${lost.join(', ')}. ` : ''}Check every field before you save`, lost.length && !found ? 'neg' : 'ok');
  };
  /** Another price than the list, or below the minimum price: the whole sale goes to Hawas / Rifan as a request. */
  let askApproval = () => {
    // the button is never dead: it says what is missing
    if (!tax) return toast('Choose GST bill or Normal bill at the top', 'neg');
    if (!g.length) return toast('Choose the SKU first', 'neg');
    if (!l.buyer.use && !String(l.buyer.name || '').trim()) return toast('Type the name of the buyer', 'neg');
    if (floorReason.trim().length < 4) return toast('Write the reason for the lower price', 'neg');
    let ok = act(
      (t) => requestChange(t, { action: mustAsk ? 'saleBelowList' : 'saleBelowFloor', args: { sale: { ...base(), byAdmin: undefined }, byId: user.id, reason: floorReason }, ref: l.buyer.name || 'Sale', summary: mustAsk ? others.map((x) => `${x.name} (${x.serial}): ${x.kind} ${rangeText(x.low, x.list)}, asked ${inr(x.price)}`).join(' · ') : `${g.length} item(s) · ${inr(total)} · ${TAX_LABELS[tax]}` }, user),
      { action: mustAsk ? 'Asked approval: another price than the list' : 'Asked approval: sale below minimum price', detail: `${l.buyer.name} · ${inr(total)}` },
      'Sent to Hawas / Rifan — the bill is made when they approve'
    );
    if (ok) onClose();
  };
  let doSave = () => {
    if (!tax) return toast('Choose GST bill or Normal bill at the top', 'neg');
    let e = '';
    let data = base();
    let ok =
      l.kind === 'proforma'
        ? act((t) => (e = createProforma(t, data, user.id)), { action: 'Created proforma', detail: `${g.length} item(s) · ${inr(total)}` }, 'Quotation saved. Turn it into a bill when it is confirmed')
        : act(
            (t) => (e = createSale(t, data, user.id)),
            { action: tax === 'bos' ? 'Created Normal bill' : 'Created GST bill', detail: `${g.length} item(s) · ${inr(total)}${low.length ? ` · below minimum price: ${floorReason}` : ''}` },
            eway ? 'Saved. Make the e-way bill before the goods move.' : tax === 'bos' ? 'Normal bill saved and locked' : 'GST bill saved and locked'
          );
    if (ok) {
      onSaved?.(e);
      onClose();
    }
  };
  /** One unit with its serial number. `alone`: the only one of its SKU, so the SKU stands here too. */
  let unitRow = (e, alone) => {
              let t = e.id in l.picked;
              return (
                <li
                  key={e.id}
                  className={cx(
                    'flex shrink-0 flex-wrap items-center gap-3 rounded-xl border bg-surface px-3 py-2.5 transition sm:flex-nowrap',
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
                      {alone ? (
                        <>
                          <b className="block break-words font-mono text-[14px] leading-snug">{e.sku}</b>
                          <span className="block text-[13px] leading-snug text-ink/80">{c.uname(e)}</span>
                          <span className="block font-mono text-[12.5px]">{e.serial}</span>
                        </>
                      ) : (
                        <b className="block break-words font-mono text-[13.5px]">{e.serial}</b>
                      )}
                      <span className="block text-[12px] text-muted">
                        {e.cond}
                        {e.noSerial ? ' · serial number missing' : ''}
                        {costs && ` · cost ${inr(c.unitCost(e))}`}
                        {listOf(e).wholesale > 0 && <b className="text-brand">{` · wholesale ${rangeText(listOf(e).wholesaleMin, listOf(e).wholesale)}`}</b>}
                        {listOf(e).retail > 0 && <b className="text-ok">{` · retail ${rangeText(listOf(e).retailMin, listOf(e).retail)}`}</b>}
                        {costs && minProfit > 0 && ` · min ${inr(floorOf(e))}`}
                        {' · '}
                        {daysBetween(c.P(e.pb).receivedOn || c.P(e.pb).date, TODAY)}
                        {' days '}
                        {e.status === 'at_dealer' && <b className="text-warn">{`· at ${e.dealer ? c.C(e.dealer).name : 'a dealer'}`}</b>}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        <BillBadge unit={e} short />
                        {e.warrantyTill && <Badge tone={e.warrantyTill >= TODAY ? 'ok' : 'muted'}>Warranty {fmtDate(e.warrantyTill)}</Badge>}
                        {e.qc && <Badge tone={e.qc.working === false ? 'neg' : 'ok'}>Checked{e.qc.damage ? ' · damage noted' : ''}</Badge>}
                      </span>
                    </span>
                  </button>
                  {t && (
                   <span className="flex w-full shrink-0 flex-col gap-1 sm:w-44">
                    <Input
                      type="number"
                      inputMode="decimal"
                      aria-label={`Price of ${c.uname(e)}`}
                      readOnly={locked(e)}
                      autoFocus={l.picked[e.id] === ''}
                      value={shown(e.id)}
                      onChange={(t) =>
                        u((n) => ({
                          ...n,
                          picked: {
                            ...n.picked,
                            [e.id]: t.target.value,
                          },
                        }))
                      }
                      placeholder={onTop ? 'Price before GST ₹' : 'Sell price ₹'}
                      className={cx('h-10 !py-0', locked(e) && 'bg-surface2', low.some((x) => x.unit === e.id) && '!border-neg')}
                    />
                    <PriceNote list={listOf(e)} admin={admin} own={others.find((x) => x.unit === e.id)} asking={asking} onList={() => u((n) => ({ ...n, picked: { ...n.picked, [e.id]: null } }))} />
                   </span>
                  )}
                </li>
              );
    };
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={l.kind === 'proforma' ? 'New quotation (proforma)' : 'New sale'}
      sub={l.kind === 'invoice' && nextSaleName(a) ? `Bill number ${nextSaleName(a)}. It is given when you save.` : 'Choose the SKU from the stock room'}
      footer={
        <>
          <div className="mr-auto flex items-baseline gap-3 text-[13px]">
            <span>
              <span className="text-muted">Total</span>{' '}
              <b className="num font-display text-[18px]">{inr(total)}</b>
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
          {l.kind === 'invoice' && !isAdmin(user) && (low.length > 0 || !costs) && (
            <Button variant={low.length || mustAsk ? 'primary' : 'secondary'} onClick={askApproval}>
              Send for approval
            </Button>
          )}
          {!((low.length > 0 || mustAsk) && !admin && l.kind === 'invoice') && (
            <Button variant="ok" disabled={!tax} onClick={doSave}>
              {l.kind === 'proforma' ? 'Save quotation' : l.bill === 'gst' ? 'Save GST bill' : l.bill === 'normal' ? 'Save Normal bill' : 'Save bill'}
            </Button>
          )}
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
            ['invoice', 'Bill (locked after save)'],
            ['proforma', 'Quotation (proforma)'],
          ]}
        />
        <BillSwitch value={l.bill} onChange={(bill) => p({ bill })} taxOnly={taxOnly} />
        {l.bill === 'gst' && !a.settings.gstin && l.kind === 'invoice' && (
          <Callout tone="warn" title="The company’s GST number is missing">
            Enter it in Settings, Company, before the first GST bill.
          </Callout>
        )}
        {l.kind === 'invoice' && <CreditHelp>Sending goods now, money later? This is a credit sale — save the bill with “Received now” 0.</CreditHelp>}
        <ReadWithAi kinds={['sale']} onRead={fillFrom} />
        <section>
          <StepRow n={1}>Buyer</StepRow>
          <ContactPicker
            kind="buyer"
            ai={ai}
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
          <StepRow n={2}>{l.bill === 'gst' ? 'Date & tax' : 'Date'}</StepRow>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[180px_200px_1fr]">
            <EntryDate label="Sale date" value={l.date} onChange={(date) => p({ date })} />
            <WhoField label="Sold by" value={l.staff} onChange={(staff) => p({ staff })} />
            {l.bill === 'gst' && (
              <Field label="GST on what?">
                <Segmented
                  value={l.scheme}
                  onChange={(scheme) => p({ scheme })}
                  options={[
                    ['margin', 'On our profit'],
                    ['full', 'On the full price'],
                  ]}
                />
              </Field>
            )}
          </div>
          {l.bill === 'gst' && (
            <div className="mt-3 grid gap-2 rounded-2xl bg-surface2 p-3 text-[12.5px] sm:grid-cols-2">
              <span className="sm:col-span-2">{l.scheme === 'margin' ? 'The GST is inside the price, only on our profit. The buyer cannot take it back.' : 'Type the price without GST; 18% goes on top. A GST dealer can take it back.'}</span>
              <span>
                <span className="text-muted">GST number of the buyer</span> <b className="font-mono">{l.buyer.gstin || 'none'}</b> {l.buyer.gstin && !gstinState && <Badge tone="neg">Looks wrong</Badge>}
              </span>
              <span>
                <span className="text-muted">Buyer in</span> <b>{pos}</b>: {S ? 'IGST 18%' : 'CGST 9% + SGST 9%'}
                <Info label="IGST or CGST + SGST?">Buyer in the same state: the GST is printed in two halves (CGST and SGST). Buyer in another state: one line, IGST. The amount is the same.</Info>
              </span>
              {l.scheme === 'full' && !l.buyer.gstin && <b className="text-warn sm:col-span-2">GST on the full price is for GST dealers. Add the buyer&apos;s GST number above.</b>}
            </div>
          )}
          {l.bill === 'normal' && <Hint className="mt-2">No GST is printed on this bill. The GST on our profit is still counted and has to be paid.</Hint>}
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
            SKU from the stock room
          </StepRow>
          <div className="flex gap-2" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), pickExact())}>
            <SearchInput value={d} onChange={f} placeholder="SKU, brand, model or serial / IMEI" className="flex-1" />
            <ScanButton onRead={pickExact} className="shrink-0" />
          </div>
          <ul className="scroll-thin mt-2 flex max-h-[min(420px,60dvh)] flex-col gap-1.5 overflow-y-auto rounded-2xl border border-line bg-surface2/40 p-1.5">
            {groups.map((x) => {
              if (x.units.length === 1) return unitRow(x.units[0], true);
              let picked = x.units.filter((q) => q.id in l.picked).length;
              let isOpen = openSku[x.key] ?? (picked > 0 || (!!d.trim() && x.units.length < 6));
              return (
                <li key={x.key} className={cx('shrink-0 overflow-hidden rounded-xl border bg-surface', picked ? 'border-brand' : 'border-line')}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpenSku({ ...openSku, [x.key]: !isOpen })} className="flex min-h-[60px] w-full items-center gap-2 px-3 py-2.5 text-left">
                    <SkuLine sku={x.sku} name={x.name} cat={x.cat} conds={x.conds} stock={x.units.length} right={<Badge tone={picked ? 'brand' : 'ok'} className="shrink-0">{picked ? `${picked} of ${x.units.length} picked` : `${x.units.length} in stock`}</Badge>} />
                    <ChevronDownIcon className={cx('h-4 w-4 shrink-0 text-muted transition', isOpen && 'rotate-180')} />
                  </button>
                  {isOpen && <ul className="flex flex-col gap-1 border-t border-line bg-surface2/50 p-1.5">{x.units.map((q) => unitRow(q))}</ul>}
                </li>
              );
            })}
            {!m.length && <li className="p-6 text-center text-[13px] text-muted">Nothing in stock fits.</li>}
          </ul>
          {!admin && g.some((x) => listOf(c.U(x.unit)).price > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
              {asking ? 'Type the price you want. Hawas or Rifan approves it, then the bill is made.' : `The price is the ${ownPrice === 'wholesale' ? 'wholesale' : 'retail'} price of today’s list.${g.some((x) => !locked(c.U(x.unit)) && listOf(c.U(x.unit)).price > 0) ? ' Between min and max you may choose, less needs an approval.' : ''}`}
              <Button size="sm" variant="ghost" onClick={() => (setAsking(!asking), asking && u((n) => ({ ...n, picked: Object.fromEntries(Object.keys(n.picked).map((id) => [id, startPrice(id)])) })))}>
                {asking ? 'Back to the list price' : 'Ask for a lower price'}
              </Button>
            </div>
          )}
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
          {l.kind === 'invoice' && (+l.exp > 0 || +l.comm > 0) && (
            <AccountField className="mt-3" label="Expenses paid by" use="expense" acct={l.expAcct} mode={l.expMode} onChange={(v) => p({ expAcct: v.acct, expMode: v.mode })} />
          )}
          {l.kind === 'invoice' && (
            <div className="mt-3">
              <PaymentFields
                label="Received now"
                from="in"
                amount={l.recvNow}
                acct={l.acct}
                mode={l.mode}
                refNo={l.ref}
                max={total}
                onChange={(e) =>
                  p({
                    ...(e.amount != null && {
                      recvNow: e.amount,
                    }),
                    ...(e.acct && { acct: e.acct, mode: e.mode }),
                    ...(e.ref != null && {
                      ref: e.ref,
                    }),
                  })
                }
              />
            </div>
          )}
        </section>
        <RemarksField remark={l.remark} remarkPrint={l.remarkPrint} onChange={p} label={l.kind === 'invoice' ? 'Remarks on the bill' : 'Remarks'} />
        {(low.length > 0 || mustAsk || (!costs && g.length > 0)) && l.kind === 'invoice' && (
          <div className={cx('rounded-2xl border p-3', low.length ? 'border-neg/40 bg-neg-soft' : 'border-line')}>
            {low.length > 0 && (
              <>
                <b className="text-[13px] text-neg">Below the minimum price (cost + {inr(minProfit)})</b>
                <ul className="mt-1 text-[12.5px]">
                  {low.map((x) => (
                    <li key={x.unit}>
                      {x.name} · {x.serial}: {inr(x.price)} — minimum {inr(x.floor)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Field label={low.length || mustAsk ? 'Reason' : 'Reason, if the price is below the minimum'} required={low.length > 0 || mustAsk} className="mt-2" hint={isAdmin(user) ? 'Kept on the bill and in the audit log' : 'Hawas or Rifan approves; the bill is made then'}>
              <Input value={floorReason} onChange={(e) => setFloorReason(e.target.value)} placeholder="Old model, no remote" />
            </Field>
          </div>
        )}
        {eway && l.kind === 'invoice' && (
          <Callout tone="warn" title="E-way bill needed">
            Goods worth {inr(total)} are above {inr(+a.settings.ewayAbove || 50000)}. Make the e-way bill before they move (for example to Chennai).
          </Callout>
        )}
        <Panel>
          <DefList
            className="bg-surface"
            rows={[
              ...(onTop
                ? [
                    ['Price', inr(_)],
                    [`+ ${S ? 'IGST' : 'CGST + SGST'} 18%`, inr(top)],
                  ]
                : []),
              ['Bill total', inr(total), true],
              ...(costs
                ? [
                    ['− Purchase price', inr(y)],
                    ['− Sale expenses + commission', inr((+l.exp || 0) + (+l.comm || 0))],
                    ['= Profit', <span className={b < 0 ? 'text-neg' : 'text-pos'}>{inr(b)}</span>, true],
                    [onTop ? 'GST, paid by the buyer on top' : <span key="g">GST to pay on this profit<Info>The profit has 18% GST inside it: profit × 18 ÷ 118. It is paid to the government every month.</Info></span>, inr(onTop ? top : marginGst)],
                    ['Profit after GST', <span className={b - marginGst < 0 ? 'text-neg' : 'text-pos'}>{inr(b - marginGst)}</span>, true],
                    ...(minProfit > 0 ? [['Minimum profit', `${inr(minProfit)} for each item`]] : []),
                  ]
                : []),
            ]}
          />
        </Panel>
      </div>
    </Modal>
  );
}
/** Under the price of an item: where it comes from, and what the list says beside it. */
function PriceNote({ list, admin, own, asking, onList }) {
  if (!(list.price > 0)) return <span className="text-[11.5px] text-warn">No price in the list. Type it</span>;
  const retail = rangeText(list.retailMin, list.retail);
  const whole = rangeText(list.wholesaleMin, list.wholesale);
  const [name, mine, other] = list.kind === 'wholesale' ? ['Wholesale', whole, retail && ` · retail ${retail}`] : ['Retail', retail, whole && ` · wholesale ${whole}`];
  if (own)
    return (
      <span className="text-[11.5px] text-warn">
        {name} {mine}
        {admin && other}{' '}
        <button type="button" className="font-semibold text-brand underline" onClick={onList}>
          Use the list
        </button>
      </span>
    );
  const fixed = !admin && !asking && list.low >= list.price;
  return <span className="text-[11.5px] text-muted">{list.low < list.price ? `${name} ${mine}` : `${name}${admin ? '' : ' price'}${fixed ? ', fixed' : ''}`}{other || (admin && list.kind === 'retail' ? ', no wholesale price' : '')}</span>;
}
/** Big switch at the top of every sale: GST bill or Normal bill. */
function BillSwitch({ value, onChange, taxOnly }) {
  let options = [
    ['gst', 'GST bill', 'GST is printed'],
    ...(taxOnly ? [] : [['normal', 'Normal bill', 'Without GST lines']]),
  ];
  return (
    <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))` }} role="radiogroup" aria-label="Bill type">
      {options.map(([k, label, sub]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={cx('rounded-2xl border-2 px-4 py-3.5 text-left transition', value === k ? 'border-brand bg-brand text-brand-ink shadow-card' : 'border-line bg-surface hover:border-brand/50')}
        >
          <span className="block font-display text-[18px] font-extrabold leading-tight">{label}</span>
          <span className={cx('block text-[12px]', value === k ? 'opacity-85' : 'text-muted')}>{sub}</span>
        </button>
      ))}
    </div>
  );
}
/** Which paper for which situation — staff mix these up. */
function CreditHelp({ children }) {
  return (
    <details className="rounded-2xl border border-line bg-surface2/60 px-3.5 py-2.5 text-[12.5px]">
      <summary className="cursor-pointer font-semibold text-brand">{children || 'Credit sale or credit note?'}</summary>
      <ul className="mt-2 flex flex-col gap-1.5">
        <li>
          <b>Money comes later</b>: save the bill with “Received now” 0. No credit note.
        </li>
        <li>
          <b>Price not fixed yet</b>: Stock room, “Send to dealer”. Make the bill when the price is agreed.
        </li>
        <li>
          <b>Price reduced after the bill</b>: credit note. The item stays sold.
        </li>
        <li>
          <b>Goods come back</b>: sales return. The item goes back into stock.
        </li>
      </ul>
    </details>
  );
}
function SaleDetail({ id, onClose }) {
  const openRef = useOpenRef();
  let { c: n, S: r, act, user } = useStore();
  let change = useChange();
  let del = useRemove('sales', { onDone: onClose });
  let delNote = useRemove('notes');
  let [remarking, setRemarking] = useState('');
  let [shipping, setShipping] = useState(false);
  let [retype, setRetype] = useState(false);
  let [sharing, setSharing] = useState(false);
  let o = useNavigate();
  let [s, c] = useState(false);
  let [d, f] = useState(null);
  let [p, m] = useState(null);
  let h = n.SL(id);
  let [ewayOpen, setEwayOpen] = useState(false);
  let [asReturn, setAsReturn] = useState(null);
  if (!h) {
    return null;
  }
  let g = n.notesOf(h.id);
  let _ = n.C(h.contact);
  let y = n.saleDue(h);
  let st = n.saleState(h);
  let x = n.saleInter(h);
  let gstNow = n.gstNet(h);
  let value = n.saleTotal(h);
  let S = r.pay.filter((e) => e.doc === h.id);
  let C = can(user, 'sales', 'full');
  let w = st.stage === 'confirmed' ? 0 : st.stage === 'shipped' ? 1 : 2;
  let no = n.billNo(h.id);
  let T = `${r.settings.brand} — Bill ${no}\nDate ${fmtDate(h.date)}\n${h.lines.map((e) => `${n.uname(n.U(e.unit))} (${n.U(e.unit).serial}) ${inr(e.price)}`).join('\n')}\nTotal ${inr(n.saleNet(h))}\nReceived ${inr(n.docPaid(h.id))}\nBalance ${inr(y)}${h.remark && h.remarkPrint !== false ? `\nRemarks: ${h.remark}` : ''}\nUPI: ${r.settings.upi}`;
  return (
    <Modal
      open
      onClose={onClose}
      title={no}
      sub={[fmtDate(h.date), _.name, _.phone || 'no mobile'].join(' · ')}
      badge={
        <>
          <SaleStatus s={h} />
          {h.status !== 'cancelled' && seesDues(user) && <PayStatus status={n.salePay(h)} />}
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
            <MoreActions>
            <Button variant="ghost" icon={BanIcon} onClick={() => del.ask(h.id)} className="mr-auto text-neg">
              Cancel
            </Button>
            <SharePdfButton kind="sale" id={h.id} phone={_.phone} text={T} />
            {can(user, 'returns') && <>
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
                          >
              Debit note
            </Button>
            </>}
            <Button
              variant="secondary"
              icon={FileTextIcon}
              onClick={() => o(`/docs?open=${encodeURIComponent(`INV:${h.id}`)}`)}
            >
              Print the bill
            </Button>
            <Button variant="secondary" icon={Share2Icon} onClick={() => setSharing(true)}>
              Share bill
            </Button>
            <Button variant="ghost" icon={ArrowLeftRightIcon} onClick={() => setRetype(true)}>
              {h.tax === 'bos' ? 'Change to GST bill' : 'Change to Normal bill'}
            </Button>
            </MoreActions>
            {y > 0 && (
              <Button variant="secondary" icon={IndianRupeeIcon} onClick={() => c(true)}>
                Record payment
              </Button>
            )}
            {h.status === 'confirmed' && (
              <Button
                icon={TruckIcon}
                onClick={() => setShipping(true)}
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
            {needsEway(r, value) && h.eway !== 'NA' && (
              <Callout
                tone={h.eway ? 'ok' : 'warn'}
                title={h.eway ? `E-way bill ${h.eway}` : 'E-way bill needed'}
                action={
                  C && (
                    <Button size="sm" variant="secondary" onClick={() => setEwayOpen(true)}>
                      {h.eway ? 'Change' : 'Enter number'}
                    </Button>
                  )
                }
              >
                {h.eway ? 'Printed on the bill and the challan.' : `Goods worth ${inr(value)} — make it on ewaybillgst.gov.in before they move.`}
              </Callout>
            )}
            {h.floor && (
              <Callout tone="info" title="Sold below the minimum price">
                {h.floor.reason} · approved by {n.userName(h.floor.approvedBy)}
              </Callout>
            )}
            <Steps steps={['Confirmed', 'Shipped', 'Delivered']} reached={w} />
            <div className={cx('flex flex-wrap items-center gap-2 text-[12.5px] text-muted', !seesDues(user) && 'hidden')}>
              Payment: <PayStatus status={st.pay} />
              {st.pay === 'Refund due' && <span>{inr(st.refundDue)} received more than the net value — refund it or keep it as advance.</span>}
            </div>
          </div>
        )}
        <RemarkLine rec={h} onEdit={C ? () => setRemarking('remark') : null} />
        {h.challan && <RemarkLine rec={h} field="challanRemark" label="Remarks on the delivery challan" onEdit={C ? () => setRemarking('challanRemark') : null} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <DefList
            rows={[
              ['Bill total', inr(n.saleTotal(h)), true],
              ...(g.length
                ? [
                    ['Reductions and additions', inr(n.debitsOf(h.id) - n.creditsOf(h.id))],
                    ['After that', inr(n.saleNet(h)), true],
                  ]
                : []),
              ['Counts in', <PeriodTag rec={h} />],
              ...(h.staff ? [['Sold by', n.staffName(h.staff)]] : []),
              ...(no !== h.id ? [['Number in this system', h.id]] : []),
              ...(seesDues(user)
                ? [
                    ['Received', inr(n.docPaid(h.id))],
                    ['Due', <span className={y ? 'text-neg' : ''}>{inr(y)}</span>],
                  ]
                : []),
              ['Sent', h.shippedOn ? fmtDate(h.shippedOn) + (h.challan ? ` · ${h.challan}` : '') : '—'],
              ['Delivered', h.deliveredOn ? fmtDate(h.deliveredOn) : '—'],
            ]}
          />
          <DefList
            rows={[
              ...(seesCost(user)
                ? [
                    ['Purchase price', inr(n.saleCost(h))],
                    ['Delivery + commission', inr(h.exp + h.comm)],
                    ['Profit', <Money v={n.saleProfit(h)} />, true],
                    ...(h.tax !== 'full' ? [['Profit after GST', <Money v={n.saleProfit(h) - gstNow} />]] : []),
                  ]
                : []),
              ['Bill type', TAX_LABELS[h.tax]],
              ...(h.tax === 'full' || seesCost(user) ? [[h.tax === 'full' ? 'GST 18% on the price' : <span key="g">GST to pay on this profit<Info>The profit has 18% GST inside it: profit × 18 ÷ 118. It is paid to the government every month.</Info></span>, inr(gstNow)]] : []),
              ...(h.tax === 'bos' ? [] : [['Buyer in', `${n.posOf(h)} (${x ? 'IGST' : 'CGST + SGST'})`]]),
            ]}
          />
        </div>
        <EnteredBy rec={h} />
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Items</h3>
          <DataTable
            dense
            rows={h.lines}
            onRow={(e) => openRef(e.unit)}
            hide={seesCost(user) ? [] : ['cost', 'p']}
            rowKey={(e) => e.unit}
            columns={[
              {
                key: 'item',
                label: 'SKU',
                mobile: 'title',
                render: (e) => (
                  <div>
                    <b className="font-mono">{n.U(e.unit).sku || n.uname(n.U(e.unit))}</b> {n.isReturned(h, e) && <Badge tone="muted">Returned</Badge>}{' '}
                    {e.hold && <Badge tone="warn">On hold{e.holdNote ? ` · ${e.holdNote}` : ''}</Badge>}
                    <div className="text-[12.5px] font-normal text-muted">{n.uname(n.U(e.unit))}</div>
                  </div>
                ),
              },
              {
                key: 'serial',
                label: 'Serial / IMEI',
                mobile: 'sub',
                render: (e) => <SerialTag unit={n.U(e.unit)} />,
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
            <h3 className="mb-2 text-[13.5px] font-bold">Changes after the bill</h3>
            <DataTable
              dense
              rows={g}
              onRow={(e) => openRef(e.id)}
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
                        {e.kind === 'credit' && !e.units?.length && n.saleNet(h) <= 0.5 && (
                          <Button size="sm" variant="soft" icon={Undo2Icon} onClick={() => setAsReturn(e)}>
                            Goods came back
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" icon={BanIcon} className="text-neg" onClick={() => delNote.ask(e.id)}>
                          {delNote.word}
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
          <h3 className="mb-2 text-[13.5px] font-bold">Files of this sale</h3>
          <FilesPanel sale={h.id} empty="Courier slip, payment screenshot, photos… any time." />
        </div>
        <div>
          <h3 className="mb-2 text-[13.5px] font-bold">Payments received</h3>
          <DataTable
            dense
            rows={S}
            onRow={(e) => openRef(e.rcpt || e.id)}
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
                label: 'Received in',
                render: (e) => `${n.acctOf(e)}${e.ref ? ` · ${e.ref}` : ''}`,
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
        title={`Money received for ${no}`}
        from="in"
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
        hint="Only a note for you: it is not counted as late."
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
      {del.ui}
      {delNote.ui}
      {remarking && <RemarkSheet collection="sales" rec={h} field={remarking} title={remarking === 'remark' ? 'Remarks on the bill' : 'Remarks on the challan'} onClose={() => setRemarking('')} />}
      {shipping && <ShipSheet sale={h} onClose={() => setShipping(false)} />}
      <PromptDialog
        open={ewayOpen}
        onClose={() => setEwayOpen(false)}
        title="E-way bill number"
        label="12 digits (type NA if it is not needed)"
        initial={h.eway || ''}
        onOk={(no) => act((e) => setEway(e, { sale: h.id, no: no.trim().toUpperCase() }), { action: 'E-way bill number', ref: h.id, detail: no }, 'Saved') && setEwayOpen(false)}
      />
      {asReturn && (
        <Sheet
          open
          onClose={() => setAsReturn(null)}
          title={`${asReturn.id}: did the goods come back?`}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => act((e) => confirmPriceNote(e, asReturn.id), { action: 'Confirmed: price reduction', ref: asReturn.id }, 'Marked as a real price reduction') && setAsReturn(null)}
              >
                No, only the price was reduced
              </Button>
              <Button onClick={() => change('convertNote', { id: asReturn.id, reason: 'Goods came back — changed to a sales return' }, { ref: asReturn.id, okMessage: 'Sales return made · the unit is back in stock' }) && setAsReturn(null)}>Yes, make it a sales return</Button>
            </>
          }
        >
          <p className="text-[13px]">
            This credit note covers the whole bill, but the unit is still “sold”. If the goods came back, it is changed to a sales return: the unit goes to stock, and cost and profit are reversed.
          </p>
        </Sheet>
      )}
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
  let [notPending, setNotPending] = useState(false);
  if (mode === 'return') {
    return <SalesReturnForm s={e} onClose={onClose} />;
  }
  let l = kind === 'credit' ? 'Credit note' : 'Debit note';
  let net = i.saleNet(e) + (note && note.kind === 'credit' ? note.amount : 0);
  let full = kind === 'credit' && +s.amount >= net - 0.5 && +s.amount > 0;
  let due = i.saleDue(e);
  let blockPending = kind === 'credit' && !note && due > 0.5 && !notPending;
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
          <Button onClick={save} disabled={blockPending || (full && !note && s.purpose !== 'price')}>
            {note ? 'Save change' : `Save ${l.toLowerCase()}`}
          </Button>
        </>
      }
    >
      {kind === 'credit' && !note && (
        <div className="mb-3 flex flex-col gap-2">
          {due > 0.5 && (
            <div className="rounded-xl border border-warn/40 bg-warn-soft p-3 text-[13px]">
              <b className="text-warn">{inr(due)} is not paid yet. Is the payment only pending?</b>
              <p className="mt-0.5">Then you don&apos;t need a credit note — the bill already shows “Payment due”.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={onClose}>
                  Yes, only pending
                </Button>
                <Button size="sm" variant={notPending ? 'ok' : 'soft'} onClick={() => setNotPending(true)}>
                  No, the price is reduced
                </Button>
                <Button size="sm" variant="soft" onClick={() => setMode('return')}>
                  No, the goods came back
                </Button>
              </div>
            </div>
          )}
          <CreditHelp />
        </div>
      )}
      <Callout tone="info">
        {'The bill itself is not changed. '}
        {kind === 'credit'
          ? 'A credit note reduces what the buyer owes, for example a discount.'
          : 'A debit note increases what the buyer owes.'}
      </Callout>
      <div className="mt-3 grid gap-3">
        <Field label="Amount" hint={kind === 'credit' ? `The bill is now ${inr(net)}` : ''}>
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
            <b className="text-warn">This takes off the whole bill. What happened?</b>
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
        <EntryDate value={s.date} onChange={(date) => c({ ...s, date })} />
      </div>
    </Sheet>
  );
}
/** Converting a proforma: which bill is it? The number series cannot be changed later without approval. */
function TaxConfirm({ tax, taxOnly, total, onClose, onPick, low, admin }) {
  let [reason, setReason] = useState('');
  let options = [
    ['margin', 'GST bill, on our profit', 'GST is inside the price'],
    ['full', 'GST bill, on the full price', '18% goes on top of the price'],
    ...(taxOnly ? [] : [['bos', 'Normal bill', 'Without GST lines']]),
  ];
  let blocked = low.length > 0 && (!admin || reason.trim().length < 4);
  return (
    <Sheet open onClose={onClose} title="Which bill?">
      <p className="text-[13px] text-muted">Total {inr(total)}. After saving, the bill is locked.</p>
      {low.length > 0 && (
        <div className="mt-3 rounded-xl border border-neg/40 bg-neg-soft p-3 text-[12.5px]">
          <b className="text-neg">Below the minimum price: {low.map((x) => `${x.serial} (min ${inr(x.floor)})`).join(', ')}</b>
          {admin ? (
            <Field label="Reason" required className="mt-2">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          ) : (
            <p className="mt-1">Make it as a new sale and send it for approval, or ask Hawas / Rifan to convert it.</p>
          )}
        </div>
      )}
      <div className="mt-3 grid gap-2">
        {options.map(([k, label, sub]) => (
          <button
            key={k}
            type="button"
            disabled={blocked}
            onClick={() => onPick(k, reason)}
            className={cx('rounded-2xl border-2 p-4 text-left transition enabled:hover:border-brand disabled:opacity-50', tax === k ? 'border-brand bg-brand-soft/50' : 'border-line')}
          >
            <b className="block text-[15px]">{label}</b>
            <span className="text-[12.5px] text-muted">{sub}</span>
          </button>
        ))}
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
      title="Wrong kind of bill"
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
        This bill is cancelled with your reason and a new bill with a new number is made. The payments move to the new bill.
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
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Saved as the wrong type by mistake" />
        </Field>
      </div>
    </Sheet>
  );
}
export function SalesReturnForm({ s: e, onClose }) {
  let { S, c: i, act, user } = useStore();
  let open = e.lines.filter((t) => !i.isReturned(e, t));
  let [f, setF] = useState({
    units: open.length === 1 ? { [open[0].unit]: 'good' } : {},
    reason: '',
    date: TODAY,
    refundMode: 'adjust',
    refund: '',
    ...startVia(S, user, 'out'),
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
                    refund: f.refundMode === 'adjust' ? { mode: 'adjust', amount: 0 } : { acct: f.acct, mode: f.mode, amount: +f.refund || canRefund },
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
              ['money', 'Refund the money'],
            ]}
          />
        </Field>
        {f.refundMode !== 'adjust' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Refund amount">
              <Input type="number" inputMode="decimal" value={f.refund} placeholder={String(Math.round(canRefund))} onChange={(x) => setF({ ...f, refund: x.target.value })} />
            </Field>
            <AccountField label="Paid by" use="out" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
          </div>
        )}
        <Field label="Reason (prints on the return)">
          <Input value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} placeholder="Cooling issue" />
        </Field>
        <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
      </div>
    </Sheet>
  );
}
function ProformaDetail({ id, onClose, onConverted }) {
  let { c: r, S, act, user } = useStore();
  let [askTax, setAskTax] = useState(false);
  let [editing, setEditing] = useState(false);
  let del = useRemove('proformas', { onDone: onClose });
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
      sub={`Quotation · ${fmtDate(s.date)} · ${r.C(s.contact).name}`}
      badge={
        <Badge tone={s.status === 'draft' ? 'accent' : 'ok'}>
          {s.status === 'draft' ? 'Draft · editable' : `Bill made: ${r.billNo(s.invoice)}`}
        </Badge>
      }
      footer={
        s.status === 'draft' &&
        can(user, 'sales', 'full') && (
          <>
            <Button variant="ghost" className="mr-auto text-neg" onClick={() => del.ask(s.id)}>
              Delete
            </Button>
            <Button variant="secondary" icon={PencilIcon} onClick={() => setEditing(true)}>
              Edit prices
            </Button>
            <Button variant="ok" icon={CircleArrowRightIcon} disabled={!l} onClick={() => setAskTax(true)}>
              Make the bill
            </Button>
            {askTax && (
              <TaxConfirm
                tax={s.tax}
                taxOnly={user.role === 'billing'}
                total={s.lines.reduce((a, x) => a + x.price, 0)}
                low={belowFloor(S, { lines: s.lines.map((x) => ({ unit: x.unit, price: x.base ?? x.price })), tax: 'margin' })}
                admin={isAdmin(user)}
                onClose={() => setAskTax(false)}
                onPick={(tax, floorReason) => {
                  let e = '';
                  setAskTax(false);
                  if (
                    act(
                      (t) => {
                        let pf = t.proformas.find((x) => x.id === s.id);
                        // the quoted price is before tax: switch the lines to the chosen bill type
                        pf.lines = pf.lines.map((x) => ({ unit: x.unit, price: x.base ?? x.price, ...(tax === 'full' ? { base: x.base ?? x.price } : {}) }));
                        pf.tax = tax;
                        e = convertProforma(t, s.id, user.id, TODAY, { byAdmin: isAdmin(user), floorReason });
                      },
                      { action: 'Converted proforma to invoice', ref: s.id, detail: TAX_LABELS[tax] },
                      'Bill saved'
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
            label: 'SKU',
            mobile: 'title',
            render: (e) => (
              <span>
                <b className="font-mono">{r.U(e.unit).sku || r.uname(r.U(e.unit))}</b>
                <span className="block text-[12.5px] font-normal text-muted">{r.uname(r.U(e.unit))}</span>
              </span>
            ),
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
      {editing && <ProformaPrices s={s} onClose={() => setEditing(false)} />}
      {del.ui}
    </Modal>
  );
}
function ProformaPrices({ s, onClose }) {
  let { c, act, user } = useStore();
  let [lines, setLines] = useState(() => s.lines.map((x) => ({ unit: x.unit, price: String(x.base ?? x.price) })));
  let [note, setNote] = useState(s.note || '');
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Edit ${s.id}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act((t) => createProforma(t, { id: s.id, date: s.date, buyer: { ...c.C(s.contact) }, tax: s.tax, gstOnTop: true, lines, note, byAdmin: isAdmin(user) }, user.id), { action: 'Edited proforma', ref: s.id }, 'Proforma updated') && onClose()
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {lines.map((x, i) => (
          <Field key={x.unit} label={`${c.uname(c.U(x.unit))} · ${c.U(x.unit)?.serial}`}>
            <div className="flex gap-2">
              <Input type="number" value={x.price} onChange={(e) => setLines(lines.map((y, n) => (n === i ? { ...y, price: e.target.value } : y)))} />
              {lines.length > 1 && (
                <Button variant="ghost" size="icon" icon={BanIcon} aria-label="Remove unit" onClick={() => setLines(lines.filter((_, n) => n !== i))} />
              )}
            </div>
          </Field>
        ))}
        <Field label="Note">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}
export function SalesPage() {
  let { c: e, S: t, user, month, taxOk } = useStore();
  let [a, o] = useFilterParam('all');
  let [s, c] = useState('');
  let [l, u] = useState('all');
  let [by, setBy] = useState('');
  let [who, setWho] = useState('');
  let [d, f] = useState('');
  let [p, m] = useState(false);
  let { isNew, setNew, openId, setOpenId, preset } = useOpenParams();
  let del = useRemove('sales');
  let delPf = useRemove('proformas');
  let x = e
    .sales()
    .filter((t) => taxOk(t) && periodMatch(e, month, l, t) && (!by || e.enteredBy(t) === by) && (!who || t.staff === who || t.lines.some((x) => e.P(e.U(x.unit)?.pb)?.staff === who)))
    .sort((e, t) => t.date.localeCompare(e.date));
  let S = (t.proformas || []).filter((p) => !p.deleted).sort((e, t) => t.date.localeCompare(e.date));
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
            pick={delPf.pick}
            exportName="proformas"
            onRow={(e) => f(e.id)}
            empty="No quotation yet"
            columns={[
              {
                key: 'id',
                label: 'Quotation',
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
                    {e.status === 'draft' ? 'Draft' : 'Bill made'}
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
            ['all', 'Back to the bills'],
            ['proforma', 'Quotations', S.length],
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
      e.billNo(t.id),
      e.C(t.contact).name,
      e.C(t.contact).phone,
      t.remark,
      ...t.lines.map((t) => `${e.uname(e.U(t.unit))} ${e.U(t.unit)?.serial} ${e.U(t.unit)?.tempId || ''} ${e.skuWords(e.U(t.unit))}`),
    ])
  );
  let T = (e) => w.reduce((t, n) => t + e(n), 0);
  return (
    <>
      <PageHeader
        title="Sales"
        sub={`What we sold.${nextSaleName(t) ? ` The next bill is ${nextSaleName(t)}.` : ''}`}
        actions={
          <>
            {seesCost(user) && <Button
              variant="secondary"
              icon={DownloadIcon}
              onClick={() =>
                downloadExcel('marcx-sales', [
                  [
                    'Bill',
                    'Date',
                    'Buyer',
                    'Phone',
                    'Items',
                    'Net value',
                    'Cost',
                    'Profit',
                    'GST (after notes)',
                    'Received',
                    'Due',
                    'Status',
                  ],
                  ...w.map((t) => [
                    e.billNo(t.id),
                    t.date,
                    e.C(t.contact).name,
                    e.C(t.contact).phone,
                    t.lines.map((t) => e.uname(e.U(t.unit))).join(' | '),
                    e.saleNet(t),
                    Math.round(e.saleCost(t)),
                    Math.round(e.saleProfit(t)),
                    Math.round(e.gstNet(t)),
                    e.docPaid(t.id),
                    e.saleDue(t),
                    t.status,
                  ]),
                ])
              }
              className="hidden sm:inline-flex"
            >
              Excel, all details
            </Button>}
            {can(user, 'sales', 'full') && canAdd(user, 'sales') && (
              <Button variant="secondary" icon={FilePenLineIcon} onClick={() => m(true)} className="hidden sm:inline-flex">
                Quotation
              </Button>
            )}
            {canAdd(user, 'sales') && (
              <Button variant="ok" icon={PlusIcon} onClick={() => setNew(true)}>
                New sale
              </Button>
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
              placeholder="Bill number (MRC-…), buyer, phone, model, IMEI"
              className="flex-1"
            />
            <PeriodFilter value={l} onChange={u} className="sm:w-60" />
            {user.role !== 'staff' && <Select aria-label="Staff" value={who} onChange={(e) => setWho(e.target.value)} options={[['', 'All staff'], ...t.staff.map((x) => [x.id, x.name])]} className="sm:w-40" />}
            {user.role !== 'staff' && <ByFilter rows={t.sales} value={by} onChange={setBy} className="sm:w-48" />}
          </div>
          <Tabs
            value={a}
            onChange={o}
            items={[
              ['all', 'All', C.all.length],
              ['proforma', 'Quotations', S.filter((e) => e.status === 'draft').length],
              ['confirmed', 'Confirmed', C.confirmed.length],
              ['shipped', 'Sent', C.shipped.length],
              ['delivered', 'Delivered', C.delivered.length],
              ...(seesDues(user) ? [['due', 'Payment due', C.due.length, 'neg']] : []),
              ['cancelled', 'Cancelled', C.cancelled.length],
            ]}
          />
          <DataTable
            rows={w}
            pick={del.pick}
            exportName="sales"
            hide={[...(seesCost(user) ? [] : ['cost', 'profit', 'gst']), ...(seesDues(user) ? [] : ['recv', 'due'])]}
            onRow={(e) => setOpenId(e.id)}
            empty="No sales here"
            columns={[
              {
                key: 'id',
                label: 'Bill',
                mobile: 'sub',
                render: (t) => <span className="whitespace-nowrap font-semibold text-brand">{e.billNo(t.id)}</span>,
              },
              {
                key: 'date',
                label: 'Sale date',
                mobile: 'sub',
                render: (e) => (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap md:flex-col md:items-start md:gap-1">
                    {fmtDate(e.date)} <PeriodTag rec={e} />
                  </span>
                ),
              },
              {
                key: 'to',
                label: 'Sold to',
                render: (t) => (
                  <span className="block md:min-w-[110px]">
                    <b>{e.C(t.contact).name}</b>
                    {e.enteredBy(t) && <span className="block text-[12px] text-muted">Entered by {e.enteredBy(t)}</span>}
                  </span>
                ),
              },
              {
                key: 'items',
                label: 'Items',
                mobile: 'title',
                render: (t) => (
                  <span className="line-clamp-1 max-w-[240px] md:line-clamp-2 md:min-w-[130px]">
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
                    {t.tax === 'bos' && <span className="ml-1 text-[10px] font-bold text-muted">Normal</span>}
                  </span>
                ),
              },
              {
                key: 'cost',
                label: 'Bought for',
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
                label: 'GST to pay',
                num: true,
                render: (t) => <span className="text-muted">{inr(e.gstNet(t))}</span>,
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
                    {t.status !== 'cancelled' && seesDues(user) && <PayStatus status={e.salePay(t)} />}
                  </span>
                ),
              },
            ]}
            foot={[
              `${w.length} bills`,
              '',
              '',
              '',
              inr(T(e.saleNet)),
              inr(T(e.saleCost)),
              <Money key="p" v={T(e.saleProfit)} />,
              inr(T((t) => e.gstNet(t))),
              inr(T((t) => e.docPaid(t.id))),
              inr(T(e.saleDue)),
              '',
            ]}
            footMobile={
              <div className="flex justify-between gap-2">
                <span>
                  {w.length}
                  {' bills'}
                </span>
                <span className="num">
                  {'Total '}
                  {inr(T(e.saleTotal))}
                  {seesCost(user) && (
                    <>
                      {' · Profit '}
                      <Money v={T(e.saleProfit)} />
                    </>
                  )}
                </span>
              </div>
            }
          />
          {seesCost(user) && <Hint>“GST to pay” is the GST that is inside our profit on that bill (profit × 18 ÷ 118), or 18% of the price when the GST was put on top.</Hint>}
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
        title="Quotations"
        sub="Prices given to a buyer. They can be changed until the bill is made."
        actions={
          can(user, 'sales', 'full') && (
            <>
              <Button variant="secondary" icon={FilePenLineIcon} onClick={() => setNewPf(true)}>
                New quotation
              </Button>
              <Button variant="ok" icon={PlusIcon} onClick={() => setNew(true)}>
                New sale
              </Button>
            </>
          )
        }
      />
      {children}
    </>
  );
}
/** Ship a sale: the delivery challan is made, with its own remarks. */
function ShipSheet({ sale, onClose }) {
  let { act } = useStore();
  let [f, setF] = useState({ remark: sale.remark || '', remarkPrint: sale.remarkPrint !== false });
  return (
    <Sheet
      open
      onClose={onClose}
      title="Mark as sent"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={TruckIcon} onClick={() => act((e) => shipSale(e, sale.id, TODAY, { challanRemark: f.remark, challanRemarkPrint: f.remarkPrint }), { action: 'Marked shipped', ref: sale.id }, 'Marked shipped · delivery challan made') && onClose()}>
            Mark shipped
          </Button>
        </>
      }
    >
      <RemarksField label="Remarks on the delivery challan" {...f} onChange={(x) => setF({ ...f, ...x })} />
    </Sheet>
  );
}
