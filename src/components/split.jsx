// "What is this money for?": the money of a dealer shared over his open bills and their items, and the rest that closes a bill
// as a discount. The sharing itself is in lib/split.js; here it is only shown and changed.
import { fmtDate, inr } from '../lib/format.js';
import { NEW_SPLIT } from '../lib/split.js';
import { Field, Hint, Input, Segmented, Select, cx } from './ui.jsx';

/** An item is known by its MX number, an old balance by what it is for. */
export const lineName = (l) => (l.kind === 'bill' ? [l.name, l.what].filter(Boolean).join(' ') || l.bill : l.what || l.bill);
const isOwn = (own, key) => own[key] !== undefined;
const REASONS = ['Dealer paid less', 'Price agreed lower', 'Damage / transport cut'];
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
/** The check window: what each item and old balance gets, with its due before and after. asked: the discount still waits for a yes, so the rest stays due. */
export const splitRows = (out, asked = false) => out.parts.filter((p) => p.amount > 0).map((p) => [`For ${lineName(p.line)}${p.line.kind === 'bill' && p.line.name !== p.line.bill ? ` · ${p.line.bill}` : ''}`, `${inr(p.amount)} · due ${inr(p.line.due)} → ${inr(asked && out.discount ? Math.max(0, p.line.due - p.amount) : p.after)}`]);

/** value: { how, one, first, off, own } · out: shareOut(...) · onChange(part of value) · lines: engine.payLines */
export function SplitLines({ lines, value, out, amount, onChange }) {
  const { how, one, first, off, own } = value;
  const parts = new Map(out.parts.map((p) => [p.key, p]));
  const bills = [...new Set(lines.map((l) => l.group))].map((g) => ({ key: g, lines: lines.filter((l) => l.group === g) }));
  const tick = (keys, on) => {
    const rest = Object.fromEntries(Object.entries(own).filter(([k]) => !keys.includes(k)));
    onChange(on ? { off: off.filter((k) => !keys.includes(k)), first: [...first.filter((k) => !keys.includes(k)), ...keys], own: rest } : { off: [...new Set([...off, ...keys])], first: first.filter((k) => !keys.includes(k)), own: rest });
  };
  const isOn = (l) => {
    if (how === 'one') return one === l.group;
    if (how === 'item') return one === l.key;
    const p = parts.get(l.key);
    return !!p && (p.amount > 0 || isOwn(own, l.key) || (first.includes(l.key) && !amount));
  };
  const change = (v) => {
    const open = lines.filter((l) => l.due > 0.5);
    const mine = open.filter((l) => l.group === one || l.key === one);
    const from = mine.length ? mine : open;
    // one item: the first one that can take the whole amount, so that nothing goes to his advance without being meant
    onChange({ how: v, ...(v === 'one' ? { one: from[0]?.group || '' } : v === 'item' ? { one: (from.find((l) => l.due >= amount - 0.5) || from[0])?.key || '' } : {}) });
  };
  const changed = how === 'auto' && (off.length > 0 || Object.keys(own).length > 0);
  const due = (before, after, got) =>
    got > 0 ? (
      <>
        {inr(before)} → <b>{inr(after)}</b>
      </>
    ) : (
      <span className="text-muted">{inr(before)} due</span>
    );

  const row = (l, inside) => {
    const p = parts.get(l.key);
    const on = isOn(l);
    const paid = l.due <= 0.5 && !on;
    const wrong = out.wrong[l.key];
    const pick = how !== 'one' || !inside;
    const info = [l.kind === 'bill' ? !inside && l.name !== l.bill && `bill ${l.bill}` : l.what && l.bill, !inside && !(l.kind === 'old' && !l.own) && fmtDate(l.date), l.hold > 0 && `${inr(l.hold)} on hold`].filter(Boolean);
    return (
      <div key={l.key} className={cx('flex flex-wrap items-center gap-x-2 pr-3', on && 'bg-brand-soft/60')}>
        <label className={cx('flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2', inside ? 'pl-7' : 'pl-3.5', paid ? 'opacity-60' : pick && 'cursor-pointer')}>
          {pick && <input type={how === 'auto' ? 'checkbox' : 'radio'} aria-label={lineName(l)} className="h-5 w-5 shrink-0" checked={on} disabled={paid} onChange={(e) => (how === 'one' ? onChange({ one: l.group }) : how === 'item' ? onChange({ one: l.key }) : tick([l.key], e.target.checked))} />}
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[13.5px] font-semibold">{lineName(l)}</span>
            <span className="num block text-[12.5px]">
              {paid ? <span className="text-muted">paid already</span> : due(l.due, p?.after, on ? p?.amount : 0)}
              <span className="text-muted">{info.map((t) => ` · ${t}`).join('')}</span>
            </span>
          </span>
        </label>
        {on && how === 'auto' ? (
          <Input
            type="number"
            inputMode="decimal"
            aria-label={`Amount for ${lineName(l)}`}
            className={cx('!w-28 shrink-0 text-right font-bold', wrong && '!border-neg')}
            value={own[l.key] ?? (p?.amount || '')}
            onChange={(e) => onChange({ own: { ...own, [l.key]: e.target.value } })}
            onBlur={() => own[l.key] === '' && onChange({ own: Object.fromEntries(Object.entries(own).filter(([k]) => k !== l.key)) })}
          />
        ) : (
          p?.amount > 0 && <b className="num shrink-0 text-[13.5px]">{inr(p.amount)}</b>
        )}
        {wrong && (
          <p data-err role="alert" className="w-full pb-2 pl-3.5 text-[12.5px] font-semibold text-neg">
            {wrong}: {inr(l.due)}
          </p>
        )}
      </div>
    );
  };
  /** A bill with several items: its own line on top, one line for each item under it. */
  const billRow = (b) => {
    const [l] = b.lines;
    const got = b.lines.map((x) => parts.get(x.key)).filter((p) => p?.amount > 0);
    const open = b.lines.filter((x) => x.due > 0.5);
    const before = sum(b.lines, (x) => x.due);
    const after = sum(b.lines, (x) => parts.get(x.key)?.after ?? x.due);
    const on = b.lines.some(isOn);
    return (
      <label className={cx('flex min-h-12 items-center gap-3 bg-surface2/70 py-1.5 pl-3.5 pr-3', how !== 'item' && open.length && 'cursor-pointer')}>
        {how !== 'item' && <input type={how === 'one' ? 'radio' : 'checkbox'} aria-label={`Bill ${l.bill}`} className="h-5 w-5 shrink-0" checked={on} disabled={!open.length && !on} onChange={(e) => (how === 'one' ? onChange({ one: b.key }) : tick(open.map((x) => x.key), e.target.checked))} />}
        <span className="min-w-0 flex-1 text-[13px]">
          <b>Bill {l.bill}</b> <span className="text-muted">· {fmtDate(l.date)} · {b.lines.length} items</span>
          <span className="num block text-[12.5px]">{due(before, after, got.length)}</span>
        </span>
      </label>
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <Segmented value={how} onChange={change} options={[['auto', 'Oldest first'], ['one', 'One bill only'], ['item', 'One item only']]} className="w-full" />
      {lines.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {bills.map((b) => (
            <li key={b.key} className="divide-y divide-line">
              {b.lines.length > 1 && billRow(b)}
              {b.lines.map((l) => row(l, b.lines.length > 1))}
            </li>
          ))}
        </ul>
      ) : (
        <Hint>Nothing is open for him. The whole amount is kept as his advance.</Hint>
      )}
      {amount > 0 && out.over > 0 && (
        <p data-err role="alert" className="text-[12.5px] font-semibold text-neg">
          The lines are {inr(out.over)} more than the money received. Make one of them smaller.
        </p>
      )}
      {amount > 0 && out.advance > 0 && lines.length > 0 && <p className="text-[13px] font-semibold text-accent">{inr(out.advance)} kept as advance. His next bill uses it first.</p>}
      {changed && (
        <button type="button" onClick={() => onChange({ ...NEW_SPLIT })} className="min-h-10 self-start text-[13px] font-semibold text-brand underline underline-offset-4">
          Split it by itself again
        </button>
      )}
    </div>
  );
}

