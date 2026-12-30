// The daily price list: the form for one item, "Add new item", the linked Google Sheet, and the parts other pages show.
import { ExternalLinkIcon, FileSpreadsheetIcon, HistoryIcon, LinkIcon, RefreshCwIcon, UnlinkIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, categoryOf } from '../lib/catalog.js';
import { fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { BUY_FIELDS, PRICE_FIELDS, PRICE_LABELS, addPricedItem, priceDays, rangeText, setActive, setPrice } from '../lib/prices.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { SkuField, skuState } from './sku.jsx';
import { Button, Callout, Card, Field, Hint, Input, Segmented, Select, Sheet, Toggle, cx } from './ui.jsx';

export const APPLE = ['iPhone', 'iPad', 'MacBook', 'Watch'];
/** The buying rate. */
export const rateText = (r) => rangeText(r?.min, r?.max);

/** Retail and wholesale beside each other, from – up to. The buying rate is only for the purchase bill, so it stays closed. */
function PriceFields({ f, set, first }) {
  const [buy, setBuy] = useState(BUY_FIELDS.some((k) => +f[k] > 0));
  // One price: min and max are the same number. Typing in one box fills the other too, until that one is typed by hand.
  const typed = useRef(new Set());
  const type = (k, v) => {
    const other = { retailMin: 'retail', retail: 'retailMin', wholesaleMin: 'wholesale', wholesale: 'wholesaleMin' }[k];
    typed.current.add(k);
    set({ [k]: v, ...(other && !typed.current.has(other) && f[other] === f[k] ? { [other]: v } : {}) });
  };
  const box = (k, label, focus) => (
    <Field key={k} label={label}>
      <Input type="number" inputMode="decimal" min="0" autoFocus={focus} aria-label={`${PRICE_LABELS[k]} ₹`} value={f[k]} onChange={(e) => type(k, e.target.value)} className="!text-[16px]" />
    </Field>
  );
  const wrong = [['retailMin', 'retail'], ['wholesaleMin', 'wholesale'], ['min', 'max']].filter(([a, b]) => +f[a] > 0 && +f[b] > 0 && +f[a] > +f[b]);
  return (
    <>
      <div className="grid gap-3">
        {[['Retail', 'retailMin', 'retail'], ['Wholesale', 'wholesaleMin', 'wholesale']].map(([name, low, high], i) => (
          <fieldset key={name} className="rounded-2xl border border-line bg-surface2/50 p-3">
            <legend className="px-1 text-[13px] font-bold">{name} ₹</legend>
            <div className="grid grid-cols-2 gap-3">
              {box(low, 'Min', i === 0 && first)}
              {box(high, 'Max')}
            </div>
          </fieldset>
        ))}
      </div>
      <Hint>One price only? Type it once, min and max get the same number.</Hint>
      {wrong.length > 0 && <Callout tone="warn">{wrong.map(([a, b]) => `${PRICE_LABELS[a]} is more than ${PRICE_LABELS[b]}`).join('. ')}.</Callout>}
      {buy ? (
        <div className="grid grid-cols-2 gap-3">
          {box('min', 'Buying rate from ₹')}
          {box('max', 'Buying rate up to ₹')}
          <Hint className="col-span-2">Only for the purchase bill: more than “up to” is marked as “Bought for more”.</Hint>
        </div>
      ) : (
        <button type="button" onClick={() => setBuy(true)} className="min-h-10 justify-self-start text-[13px] font-semibold text-brand">
          + Buying rate for the purchase bill
        </button>
      )}
    </>
  );
}

/** Changes the prices of one item. Only the owner opens it. */
export function PriceForm({ row, onClose, onNext }) {
  const { S, act, user } = useStore();
  const rec = (S.priceList || []).find((r) => r.id === row.rec?.id) || row.rec;
  const [f, setF] = useState(() => ({ ...Object.fromEntries(PRICE_FIELDS.map((k) => [k, row[k] ? String(row[k]) : ''])), note: rec?.notes || '', active: !row.item.off }));
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const [past, setPast] = useState(false);
  const save = (next) => {
    const t = Object.fromEntries(PRICE_FIELDS.map((k) => [k, f[k]]));
    const words = PRICE_FIELDS.filter((k) => (+f[k] || 0) !== (row[k] || 0)).map((k) => `${PRICE_LABELS[k]} ${row[k] ? inr(row[k]) : 'none'} → ${+f[k] ? inr(+f[k]) : 'none'}`);
    if (f.active === !!row.item.off) words.push(f.active ? 'active again' : 'not active any more');
    const priced = rec || PRICE_FIELDS.some((k) => +f[k] > 0);
    const ok = act(
      (s) => {
        if (f.active === !!row.item.off) setActive(s, { item: row.id, active: f.active });
        else if (!priced) throw new Error('Enter at least one price');
        if (priced) setPrice(s, { item: row.id, ...t, note: f.note }, user.name);
      },
      { action: 'Changed a price', ref: row.item.sku, detail: words.join(' · '), prices: true },
      `${row.item.sku} saved`
    );
    if (ok) (next ? onNext : onClose)();
  };
  const days = priceDays(rec);
  const bought = days.some((d) => d.max > 0);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`${row.item.brand} ${row.item.model}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {onNext && (
            <Button variant="soft" onClick={() => save(true)}>
              Save and next
            </Button>
          )}
          <Button onClick={() => save(false)}>Save</Button>
        </>
      }
    >
      <form className="grid gap-3" onSubmit={(e) => (e.preventDefault(), save(!!onNext))}>
        <p className="text-[13px] text-muted">
          <b className="font-mono text-ink">{row.item.sku}</b> · {categoryOf(row.item.cat).label} · {row.stock ? `${row.stock} in stock` : 'no stock'}
        </p>
        <PriceFields f={f} set={set} first />
        <Field label="Note">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="Box and bill needed" />
        </Field>
        <Toggle checked={f.active} onChange={(active) => set({ active })} label="Active" hint="Off: not offered on a new purchase, and staff do not see it in the price list. Stock and old bills stay" />
        <button type="submit" hidden />
        {days.length > 0 && (
          <div>
            <Button size="sm" variant="ghost" icon={HistoryIcon} onClick={() => setPast(!past)}>
              {past ? 'Hide old prices' : `Old prices, day by day (${days.length})`}
            </Button>
            {past && (
              <div className="scroll-thin mt-2 max-h-64 overflow-auto rounded-xl border border-line">
                <table className="w-full min-w-[420px] text-[12.5px]">
                  <thead>
                    <tr className="bg-surface2 text-left text-muted">
                      {['Date', 'Retail', 'Wholesale', ...(bought ? ['Buying rate'] : []), 'By'].map((h) => (
                        <th key={h} className="px-2.5 py-2 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((d, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="whitespace-nowrap px-2.5 py-2">{fmtDate(d.from)}</td>
                        <td className="num whitespace-nowrap px-2.5 py-2">{rangeText(d.retailMin, d.retail) || '—'}</td>
                        <td className="num whitespace-nowrap px-2.5 py-2">{rangeText(d.wholesaleMin, d.wholesale) || '—'}</td>
                        {bought && <td className="num whitespace-nowrap px-2.5 py-2">{rateText(d) || '—'}</td>}
                        <td className="px-2.5 py-2">{d.by}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </form>
    </Sheet>
  );
}

/** What was typed in the search → brand and model of the form: "Voltas 1.5 ton" with a brand that is known. */
const fromText = (S, text) => {
  const t = String(text || '').trim();
  const it = S.items.find((i) => i.brand && t.toLowerCase().startsWith(`${i.brand.toLowerCase()} `));
  return it ? { cat: it.cat, brand: it.brand, model: t.slice(it.brand.length).trim() } : { model: t };
};
/**
 * A model that is not in the list yet: it goes into Items (models) and gets its prices in one step.
 * On a bill (`onDone(item)`) everybody may add a SKU; the prices are typed by the owner only.
 */
export function NewItemForm({ start = '', onClose, onDone }) {
  const { S, act, user } = useStore();
  const owner = user.role === 'owner';
  const [f, setF] = useState(() => ({ cat: 'AC', brand: '', sku: '', ...Object.fromEntries(PRICE_FIELDS.map((k) => [k, ''])), ...fromText(S, start) }));
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const { sku, twin, ok: skuOk } = skuState(S, f);
  const save = () => {
    let made = null;
    // on a bill it is used at once, so there is no "Undo" that would take it out of the bill again
    const ok = act(
      (s) => {
        const id = addPricedItem(s, { ...f, sku }, user.name);
        made = { ...s.items.find((i) => i.id === id) };
      },
      { action: owner ? 'Added an item with prices' : 'Added a SKU', ref: sku, detail: `${f.brand} ${f.model}`, prices: owner },
      onDone ? `${sku} is added` : `${sku} is in the price list, in Items and on the purchase bill`,
      onDone ? { undo: false } : {}
    );
    if (ok) onDone ? onDone(made) : onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="New SKU"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!f.brand.trim() || !f.model.trim() || !skuOk} onClick={save}>
            {onDone ? 'Save and use it' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={f.cat} onChange={(e) => set({ cat: e.target.value, brand: APPLE.includes(e.target.value) ? 'Apple' : f.brand })} options={CATEGORIES.map((c) => [c.key, c.label])} />
          </Field>
          <Field label="Brand" required>
            <Input value={f.brand} onChange={(e) => set({ brand: e.target.value })} placeholder="Daikin" list="price-brands" />
            <datalist id="price-brands">
              {[...new Set(S.items.filter((i) => i.cat === f.cat).map((i) => i.brand))].map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>
          <Field label="Model / spec" required className="col-span-2">
            <Input value={f.model} onChange={(e) => set({ model: e.target.value })} placeholder={categoryOf(f.cat).hint} />
          </Field>
          <SkuField t={f} onChange={(v) => set({ sku: v })} className="col-span-2" />
        </div>
        {twin && !twin.deleted && onDone && (
          <Button variant="soft" onClick={() => onDone(twin)}>
            Use {twin.sku} · {twin.brand} {twin.model}
          </Button>
        )}
        {owner ? <PriceFields f={f} set={set} /> : <Hint>Hawas puts the prices on the Prices page.</Hint>}
      </div>
    </Sheet>
  );
}

/** Both sides changed the same price: the owner takes one of the two. */
function ConflictSheet({ list, onClose, onSave, busy }) {
  const [pick, setPick] = useState({});
  const key = (c) => `${c.sku.toUpperCase()}|${c.field}`;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Which price is right?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Later
          </Button>
          <Button disabled={busy || !Object.keys(pick).length} onClick={() => onSave(pick)}>
            {busy ? 'Saving…' : 'Use these prices'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Hint>These were changed in the sheet and here since the last sync.</Hint>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setPick(Object.fromEntries(list.map((c) => [key(c), 'sheet'])))}>
            All from the sheet
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPick(Object.fromEntries(list.map((c) => [key(c), 'erp'])))}>
            All from the ERP
          </Button>
        </div>
        {list.map((c) => (
          <Field key={key(c)} label={`${c.name}, ${PRICE_LABELS[c.field]}`}>
            <Segmented value={pick[key(c)] || ''} onChange={(v) => setPick({ ...pick, [key(c)]: v })} options={[['sheet', `Sheet ${inr(c.sheet)}`], ['erp', `ERP ${inr(c.erp)}`]]} />
          </Field>
        ))}
      </div>
    </Sheet>
  );
}

/** The Google Sheet with the same columns. A price changed there comes here, and the other way round. */
export function PriceSheetCard() {
  const { toast, syncNow, saveNow, mode } = useStore();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const auto = useRef(false);
  const run = async (what, body = {}, quiet = false) => {
    setBusy(what);
    try {
      if (what !== 'load') {
        const saved = await saveNow();
        if (saved.error) throw new Error(saved.error);
      }
      const r = what === 'load' ? await api.priceSheet() : await api.priceSheetDo({ do: what, ...body });
      setInfo(r);
      if (r.changed) await syncNow();
      if (what === 'create') toast('The Google Sheet is ready. Open it and change prices there');
      if (what === 'sync' && !quiet) toast(r.conflicts?.length ? `${r.conflicts.length} price(s) were changed on both sides. Choose which one is right` : r.done?.fromSheet || r.done?.toSheet || r.done?.added ? `${r.done.fromSheet} from the sheet, ${r.done.toSheet} to the sheet${r.done.added ? `, ${r.done.added} new` : ''}` : 'Both sides are the same');
      if (r.conflicts?.length && what === 'sync' && !quiet) setOpen(true);
      return r;
    } catch (e) {
      if (!quiet) toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  useEffect(() => {
    if (mode !== 'server' || auto.current) return;
    auto.current = true;
    run('load', {}, true).then((r) => r?.link && run('sync', {}, true));
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  if (mode !== 'server') return null;
  const linked = !!info?.link;
  return (
    <Card
      title="Google Sheet"
      icon={FileSpreadsheetIcon}
      sub={linked ? (info.at ? `Last synced ${fmtDateTime(info.at)}` : 'Not synced yet') : 'Change the prices in a Google Sheet in your Drive, if you like that more'}
      actions={
        linked ? (
          <span className="flex flex-wrap gap-2">
            <a href={info.link} target="_blank" rel="noreferrer">
              <Button size="sm" variant="secondary" icon={ExternalLinkIcon}>
                Open the sheet
              </Button>
            </a>
            <Button size="sm" icon={RefreshCwIcon} disabled={!!busy} onClick={() => run('sync')}>
              {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </Button>
          </span>
        ) : (
          <Button size="sm" icon={LinkIcon} disabled={!!busy || !info} onClick={() => run('create')}>
            {busy === 'create' ? 'Making the sheet…' : 'Make the Google Sheet'}
          </Button>
        )
      }
    >
      {info?.error && (
        <Callout tone="neg" title="The last sync did not work">
          {info.error}
        </Callout>
      )}
      {info?.conflicts?.length > 0 && (
        <Callout tone="warn" title={`${info.conflicts.length} price${info.conflicts.length === 1 ? ' was' : 's were'} changed on both sides`} action={<Button size="sm" onClick={() => setOpen(true)}>Choose</Button>}>
          {info.conflicts.slice(0, 3).map((c) => `${c.sku} ${PRICE_LABELS[c.field].toLowerCase()}: sheet ${inr(c.sheet)}, ERP ${inr(c.erp)}`).join('. ')}
          {info.conflicts.length > 3 ? ' …' : ''}
        </Callout>
      )}
      {info?.errors?.length > 0 && <Callout tone="warn" title="These lines of the sheet were left out">{info.errors.slice(0, 5).join('. ')}</Callout>}
      {linked && (
        <div className="flex flex-wrap items-center gap-3">
          <Hint className="min-w-0 flex-1">Keep the first line with the column names. A new line with category, brand, model and prices becomes a new item. It syncs by itself while somebody uses the ERP, and every night.</Hint>
          <Button size="sm" variant="ghost" className="text-neg" icon={UnlinkIcon} disabled={!!busy} onClick={() => run('unlink')}>
            Stop the link
          </Button>
        </div>
      )}
      {open && info?.conflicts?.length > 0 && (
        <ConflictSheet
          list={info.conflicts}
          busy={!!busy}
          onClose={() => setOpen(false)}
          onSave={async (choose) => {
            const r = await run('sync', { choose });
            if (r && !r.conflicts?.length) setOpen(false);
          }}
        />
      )}
    </Card>
  );
}

/** Purchase bill: today's buying rate beside the agreed price. */
export function BuyRate({ range, price }) {
  if (!range) return <Hint>No buying rate in the price list.</Hint>;
  const over = price > range.max;
  const under = price > 0 && price < range.min;
  return (
    <p className={cx('rounded-xl px-3 py-2 text-[12.5px] ring-1', over ? 'bg-neg-soft text-neg ring-neg/30' : under ? 'bg-warn-soft text-warn ring-warn/30' : 'bg-ok-soft text-ok ring-ok/25')}>
      Today’s buying rate <b>{rateText(range)}</b>
      {over && <b> · {inr(price - range.max)} more. “Bought for more”: write the reason, Hawas or Rifan approves</b>}
      {under && <b> · below the rate, check the item</b>}
    </p>
  );
}
