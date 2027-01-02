// "After this": what a save changes, shown in every check window before it is saved.
import { ArrowRightIcon } from 'lucide-react';
import { cx } from './ui.jsx';

/** effect: from lib/effects.js. Money now is always there, also when it stays as it is. */
export function EffectBlock({ effect, className }) {
  if (!effect || (!effect.lines.length && !effect.now)) return null;
  const line = (l, strong) => (
    <div key={l.key} className={cx('flex items-baseline justify-between gap-3', strong && 'text-[14.5px] font-bold')}>
      <dt className="min-w-0 break-words">{l.label}</dt>
      {(l.was || l.now) && (
        <dd className="num flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <span className="font-normal text-muted">{l.was}</span>
          <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="becomes" />
          <b>{l.now}</b>
        </dd>
      )}
    </div>
  );
  return (
    <div className={cx('rounded-xl bg-surface2 px-3.5 py-3', className)}>
      <p className="text-[12px] font-bold text-muted">After this</p>
      <dl className="mt-1.5 grid gap-1.5 text-[13.5px]">
        {effect.now &&
          (effect.money ? (
            line({ key: 'money', label: 'Money now', ...effect.now }, true)
          ) : (
            <div className="flex items-baseline justify-between gap-3">
              <dt>Money now</dt>
              <dd className="num shrink-0">
                stays <b>{effect.now.now}</b>
              </dd>
            </div>
          ))}
        {effect.lines.map((l) => line(l))}
      </dl>
    </div>
  );
}
