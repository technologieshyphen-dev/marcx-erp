// The page of an investor: the money in the business, what it would earn at 10, 12, 16 and 18% a year, what the business
// really earned in the same days, and the box where the owner types what he pays. Only the owner sees this.
import { BanknoteIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { payInvestor } from '../lib/actions.js';
import { stateOn } from '../lib/asof.js';
import { YEAR_RATES } from '../lib/capital.js';
import { createEngine } from '../lib/engine.js';
import { TODAY, addDays, daysBetween, fmtDate, inr } from '../lib/format.js';
import { mailOn } from '../lib/mails.js';
import { useStore } from '../store.jsx';
import { EntryDate } from './entry.jsx';
import { AccountField, startVia } from './money.jsx';
import { useRemove } from './remove.jsx';
import { Badge, Button, Callout, Field, Hint, Input, Segmented, Stat, cx } from './ui.jsx';

/** "24 days", "3 months", "1 year 2 months" */
export function howLong(from, to = TODAY) {
  const days = Math.max(0, daysBetween(from, to));
  if (days < 61) return `${days} day${days === 1 ? '' : 's'}`;
  let months = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7)) - (to.slice(8) < from.slice(8) ? 1 : 0);
  const years = Math.floor(months / 12);
  months -= years * 12;
  return [years && `${years} year${years === 1 ? '' : 's'}`, months && `${months} month${months === 1 ? '' : 's'}`].filter(Boolean).join(' ');
}

/** What the business earned from–to: the total profit at the end of the last day less the total profit before the first one. */
function useEarned(from, to) {
  const { S } = useStore();
  return useMemo(() => {
    const start = S.settings.openingDate && from < S.settings.openingDate ? S.settings.openingDate : from;
    if (!start || !to || start > to) return null;
    const at = (date) => createEngine(date >= TODAY ? S : stateOn(S, date)).totalProfit();
    const end = at(to);
    const before = start <= (S.settings.openingDate || '') ? { byMonths: end.opening } : at(addDays(start, -1));
    // the profit paid to investors is an expense already: it is shown beside it
    const paid = (S.expenses || []).filter((x) => x.cat === 'Investor profit' && (!x.status || x.status === 'ok') && x.date >= start && x.date <= to).reduce((a, x) => a + x.amount, 0);
    return { profit: end.byMonths - before.byMonths, paid, start };
  }, [S, from, to]);
}