/** "Close this bill. The rest is a discount". value: { how, close, closeOn, closeReason } · fixed: opened for the discount, so there is nothing to tick */
export function CloseBill({ out, value, admin, onChange, error, fixed }) {
  const d = out.discount;
  if (!d) return out.rest > 0.5 && !out.over && out.parts.some((p) => p.amount > 0 && p.line.kind === 'old' && p.after > 0.5) ? <Hint>An old balance line stays open with the rest. Only a bill can be closed with a discount.</Hint> : null;
  const what = value.how === 'item' ? d.name : new Set(out.choices.map((x) => x.bill)).size > 1 ? `bill ${d.bill}` : 'this bill';
  return (
    <div className={cx('grid gap-3 rounded-2xl border p-3', value.close ? 'border-warn/50 bg-warn-soft/50' : 'border-line')}>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] font-bold">
        {!fixed && <input type="checkbox" className="h-6 w-6 shrink-0" checked={value.close} onChange={(e) => onChange({ close: e.target.checked })} />}
        <span>
          Close {what}. The rest <span className="num">{inr(d.amount)}</span> is a discount
        </span>
      </label>
      {value.close && (
        <>
          {out.choices.length > 1 ? (
            <Field label="Which item gets the discount?">
              <Select value={d.key} onChange={(e) => onChange({ closeOn: e.target.value })} options={out.choices.map((x) => [x.key, x.name === x.bill ? x.bill : `${x.name} · bill ${x.bill}`])} />
            </Field>
          ) : (
            d.item && <p className="text-[13px]">The discount is for <b>{d.name}</b>.</p>
          )}
          <Field label="Why is it less?" required error={error}>
            <Input value={value.closeReason} onChange={(e) => onChange({ closeReason: e.target.value })} placeholder="Choose below or write it" />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {REASONS.map((x) => (
              <button key={x} type="button" aria-pressed={value.closeReason === x} onClick={() => onChange({ closeReason: x })} className={cx('min-h-10 rounded-full border px-3.5 text-[13px] font-semibold', value.closeReason === x ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface text-muted')}>
                {x}
              </button>
            ))}
          </div>
          <p className="text-[12.5px] text-muted">
            {admin ? `${value.how === 'item' ? d.name : d.bill} is Paid after this. ` : 'The payment is saved now. The discount waits for the OK of the owner or an Admin; until then the rest stays due. '}
            The item stays sold, only the price and the profit are lower.
          </p>
        </>
      )}
    </div>
  );
}
