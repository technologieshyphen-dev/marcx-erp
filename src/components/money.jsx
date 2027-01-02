// Money: how an entry was paid (Cash, Bank, UPI), the "Money now" card, what there was on the first day, the note of the real bank balance.
// There is one balance for the business. Cash, Bank and UPI are only labels.
import { ArrowLeftRightIcon, ArrowRightIcon, BanknoteIcon, LandmarkIcon, SmartphoneIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { isAdmin } from '../lib/access.js';
import { addTransfer } from '../lib/actions.js';
import { stateOn } from '../lib/asof.js';
import { createEngine } from '../lib/engine.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { HOW, MODES_OF, accountForMode, allAccounts, howLabel, poolOpening, saveBankNote, setPoolOpening } from '../lib/money.js';
import { useStore } from '../store.jsx';
import { EntryDate } from './entry.jsx';
import { Button, Callout, Card, Field, Hint, Input, Segmented, Sheet, cx } from './ui.jsx';

export const HOW_ICON = { Cash: BanknoteIcon, Bank: LandmarkIcon, UPI: SmartphoneIcon };

// ---------- what a person chose last, for each kind of entry ----------
const key = (user, use) => `marcx-acct:${user?.id || ''}:${use}`;
const lastChoice = (user, use) => {
  try {
    return JSON.parse(localStorage.getItem(key(user, use)) || 'null');
  } catch {
    return null;
  }
};
const remember = (user, use, v) => {
  try {
    localStorage.setItem(key(user, use), JSON.stringify(v));
  } catch {}
};
/** "Cash" | "Bank" | "UPI" → what is saved with the entry */
const via = (S, how) => {
  const a = accountForMode(S, how);
  return a ? { acct: a.id, mode: MODES_OF[a.kind].includes(how) ? how : MODES_OF[a.kind][0] } : { acct: '', mode: how };
};
/** Starting label of a form: what this person chose last time, else the usual one. use: 'in' | 'out' | 'expense' | 'salary' | 'capital' */
export function startVia(S, user, use = 'out', mode = '') {
  if (mode) return via(S, mode === 'Cheque' ? 'Bank' : mode);
  const last = lastChoice(user, use);
  const kind = allAccounts(S).find((a) => a.id === last?.acct)?.kind;
  const how = kind ? howLabel(kind, last.mode) : HOW.includes(last?.mode) ? last.mode : '';
  return via(S, how || { in: 'UPI', income: 'Bank', out: 'Cash', expense: 'Cash', salary: 'Bank', capital: 'Bank' }[use] || 'Cash');
}

/** "How was it paid": every money form has it. onChange({ acct, mode }) */
export function AccountField({ label = 'Paid by', acct, mode, onChange, use = 'out', className, hint, error }) {
  const { S, user } = useStore();
  const cur = allAccounts(S).find((a) => a.id === acct);
  const now = cur || mode ? howLabel(cur?.kind, mode) : '';
  return (
    <Field label={label} required className={className} hint={hint} error={error}>
      <Segmented
        value={now}
        onChange={(how) => {
          const v = via(S, how);
          remember(user, use, v);
          onChange(v);
        }}
        options={HOW.map((h) => [h, h])}
      />
    </Field>
  );
}

/** "Cash ₹12,000 · UPI ₹4,500", only what was used. */
export const howWords = (list, side) => list.filter((x) => x[side]).map((x) => `${x.how} ${inr(x[side])}`).join(' · ');

/** First card on the dashboard: the one balance of the business. */
export function MoneyNowCard() {
  const { S, c, user } = useStore();
  const nav = useNavigate();
  const m = c.money();
  const { start, end } = c.pRange(c.curPeriod());
  const month = c.moneyBy(start, end);
  const used = month.filter((x) => x.n);
  return (
    <section aria-label="Money now" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <button type="button" onClick={() => nav('/banking')} className={cx('flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-5 text-left', m.below ? 'bg-neg text-white' : 'bg-brand text-brand-ink')}>
        <span className="text-[12px] font-bold uppercase tracking-[.14em] opacity-85">
          Money now <span className="normal-case tracking-normal opacity-80">· kaiyyil ulla panam</span>
        </span>
        <b className="num font-display text-[34px] leading-none sm:text-[38px]">{inr(m.total)}</b>
      </button>
      <div className="grid grid-cols-2 divide-x divide-line">
        <button type="button" onClick={() => nav('/today?type=in')} className="min-h-14 px-5 py-3 text-left hover:bg-brand-soft/40">
          <span className="block text-[12.5px] text-muted">Today in</span>
          <b className="num font-display text-[18px] text-pos">{inr(m.todayIn)}</b>
          <span className="block text-[11.5px] text-muted">{howWords(m.today, 'inn')}</span>
        </button>
        <button type="button" onClick={() => nav('/today?type=out')} className="min-h-14 px-5 py-3 text-left hover:bg-brand-soft/40">
          <span className="block text-[12.5px] text-muted">Today out</span>
          <b className="num font-display text-[18px] text-neg">{inr(m.todayOut)}</b>
          <span className="block text-[11.5px] text-muted">{howWords(m.today, 'out')}</span>
        </button>
      </div>
      {used.length > 0 && (
        <button type="button" onClick={() => nav('/banking')} className="flex w-full items-center gap-3 border-t border-line bg-surface2 px-5 py-3 text-left text-[12.5px] text-muted">
          <span className="min-w-0 flex-1">This month paid by {howWords(month, 'out') || '—'}</span>
          <ArrowRightIcon className="h-4 w-4 shrink-0" />
        </button>
      )}
      {m.below && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-neg/30 bg-neg-soft px-5 py-3 text-[13px]">
          <TriangleAlertIcon className="h-5 w-5 shrink-0 text-neg" />
          <span className="min-w-0 flex-1">
            <b className="text-neg">Money now is below zero.</b> Probably money received is not entered, or a payment is entered twice.
          </span>
          <Button size="sm" variant="secondary" onClick={() => nav('/banking')}>
            Open the money book
          </Button>
        </div>
      )}
      {!poolOpening(S).entered && !m.below && isAdmin(user) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-[13px]">
          <span className="min-w-0 flex-1">
            <b>What was there on the first day?</b> Type it once, cash and bank together.
          </span>
          <Button size="sm" onClick={() => nav('/settings#money')}>
            Enter now
          </Button>
        </div>
      )}
    </section>
  );
}

