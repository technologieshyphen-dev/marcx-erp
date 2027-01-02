import clsx from 'clsx';

export const cx = clsx;
import {
  CalendarRangeIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileSpreadsheetIcon,
  FunnelIcon,
  InboxIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import { Fragment, cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { NAV_FLAT } from '../nav.js';
import { mlFor } from '../lib/ml.js';
import { downloadRows, tableRows } from '../lib/xlsx.js';
import { TODAY, daysBetween, inr } from '../lib/format.js';
import { periodDays, periodLabelLong, periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import logoDark from '../assets/logo-dark.png';
import logoLight from '../assets/logo-light.png';
import markDark from '../assets/mark-dark.png';
import markLight from '../assets/mark-light.png';
export function Logo({ dark, paper, size = 'md', mark, className }) {
  let a = useStore()?.theme === 'dark';
  let o = paper ? false : (dark ?? a);
  let s = mark ? (o ? markDark : markLight) : o ? logoDark : logoLight;
  let c = mark
    ? {
        sm: 'h-8',
        md: 'h-10',
        lg: 'h-14',
        xl: 'h-16',
      }[size]
    : {
        sm: 'h-9',
        md: 'h-11',
        lg: 'h-16 sm:h-[72px]',
        xl: 'h-14',
      }[size];
  return (
    <img
      src={s}
      alt="marcx — Rebuy the Resold."
      className={cx('w-auto select-none object-contain', c, className)}
      draggable={false}
    />
  );
}
export function Avatar({ name = '', className, tone = 'brand' }) {
  let r = name
    .split(/\s+/)
    .filter((e) => /^[A-Za-z0-9]/.test(e))
    .slice(0, 2)
    .map((e) => e[0])
    .join('')
    .toUpperCase();
  let i = {
    brand: 'bg-brand text-brand-ink',
    accent: 'bg-accent text-white',
    ok: 'bg-ok text-white',
    warn: 'bg-warn text-white',
    muted: 'bg-surface2 text-muted border border-line',
  };
  return (
    <span
      data-noexport
      className={cx(
        'grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-bold',
        i[tone] || i.brand,
        className
      )}
    >
      {r || '?'}
    </span>
  );
}
const BUTTON_VARIANTS = {
  primary: 'bg-brand text-brand-ink shadow-glow hover:brightness-110 active:brightness-95',
  accent: 'bg-accent text-white hover:brightness-105',
  secondary: 'bg-surface text-ink border border-line hover:border-brand/40 hover:bg-surface2',
  ghost: 'text-muted hover:bg-surface2 hover:text-ink',
  soft: 'bg-brand-soft text-brand hover:brightness-95',
  danger: 'bg-neg text-white hover:brightness-110',
  'danger-soft': 'bg-neg-soft text-neg hover:brightness-95',
  ok: 'bg-ok text-white hover:brightness-110',
};
const BUTTON_SIZES = {
  sm: 'h-8 px-3 text-[12.5px] gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-[13.5px] gap-2 rounded-xl',
  lg: 'h-12 px-5 text-[15px] gap-2 rounded-xl',
  icon: 'h-10 w-10 rounded-xl justify-center',
  'icon-sm': 'h-8 w-8 rounded-lg justify-center',
};
export function Button({
  variant = 'primary',
  size = 'md',
  icon: Icon,
  iconRight: IconRight,
  className,
  children,
  ...o
}) {
  return (
    <button
      type="button"
      data-v={variant}
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold transition disabled:pointer-events-none disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className
      )}
      {...o}
    >
      {Icon && (
        <Icon
          className={size === 'sm' || size === 'icon-sm' ? 'h-3.5 w-3.5' : 'h-[18px] w-[18px]'}
          strokeWidth={2.2}
        />
      )}
      {children}
      {IconRight && <IconRight className="h-4 w-4" strokeWidth={2.2} />}
    </button>
  );
}
export function Card({ title, sub, actions, children, className, bodyClass, icon: Icon }) {
  return (
    <section className={cx('min-w-0 rounded-2xl border border-line bg-surface shadow-card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 sm:px-5">
          {Icon && (
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-brand">
              <Icon className="h-4 w-4" />
            </span>
          )}
          <div className="mr-auto min-w-0">
            {title && <h2 className="text-[15.5px] font-bold">{title}</h2>}
            {sub && <p className="mt-0.5 text-[12.5px] text-muted">{sub}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('p-4 sm:p-5', (title || actions) && 'pt-3 sm:pt-4', bodyClass)}>{children}</div>
    </section>
  );
}
/** `main={false}`: the page has its own big buttons. Else the main button stays at the bottom of the screen on phones. */
export function PageHeader({ title, sub, actions, children, main = true, ml }) {
  const { pathname } = useLocation();
  const hint = ml ?? NAV_FLAT.find((n) => n.to === pathname && n.to !== '/')?.hint;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="mr-auto min-w-0 animate-fade-up">
        <h1 className="text-[22px] font-bold sm:text-[26px]">
          {title}
          {hint && <span className="ml-2.5 whitespace-nowrap tracking-normal align-middle font-sans text-[13px] font-semibold text-muted">{hint}</span>}
        </h1>
        {sub && <p className="mt-1 max-w-2xl text-[13px] text-muted">{sub}</p>}
      </div>
      {actions && <div className={cx('flex flex-wrap items-center gap-2', main && 'page-actions')}>{actions}</div>}
      {children}
    </div>
  );
}
const STAT_TONES = {
  brand: 'from-brand/10 text-brand',
  accent: 'from-accent/10 text-accent',
  ok: 'from-ok/10 text-ok',
  warn: 'from-warn/10 text-warn',
  neg: 'from-neg/10 text-neg',
  muted: 'from-muted/10 text-muted',
};
export function Stat({ label, value, sub, icon: Icon, tone = 'brand', onClick, valueTone, className }) {
  const Component = onClick ? 'button' : 'div';
  return (
    <Component
      onClick={onClick}
      className={cx(
        'group relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition',
        onClick && 'hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-lift',
        className
      )}
    >
      <span
        className={cx(
          'pointer-events-none absolute inset-0 bg-gradient-to-br to-transparent opacity-70',
          STAT_TONES[tone]
        )}
      />
      <div className="relative flex items-center justify-between gap-2">
        <span className="line-clamp-2 text-[12px] font-semibold leading-snug text-muted sm:line-clamp-1">
          {label}
        </span>
        {Icon && (
          <span
            className={cx(
              'grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-surface/80 ring-1 ring-line',
              STAT_TONES[tone]
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <b
        className={cx(
          'relative num font-display text-[21px] font-bold leading-tight sm:text-[23px]',
          valueTone
        )}
      >
        {value}
      </b>
      {sub && <span className="relative truncate text-[12px] text-muted">{sub}</span>}
      {onClick && (
        <ChevronRightIcon className="absolute bottom-3 right-3 h-4 w-4 text-muted opacity-0 transition group-hover:opacity-100" />
      )}
    </Component>
  );
}
const BADGE_TONES = {
  brand: 'bg-brand-soft text-brand',
  info: 'bg-brand-soft text-brand',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  neg: 'bg-neg-soft text-neg',
  crit: 'bg-neg text-white',
  accent: 'bg-accent-soft text-accent',
  muted: 'bg-surface2 text-muted ring-1 ring-inset ring-line',
};
export function Badge({ tone = 'muted', children, dot, className }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[11.5px] font-bold',
        BADGE_TONES[tone],
        className
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
export function Money({ v, signed = true, className, plain }) {
  return (
    <span
      className={cx(
        'num whitespace-nowrap font-semibold',
        plain ? '' : v < 0 ? 'text-neg' : v > 0 && signed ? 'text-pos' : '',
        className
      )}
    >
      {inr(v)}
    </span>
  );
}
export function Hint({ children, className }) {
  return <p className={cx('text-[12px] leading-relaxed text-muted', className)}>{children}</p>;
}
export function DefList({ rows, className }) {
  return (
    <dl className={cx('divide-y divide-line rounded-xl border border-line', className)}>
      {rows.filter(Boolean).map(([e, t, n], r) => (
        <div
          key={r}
          className={cx(
            'flex items-center justify-between gap-4 px-3.5 py-2.5 text-[13px]',
            n && 'bg-surface2'
          )}
        >
          <dt className={cx('text-muted', n && 'font-bold text-ink')}>{e}</dt>
          <dd className={cx('num text-right font-semibold', n && 'font-display text-[15px] font-bold')}>
            {t}
          </dd>
        </div>
      ))}
    </dl>
  );
}
/** quiet: without the numbers, for logins that do not see how many bills there are in all. */
export function Tabs({ value, onChange, items, className, quiet }) {
  return (
    <div
      className={cx('no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5', className)}
      role="tablist"
    >
      {items.map(([n, r, i, a]) => {
        let o = value === n;
        return (
          <button
            key={n}
            role="tab"
            aria-selected={o}
            onClick={() => onChange(n)}
            className={cx(
              'inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[13px] font-semibold transition',
              o ? 'bg-ink text-surface shadow-card' : 'text-muted hover:bg-surface2 hover:text-ink'
            )}
          >
            {r}
            {i != null && !quiet && (
              <span
                className={cx(
                  'num rounded-md px-1.5 py-px text-[11px] font-bold',
                  o
                    ? 'bg-surface/20 text-surface'
                    : a === 'neg' && i
                      ? 'bg-neg-soft text-neg'
                      : 'bg-surface2 text-muted ring-1 ring-line'
                )}
              >
                {i}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search…', className }) {
  return (
    <label className={cx('relative flex min-w-0 items-center', className)}>
      <SearchIcon className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field h-10 !py-0 pl-9"
      />
    </label>
  );
}
export function DataTable({
  columns,
  rows,
  rowKey = (e) => e.id,
  onRow,
  foot,
  empty = 'Nothing here yet',
  footMobile,
  dense,
  expanded,
  exportName,
  exportRows, // () => all rows with a header, when the table shows only a part of them
  hide,
  pick, // { ids, onChange }: tick boxes, see components/remove.jsx
}) {
  let tableRef = useRef(null);
  let ticked = new Set(pick?.ids || []);
  let tick = (id, on) => pick.onChange(on ? [...ticked, id] : pick.ids.filter((x) => x !== id));
  let pageIds = pick ? rows.map(rowKey) : [];
  let allOn = pick && pageIds.length > 0 && pageIds.every((id) => ticked.has(id));
  let tickAll = (on) => pick.onChange(on ? [...new Set([...ticked, ...pageIds])] : pick.ids.filter((x) => !pageIds.includes(x)));
  if (hide?.length) {
    foot = foot && foot.filter((_, i) => !hide.includes(columns[i]?.key));
    columns = columns.filter((e) => !hide.includes(e.key));
  }
  if (!rows.length) {
    return <Empty text={empty} />;
  }
  let c = (e, t) => (e.render ? e.render(t) : t[e.key]);
  let blank = (v) => v === '' || v == null || v === false || v === '—';
  let l = columns.find((e) => e.mobile === 'title') || columns[0];
  let u = columns.filter((e) => e.mobile === 'sub');
  let d = columns.find((e) => e.mobile === 'amount');
  let f = columns.find((e) => e.mobile === 'badge');
  let p = columns.filter((e) => !e.mobile && e.label);
  // Unlabelled columns are row actions (buttons): on phones they sit under the row, not inside it.
  let acts = columns.filter((e) => e.mobile === 'actions' || (!e.mobile && !e.label && e !== l));
  return (
    <>
      {exportName && <TableExport name={exportName} tableRef={tableRef} exportRows={exportRows} />}
      <div className="scroll-thin hidden overflow-x-auto rounded-xl border border-line md:block">
        <table ref={tableRef} className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-surface2">
              {pick && (
                <th data-noexport className="w-11 border-b border-line px-2 text-center">
                  <input type="checkbox" className="h-[18px] w-[18px] align-middle" aria-label="Select all on this page" title="Select all on this page" checked={allOn} onChange={(e) => tickAll(e.target.checked)} />
                </th>
              )}
              {columns.map((e) => (
                <th
                  key={e.key}
                  className={cx(
                    'whitespace-nowrap border-b border-line px-3 py-2.5 text-[11.5px] font-bold uppercase tracking-wide text-muted',
                    e.num ? 'text-right' : 'text-left',
                    e.className
                  )}
                >
                  {e.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <Fragment key={rowKey(t)}>
              <tr
                onClick={onRow ? () => onRow(t) : undefined}
                className={cx(
                  'border-b border-line last:border-0 transition',
                  onRow && 'cursor-pointer hover:bg-brand-soft/40',
                  ticked.has(rowKey(t)) && 'bg-brand-soft/60'
                )}
              >
                {pick && (
                  <td data-noexport className="px-2 text-center" onClick={(ev) => ev.stopPropagation()}>
                    <label className="grid h-9 w-9 cursor-pointer place-items-center">
                      <input type="checkbox" className="h-[18px] w-[18px]" aria-label={`Select ${rowKey(t)}`} checked={ticked.has(rowKey(t))} onChange={(ev) => tick(rowKey(t), ev.target.checked)} />
                    </label>
                  </td>
                )}
                {columns.map((e) => (
                  <td
                    key={e.key}
                    className={cx(
                      'px-3 align-middle',
                      dense ? 'py-2' : 'py-3',
                      e.num && 'num whitespace-nowrap text-right',
                      /^(d|date|at)$/.test(e.key) && 'whitespace-nowrap',
                      e.className
                    )}
                  >
                    {c(e, t)}
                  </td>
                ))}
              </tr>
              {expanded?.(t) && (
                <tr className="border-b border-line" data-noexport>
                  <td colSpan={columns.length + (pick ? 1 : 0)} className="px-3 pb-3">
                    {expanded(t)}
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
          {foot && (
            <tfoot>
              <tr className="bg-surface2 font-bold">
                {pick && <td data-noexport />}
                {foot.map((t, n) => (
                  <td
                    key={n}
                    className={cx('px-3 py-2.5', columns[n]?.num && 'num whitespace-nowrap text-right')}
                  >
                    {t}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <ul className="flex flex-col gap-2 md:hidden">
        {pick && (
          <li>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-1 text-[13px] font-semibold text-muted">
              <input type="checkbox" className="h-5 w-5" checked={allOn} onChange={(e) => tickAll(e.target.checked)} /> Select all on this page
            </label>
          </li>
        )}
        {rows.map((e) => (
          <li key={rowKey(e)} className={cx(pick && 'relative')}>
            {pick && (
              <label className="absolute left-0 top-0 z-[1] grid h-12 w-11 cursor-pointer place-items-center">
                <input type="checkbox" className="h-5 w-5" aria-label={`Select ${rowKey(e)}`} checked={ticked.has(rowKey(e))} onChange={(ev) => tick(rowKey(e), ev.target.checked)} />
              </label>
            )}
            <button
              type="button"
              onClick={onRow ? () => onRow(e) : undefined}
              disabled={!onRow}
              className={cx('w-full rounded-xl border bg-surface p-3.5 text-left shadow-card transition active:scale-[.99] disabled:active:scale-100', pick && 'pl-11', ticked.has(rowKey(e)) ? 'border-brand bg-brand-soft/50' : 'border-line')}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 font-semibold">{c(l, e)}</div>
                {d && (
                  <div className="num shrink-0 text-right font-display text-[15px] font-bold">{c(d, e)}</div>
                )}
              </div>
              {(u.length > 0 || f) && (
                <div className="mt-1 flex items-center justify-between gap-2 text-[12.5px] text-muted">
                  <div className="min-w-0">
                    {u
                      .map((t) => [t.key, c(t, e)])
                      .filter(([, v]) => !blank(v))
                      .map(([k, v], n) => (
                        <span key={k}>
                          {n > 0 && ' · '}
                          {v}
                        </span>
                      ))}
                  </div>
                  {f && <div className="shrink-0">{c(f, e)}</div>}
                </div>
              )}
              {p.some((t) => !blank(c(t, e))) && (
                <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-dashed border-line pt-2.5 text-[12px]">
                  {p
                    .map((t) => [t, c(t, e)])
                    .filter(([, v]) => !blank(v))
                    .map(([t, v]) => (
                      <div key={t.key} className="flex min-w-0 items-baseline justify-between gap-2">
                        <dt className={cx('text-muted', t.num ? 'min-w-0' : 'shrink-0')}>{t.label}</dt>
                        <dd className={cx('num text-right font-semibold', t.num ? 'shrink-0 whitespace-nowrap' : 'min-w-0 break-words')}>{v}</dd>
                      </div>
                    ))}
                </dl>
              )}
            </button>
            {acts.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 empty:hidden" onClick={(ev) => ev.stopPropagation()}>
                {acts.map((t) => (
                  <Fragment key={t.key}>{c(t, e)}</Fragment>
                ))}
              </div>
            )}
            {expanded?.(e) && <div className="mt-2">{expanded(e)}</div>}
          </li>
        ))}
        {footMobile && (
          <li className="rounded-xl bg-surface2 px-3.5 py-3 text-[12.5px] font-semibold ring-1 ring-line">
            {footMobile}
          </li>
        )}
      </ul>
    </>
  );
}
/** Excel + CSV of exactly what the table shows (filters already applied). */
export function TableExport({ name, tableRef, className, exportRows }) {
  let [busy, setBusy] = useState(false);
  let run = async (fmt) => {
    setBusy(true);
    try {
      let rows = exportRows ? exportRows() : tableRows(tableRef.current);
      await downloadRows(`${name}-${TODAY}`, rows, fmt);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cx('mb-2 flex justify-end gap-1.5', className)}>
      <Button size="sm" variant="secondary" icon={FileSpreadsheetIcon} disabled={busy} onClick={() => run('xlsx')}>
        {busy ? 'Preparing…' : 'Excel'}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => run('csv')}>
        CSV
      </Button>
    </div>
  );
}
export function Empty({ text = 'Nothing here yet', icon: Icon = InboxIcon, action }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-4 py-10 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-surface2 text-muted">
        <Icon className="h-5 w-5" />
      </span>
      <p className="text-[13px] font-medium text-muted">{text}</p>
      {action}
    </div>
  );
}
/** at = index of the step in progress; reached = index of the last step already done (shown ticked). */
export function Steps({ steps, at, reached }) {
  return (
    <ol className="flex items-center gap-1">
      {steps.map((n, r) => {
        let i = reached != null ? r <= reached : r < at;
        let a = reached != null ? r === reached : r === at;
        return (
          <li key={n} className="flex min-w-0 flex-1 items-center gap-1">
            <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <span
                className={cx(
                  'grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold ring-4',
                  i
                    ? 'bg-ok text-white ring-ok-soft'
                    : a
                      ? 'bg-brand text-brand-ink ring-brand-soft'
                      : 'bg-surface2 text-muted ring-transparent border border-line'
                )}
              >
                {i ? <CheckIcon className="h-3.5 w-3.5" strokeWidth={3} /> : r + 1}
              </span>
              <span className={cx('truncate text-[11px] font-semibold', a ? 'text-ink' : 'text-muted')}>
                {n}
              </span>
            </div>
            {r < steps.length - 1 && (
              <span className={cx('mb-5 h-0.5 flex-1 rounded', i ? 'bg-ok' : 'bg-line')} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
// Open dialogs form a stack: Escape closes only the top one; the page scrolls again when the last closes.
const openDialogs = [];
function useEscape(e, t) {
  // the newest close function without re-registering: otherwise the outer dialog would come on top after a redraw
  let latest = useRef(t);
  latest.current = t;
  useEffect(() => {
    if (!e) {
      return;
    }
    let me = { close: () => latest.current?.() };
    openDialogs.push(me);
    let n = (ev) => ev.key === 'Escape' && openDialogs[openDialogs.length - 1] === me && me.close();
    window.addEventListener('keydown', n);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', n);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      if (!openDialogs.length) document.body.style.overflow = '';
    };
  }, [e]);
}
/** Dialogs are drawn on <body> so a sheet opened from inside another dialog still covers the whole screen. */
const toBody = (node) => (typeof document === 'undefined' ? node : createPortal(node, document.body));
export function Modal({ open, onClose, title, sub, children, footer, wide, badge, onTop }) {
  useEscape(open, onClose);
  return open ? toBody(
    <div
      className={cx('fixed inset-0', onTop ? 'z-[65]' : 'z-50')}
      role="dialog"
      aria-modal="true"
      aria-label={typeof title == 'string' ? title : 'Details'}
    >
      <div
        className="absolute inset-0 animate-fade-in bg-[#070b1d]/55 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        className={cx(
          'absolute flex flex-col bg-surface shadow-lift',
          'inset-x-0 bottom-0 max-h-[94dvh] animate-slide-up rounded-t-3xl',
          'md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:animate-slide-in md:rounded-none md:rounded-l-3xl',
          wide ? 'md:w-[min(860px,94vw)]' : 'md:w-[min(560px,94vw)]'
        )}
      >
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-line md:hidden" />
        <header className="flex items-start gap-3 border-b border-line px-5 pb-3.5 pt-3 md:pt-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-bold">{title}</h2>
              {badge}
            </div>
            {sub && <p className="mt-0.5 text-[12.5px] text-muted">{sub}</p>}
          </div>
          <Button variant="ghost" size="icon-sm" icon={XIcon} onClick={onClose} aria-label="Close" />
        </header>
        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="pb-safe flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface2/60 px-5 pt-3">
            {footer}
          </footer>
        )}
      </div>
    </div>
  ) : null;
}
/** Dialog footers on a phone: the less used buttons wait behind "More"; on a computer all are shown. */
export function MoreActions({ children }) {
  let [open, setOpen] = useState(false);
  return (
    <>
      <div className={cx(open ? 'flex w-full flex-wrap justify-end gap-2' : 'hidden', 'sm:contents')}>{children}</div>
      <Button variant="ghost" className="mr-auto sm:hidden" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Less' : 'More…'}
      </Button>
    </>
  );
}
export function Sheet({ open, onClose, title, children, footer }) {
  useEscape(open, onClose);
  return open ? toBody(
    <div
      className="fixed inset-0 z-[60] grid place-items-end p-0 sm:place-items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="absolute inset-0 animate-fade-in bg-[#070b1d]/55" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full animate-fade-up flex-col rounded-t-3xl bg-surface shadow-lift sm:max-w-md sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-5">
          <h2 className="text-[16px] font-bold">{title}</h2>
          <Button variant="ghost" size="icon-sm" icon={XIcon} onClick={onClose} aria-label="Close" />
        </header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="pb-safe flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 pt-3">{footer}</footer>}
      </div>
    </div>
  ) : null;
}
export function PromptDialog({
  open,
  onClose,
  title,
  label,
  type = 'text',
  initial = '',
  okText = 'Save',
  tone = 'primary',
  hint,
  onOk,
}) {
  let [u, d] = useState(initial);
  useEffect(() => {
    if (open) {
      d(initial);
    }
  }, [open, initial]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={tone} onClick={() => onOk(u)}>
            {okText}
          </Button>
        </>
      }
    >
      <Field label={label} hint={hint}>
        {type === 'textarea' ? (
          <textarea className="field min-h-[90px]" value={u} onChange={(e) => d(e.target.value)} autoFocus />
        ) : (
          <input
            className="field"
            type={type}
            value={u}
            onChange={(e) => d(e.target.value)}
            autoFocus
            inputMode={type === 'number' ? 'decimal' : undefined}
          />
        )}
      </Field>
    </Sheet>
  );
}
export function Field({ label, mark, hint, error, children, className, required }) {
  let o = useId();
  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={o} className="text-[12.5px] font-semibold text-ink/80">
          {label}
          {required && <span className="text-neg">{' *'}</span>}
          {mlFor(label) && <span aria-hidden className="ml-1.5 text-[11px] font-normal text-muted">{mlFor(label)}</span>}
          {mark}
        </label>
      )}
      {isValidElement(children) && !children.props.id ? cloneElement(children, { id: o }) : children}
      {error ? (
        <p data-err role="alert" className="text-[12.5px] font-semibold text-neg">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11.5px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
export const Input = ({ className, ...t }) => <input className={cx('field', className)} {...t} />;
export const Select = ({ className, options, children, ...r }) => (
  <select
    className={cx(
      'field appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-8',
      className
    )}
    style={{
      backgroundImage:
        "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23616a87' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
    }}
    {...r}
  >
    {options
      ? options.map((e) =>
          Array.isArray(e) ? (
            <option key={e[0]} value={e[0]}>
              {e[1]}
            </option>
          ) : (
            <option key={e} value={e}>
              {e}
            </option>
          )
        )
      : children}
  </select>
);
export const Textarea = ({ className, ...t }) => (
  <textarea className={cx('field min-h-[80px]', className)} {...t} />
);
export function Segmented({ value, onChange, options, className }) {
  return (
    <div
      className={cx('grid gap-1 rounded-xl bg-surface2 p-1 ring-1 ring-line', className)}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))`,
      }}
    >
      {options.map(([n, r]) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          className={cx(
            'h-9 truncate rounded-lg px-2 text-[12.5px] font-semibold transition',
            value === n ? 'bg-surface text-brand shadow-card ring-1 ring-line' : 'text-muted hover:text-ink'
          )}
        >
          {r}
        </button>
      ))}
    </div>
  );
}
export function Toggle({ checked, onChange, label, hint, disabled }) {
  return (
    <label className={cx('flex items-start justify-between gap-4 rounded-xl border border-line bg-surface px-3.5 py-3', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <span>
        <span className="block text-[13px] font-semibold">{label}</span>
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
      <span className="relative mt-0.5 shrink-0">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="block h-6 w-11 rounded-full bg-line transition peer-checked:bg-brand" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}
export function Callout({ tone = 'info', title, children, icon: Icon, action }) {
  let a = {
    info: 'bg-brand-soft/60 border-brand/20 text-brand',
    warn: 'bg-warn-soft border-warn/25 text-warn',
    neg: 'bg-neg-soft border-neg/30 text-neg',
    ok: 'bg-ok-soft border-ok/25 text-ok',
  };
  return (
    <div className={cx('flex items-start gap-3 rounded-xl border px-3.5 py-3', action && 'flex-wrap', a[tone])}>
      {Icon && <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0" />}
      <div className={cx('flex-1 text-[12.5px] text-ink/85', action ? 'min-w-[220px]' : 'min-w-0')}>
        {title && <b className={cx('block text-[13px]', a[tone].split(' ').pop())}>{title}</b>}
        {children}
      </div>
      {action}
    </div>
  );
}
function usePeriodInfo(e) {
  let { c, month } = useStore();
  let r = e || month;
  let i = c.pRange(r);
  let a = r === c.curPeriod();
  return {
    key: r,
    ...i,
    name: periodName(r),
    short: periodShort(r),
    dates: periodSpan(r, c.RULES),
    label: periodLabelLong(r, c.RULES),
    days: periodDays(r, c.RULES),
    isCur: a,
    dayN: a ? daysBetween(i.start, TODAY) + 1 : null,
  };
}
export function PeriodPicker({ className, compact }) {
  let { c, month, setMonth } = useStore();
  let a = c.months().slice().reverse();
  if (!a.includes(month)) {
    a.unshift(month);
  }
  return (
    <label className={cx('relative block', className)}>
      <span className="sr-only">Month</span>
      <CalendarRangeIcon className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand" />
      <select
        value={month}
        onChange={(e) => setMonth(e.target.value)}
        className={cx(
          'field h-10 w-auto cursor-pointer appearance-none rounded-full !py-0 pl-9 pr-8 text-[13px] font-semibold',
          compact && 'max-w-[150px] lg:max-w-[220px] xl:max-w-[320px]'
        )}
      >
        {a.map((e) => (
          <option key={e} value={e}>
            {periodShort(e)}
            {' · '}
            {periodSpan(e, c.RULES)}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted" />
    </label>
  );
}
export function PeriodChip({ className }) {
  let t = usePeriodInfo();
  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-brand/15 bg-brand/[0.05] px-3.5 py-2 text-[12.5px]',
        className
      )}
    >
      <CalendarRangeIcon className="h-4 w-4 text-brand" />
      <b className="font-display">{t.name}</b>
      <span className="num text-muted">{t.dates}</span>
      <span className="num text-muted">
        {'· '}
        {t.days}
        {' days'}
      </span>
      {t.isCur && (
        <span className="num rounded-full bg-brand px-2 py-px text-[11px] font-bold text-white">
          {'Day '}
          {t.dayN}
          {' of '}
          {t.days}
        </span>
      )}
      <span className="text-muted">
        {'· Salary day '}
        {new Date(`${t.end}T00:00:00`).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
        })}
        {', the month ends'}
      </span>
    </div>
  );
}
export function PeriodTag({ rec, field = 'date' }) {
  let { c } = useStore();
  let r = c.pOf(rec, field);
  return (
    <span
      className={cx(
        'num inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] font-bold',
        rec?.periodOverride
          ? 'bg-accent/15 text-[rgb(var(--accent-ink,180_110_0))]'
          : 'bg-surface2 text-muted ring-1 ring-line'
      )}
      title={rec?.periodOverride ? 'Month chosen by hand' : 'Month from the date'}
    >
      {periodShort(r)}
      {rec?.periodOverride ? ' ✎' : ''}
    </span>
  );
}
export function TaxViewSelect({ className }) {
  let { taxView, setTaxView } = useStore();
  return (
    <label className={cx('relative block', className)}>
      <span className="sr-only">Tax filter</span>
      <FunnelIcon className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
      <select
        value={taxView}
        onChange={(e) => setTaxView(e.target.value)}
        className={cx(
          'field h-10 w-auto cursor-pointer appearance-none rounded-full !py-0 pl-9 pr-8 text-[13px] font-semibold',
          taxView !== 'all' && '!border-accent !bg-accent/10'
        )}
      >
        <option value="all">All sales</option>
        <option value="tax">GST bills only</option>
        <option value="notax">Normal bills only</option>
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted" />
    </label>
  );
}
export function TaxViewBanner() {
  let { c, taxView, setTaxView, month } = useStore();
  if (taxView === 'all') {
    return null;
  }
  let i = c
    .sales()
    .filter((t) => c.pOf(t) === month)
    .filter((e) => (taxView === 'tax' ? e.tax === 'bos' : e.tax !== 'bos'));
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-accent/30 bg-accent/10 px-4 py-2 text-[12.5px] font-semibold sm:px-6">
      <FunnelIcon className="h-4 w-4" />
      {'FILTER ON — showing '}
      {taxView === 'tax' ? 'GST bills only' : 'Normal bills only'}.
      <span className="font-normal text-muted">
        {i.length}
        {' other bills of this month are hidden, but they count in every total marked “All”.'}
      </span>
      <button
        onClick={() => setTaxView('all')}
        className="ml-auto inline-flex items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-[11.5px] text-surface"
      >
        <XIcon className="h-3.5 w-3.5" />
        Show all
      </button>
    </div>
  );
}
export function PeriodFilter({ value, onChange, className }) {
  let { c, month } = useStore();
  return (
    <Select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={className}
      aria-label="Month"
      options={[
        ['all', 'All months'],
        ['sel', `${periodShort(month)} · ${periodSpan(month, c.RULES)}`],
        ...c
          .months()
          .slice()
          .reverse()
          .filter((e) => e !== month)
          .map((e) => [e, `${periodShort(e)} · ${periodSpan(e, c.RULES)}`]),
      ]}
    />
  );
}
export const periodMatch = (e, t, n, r, i) => n === 'all' || e.pOf(r, i) === (n === 'sel' ? t : n);
