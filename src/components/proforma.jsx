// Proforma invoice: the form, the page of one proforma, "Receive advance", "Convert to invoice" and the list on the Sales page.
import { BanknoteIcon, CalendarClockIcon, CircleArrowRightIcon, DownloadIcon, MailIcon, MessageCircleIcon, PencilIcon, PlusIcon, Trash2Icon, UnlockIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { canAdd, isAdmin, isOwner, priceShown, seesCost } from '../lib/access.js';
import { belowFloor } from '../lib/actions.js';
import { TODAY, addDays, fmtDate, fmtDateTime, inr, waLink } from '../lib/format.js';
import { holdsNow, openQty, pfState } from '../lib/holds.js';
import { textMatch } from '../lib/hooks.js';
import { listPrice } from '../lib/prices.js';
import { PF_STATES, cancelProforma, convertProforma, extendProforma, markSent, offered, pfAdvance, pfOpen, pfTotal, pieces, receiveAdvance, refundAdvance, releaseHold, saveProforma, validDays } from '../lib/proforma.js';
import { useStore } from '../store.jsx';
import { api, downloadPdf } from '../sync/client.js';
import { ByFilter, EnteredBy, EntryDate } from './entry.jsx';
import { AccountField, startVia } from './money.jsx';
import { useRemove } from './remove.jsx';
import { ContactPicker, StepRow } from './shared.jsx';
import { SkuPicker } from './skupicker.jsx';
import { TAX_LABELS } from './status.jsx';
import { Badge, Button, Callout, Card, DataTable, DefList, Field, Hint, Input, Modal, SearchInput, Segmented, Select, Sheet, Textarea, cx } from './ui.jsx';

const rid = () => `L${Math.random().toString(36).slice(2, 9)}`;
const num = (v) => +v || 0;
const itemName = (S, id) => {
  const i = S.items.find((x) => x.id === id);
  return i ? `${i.brand} ${i.model}` : '';
};
/** Free pieces of a SKU: in stock and not promised to somebody else. */
function useFree(own = '') {
  const { S, c } = useStore();
  return (item) => S.units.filter((u) => u.item === item && u.status === 'in_stock' && (!c.onHold(u) || c.onHold(u) === own));
}

// ---- the form ------------------------------------------------------------------------------------------------------
const fresh = () => ({ key: rid(), item: '', units: [], qty: '1', price: '', disc: '' });

export function ProformaForm({ pf, onClose, onSaved }) {
  const { S, c, act, user } = useStore();
  const admin = isAdmin(user);
  const taxOnly = user.role === 'billing';
  const free = useFree(pf?.id);
  const [f, setF] = useState(() =>
    pf
      ? { buyer: { ...c.C(pf.contact), type: 'dealer', _filled: pf.contact, use: pf.contact }, tax: pf.tax, date: pf.date, validUntil: pf.validUntil || '', delivery: pf.delivery || '', note: pf.note || '', lines: pf.lines.map((l) => ({ key: l.key || l.unit, item: l.item || c.U(l.unit)?.item, unit: l.unit || '', units: [], qty: String(l.unit ? 1 : l.qty), price: String(offered(l)), disc: l.disc ? String(l.disc) : '', billed: (l.used || []).length })) }
      : { buyer: { phone: '', type: 'dealer' }, tax: taxOnly ? 'margin' : '', date: TODAY, validUntil: addDays(TODAY, validDays(S.settings)), delivery: '', note: '', lines: [fresh()] }
  );
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const line = (key, x) => set({ lines: f.lines.map((l) => (l.key === key ? { ...l, ...x } : l)) });
  const full = f.tax === 'full';
  const ask = (item) => {
    const p = listPrice(S, { item, cond: 'Used' }, { admin, team: user.team, shown: priceShown(user) || 'retail' });
    return p.price > 0 ? String(full ? Math.round((p.price / 1.18) * 100) / 100 : p.price) : '';
  };
  const each = (l) => Math.max(0, num(l.price) - num(l.disc)) * (full ? 1.18 : 1);
  const count = (l) => (l.unit ? 1 : Math.max(num(l.qty), l.units.length));
  const total = f.lines.reduce((a, l) => a + each(l) * count(l), 0);
  const short = f.lines.filter((l) => l.item && !l.unit).map((l) => ({ l, have: free(l.item).length, need: count(l) - (l.billed || 0) })).filter((x) => x.need > x.have);
  const payload = {
    ...(pf ? { id: pf.id } : {}),
    ...f,
    byAdmin: admin,
    // ticked serial numbers become lines of their own, the rest stays "any unit of this SKU"
    lines: f.lines.filter((l) => l.item).flatMap((l) => (l.unit ? [{ ...l }] : [...l.units.map((unit, i) => ({ ...l, key: i || pf ? rid() : l.key, unit, qty: 1 })), ...(count(l) > l.units.length ? [{ ...l, key: l.units.length ? rid() : l.key, qty: count(l) - l.units.length }] : [])])),
  };
  const save = async () => {
    let id = '';
    const ok = await act(
      (s) => (id = saveProforma(s, payload, user.id)),
      { action: pf ? 'Edited proforma' : 'Created proforma', ref: pf?.id, detail: `${payload.lines.reduce((a, l) => a + num(l.qty), 0)} item(s) · ${inr(total)}` },
      pf ? 'Proforma saved' : 'Proforma saved. The items are on hold',
      {
        undo: false,
        ask: {
          title: pf ? `Change ${pf.id}?` : `Make a proforma for ${inr(total)}?`,
          lines: [['Customer', f.buyer.name || ''], ...payload.lines.slice(0, 8).map((l) => [`${num(l.qty)} × ${itemName(S, l.item)}`, inr(each(l) * num(l.qty))]), ['Valid until', fmtDate(f.validUntil)]],
          text: 'The items are kept on hold for this customer. No sale, no profit and no GST yet.',
          warn: short.length ? short.map((x) => `${itemName(S, x.l.item)}: only ${x.have} free, ${x.need - x.have} “to arrange”`).join('. ') : '',
          yes: pf ? 'Yes, save' : 'Yes, hold the items',
        },
      }
    );
    if (ok) {
      onSaved?.(id);
      onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={pf ? `Edit ${pf.id}` : 'New proforma'}
      sub="A price offer that keeps the items on hold. It is not a sale yet"
      footer={
        <>
          <div className="mr-auto text-[13px]">
            <span className="text-muted">Total</span> <b className="num font-display text-[18px]">{inr(total)}</b>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>{pf ? 'Save' : 'Save proforma'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section>
          <StepRow n={1}>Customer or dealer</StepRow>
          {pf ? <p className="text-[14px] font-semibold">{c.C(pf.contact).name}</p> : <ContactPicker showType showGstin kind="dealer" value={f.buyer} onChange={(buyer) => set({ buyer })} />}
        </section>
        <section>
          <StepRow n={2}>Which bill will it be?</StepRow>
          <div className="grid gap-2">
            {!taxOnly && <Segmented value={f.tax === 'bos' ? 'bos' : f.tax ? 'gst' : ''} onChange={(v) => set({ tax: v === 'bos' ? 'bos' : 'margin' })} options={[['gst', 'GST bill'], ['bos', 'Normal bill']]} />}
            {f.tax && f.tax !== 'bos' && <Segmented value={f.tax} onChange={(tax) => set({ tax })} options={[['margin', 'GST on our profit'], ['full', '18% on top of the price']]} />}
          </div>
        </section>
        <section>
          <StepRow n={3}>Items</StepRow>
          <div className="grid gap-3">
            {f.lines.map((l, i) => {
              const u = l.unit ? c.U(l.unit) : null;
              const have = l.item && !u ? free(l.item) : [];
              return (
                <div key={l.key} className="rounded-2xl border border-line p-3.5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      {u || l.billed ? (
                        <>
                          <b className="font-mono text-[14px]">{S.items.find((x) => x.id === l.item)?.sku}</b>
                          <span className="block text-[13px] text-muted">
                            {itemName(S, l.item)}
                            {u && ` · ${u.serial}`}
                            {l.billed > 0 && ` · ${l.billed} billed already`}
                          </span>
                        </>
                      ) : (
                        <SkuPicker value={l.item} onPick={(it) => line(l.key, { item: it?.id || '', units: [], price: it ? ask(it.id) : '' })} />
                      )}
                    </div>
                    {f.lines.length > 1 && !l.billed && <Button size="icon" variant="ghost" icon={Trash2Icon} aria-label={`Take off item ${i + 1}`} onClick={() => set({ lines: f.lines.filter((x) => x.key !== l.key) })} />}
                  </div>
                  {l.item && (
                    <>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <Field label="Quantity">
                          <Input type="number" inputMode="numeric" min={Math.max(1, l.billed || 0)} value={u ? 1 : l.qty} disabled={!!u} onChange={(e) => line(l.key, { qty: e.target.value })} />
                        </Field>
                        <Field label={full ? 'Price before GST ₹' : 'Price ₹'}>
                          <Input type="number" inputMode="decimal" value={l.price} onChange={(e) => line(l.key, { price: e.target.value })} />
                        </Field>
                        <Field label="Discount ₹">
                          <Input type="number" inputMode="decimal" value={l.disc} placeholder="0" onChange={(e) => line(l.key, { disc: e.target.value })} />
                        </Field>
                      </div>
                      {!u && (
                        <p className={cx('mt-2 text-[12.5px]', count(l) - (l.billed || 0) > have.length ? 'font-semibold text-warn' : 'text-muted')}>
                          {count(l) - (l.billed || 0) > have.length ? `Only ${have.length} in stock and free. ${count(l) - (l.billed || 0) - have.length} “to arrange”` : `${have.length} in stock and free`}
                        </p>
                      )}
                      {!u && have.length > 0 && (
                        <details className="mt-2 text-[13px]">
                          <summary className="min-h-8 cursor-pointer font-semibold text-brand">Choose exact serial numbers{l.units.length ? ` (${l.units.length})` : ''}</summary>
                          <div className="scroll-thin mt-2 grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2">
                            {have.map((x) => (
                              <label key={x.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl border border-line px-3">
                                <input type="checkbox" className="h-5 w-5" checked={l.units.includes(x.id)} onChange={(e) => line(l.key, { units: e.target.checked ? [...l.units, x.id] : l.units.filter((y) => y !== x.id), ...(e.target.checked && l.units.length + 1 > num(l.qty) ? { qty: String(l.units.length + 1) } : {}) })} />
                                <span className="min-w-0 truncate font-mono text-[12.5px]">{x.serial}</span>
                                <span className="ml-auto text-muted">{x.cond}</span>
                              </label>
                            ))}
                          </div>
                        </details>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            <Button variant="soft" icon={PlusIcon} className="w-fit" onClick={() => set({ lines: [...f.lines, fresh()] })}>
              Another item
            </Button>
          </div>
        </section>
        <section className="grid gap-3 sm:grid-cols-2">
          <Field label="Valid until" required hint="After this day the items are free again">
            <Input type="date" min={TODAY} value={f.validUntil} onChange={(e) => set({ validUntil: e.target.value })} />
          </Field>
          <Field label="Delivery date">
            <Input type="date" min={TODAY} value={f.delivery} onChange={(e) => set({ delivery: e.target.value })} />
          </Field>
          <Field label="Note" className="sm:col-span-2" hint="Printed on the proforma">
            <Textarea rows={2} maxLength={300} value={f.note} onChange={(e) => set({ note: e.target.value })} />
          </Field>
        </section>
      </div>
    </Modal>
  );
}

// ---- small windows -------------------------------------------------------------------------------------------------
function AdvanceSheet({ p, back, onClose }) {
  const { S, c, act, user } = useStore();
  const adv = pfAdvance(S, p);
  const [f, setF] = useState({ amount: back ? String(adv.left) : '', date: TODAY, utr: '', reason: '', ...startVia(S, user, back ? 'out' : 'in') });
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const name = c.C(p.contact).name;
  const save = async () => {
    const sum = num(f.amount);
    const ok = back
      ? await act((s) => refundAdvance(s, { id: p.id, ...f }), { action: 'Advance given back', ref: p.id, detail: `${name} · ${inr(sum)}${f.reason ? ` · ${f.reason}` : ''}` }, 'Advance given back', { undo: false, ask: { amount: sum, title: `Give ${inr(sum)} back to ${name}?`, lines: [['Customer', name], ['Proforma', p.id], ['Amount', inr(sum), true], ['Paid by', c.acctOf(f)], ['Date', fmtDate(f.date)], f.reason && ['Reason', f.reason]].filter(Boolean) } })
      : await act((s) => receiveAdvance(s, { id: p.id, ...f }), { action: 'Advance received', ref: p.id, detail: `${name} · ${inr(sum)}` }, 'Advance saved. It comes off the bill by itself', { undo: false, ask: { amount: sum, title: `Save ${inr(sum)} from ${name}?`, lines: [['Customer', name], ['Proforma', p.id], ['Amount', inr(sum), true], ['Received by', c.acctOf(f)], ['Date', fmtDate(f.date)]], text: 'It is real money: a receipt is made. It is taken off when the bill is made.' } });
    if (ok) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={back ? 'Give the advance back' : 'Receive advance'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={back ? 'danger' : 'ok'} disabled={!(num(f.amount) > 0)} onClick={save}>
            {back ? 'Give back' : 'Save'} {inr(num(f.amount))}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[13.5px] text-muted">{back ? `${inr(adv.left)} of ${name} is with us.` : `${p.id} · ${inr(pfOpen(p))} open${adv.left ? ` · ${inr(adv.left)} advance is here` : ''}`}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount ₹" required>
            <Input type="number" inputMode="decimal" autoFocus value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
          </Field>
          <EntryDate value={f.date} onChange={(date) => set({ date })} />
          <AccountField className="col-span-2" label={back ? 'Paid by' : 'Received by'} use={back ? 'out' : 'in'} acct={f.acct} mode={f.mode} onChange={(v) => set(v)} />
          {!back && f.mode !== 'Cash' && (
            <Field label="UPI / bank number" className="col-span-2">
              <Input value={f.utr} onChange={(e) => set({ utr: e.target.value })} className="font-mono" />
            </Field>
          )}
          {back && (
            <Field label="Reason" className="col-span-2">
              <Input value={f.reason} onChange={(e) => set({ reason: e.target.value })} placeholder="Order cancelled" />
            </Field>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** Which items go on the bill now, with their exact serial numbers. What is not ticked stays on hold. */
function ConvertModal({ p, onClose, onDone }) {
  const { S, c, act, user } = useStore();
  const admin = isAdmin(user);
  const costs = seesCost(user);
  const free = useFree(p.id);
  const open = p.lines.filter((l) => openQty(p, l) > 0).map((l) => ({ l, key: l.key || l.unit, item: l.item || c.U(l.unit)?.item, left: openQty(p, l) }));
  const [tax, setTax] = useState(p.tax);
  const [f, setF] = useState(() => Object.fromEntries(open.map((x) => [x.key, { on: true, units: x.l.unit ? [x.l.unit] : [], qty: String(x.left), price: String(x.l.base ?? x.l.price), off: false }])));
  const [reason, setReason] = useState('');
  const set = (key, x) => setF((o) => ({ ...o, [key]: { ...o[key], ...x } }));
  const full = tax === 'full';
  const chosen = open.filter((x) => f[x.key].on && !f[x.key].off);
  const need = (x) => (x.l.unit ? 1 : Math.min(x.left, Math.max(0, Math.round(num(f[x.key].qty)))));
  const missing = chosen.filter((x) => f[x.key].units.length !== need(x));
  const lines = chosen.flatMap((x) => f[x.key].units.map((unit) => ({ unit, price: num(f[x.key].price) })));
  const net = lines.reduce((a, l) => a + l.price, 0);
  const gst = full ? Math.round(net * 18) / 100 : 0;
  const total = net + gst;
  const adv = pfAdvance(S, p).left;
  const low = costs && lines.length ? belowFloor(S, { lines, tax, gstOnTop: true }) : [];
  const blocked = low.length > 0 && (!admin || reason.trim().length < 4);
  const go = async () => {
    let no = '';
    const ok = await act(
      (s) => (no = convertProforma(s, { id: p.id, tax, floorReason: reason, byAdmin: admin, billOverride: admin, lines: open.map((x) => ({ key: x.key, units: f[x.key].on && !f[x.key].off ? f[x.key].units : [], price: f[x.key].price, off: f[x.key].off ? x.left : 0 })) }, user.id)),
      { action: 'Converted proforma to invoice', ref: p.id, detail: `${lines.length} item(s) · ${inr(total)} · ${TAX_LABELS[tax]}` },
      'Bill saved and locked',
      {
        undo: false,
        ask: {
          title: `Make the invoice for ${inr(total)}?`,
          lines: [['Customer', c.C(p.contact).name], ...lines.slice(0, 8).map((l) => [`${c.uname(c.U(l.unit))} · ${c.U(l.unit)?.serial}`, inr(l.price)]), full && ['GST 18%', inr(gst)], adv > 0 && ['Advance received', `− ${inr(Math.min(adv, total))}`], ['Balance', inr(Math.max(0, total - adv)), true]],
          text: `The stock goes out and the bill gets its number. It is locked.${pieces(p) - lines.length > 0 ? ' The rest stays on the proforma.' : ''}`,
          amount: total,
        },
      }
    );
    if (ok) onDone(no);
  };
  return (
    <Modal
      open
      onTop
      onClose={onClose}
      wide
      title="Convert to invoice"
      sub={`${p.id} · ${c.C(p.contact).name}. Untick what is billed later`}
      footer={
        <>
          <div className="mr-auto grid text-[12.5px] leading-snug text-muted">
            <span>
              Bill <b className="num text-[15px] text-ink">{inr(total)}</b>
              {full && ` with ${inr(gst)} GST`}
            </span>
            {adv > 0 && (
              <span>
                Advance {inr(Math.min(adv, total))} · balance <b className="num text-ink">{inr(Math.max(0, total - adv))}</b>
              </span>
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" icon={CircleArrowRightIcon} disabled={!lines.length || missing.length > 0 || blocked} onClick={go}>
            Make invoice
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Which bill?">
          <Select value={tax} onChange={(e) => setTax(e.target.value)} options={(user.role === 'billing' ? ['margin', 'full'] : ['margin', 'full', 'bos']).map((k) => [k, TAX_LABELS[k]])} />
        </Field>
        {open.map((x) => {
          const v = f[x.key];
          const mine = x.l.unit ? [] : free(x.item);
          const n = need(x);
          return (
            <div key={x.key} className={cx('rounded-2xl border p-3.5', v.off ? 'border-line opacity-60' : v.on ? 'border-brand/50' : 'border-line')}>
              <div className="flex items-start gap-3">
                <input type="checkbox" aria-label={`Bill ${itemName(S, x.item)} now`} className="mt-0.5 h-6 w-6" checked={v.on && !v.off} disabled={v.off} onChange={(e) => set(x.key, { on: e.target.checked })} />
                <div className="min-w-0 flex-1">
                  <b className="font-mono text-[13.5px]">{S.items.find((i) => i.id === x.item)?.sku}</b>
                  <span className="block text-[13px] text-muted">
                    {itemName(S, x.item)}
                    {x.l.unit ? ` · ${c.U(x.l.unit)?.serial}` : ` · ${x.left} open`}
                  </span>
                </div>
                <Button size="sm" variant="ghost" className={v.off ? '' : 'text-neg'} onClick={() => set(x.key, { off: !v.off })}>
                  {v.off ? 'Put back' : 'Take off'}
                </Button>
              </div>
              {v.off && <p className="mt-1.5 text-[12.5px] text-muted">Taken off the proforma for good. The hold ends.</p>}
              {v.on && !v.off && (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {!x.l.unit && (
                      <Field label="Quantity now">
                        <Input type="number" inputMode="numeric" min={1} max={x.left} value={v.qty} onChange={(e) => set(x.key, { qty: e.target.value, units: v.units.slice(0, Math.max(0, Math.round(num(e.target.value)))) })} />
                      </Field>
                    )}
                    <Field label={full ? 'Price before GST ₹' : 'Price ₹'}>
                      <Input type="number" inputMode="decimal" disabled={!admin} value={v.price} onChange={(e) => set(x.key, { price: e.target.value })} />
                    </Field>
                  </div>
                  {!x.l.unit && (
                    <div className="mt-3">
                      <p className={cx('text-[13px] font-semibold', v.units.length !== n && 'text-warn')}>
                        Serial numbers: {v.units.length} of {n} ticked
                      </p>
                      {mine.length < n && <p className="mt-1 text-[12.5px] text-warn">Only {mine.length} in stock. Buy the rest first, or bill fewer now.</p>}
                      <div className="scroll-thin mt-2 grid max-h-52 gap-1 overflow-y-auto sm:grid-cols-2">
                        {mine.map((u) => (
                          <label key={u.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl border border-line px-3 text-[13px]">
                            <input type="checkbox" className="h-5 w-5" checked={v.units.includes(u.id)} disabled={!v.units.includes(u.id) && v.units.length >= n} onChange={(e) => set(x.key, { units: e.target.checked ? [...v.units, u.id] : v.units.filter((y) => y !== u.id) })} />
                            <span className="min-w-0 truncate font-mono text-[12.5px]">{u.serial}</span>
                            <span className="ml-auto text-muted">{u.cond}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
        {low.length > 0 && (
          <Callout tone="neg" title={`Below the minimum price: ${low.map((x) => `${x.serial} (min ${inr(x.floor)})`).join(', ')}`}>
            {admin ? (
              <Field label="Reason" required className="mt-2">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            ) : (
              'The owner or an admin has to make this bill.'
            )}
          </Callout>
        )}
      </div>
    </Modal>
  );
}

function AskSheet({ title, label, type = 'text', initial = '', min, ok, tone, hint, onOk, onClose }) {
  const [v, setV] = useState(initial);
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={tone} disabled={!String(v).trim()} onClick={() => onOk(v)}>
            {ok}
          </Button>
        </>
      }
    >
      <Field label={label} required hint={hint}>
        <Input type={type} min={min} autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      </Field>
    </Sheet>
  );
}

// ---- one proforma --------------------------------------------------------------------------------------------------
export function ProformaDetail({ id, onClose, onConverted, onBill }) {
  const { S, c, act, user, toast, confirm, syncNow, saveNow, health } = useStore();
  const [show, setShow] = useState('');
  const del = useRemove('proformas', { onDone: onClose });
  const p = (S.proformas || []).find((x) => x.id === id);
  if (!p) return null;
  const st = pfState(p);
  const alive = !['converted', 'cancelled'].includes(st);
  const may = alive && canAdd(user, 'sales');
  const adv = pfAdvance(S, p);
  const h = c.holdsNow();
  const k = c.C(p.contact);
  const text = `Hello ${k.name}, here is our proforma invoice ${p.id} for ${inr(pfTotal(p))}, valid until ${fmtDate(p.validUntil || p.date)}.`;
  const whatsapp = async () => {
    const w = window.open('', '_blank');
    try {
      await saveNow();
      const { url } = await api.sharePdf({ kind: 'proforma', id });
      const go = waLink(k.phone || '', `${text}\n${url}`);
      if (w) w.location.href = go;
      else window.location.href = go;
      if (alive) act((s) => markSent(s, { id, how: 'WhatsApp' }), { action: 'Sent proforma', ref: id, detail: 'WhatsApp' }, '', { undo: false });
    } catch (e) {
      w?.close();
      toast(e.message, 'neg');
    }
  };
  const mail = (to) =>
    confirm({
      title: `Send ${id} by e-mail?`,
      lines: [['To', to], ['Total', inr(pfTotal(p)), true]],
      text: 'The PDF is attached.',
      money: false,
      yes: 'Yes, send it',
      run: async () => {
        await saveNow();
        await api.mailProforma(id, to);
        await syncNow();
        setShow('');
        toast(`Sent to ${to}`);
      },
    });
  const change = (fn, audit, msg, ask) => act(fn, { ref: id, ...audit }, msg, { undo: false, ask });
  const done = p.lines.flatMap((l) => (l.used || []).map((u) => ({ l, ...u })));
  return (
    <>
      <Modal
        open
        onClose={onClose}
        wide
        title={id}
        sub={`Proforma · ${fmtDate(p.date)} · ${k.name}`}
        badge={<Badge tone={PF_STATES[st][1]}>{PF_STATES[st][0]}</Badge>}
        footer={
          may ? (
            <>
              {adv.left > 0 && (
                <Button variant="ghost" className="mr-auto" onClick={() => setShow('back')}>
                  Refund advance
                </Button>
              )}
              <Button variant="secondary" icon={BanknoteIcon} onClick={() => setShow('advance')}>
                Receive advance
              </Button>
              <Button variant="ok" icon={CircleArrowRightIcon} onClick={() => setShow('convert')}>
                Convert to invoice
              </Button>
            </>
          ) : canAdd(user, 'sales') && adv.left > 0 ? (
            // finished, but money of the customer is still here
            <Button variant="secondary" onClick={() => setShow('back')}>
              Refund advance
            </Button>
          ) : null
        }
      >
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={DownloadIcon} onClick={() => downloadPdf('proforma', id).catch((e) => toast(e.message, 'neg'))}>
              PDF
            </Button>
            <Button size="sm" variant="secondary" icon={MessageCircleIcon} onClick={whatsapp}>
              WhatsApp
            </Button>
            {health?.mail && (
              <Button size="sm" variant="secondary" icon={MailIcon} onClick={() => setShow('mail')}>
                E-mail
              </Button>
            )}
            {may && (
              <>
                <Button size="sm" variant="secondary" icon={PencilIcon} onClick={() => setShow('edit')}>
                  Edit
                </Button>
                <Button size="sm" variant="secondary" icon={CalendarClockIcon} onClick={() => setShow('extend')}>
                  Extend the date
                </Button>
                {holdsNow(p) && (
                  <Button size="sm" variant="secondary" icon={UnlockIcon} onClick={() => change((s) => releaseHold(s, { id }), { action: 'Released the hold of a proforma' }, 'The items are free', { title: `Release the hold of ${id}?`, text: 'The items can be sold to others. The proforma stays; “Extend the date” holds them again.', yes: 'Yes, release it' })}>
                    Release the hold
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="text-neg" onClick={() => setShow('cancel')}>
                  Cancel it
                </Button>
              </>
            )}
            {isOwner(user) && !p.invoices?.length && st !== 'converted' && (
              <Button size="sm" variant="ghost" className="text-neg" icon={Trash2Icon} onClick={() => del.ask(id)}>
                Delete
              </Button>
            )}
          </div>
          {st === 'expired' && <Callout tone="warn">It was valid until {fmtDate(p.validUntil)}. The items are free again. “Extend the date” holds them once more.</Callout>}
          {st === 'released' && <Callout tone="warn">The hold was released. The items can be sold to others.</Callout>}
          <DefList
            rows={[
              ['Total', inr(pfTotal(p)), true],
              ['Valid until', p.validUntil ? fmtDate(p.validUntil) : '—'],
              p.delivery && ['Delivery', fmtDate(p.delivery)],
              ['Bill type', TAX_LABELS[p.tax]],
              adv.all > 0 && ['Advance received', `${inr(adv.all)}${adv.left < adv.all ? ` · ${adv.left > 0 ? inr(adv.left) : 'nothing'} left` : ''}`],
              adv.left > 0 && ['Balance', inr(Math.max(0, pfOpen(p) - adv.left)), true],
              p.sentAt && ['Sent', `${fmtDateTime(p.sentAt)}${p.sentBy ? ` · ${p.sentBy}` : ''}`],
              p.note && ['Note', p.note],
              p.cancelReason && ['Cancelled', p.cancelReason],
            ].filter(Boolean)}
          />
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {p.lines.map((l) => {
              const item = l.item || c.U(l.unit)?.item;
              const left = openQty(p, l);
              const miss = h.short.get(`${id}|${l.key || l.unit}`) || 0;
              return (
                <li key={l.key || l.unit} className="flex items-start gap-3 px-3.5 py-3">
                  <div className="min-w-0 flex-1">
                    <b className="font-mono text-[13.5px]">{S.items.find((x) => x.id === item)?.sku || c.uname(c.U(l.unit))}</b>
                    <span className="block text-[13px] text-muted">
                      {itemName(S, item)}
                      {l.unit && ` · ${c.U(l.unit)?.serial || ''}`}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      {(l.used || []).length > 0 && <Badge tone="ok">{l.used.length} billed</Badge>}
                      {left - miss > 0 && holdsNow(p) && <Badge tone="warn">{left - miss} on hold</Badge>}
                      {miss > 0 && <Badge tone="neg">{miss} to arrange</Badge>}
                      {l.off > 0 && <Badge>{l.off} taken off</Badge>}
                    </span>
                  </div>
                  <div className="num text-right text-[13.5px]">
                    <b>{inr(l.price * ((l.unit ? 1 : +l.qty || 1) - (+l.off || 0)))}</b>
                    {!l.unit && +l.qty > 1 && <span className="block text-[12px] text-muted">{+l.qty} × {inr(l.price)}</span>}
                    {+l.disc > 0 && <span className="block text-[12px] text-muted">{inr(+l.disc)} off each</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          {done.length > 0 && (
            <div className="grid gap-2">
              {[...new Set(done.map((x) => x.sale))].map((no) => (
                <button key={no} type="button" onClick={() => onBill?.(no)} className="flex min-h-11 items-center gap-3 rounded-xl bg-ok-soft px-3.5 text-left text-[13.5px] font-semibold">
                  Converted → <b className="text-ok underline">{c.billNo(no)}</b>
                  <span className="ml-auto text-muted">{done.filter((x) => x.sale === no).length} item(s)</span>
                </button>
              ))}
            </div>
          )}
          <Hint>
            Until it is converted nothing in the books changes: no stock out, no sale, no profit, no GST. <EnteredBy rec={p} />
          </Hint>
          {p.history?.length > 0 && (
            <details className="text-[13px]">
              <summary className="min-h-9 cursor-pointer font-semibold text-muted">Changed {p.history.length} time{p.history.length === 1 ? '' : 's'}</summary>
              <ul className="mt-1 grid gap-1 text-muted">
                {[...p.history].reverse().map((x, i) => (
                  <li key={i}>
                    {fmtDateTime(x.at)}: before {[x.total != null && `${x.pieces} item(s), ${inr(x.total)}`, x.validUntil && `valid until ${fmtDate(x.validUntil)}`].filter(Boolean).join(', ')}
                    {x.by ? ` · ${c.userName(x.by)}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Modal>
      {show === 'edit' && <ProformaForm pf={p} onClose={() => setShow('')} />}
      {(show === 'advance' || show === 'back') && <AdvanceSheet p={p} back={show === 'back'} onClose={() => setShow('')} />}
      {show === 'convert' && <ConvertModal p={p} onClose={() => setShow('')} onDone={(no) => (setShow(''), onConverted(no))} />}
      {show === 'mail' && <AskSheet title="Send by e-mail" label="E-mail of the customer" type="email" initial={k.email || ''} ok="Next" onClose={() => setShow('')} onOk={mail} />}
      {show === 'extend' && (
        <AskSheet
          title={`How long is ${id} valid?`}
          label="Valid until"
          type="date"
          min={TODAY}
          initial={addDays(TODAY, validDays(S.settings))}
          ok="Next"
          onClose={() => setShow('')}
          onOk={async (v) => (await change((s) => extendProforma(s, { id, validUntil: v }), { action: 'Extended a proforma', detail: `${p.validUntil ? `${fmtDate(p.validUntil)} → ` : ''}${fmtDate(v)}` }, 'Extended. The items are on hold', { title: `Hold the items until ${fmtDate(v)}?`, yes: 'Yes, extend' })) && setShow('')}
        />
      )}
      {show === 'cancel' && (
        <AskSheet
          title={`Cancel ${id}?`}
          label="Reason"
          ok="Next"
          tone="danger"
          hint={adv.left > 0 ? `The advance of ${inr(adv.left)} stays with us as advance of ${k.name}` : ''}
          onClose={() => setShow('')}
          onOk={async (v) => (await change((s) => cancelProforma(s, { id, reason: v }), { action: 'Cancelled a proforma', detail: v }, 'Cancelled. The items are free', { title: `Cancel ${id}?`, lines: [['Customer', k.name], ['Reason', v]], text: 'The items are free again.', yes: 'Yes, cancel it', tone: 'danger' })) && setShow('')}
        />
      )}
      {del.ui}
    </>
  );
}

// ---- the list ------------------------------------------------------------------------------------------------------
export function ProformaList({ onOpen }) {
  const { S, c } = useStore();
  const [q, setQ] = useState('');
  const [st, setSt] = useState('open');
  const [by, setBy] = useState('');
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const all = useMemo(() => (S.proformas || []).filter((p) => !p.deleted).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)), [S.proformas]);
  const rows = all.filter(
    (p) =>
      (st === 'all' || (st === 'open' ? !['converted', 'cancelled'].includes(pfState(p)) : pfState(p) === st)) &&
      (!by || c.enteredBy(p) === by) &&
      (!who || p.contact === who) &&
      (!from || p.date >= from) &&
      (!to || p.date <= to) &&
      textMatch(q, [p.id, c.C(p.contact).name, c.C(p.contact).phone, ...p.lines.map((l) => `${itemName(S, l.item || c.U(l.unit)?.item)} ${S.items.find((x) => x.id === l.item)?.sku || ''} ${c.U(l.unit)?.serial || ''}`), ...(p.invoices || [])])
  );
  const people = [...new Set(all.map((p) => p.contact))].map((k) => [k, c.C(k).name]).sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchInput value={q} onChange={setQ} placeholder="PF number, customer, SKU, serial" className="flex-1" />
          <Select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value)} className="sm:w-44" options={[['open', 'All open ones'], ['all', 'All'], ...Object.entries(PF_STATES).map(([k, v]) => [k, v[0]])]} />
          {people.length > 1 && <Select aria-label="Customer" value={who} onChange={(e) => setWho(e.target.value)} className="sm:w-48" options={[['', 'All customers'], ...people]} />}
          <ByFilter rows={all} value={by} onChange={setBy} className="sm:w-48" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Input type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} className="sm:w-44" />
          <Input type="date" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} className="sm:w-44" />
        </div>
        <DataTable
          rows={rows}
          exportName="proformas"
          onRow={(p) => onOpen(p.id)}
          empty="No proforma here"
          columns={[
            { key: 'id', label: 'PF number', mobile: 'sub', render: (p) => <b className="whitespace-nowrap text-brand">{p.id}</b> },
            { key: 'to', label: 'Customer', mobile: 'title', render: (p) => <b>{c.C(p.contact).name}</b> },
            { key: 'n', label: 'Items', num: true, render: (p) => pieces(p) },
            { key: 't', label: 'Total', num: true, mobile: 'amount', render: (p) => inr(pfTotal(p)) },
            { key: 'a', label: 'Advance', num: true, render: (p) => (pfAdvance(S, p).all ? inr(pfAdvance(S, p).all) : '—') },
            { key: 'v', label: 'Valid until', mobile: 'sub', render: (p) => (p.validUntil ? <span className={cx(p.validUntil <= TODAY && holdsNow(p) && 'font-semibold text-warn')}>{fmtDate(p.validUntil)}</span> : '—') },
            { key: 's', label: 'Status', mobile: 'badge', render: (p) => <Badge tone={PF_STATES[pfState(p)][1]}>{PF_STATES[pfState(p)][0]}</Badge> },
            { key: 'b', label: 'Entered by', render: (p) => <span className="text-muted">{c.enteredBy(p) || '—'}</span> },
          ]}
        />
      </div>
    </Card>
  );
}

/** Home: how much is promised right now. */
export function HoldCard({ onOpen }) {
  const { S } = useStore();
  const open = (S.proformas || []).filter((p) => holdsNow(p));
  if (!open.length) return null;
  const last = open.filter((p) => p.validUntil === TODAY);
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left shadow-card">
      <CalendarClockIcon className="h-5 w-5 shrink-0 text-warn" />
      <span className="min-w-0 flex-1 text-[14px]">
        <b>Proformas on hold: {open.length}</b> · {inr(open.reduce((a, p) => a + pfOpen(p), 0))}
        {last.length > 0 && <span className="block text-[13px] font-semibold text-warn">Expiring today: {last.map((p) => p.id).join(', ')}</span>}
      </span>
    </button>
  );
}
