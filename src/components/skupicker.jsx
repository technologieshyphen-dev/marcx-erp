// The SKU box of the bills: type a code, a brand or a model, tap the line. Its list is drawn by the app, not by the phone.
import { ChevronDownIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { recentSkus, searchSkus, skuRows } from '../lib/stocklist.js';
import { useStore } from '../store.jsx';
import { Badge, cx } from './ui.jsx';

const MAX = 60;

/** SKU, name, kind, condition and how many are in stock: the same line on every list. `mark`: only “In stock”, no number. */
export function SkuLine({ sku, name, cat, conds, stock, mark, right, className }) {
  return (
    <span className={cx('flex min-w-0 flex-1 items-center gap-3', className)}>
      <span className="min-w-0 flex-1">
        <b className="block break-words font-mono text-[14px] leading-snug text-ink">{sku || '—'}</b>
        <span className="block text-[13px] leading-snug text-ink/80">{name}</span>
        <span className="block text-[12px] leading-snug text-muted">{[cat, conds].filter(Boolean).join(' · ')}</span>
      </span>
      {right ?? (mark ? stock > 0 && <Badge tone="ok" className="shrink-0">In stock</Badge> : <Badge tone={stock > 0 ? 'ok' : 'muted'} className="shrink-0">{stock > 0 ? `${stock} in stock` : 'no stock'}</Badge>)}
    </span>
  );
}

/**
 * `value`: id of the item. `onPick(item | null)`. `onNew(text)`: "+ New SKU" at the end of the list.
 */
export function SkuPicker({ id, value, onPick, onNew, autoFocus, placeholder = 'Type SKU, brand or model' }) {
  const { S, user } = useStore();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef(null);
  const input = useRef(null);
  const listId = useId();
  const rows = useMemo(() => skuRows(S), [S]);
  const recent = useMemo(() => recentSkus(S, user), [S, user]);
  const now = rows.find((r) => r.id === value);
  const found = useMemo(() => searchSkus(rows, q, recent), [rows, q, recent]);
  const list = [...found.last, ...found.rows].slice(0, MAX);
  const more = found.last.length + found.rows.length - list.length;

  const show = () => {
    setQ('');
    setAt(0);
    setOpen(true);
    setTimeout(() => {
      input.current?.focus();
      // on a phone the keyboard takes half of the screen: the box goes up, the list stays visible
      if (window.innerWidth < 768) box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      // on a computer: down far enough to see the whole list with "+ New SKU"
      else box.current?.querySelector('[role=listbox]')?.parentElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 30);
  };
  const pick = (r) => {
    onPick(r.item);
    setOpen(false);
  };
  const add = () => {
    setOpen(false);
    onNew(q.trim());
  };
  useEffect(() => {
    if (!open) return;
    const away = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  useEffect(() => {
    if (open) box.current?.querySelector('[data-at=true]')?.scrollIntoView({ block: 'nearest' });
  }, [at, open]);
  const key = (e) => {
    const n = list.length + (onNew ? 1 : 0);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAt((x) => (n ? (x + (e.key === 'ArrowDown' ? 1 : n - 1)) % n : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list[at]) pick(list[at]);
      else if (onNew) add();
    } else if (e.key === 'Escape') {
      e.stopPropagation(); // closes the list, not the bill
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    } else if (e.key === 'Tab') setOpen(false);
  };
  const line = (r, i) => (
    <li key={r.id} id={`${listId}-${i}`} role="option" aria-selected={r.id === value} data-at={i === at}>
      <button type="button" tabIndex={-1} onClick={() => pick(r)} onMouseMove={() => at !== i && setAt(i)} className={cx('flex min-h-[60px] w-full items-center px-3.5 py-2.5 text-left', i === at ? 'bg-brand-soft/70' : 'bg-surface')}>
        <SkuLine {...r} />
      </button>
    </li>
  );
  const head = (t) => <li role="presentation" className="bg-surface2 px-3.5 py-1.5 text-[11.5px] font-bold text-muted">{t}</li>;
  return (
    <div ref={box} className="relative scroll-mt-3" data-sku-picker>
      {open ? (
        <label className="relative flex items-center">
          <SearchIcon className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
          <input ref={input} id={id} role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={`${listId}-${at}`} aria-autocomplete="list" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" value={q} onChange={(e) => (setQ(e.target.value), setAt(0))} onKeyDown={key} placeholder={placeholder} className="field h-12 !py-0 !pl-10 !text-[16px]" />
          <button type="button" aria-label="Close the list" onClick={() => setOpen(false)} className="absolute right-1 grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-surface2">
            <XIcon className="h-4 w-4" />
          </button>
        </label>
      ) : (
        <button type="button" id={id} role="combobox" aria-expanded="false" aria-haspopup="listbox" autoFocus={autoFocus} onClick={show} onKeyDown={(e) => /^[\w/]$/.test(e.key) && (e.preventDefault(), show(), setTimeout(() => setQ(e.key), 0))} className="field flex min-h-12 items-center gap-2 !py-2 text-left">
          {now ? (
            <span className="min-w-0 flex-1">
              <b className="block break-words font-mono text-[14px] leading-snug">{now.sku}</b>
              <span className="block text-[13px] leading-snug text-ink/80">{now.name}</span>
            </span>
          ) : (
            <span className="flex min-w-0 flex-1 items-center gap-2 text-[15px] text-muted">
              <SearchIcon className="h-4 w-4 shrink-0" /> {placeholder}
            </span>
          )}
          <ChevronDownIcon className="h-4 w-4 shrink-0 text-muted" />
        </button>
      )}
      {open && (
        <div className="mt-1.5 overflow-hidden rounded-2xl border border-line bg-surface shadow-lift md:absolute md:inset-x-0 md:top-full md:z-30">
          <ul id={listId} role="listbox" aria-label="SKUs" className="scroll-thin max-h-[min(340px,46dvh)] divide-y divide-line overflow-y-auto overscroll-contain">
            {found.last.length > 0 && head('Used last')}
            {list.slice(0, found.last.length).map(line)}
            {found.last.length > 0 && list.length > found.last.length && head('All SKUs')}
            {list.slice(found.last.length).map((r, i) => line(r, i + found.last.length))}
            {!list.length && <li className="px-3.5 py-5 text-center text-[13.5px] text-muted">{rows.length ? `No SKU fits “${q}”.` : 'No SKU yet.'}</li>}
            {more > 0 && <li className="px-3.5 py-2.5 text-center text-[12.5px] text-muted">{more} more. Type to find them.</li>}
          </ul>
          {onNew && (
            <button type="button" tabIndex={-1} onClick={add} data-at={at === list.length} className={cx('flex min-h-[52px] w-full items-center gap-2 border-t border-line px-3.5 text-left text-[14px] font-bold text-brand hover:bg-brand-soft/70', at === list.length && 'bg-brand-soft/70')}>
              <PlusIcon className="h-4 w-4" /> New SKU{q.trim() && !list.length ? ` “${q.trim()}”` : ''}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