export function InvestorProfit({ id }) {
  const { S, c, act, user } = useStore();
  const p = c.person(id);
  const ids = c.withParts(id);
  const L = c.capLedger(ids);
  const month = c.pRange(c.curPeriod());
  const last = c.pRange(c.previousPeriod());
  const [span, setSpan] = useState('this');
  const [own, setOwn] = useState({ from: month.start, to: TODAY });
  const { from, to } = span === 'this' ? { from: month.start, to: TODAY } : span === 'last' ? { from: last.start, to: last.end } : own;
  const bd = c.balanceDays(ids, from, to);
  const earned = useEarned(from, to);
  const [f, setF] = useState({ cat: 'Investor profit', amount: '', rate: '', date: TODAY, remark: '', ...startVia(S, user, 'capital') });
  const del = useRemove('expenses');
  const paid = c.paidTo(ids).slice().reverse();
  const put = L.introduced + L.rows.filter((r) => r.kind === 'moved_in').reduce((a, r) => a + r.credit, 0);
  const out = L.withdrawn + L.drawings + L.paid + L.rows.filter((r) => r.kind === 'moved_out').reduce((a, r) => a + r.debit, 0);
  const profit = f.cat === 'Investor profit';
  const word = profit ? 'profit' : 'commission';
  const mail = p.email && mailOn(S.settings, profit ? 'profit' : 'commission');
  const bad = !from || !to || from > to;
  const pay = () =>
    act((s) => payInvestor(s, { who: id, cat: f.cat, amount: f.amount, date: f.date, acct: f.acct, mode: f.mode, remark: f.remark, span: profit && !bad ? { from, to } : null }), { action: profit ? 'Paid investor profit' : 'Paid investor commission', ref: p.name, detail: `${inr(+f.amount)}${profit && f.rate ? ` · ${f.rate}% a year` : ''}` }, `${inr(+f.amount)} ${word} paid to ${p.name}`) && setF({ ...f, amount: '', rate: '', remark: '' });
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total put in" value={inr(put)} tone="ok" />
        <Stat label="Total taken out" value={inr(out)} tone="warn" />
        <Stat label="In the business now" value={inr(L.closing)} valueTone={L.closing < 0 ? 'text-neg' : ''} />
        <Stat label="In the business for" value={bd.since ? howLong(bd.since) : '—'} sub={bd.since ? (bd.old ? `${fmtDate(bd.since)} or before` : `since ${fmtDate(bd.since)}`) : 'no money put in yet'} tone="muted" />
      </div>

      <section aria-label="What this money would earn" className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 className="text-[15px] font-bold">What this money would earn</h3>
          <Segmented value={span} onChange={setSpan} options={[['this', 'This month'], ['last', 'Last month'], ['own', 'Other dates']]} />
        </div>
        {span === 'own' && (
          <div className="grid grid-cols-2 gap-3 sm:max-w-[340px]">
            <Field label="From">
              <Input type="date" value={own.from} max={own.to} onChange={(e) => setOwn({ ...own, from: e.target.value })} />
            </Field>
            <Field label="Till">
              <Input type="date" value={own.to} min={own.from} onChange={(e) => setOwn({ ...own, to: e.target.value })} />
            </Field>
          </div>
        )}
        {bad ? (
          <Callout tone="warn">Choose the two dates.</Callout>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {YEAR_RATES.map((r) => {
                const v = Math.round(c.earnsAt(bd, r));
                const on = profit && +f.rate === r && +f.amount === v;
                return (
                  <li key={r}>
                    <button type="button" aria-pressed={on} disabled={!v} onClick={() => setF({ ...f, cat: 'Investor profit', amount: String(v), rate: r })} className={cx('w-full rounded-2xl border px-3.5 py-3 text-left transition disabled:opacity-50', on ? 'border-brand bg-brand-soft' : 'border-line bg-surface hover:border-brand/50')}>
                      <span className="block text-[12.5px] font-semibold text-muted">{r}% a year</span>
                      <b className="num block font-display text-[20px] leading-tight">{inr(v)}</b>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Hint>
              {fmtDate(from)} to {fmtDate(to)}: {bd.days} day{bd.days === 1 ? '' : 's'}, on average {inr(bd.average)} in the business. Balance of each day × rate ÷ 365{bd.steps.length > 1 ? ` (${bd.steps.map((x) => `${x.days} day${x.days === 1 ? '' : 's'} ${inr(x.balance)}`).join(', ')})` : ''}.
            </Hint>
            {earned && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-2xl bg-surface2 px-4 py-3">
                <span className="text-[13.5px]">
                  <b className="block">The business really earned</b>
                  <span className="text-muted">
                    in {earned.start === from ? 'the same days' : `the days from ${fmtDate(earned.start)}, when the books begin`}, after all expenses{earned.paid > 0 ? `, ${inr(earned.paid)} investor profit among them` : ''}
                  </span>
                </span>
                <b className={cx('num font-display text-[22px]', earned.profit < 0 ? 'text-neg' : 'text-pos')}>{earned.profit < 0 ? '− ' : ''}{inr(Math.abs(earned.profit))}</b>
              </div>
            )}
          </>
        )}
      </section>

      <section aria-label="Pay" className="grid gap-3 rounded-2xl border border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[15px] font-bold">Pay {p.name}</h3>
          <Segmented value={f.cat} onChange={(cat) => setF({ ...f, cat, rate: '' })} options={[['Investor profit', 'Profit'], ['Commission', 'Commission']]} />
        </div>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field label="Amount ₹" required hint={profit ? (f.rate ? `${f.rate}% a year. You can type any other amount` : 'Type any amount, or tap one of the four above') : 'What you agreed'}>
            <Input type="number" inputMode="decimal" min="0" className="!h-12 text-[18px] font-bold" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value, rate: '' })} />
          </Field>
          <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
          <AccountField label="Paid from (cash, bank or UPI)" use="capital" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
          <Field label="Remark">
            <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} />
          </Field>
        </div>
        <Button icon={BanknoteIcon} className="justify-self-start" disabled={!(+f.amount > 0) || !f.acct} onClick={pay}>
          Pay {word}{+f.amount > 0 ? ` ${inr(+f.amount)}` : ''}
        </Button>
        <Hint>
          It is saved as an expense “{f.cat}” with the name, and Money now goes down. The {inr(L.closing)} in the business stays as it is. {mail ? `${p.name} gets an e-mail at ${p.email}.` : p.email ? 'The e-mail for this is switched off in Settings.' : 'No e-mail is sent, because no address is entered (Edit).'}
        </Hint>
      </section>

      {paid.length > 0 && (
        <section aria-label="Paid till now" className="grid gap-2">
          <h3 className="text-[15px] font-bold">
            Paid till now <span className="num font-normal text-muted">{inr(paid.reduce((a, x) => a + x.amount, 0))}</span>
          </h3>
          <ul className="divide-y divide-line rounded-2xl border border-line text-[13.5px]">
            {paid.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <b>{fmtDate(x.date)}</b> <Badge tone={x.cat === 'Commission' ? 'accent' : 'ok'}>{x.cat === 'Commission' ? 'Commission' : 'Profit'}</Badge>
                  <span className="block text-[12px] text-muted">{[c.acctOf(x), x.span?.from && `for ${fmtDate(x.span.from)} to ${fmtDate(x.span.to)}`, x.remarks].filter(Boolean).join(' · ')}</span>
                </span>
                <b className="num">{inr(x.amount)}</b>
                <Button size="icon-sm" variant="ghost" className="min-h-10 min-w-10 text-neg" icon={Trash2Icon} aria-label={`${del.word} this payment`} onClick={() => del.ask(x.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {del.ui}
    </div>
  );
}