/** Settings → Money: the opening of the one pool, and the real bank balance as a note. */
export function MoneyPoolCard() {
  const { S, c, act, user } = useStore();
  const admin = isAdmin(user);
  const o = poolOpening(S);
  const [f, setF] = useState({ amount: o.entered ? String(o.amount) : '', date: o.date || S.settings.openingDate || TODAY });
  const final = !!S.settings.openingFinal;
  const changed = !o.entered || (Number(f.amount) || 0) !== o.amount || f.date !== o.date;
  return (
    <Card title="Money now" icon={BanknoteIcon} sub="One balance for the business. Cash, Bank and UPI on an entry only say how it was paid">
      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl bg-surface2 px-4 py-3">
        <span className="text-[13.5px] text-muted">Money now, cash and bank together</span>
        <b className={cx('num font-display text-[24px]', c.money().below && 'text-neg')}>{inr(c.money().total)}</b>
      </div>
      <div className="mt-4 grid items-start gap-3 sm:grid-cols-[1fr_170px_auto]">
        <Field label="What was there on the first day ₹" hint={final ? 'The opening position is final. The owner changes it in Sheet & opening' : 'Cash and bank together, on the morning of that day'}>
          <Input type="number" inputMode="decimal" value={f.amount} disabled={!admin || final} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <Field label="On this date">
          <Input type="date" max={TODAY} value={f.date} disabled={!admin || final} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        {admin && !final && (
          <Button className="sm:mt-[26px]" disabled={!changed || f.amount === ''} onClick={() => act((s) => setPoolOpening(s, f), { action: 'Changed the money of the first day', detail: `${o.entered ? `${inr(o.amount)} → ` : ''}${inr(+f.amount || 0)} on ${fmtDate(f.date)}` }, 'Saved', { ask: { title: 'Change the money of the first day?', lines: [o.entered && ['Now', inr(o.amount)], ['Then', inr(+f.amount || 0), true], ['On', fmtDate(f.date)]].filter(Boolean), amount: +f.amount } })}>
            Save
          </Button>
        )}
      </div>
    </Card>
  );
}

