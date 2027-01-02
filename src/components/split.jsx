// "What is this money for?": the money of a dealer shared over his open bills, and the rest that closes a bill as a discount.
// The sharing itself is in lib/split.js; here it is only shown and changed.
import { fmtDate, inr } from '../lib/format.js';
import { NEW_SPLIT } from '../lib/split.js';
import { Field, Hint, Input, Segmented, Select, cx } from './ui.jsx';

/** A bill is known by its number, an old balance by what it is for. */
export const lineName = (l) => (l.kind === 'bill' ? l.bill : l.what || l.bill);
const lineInfo = (l) => (l.kind === 'bill' ? l.what : l.what && l.bill);
const isOwn = (own, key) => own[key] !== undefined;
const REASONS = ['Dealer paid less', 'Price agreed lower', 'Damage / transport cut'];

/** value: { how, one, first, off, own } · out: shareOut(...) · onChange(part of value) */
export function SplitLines({ lines, value, out, amount, onChange, units }) {
  const { how, one, first, off, own } = value;
  const parts = new Map(out.parts.map((p) => [p.key, p]));
  const without = (key) => Object.fromEntries(Object.entries(own).filter(([k]) => k !== key));
  const tick = (key, on) =>
    onChange(on ? { off: off.filter((k) => k !== key), first: [...first.filter((k) => k !== key), key], own: without(key) } : { off: [...off, key], first: first.filter((k) => k !== key), own: without(key) });
  const changed = how !== 'one' && (off.length > 0 || Object.keys(own).length > 0);
  return (
    <div className="flex flex-col gap-2">
      <Segmented value={how} onChange={(v) => onChange({ how: v, ...(v === 'one' && !one ? { one: (lines.find((l) => l.due > 0.5) || {}).key || '' } : {}) })} options={[['auto', 'Oldest first'], ['one', 'One bill only'], ...(units ? [['units', 'Single items']] : [])]} className="w-full" />
      {how !== 'units' &&
        (lines.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {lines.map((l) => {
              const p = parts.get(l.key);
              const on = how === 'one' ? one === l.key : !!p && (p.amount > 0 || isOwn(own, l.key) || (first.includes(l.key) && !amount));
              const paid = l.due <= 0.5 && !on;
              const wrong = out.wrong[l.key];
              return (
                <li key={l.key} className={cx('flex flex-wrap items-center gap-x-2 pr-3', on && 'bg-brand-soft/60')}>
                  <label className={cx('flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pl-3.5', paid ? 'opacity-60' : 'cursor-pointer')}>
                    <input type={how === 'one' ? 'radio' : 'checkbox'} className="h-5 w-5 shrink-0" checked={on} disabled={paid} onChange={(e) => (how === 'one' ? onChange({ one: l.key }) : tick(l.key, e.target.checked))} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[13.5px] font-semibold">{lineName(l)}</span>
                      <span className="num block text-[12.5px]">
                        {paid ? (
                          <span className="text-muted">paid already</span>
                        ) : on && p?.amount > 0 ? (
                          <>
                            {inr(l.due)} → <b>{inr(p.after)}</b>
                          </>
                        ) : (
                          <span className="text-muted">{inr(l.due)} due</span>
                        )}
                        <span className="text-muted">{[lineInfo(l), l.kind === 'old' && !l.own ? '' : fmtDate(l.date), l.hold > 0 && `${inr(l.hold)} on hold`].filter(Boolean).map((t) => ` · ${t}`).join('')}</span>
                      </span>
                    </span>
                  </label>
                  {on && how === 'auto' && (
                    <Input
                      type="number"
                      inputMode="decimal"
                      aria-label={`Amount for ${lineName(l)}`}
                      className={cx('!w-28 shrink-0 text-right font-bold', wrong && '!border-neg')}
                      value={own[l.key] ?? (p?.amount || '')}
                      onChange={(e) => onChange({ own: { ...own, [l.key]: e.target.value } })}
                      onBlur={() => own[l.key] === '' && onChange({ own: without(l.key) })}
                    />
                  )}
                  {wrong && (
                    <p data-err role="alert" className="w-full pb-2 pl-3.5 text-[12.5px] font-semibold text-neg">
                      {wrong}: {inr(l.due)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Hint>Nothing is open for him. The whole amount is kept as his advance.</Hint>
        ))}
      {how !== 'units' && amount > 0 && out.over > 0 && (
        <p data-err role="alert" className="text-[12.5px] font-semibold text-neg">
          The lines are {inr(out.over)} more than the money received. Make one of them smaller.
        </p>
      )}
      {how !== 'units' && amount > 0 && out.advance > 0 && lines.length > 0 && <p className="text-[13px] font-semibold text-accent">{inr(out.advance)} kept as advance. His next bill uses it first.</p>}
      {changed && (
        <button type="button" onClick={() => onChange({ ...NEW_SPLIT })} className="min-h-10 self-start text-[13px] font-semibold text-brand underline underline-offset-4">
          Split it by itself again
        </button>
      )}
    </div>
  );
}

/** "Close this bill. The rest is a discount". value: { close, closeOn, closeReason } · fixed: opened for the discount, so there is nothing to tick */
export function CloseBill({ out, value, admin, onChange, error, fixed, asksAll }) {
  const d = out.discount;
  if (!d) return out.rest > 0.5 && !out.over && out.parts.some((p) => p.amount > 0 && p.line.kind === 'old' && p.after > 0.5) ? <Hint>An old balance line stays open with the rest. Only a bill can be closed with a discount.</Hint> : null;
  return (
    <div className={cx('grid gap-3 rounded-2xl border p-3', value.close ? 'border-warn/50 bg-warn-soft/50' : 'border-line')}>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] font-bold">
        {!fixed && <input type="checkbox" className="h-6 w-6 shrink-0" checked={value.close} onChange={(e) => onChange({ close: e.target.checked })} />}
        <span>
          Close {out.choices.length > 1 ? d.bill : 'this bill'}. The rest <span className="num">{inr(d.amount)}</span> is a discount
        </span>
      </label>
      {value.close && (
        <>
          {out.choices.length > 1 && (
            <Field label="Which bill gets the discount?">
              <Select value={d.key} onChange={(e) => onChange({ closeOn: e.target.value })} options={out.choices.map((x) => [x.key, x.bill])} />
            </Field>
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
            {admin ? `${d.bill} is Paid after this. ` : asksAll ? 'The owner or an Admin gets your request. Nothing is saved before they say yes. ' : 'The payment is saved now. The discount waits for the OK of the owner or an Admin; until then the rest stays due. '}
            The item stays sold, only the price and the profit are lower.
          </p>
        </>
      )}
    </div>
  );
}
