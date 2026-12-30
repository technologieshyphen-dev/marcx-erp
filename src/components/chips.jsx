// Filter chips with their own light list: a panel at the bottom on the phone, a small menu under the chip on a computer.
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './ui.jsx';

// on the phone the chips fill a grid, so that no row has to be moved sideways
const chip = 'inline-flex min-h-11 min-w-0 max-w-full items-center justify-center gap-1.5 rounded-full border px-2 text-[13px] font-semibold transition sm:px-3.5 md:min-h-9';
const colours = (on) => (on ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface text-ink/80 hover:border-brand/40');

/** One tap: on or off. */
export function Chip({ on, onClick, children, count, ...rest }) {
  return (
    <button type="button" aria-pressed={!!on} onClick={onClick} className={cx(chip, on ? 'border-brand bg-brand text-brand-ink' : colours(false))} {...rest}>
      {children}
      {count != null && <span className={cx('num text-[12.5px]', on ? 'opacity-85' : 'text-muted')}>{count}</span>}
    </button>
  );
}

/** options: [[value, words, count?]]. The empty value means "all". */
export function FilterChip({ label, short = label, value, onChange, options, on = value !== '' }) {
  const ref = useRef(null);
  const [at, setAt] = useState(null);
  const words = options.find(([v]) => v === value)?.[1];
  const close = () => {
    setAt(null);
    ref.current?.focus();
  };
  const open = () => {
    const r = ref.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    setAt(window.innerWidth < 640 ? {} : { left: Math.max(12, Math.min(r.left, window.innerWidth - 272)), ...(below > 260 ? { top: r.bottom + 6, maxHeight: Math.min(360, below - 20) } : { bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(360, r.top - 20) }) });
  };
  useEffect(() => {
    if (!at) return;
    const key = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', close);
    };
  }, [at]);
  const phone = at && at.left === undefined;
  return (
    <>
      <button ref={ref} type="button" aria-haspopup="listbox" aria-expanded={!!at} onClick={open} className={cx(chip, colours(on))}>
        <span className="truncate">{on ? words || label : <><span className="sm:hidden">{short}</span><span className="max-sm:hidden">{label}</span></>}</span>
        <ChevronDownIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
      </button>
      {at &&
        createPortal(
          <div className="fixed inset-0 z-[70]" role="presentation">
            <div className={cx('absolute inset-0', phone && 'animate-fade-in bg-[#070b1d]/45')} onClick={close} />
            <div className={cx('absolute flex flex-col overflow-hidden border border-line bg-surface shadow-lift', phone ? 'pb-safe inset-x-0 bottom-0 max-h-[75dvh] rounded-t-3xl' : 'w-[260px] rounded-2xl')} style={phone ? undefined : at}>
              {phone && <b className="px-5 pb-2 pt-4 text-[15px]">{label}</b>}
              <ul role="listbox" aria-label={label} className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain py-1.5">
                {options.map(([v, t, n]) => (
                  <li key={v} role="option" aria-selected={v === value}>
                    <button type="button" onClick={() => (onChange(v), close())} className={cx('flex min-h-12 w-full items-center gap-3 px-5 text-left text-[14.5px] font-medium hover:bg-brand-soft/60 md:min-h-10 md:px-4 md:text-[13.5px]', v === value && 'text-brand')}>
                      <CheckIcon className={cx('h-4 w-4 shrink-0', v !== value && 'invisible')} />
                      <span className="min-w-0 flex-1">{t}</span>
                      {n != null && <span className="num text-[13px] text-muted">{n}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
