// Small parts used by many entry forms and lists: the date rule, who entered it, a list of money lines, the list behind a number.
import { ArrowRightIcon, ChevronRightIcon, InfoIcon, LockIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { canBackdate, importOpen, isLive } from '../lib/live.js';
import { TODAY, fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { Button, Empty, Field, Input, Modal, Select, cx } from './ui.jsx';

/** The date of a new entry. In "Live" it is always today; the owner can open older dates for a short time in Settings. */
export function EntryDate({ value, onChange, label = 'Date', hint, className, min, max = TODAY, required, edit }) {
  const { S, user } = useStore();
  const free = edit || canBackdate(S.settings, user);
  if (!free)
    return (
      <Field label={label} className={className} hint="Always today">
        <span className="field flex items-center gap-2 bg-surface2 font-semibold">
          <LockIcon className="h-4 w-4 shrink-0 text-muted" /> {fmtDate(TODAY)}
        </span>
      </Field>
    );
  const older = isLive(S.settings) && importOpen(S.settings) && value < TODAY;
  return (
    <Field label={label} className={className} required={required} hint={older ? 'Older date: noted in the audit log' : hint}>
      <Input type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** "Bought by" / "Sold by": the person who is signed in. Only the owner (or a login without a staff name) can choose. */
export function WhoField({ label, value, onChange, required, hint, className }) {
  const { S, c, user } = useStore();
  const fixed = user.role !== 'owner' && user.staffId;
  if (fixed)
    return (
      <Field label={label} className={className} hint="The person who is signed in">
        <span className="field flex items-center gap-2 bg-surface2 font-semibold">
          <LockIcon className="h-4 w-4 shrink-0 text-muted" /> {c.staffName(user.staffId)}
        </span>
      </Field>
    );
  return (
    <Field label={label} required={required} hint={hint} className={className}>
      <Select value={value} onChange={(e) => onChange(e.target.value)} options={[['', 'Choose…'], ...S.staff.filter((s) => !s.left || s.id === value).map((s) => [s.id, s.name])]} />
    </Field>
  );
}

/** Filter "Entered by" above a list. rows: the records of the list. */
export function ByFilter({ rows, value, onChange, className }) {
  const { c } = useStore();
  const names = [...new Set(rows.map((r) => c.enteredBy(r)).filter(Boolean))].sort();
  if (names.length < 2 && !value) return null;
  return <Select aria-label="Entered by" className={className} value={value} onChange={(e) => onChange(e.target.value)} options={[['', 'Entered by: all'], ...names.map((n) => [n, `Entered by ${n}`])]} />;
}

/** Which investors' money pays this purchase bill. value: [{ who, amount }], total: the bill. Empty = company money. */
export function FundField({ value, onChange, total }) {
  const { c } = useStore();
  const people = c.capitalGroups().list.find((g) => g.id === 'investor')?.rows.map((r) => r.p) || [];
  if (!people.length) return null;
  const list = value || [];
  const set = (i, patch) => onChange(list.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  const sum = list.reduce((a, x) => a + (+x.amount || 0), 0);
  return (
    <div className="rounded-2xl border border-line p-3.5">
      <label className="flex min-h-9 cursor-pointer items-center gap-3 text-[13.5px] font-semibold">
        <input type="checkbox" className="h-5 w-5" checked={list.length > 0} onChange={(e) => onChange(e.target.checked ? [{ who: people.length === 1 ? people[0].id : '', amount: String(total || '') }] : [])} />
        Paid from an outside investor’s money
      </label>
      {list.length > 0 && (
        <div className="mt-2 grid gap-2">
          {list.map((x, i) => (
            <div key={i} className="grid grid-cols-[1fr_130px_auto] items-center gap-2">
              <Select aria-label="Investor" value={x.who} onChange={(e) => set(i, { who: e.target.value })} options={[['', 'Choose the investor'], ...people.map((p) => [p.id, p.name])]} />
              <Input aria-label="Amount from this investor" type="number" inputMode="decimal" value={x.amount} onChange={(e) => set(i, { amount: e.target.value })} />
              <Button size="icon" variant="ghost" icon={XIcon} aria-label="Remove" onClick={() => onChange(list.filter((_, n) => n !== i))} />
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <Button size="sm" variant="soft" onClick={() => onChange([...list, { who: '', amount: String(Math.max(0, total - sum) || '') }])}>
              Another investor
            </Button>
            <span className={cx('text-muted', sum > total + 0.5 && 'font-bold text-neg')}>{sum > total + 0.5 ? 'More than the bill' : `Company money: ${inr(Math.max(0, total - sum))}`}</span>
          </div>
          <span className="text-[12.5px] text-muted">Their share is worked out from the profit of these items.</span>
        </div>
      )}
    </div>
  );
}

/** "Entered by Nimisha · 28 Dec, 10:12 am" */
export function EnteredBy({ rec, className }) {
  const { c } = useStore();
  const name = c.enteredBy(rec);
  if (!name) return null;
  return (
    <span className={cx('text-[12px] text-muted', className)}>
      Entered by <b className="font-semibold text-ink/80">{name}</b>
      {rec.enteredAt ? ` · ${fmtDateTime(rec.enteredAt)}` : ''}
    </span>
  );
}

/** A short explanation behind a small "i". */
export function Info({ children, label = 'What is this?' }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block align-middle" data-noexport>
      <button type="button" aria-label={label} aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen(!open))} onBlur={() => setOpen(false)} className="-my-2 inline-grid h-9 w-9 place-items-center rounded-full text-muted hover:text-brand">
        <InfoIcon className="h-4 w-4" />
      </button>
      {open && <span role="tooltip" className="absolute left-1/2 top-full z-30 w-60 -translate-x-1/2 rounded-xl border border-line bg-surface p-3 text-left text-[12.5px] font-normal normal-case leading-relaxed tracking-normal text-ink shadow-lift">{children}</span>}
    </span>
  );
}

/**
 * Money lines under each other; every line opens the list behind it.
 * rows: [{ label, sub, amount, onClick, strong, tone, info, indent, plus }]
 */
export function MoneyLines({ rows, className }) {
  return (
    <ul className={cx('overflow-hidden rounded-xl border border-line', className)}>
      {rows.filter(Boolean).map((r, i) => {
        const Tag = r.onClick ? 'button' : 'div';
        return (
          <li key={r.key || i} className={cx('border-b border-line last:border-0', r.strong && 'bg-surface2')}>
            <Tag {...(r.onClick ? { type: 'button', onClick: r.onClick } : {})} className={cx('flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left', r.indent && 'pl-7', r.onClick && 'transition hover:bg-brand-soft/40')}>
              <span className="min-w-0 flex-1">
                <span className={cx('block text-[13.5px]', r.strong ? 'font-bold' : 'font-medium')}>
                  {r.label}
                  {r.info && <Info>{r.info}</Info>}
                </span>
                {r.sub && <span className="block text-[12px] text-muted">{r.sub}</span>}
              </span>
              <span className={cx('num shrink-0 whitespace-nowrap text-right', r.strong ? 'font-display text-[17px] font-bold' : 'text-[14.5px] font-semibold', r.tone === 'neg' ? 'text-neg' : r.tone === 'pos' ? 'text-brand' : r.tone === 'muted' && 'text-muted')}>
                {r.text ?? `${r.plus && r.amount > 0 ? '+ ' : ''}${r.amount < 0 ? '− ' : ''}${inr(Math.abs(r.amount))}`}
              </span>
              {r.onClick ? <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" /> : <span className="w-4 shrink-0" />}
            </Tag>
          </li>
        );
      })}
    </ul>
  );
}

/** The list behind a number. list: { title, sub, rows: [{ key, label, sub, amount, go }], total, page: [path, words] } */
export function Behind({ list, onClose }) {
  const nav = useNavigate();
  if (!list) return null;
  const sum = list.total ?? list.rows.reduce((a, r) => a + (+r.amount || 0), 0);
  return (
    <Modal
      open
      onClose={onClose}
      title={list.title}
      sub={list.sub}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {list.page && (
            <Button iconRight={ArrowRightIcon} onClick={() => (onClose(), nav(list.page[0]))}>
              {list.page[1]}
            </Button>
          )}
        </>
      }
    >
      {list.rows.length ? (
        <>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {list.rows.map((r, i) => {
              const Tag = r.go ? 'button' : 'div';
              return (
                <li key={r.key || i}>
                  <Tag {...(r.go ? { type: 'button', onClick: () => (onClose(), nav(r.go)) } : {})} className={cx('flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left', r.go && 'hover:bg-brand-soft/40')}>
                    <span className="min-w-0 flex-1">
                      <b className="block text-[13.5px]">{r.label}</b>
                      {r.sub && <span className="block text-[12px] text-muted">{r.sub}</span>}
                    </span>
                    {r.amount != null && <b className={cx('num shrink-0 text-[14px]', r.amount < 0 && 'text-neg')}>{inr(r.amount)}</b>}
                    {r.go && <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" />}
                  </Tag>
                </li>
              );
            })}
          </ul>
          {!list.noTotal && (
            <div className="mt-3 flex justify-between rounded-xl bg-surface2 px-3.5 py-3 text-[14px] font-bold">
              <span>{list.totalLabel || `Total · ${list.rows.length} line${list.rows.length === 1 ? '' : 's'}`}</span>
              <span className="num">{inr(sum)}</span>
            </div>
          )}
        </>
      ) : (
        <Empty text={list.empty || 'Nothing here'} />
      )}
    </Modal>
  );
}
