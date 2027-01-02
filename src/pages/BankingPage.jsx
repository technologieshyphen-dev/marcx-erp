import { ArrowDownLeftIcon, ArrowLeftRightIcon, ArrowUpRightIcon, FileTextIcon, LandmarkIcon, ScaleIcon, Undo2Icon, WalletIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { MoneyTabs } from '../components/moneyTabs.jsx';
import { HOW_ICON, TransferSheet } from '../components/money.jsx';
import { BankCheckPanel, LabelSheet, entryPath } from '../components/bankcheck.jsx';
import { Badge, Button, Callout, Card, DataTable, Hint, Input, PageHeader, SearchInput, Segmented, Select, Stat, cx } from '../components/ui.jsx';
import { can, canAsk, isPartner } from '../lib/access.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { HOW, MONEY_RECORDS } from '../lib/money.js';
import { periodShort } from '../lib/periods.js';
import { isDocNo } from '../lib/series.js';
import { useRemove } from '../components/remove.jsx';
import { useStore } from '../store.jsx';
import { downloadPdf } from '../sync/client.js';

const TONES = { Sale: 'ok', Purchase: 'warn', Expense: 'neg', Income: 'ok', Investor: 'brand', Partner: 'brand', Credit: 'accent', Payroll: 'muted', Transfer: 'accent', Stock: 'warn' };

const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
export function BankingPage() {
  const { S, c, month, user, toast } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const how = HOW.find((h) => h === params.get('how')) || '';
  const [acct, setAcct] = useState('');
  const view = (!isPartner(user) && params.get('view')) || 'book';
  const go = (p) => setParams((o) => { const n = new URLSearchParams(o); Object.entries(p).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); return n; });
  const [q, setQ] = useState('');
  const [src, setSrc] = useState('');
  const [span, setSpan] = useState('month');
  const range = c.pRange(month);
  const [dates, setDates] = useState({ from: range.start, to: TODAY });
  const [moving, setMoving] = useState(false);
  const [fix, setFix] = useState(null);
  const del = useRemove('transfers');
  const m = c.money();
  const [from, to] = span === 'month' ? [range.start, range.end] : span === 'dates' ? [dates.from, dates.to] : ['', '9999-12-31'];
  const st = c.accountStatement(how, from, to);
  const rows = st.rows.filter((r) => (!src || r.src === src) && textMatch(q, [r.desc, r.ref, c.billNo(r.ref), r.mode, r.src, r.utr, r.acct, String(r.inn || r.out)])).reverse();
  const by = c.moneyBy(from, to);
  const mayFix = can(user, 'banking', 'full') || canAsk(user, 'payments');
  const sources = [...new Set(c.cashEntries().map((r) => r.src))].filter((x) => x !== 'Opening');
  const list = (type) => nav(`/today?${new URLSearchParams({ v: 'all', type, ...(how ? { how } : {}), ...(from ? { from } : {}), ...(to < TODAY ? { to } : {}) })}`);
  const canFix = (r) => mayFix && r.k && (r.k[0] === 'transfer' || MONEY_RECORDS[r.k[0]]);
  return (
    <>
      <PageHeader
        title="Cash & Bank"
        sub="One balance for the business. Cash, bank and UPI only say how an entry was paid. Entries come by themselves from bills, receipts, expenses and salary."
        actions={
          <>
            {can(user, 'banking', 'full') && view !== 'check' && (
              <Button variant="secondary" icon={ArrowLeftRightIcon} onClick={() => setMoving(true)}>
                Move money
              </Button>
            )}
            {!isPartner(user) && (
              <Button variant="secondary" icon={ScaleIcon} onClick={() => go({ view: view === 'check' ? '' : 'check' })}>
                {view === 'check' ? 'Back to the book' : 'Bank check'}
              </Button>
            )}
          </>
        }
      />
      <MoneyTabs value="bank" />
      {view !== 'check' && (
        <section aria-label="Money now" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div className={cx('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-4', m.below ? 'bg-neg text-white' : 'bg-brand text-brand-ink')}>
            <span className="text-[12px] font-bold uppercase tracking-[.14em] opacity-85">Money now</span>
            <b className="num font-display text-[30px] leading-none">{inr(m.total)}</b>
          </div>
          <div className="grid grid-cols-4 gap-1.5 p-2.5" role="group" aria-label="Show only">
            {['', ...HOW].map((h) => {
              const Icon = h ? HOW_ICON[h] : WalletIcon;
              return (
                <button key={h || 'all'} type="button" aria-pressed={how === h} onClick={() => go({ how: h })} className={cx('flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-1 text-[13px] font-semibold transition', how === h ? 'border-brand bg-brand-soft text-brand' : 'border-line hover:border-brand/40')}>
                  <Icon className="h-4 w-4 shrink-0" /> {h || 'All'}
                </button>
              );
            })}
          </div>
        </section>
      )}
      {m.below && view !== 'check' && (
        <Callout tone="neg" title="Money now is below zero">
          Probably money received is not entered yet, or a payment is entered twice. If the first day is wrong: Settings → Money.
        </Callout>
      )}
      {view === 'check' ? (
        <BankCheckPanel acct={acct} onAcct={setAcct} />
      ) : (
        <Card>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented value={span} onChange={setSpan} className="w-full sm:w-80" options={[['month', periodShort(month)], ['dates', 'Dates'], ['all', 'All time']]} />
              {span === 'dates' && (
                <span className="flex items-center gap-2">
                  <Input type="date" aria-label="From" className="w-[150px]" value={dates.from} max={dates.to} onChange={(e) => setDates({ ...dates, from: e.target.value })} />
                  <Input type="date" aria-label="To" className="w-[150px]" value={dates.to} min={dates.from} onChange={(e) => setDates({ ...dates, to: e.target.value })} />
                </span>
              )}
              <Button size="sm" variant="secondary" icon={FileTextIcon} className="ml-auto" onClick={() => downloadPdf('account', how || 'all', span === 'all' ? {} : { from, to }).catch((e) => toast(e.message, 'neg'))}>
                PDF statement
              </Button>
            </div>
            <div className={cx('grid grid-cols-2 gap-3', !how && 'lg:grid-cols-4')}>
              {!how && <Stat label={from ? `Opening · ${fmtDate(from)}` : 'Opening'} value={inr(st.opening)} icon={WalletIcon} tone="muted" onClick={() => nav(from ? `/today?${new URLSearchParams({ v: 'all', to: dayBefore(from) })}` : '/sheet?t=opening')} />}
              <Stat label={how ? `In by ${how}` : 'Money in'} value={inr(st.inn)} icon={ArrowDownLeftIcon} tone="ok" valueTone="text-pos" onClick={() => list('in')} />
              <Stat label={how ? `Out by ${how}` : 'Money out'} value={inr(st.out)} icon={ArrowUpRightIcon} tone="warn" valueTone="text-neg" onClick={() => list('out')} />
              {!how && <Stat label="Closing" value={inr(st.closing)} icon={LandmarkIcon} valueTone={st.closing < -0.5 ? 'text-neg' : ''} onClick={() => nav('/profit?t=total')} />}
            </div>
            {!how && by.some((x) => x.n) && (
              <dl className="grid gap-x-6 gap-y-1 rounded-2xl bg-surface2 px-4 py-3 text-[13px] sm:grid-cols-3">
                {by.filter((x) => x.n).map((x) => (
                  <div key={x.how} className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">by {x.how}</dt>
                    <dd className="num whitespace-nowrap">
                      <b className="text-pos">+{inr(x.inn)}</b> <b className="ml-2 text-neg">−{inr(x.out)}</b>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="grid gap-2 sm:grid-cols-[1fr_200px]">
              <SearchInput value={q} onChange={setQ} placeholder="Search name, bill, UTR or amount" />
              <Select aria-label="Kind of entry" value={src} onChange={(e) => setSrc(e.target.value)} options={[['', 'All entries'], ...sources.map((x) => [x, x])]} />
            </div>
            <DataTable
              exportName={how ? `money-${how.toLowerCase()}` : 'cash-and-bank'}
              exportRows={() => [
                ['Date', 'Details', 'Kind', 'Reference', 'UTR', 'How', 'In', 'Out', ...(how ? [] : ['Money now after it'])],
                ...(how ? [] : [['', 'Opening balance', '', '', '', '', '', '', st.opening]]),
                ...st.rows.map((r) => [r.date, r.desc, r.src, c.billNo(r.ref), r.utr || '', r.acct, r.inn || '', r.out || '', ...(how ? [] : [Math.round(r.bal * 100) / 100])]),
              ]}
              rows={rows}
              rowKey={(r) => `${r.k?.join(':') || r.src}${r.desc}${r.acct}${r.bal}${r.date}`}
              dense
              onRow={(r) => (r.k ? nav(entryPath({ ...r, key: r.rcpt ? `rcpt:${r.rcpt}` : '' }, S)) : nav('/sheet?t=opening'))}
              empty="No entry for these dates"
              columns={[
                { key: 'date', label: 'Date', mobile: 'sub', render: (r) => fmtDate(r.date) },
                {
                  key: 'desc',
                  label: 'Details',
                  mobile: 'title',
                  render: (r) => (
                    <div>
                      <b className="font-semibold">{r.desc}</b>
                      <span className="block text-[11.5px] font-normal text-muted">{[isDocNo(r.ref) ? c.billNo(r.ref) : '', r.utr && r.utr !== r.ref ? r.utr : '', r.via && `by ${r.via}`].filter(Boolean).join(' · ')}</span>
                    </div>
                  ),
                },
                { key: 'src', label: 'Kind', mobile: 'badge', render: (r) => <Badge tone={TONES[r.src]}>{r.src}</Badge> },
                ...(how ? [] : [{ key: 'acct', label: 'How', mobile: 'sub', render: (r) => <span className="text-[12px] font-semibold text-muted">{r.acct}</span> }]),
                { key: 'in', label: 'In', num: true, mobile: 'none', render: (r) => (r.inn ? <span className="text-pos">{inr(r.inn)}</span> : '') },
                { key: 'out', label: 'Out', num: true, mobile: 'none', render: (r) => (r.out ? <span className="text-neg">{inr(r.out)}</span> : '') },
                { key: 'amt', label: 'Amount', mobile: 'amount', className: 'hidden', render: (r) => (r.inn ? <span className="text-pos">+{inr(r.inn)}</span> : <span className="text-neg">−{inr(r.out)}</span>) },
                ...(how ? [] : [{ key: 'bal', label: 'Money now', num: true, render: (r) => <b className={r.bal < -0.5 ? 'text-neg' : ''}>{inr(r.bal)}</b> }]),
                {
                  key: 'fix',
                  label: '',
                  render: (r) =>
                    canFix(r) && (
                      <Button size="sm" variant="ghost" icon={Undo2Icon} onClick={(e) => (e.stopPropagation(), r.k[0] === 'transfer' ? del.ask(r.k[1]) : setFix(r))}>
                        {r.k[0] === 'transfer' ? del.word : 'Paid another way?'}
                      </Button>
                    ),
                },
              ]}
            />
            <Hint>Cash put into the bank is not income or expense, Money now stays the same. Credit given lowers it but comes back, so it is not an expense either.</Hint>
          </div>
        </Card>
      )}
      {moving && <TransferSheet onClose={() => setMoving(false)} />}
      {del.ui}
      {fix && <LabelSheet entry={fix} onClose={() => setFix(null)} />}
    </>
  );
}
