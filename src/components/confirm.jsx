// The popup before every button that changes money, salary, stock, bills, logins or settings.
//   Level 1  the popup says what will happen; "Cancel" is chosen, Enter and a tap outside never confirm
//   Level 2  a word must be typed as well (`word`)
//   Level 3  a code from the company mailbox is needed (`code`), checked again on the server
import { TriangleAlertIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { inr } from '../lib/format.js';
import { api } from '../sync/client.js';
import { EffectBlock } from './effect.jsx';
import { EmailCode } from './remove.jsx';
import { Button, Field, Input, cx } from './ui.jsx';

/** Two taps right after each other must not go through the popup; where money is saved there is more time to read. */
const WAIT_MS = 600;
const WAIT_MONEY_MS = 1500;

function ConfirmDialog({ ask, done }) {
  // `amount`: the money of this entry, named on the button · `extra`: more to choose, e.g. "Do not send this e-mail" · `stop`: it cannot be saved, only say why
  const { title, text, lines = [], effect, money, amount, yes: words, no = 'Cancel', word, code, tone = 'primary', warn, backup, run, stop, extra } = ask;
  // where money is saved the button names the amount
  const yes = amount > 0 && !words ? `Yes, save ${inr(amount)}` : words || 'Yes, save';
  const wait = amount !== undefined || effect?.money || effect?.lines?.length ? WAIT_MONEY_MS : WAIT_MS;
  const [typed, setTyped] = useState('');
  const [mail, setMail] = useState({ challenge: '', code: '' });
  const [awake, setAwake] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const box = useRef(null);
  const cancel = useRef(null);
  const going = useRef(false); // at once, also when two taps come before the window is drawn again
  useEffect(() => {
    const t = setTimeout(() => setAwake(true), wait);
    if (!word && !code) cancel.current?.focus();
    return () => clearTimeout(t);
  }, [word, code, wait]);
  // Escape closes this popup only, not the form under it; Tab stays inside.
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        if (!busy) done(false);
      } else if (e.key === 'Tab') {
        const all = [...box.current.querySelectorAll('button:not([disabled]),input')];
        const at = all.indexOf(document.activeElement);
        if (e.shiftKey ? at <= 0 : at === all.length - 1) {
          e.preventDefault();
          all.at(e.shiftKey ? -1 : 0)?.focus();
        }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [busy, done]);
  const ready = awake && !busy && (!word || typed.trim().toUpperCase() === word) && (!code || mail.code.length === 6);
  const go = async () => {
    if (!ready || going.current) return;
    going.current = true;
    setError('');
    try {
      if (backup) {
        setBusy('Making a backup first…');
        await api.backupNow({ kind: 'before', why: backup });
      }
      setBusy('Saving…');
      const ok = run ? await run({ challenge: mail.challenge, code: mail.code }) : true;
      if (ok === false) {
        going.current = false;
        return setBusy('');
      }
      done(true);
    } catch (e) {
      if (/expired|Too many/i.test(e.message)) setMail({ challenge: '', code: '' });
      going.current = false;
      setBusy('');
      setError(e.message);
    }
  };
  return createPortal(
    <div className="fixed inset-0 z-[68] grid place-items-end sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title} data-confirm>
      <div className="absolute inset-0 animate-fade-in bg-[#070b1d]/60" onClick={() => !busy && done(false)} />
      <div ref={box} className="relative flex max-h-[92dvh] w-full animate-fade-up flex-col rounded-t-3xl bg-surface shadow-lift sm:max-w-md sm:rounded-3xl">
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-5">
          <h2 className="text-[18px] font-bold leading-snug">{title}</h2>
          {text && <p className="mt-2 text-[14px] leading-relaxed text-muted">{text}</p>}
          {warn && (
            <p className="mt-3 flex items-start gap-2.5 rounded-xl bg-warn-soft px-3.5 py-3 text-[13.5px] font-semibold text-ink" role="alert">
              <TriangleAlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-warn" /> {warn}
            </p>
          )}
          {lines.length > 0 && (
            <dl className="scroll-thin mt-3 max-h-[38dvh] divide-y divide-line overflow-y-auto rounded-xl border border-line text-[13.5px]">
              {lines.filter(Boolean).map((l, i) => {
                const [label, value, bold] = Array.isArray(l) ? l : ['', l];
                const whole = typeof value === 'string' && value.length <= 24; // an amount or a date is never broken
                const stacked = !whole && typeof value === 'string' && label.length + value.length > 44; // the item on its own line, what it gets under it
                return (
                  <div key={i} className={cx('px-3.5 py-2', stacked ? 'grid gap-0.5' : 'flex items-baseline justify-between gap-4')}>
                    {label && <dt className={cx('text-muted', whole || stacked ? 'min-w-0 break-words' : 'shrink-0')}>{label}</dt>}
                    <dd className={cx(whole ? 'shrink-0' : 'min-w-0 break-words', label && 'text-right', bold && 'font-bold')}>{value}</dd>
                  </div>
                );
              })}
            </dl>
          )}
          {extra}
          <EffectBlock effect={effect} className="mt-3" />
          {!effect?.now && !effect?.mine && money !== undefined && !money && <p className="mt-3 text-[13.5px] font-semibold">Money now does not change.</p>}
          {backup && <p className="mt-3 text-[13px] text-muted">A full backup goes to Google Drive first. If it fails, nothing is changed.</p>}
          {word && (
            <Field label={`Type ${word} to confirm`} className="mt-4">
              <Input value={typed} autoFocus autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-label={`Type ${word}`} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} className="font-mono tracking-[.15em]" />
            </Field>
          )}
          {code && (
            <div className="mt-4">
              <EmailCode purpose={code} value={mail} onChange={setMail} disabled={!!busy} />
            </div>
          )}
          {error && (
            <p className="mt-4 rounded-xl bg-neg-soft px-3.5 py-2.5 text-[13px] font-semibold text-neg" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="pb-safe flex shrink-0 gap-2 border-t border-line px-5 pt-3">
          <button ref={cancel} type="button" disabled={!!busy} onClick={() => done(false)} className="min-h-12 flex-1 rounded-xl border border-line bg-surface px-4 text-[14px] font-bold ring-offset-2 ring-offset-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50">
            {no}
          </button>
          {!stop && <Button variant={tone} className="min-h-12 flex-[1.4] !whitespace-normal leading-tight" disabled={!ready} onClick={go} onKeyDown={(e) => e.key === 'Enter' && e.repeat && e.preventDefault()}>
            {busy || yes}
          </Button>}
        </footer>
      </div>
    </div>,
    document.body
  );
}

/** Shows the question that `confirm()` of the store asks. One at a time. */
export function ConfirmHost() {
  const { asking, answer } = useStore();
  return asking ? <ConfirmDialog key={asking.key} ask={asking} done={answer} /> : null;
}