/** "In the bank really": only a note beside Money now of that day. */
export function BankNoteCard() {
  const { S, act, user } = useStore();
  const admin = isAdmin(user);
  const [f, setF] = useState({ amount: '', date: TODAY, note: '' });
  const list = [...(S.settings.bankNotes || [])].reverse().slice(0, 6);
  const rows = list.map((x) => ({ ...x, now: createEngine(x.date >= TODAY ? S : stateOn(S, x.date)).money().total }));
  return (
    <Card title="Real balance of the bank" icon={LandmarkIcon} sub="If you want: look in the bank app and note it here to compare. It does not change Money now">
      {admin && (
        <div className="grid items-start gap-3 sm:grid-cols-[1fr_170px_1fr_auto]">
          <Field label="In the bank ₹">
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <Field label="On this day">
            <Input type="date" max={TODAY} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Note">
            <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="If you want" />
          </Field>
          <Button className="sm:mt-[26px]" disabled={f.amount === ''} onClick={() => act((s) => saveBankNote(s, f, user.name), { action: 'Noted the bank balance', detail: `${inr(+f.amount || 0)} on ${fmtDate(f.date)}` }, 'Noted') && setF({ amount: '', date: TODAY, note: '' })}>
            Note it
          </Button>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line text-[13.5px]">
          {rows.map((x) => (
            <li key={x.date} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
              <b className="w-24">{fmtDate(x.date)}</b>
              <span>
                bank <b className="num">{inr(x.amount)}</b>
              </span>
              <span className="text-muted">
                Money now that evening <b className="num text-ink">{inr(x.now)}</b>
              </span>
              <span className="ml-auto text-muted">
                {x.now - x.amount >= 0 ? 'so in hand ' : 'more in the bank by '}
                <b className={cx('num', x.now - x.amount < -0.5 ? 'text-warn' : 'text-ink')}>{inr(Math.abs(x.now - x.amount))}</b>
              </span>
              {x.note && <span className="w-full text-[12.5px] text-muted">{x.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Cash put into the bank, or taken out of it. A note: Money now stays the same. */
export function TransferSheet({ onClose }) {
  const { S, act, user } = useStore();
  const cash = accountForMode(S, 'Cash');
  const bank = accountForMode(S, 'Bank');
  const [f, setF] = useState({ way: 'in', amount: '', date: TODAY, ref: '', note: '' });
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const words = f.way === 'in' ? 'Cash put into the bank' : 'Cash taken from the bank';
  const save = async () => await act((s) => addTransfer(s, { ...f, from: f.way === 'in' ? cash.id : bank.id, to: f.way === 'in' ? bank.id : cash.id }, user), { action: 'Moved money', detail: `${words} · ${inr(+f.amount || 0)}` }, 'Noted. Money now stays the same', { ask: { amount: +f.amount, title: `${words}?`, lines: [['From', f.way === 'in' ? 'Cash' : 'Bank'], ['To', f.way === 'in' ? 'Bank' : 'Cash'], ['Amount', inr(+f.amount || 0), true], ['Date', fmtDate(f.date)]] }, undo: true }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title="Move money"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={ArrowLeftRightIcon} disabled={!(+f.amount > 0) || cash?.id === bank?.id} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Callout tone="info">Only a note for your records. Money now stays the same, because cash and bank are one balance.</Callout>
        <Segmented value={f.way} onChange={(way) => set({ way })} options={[['in', 'Cash into the bank'], ['out', 'Cash from the bank']]} />
        <Field label="Amount" required>
          <Input type="number" inputMode="decimal" autoFocus value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <EntryDate value={f.date} onChange={(date) => set({ date })} />
          <Field label="Reference">
            <Input value={f.ref} onChange={(e) => set({ ref: e.target.value })} placeholder="Slip number" />
          </Field>
        </div>
        <Field label="Note">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <Hint>You never have to enter this. The books are right without it.</Hint>
      </div>
    </Sheet>
  );
}
