import { ArrowDownLeftIcon, ArrowLeftRightIcon, ArrowUpRightIcon, FileTextIcon, LandmarkIcon, ScaleIcon, Undo2Icon, WalletIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { MoneyTabs } from '../components/moneyTabs.jsx';
import { AccountField, TransferSheet } from '../components/money.jsx';
import { BankCheckPanel, entryPath } from '../components/bankcheck.jsx';
import { Badge, Button, Callout, Card, DataTable, Field, Hint, Input, PageHeader, SearchInput, Segmented, Select, Sheet, Stat, cx } from '../components/ui.jsx';
import { can, canAsk, isAdmin } from '../lib/access.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { MONEY_RECORDS, accountLabel } from '../lib/money.js';
import { periodShort } from '../lib/periods.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';
import { downloadPdf } from '../sync/client.js';

const TONES = { Sale: 'ok', Purchase: 'warn', Expense: 'neg', Income: 'ok', Investor: 'brand', Partner: 'brand', Credit: 'accent', Payroll: 'muted', Opening: 'muted', Transfer: 'accent', Stock: 'warn' };

/** Correct an entry that was booked to the wrong account, or cancel a move. */
function EntrySheet({ row, onClose }) {
  const { user } = useStore();
  const change = useChange();
  const [to, setTo] = useState({ acct: '', mode: '' });
  const [reason, setReason] = useState('');
  const [kind, id] = row.k;
  const transfer = kind === 'transfer';
  const send = () => {
    const ok = transfer
      ? change('voidTransfer', { id, reason }, { ref: id, summary: inr(row.inn || row.out), okMessage: 'Move cancelled' })
      : change('moveEntry', { kind, id, acct: to.acct, reason }, { ref: row.ref || row.desc, summary: `${row.acct} → other account · ${inr(row.inn || row.out)}`, okMessage: 'Moved to the right account' });
    if (ok) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={transfer ? 'Cancel this move?' : 'Wrong account?'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button variant={transfer ? 'danger' : 'primary'} disabled={(!transfer && !to.acct) || reason.trim().length < 4} onClick={send}>
            {isAdmin(user) ? (transfer ? 'Cancel the move' : 'Move to this account') : 'Send for approval'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="rounded-xl bg-surface2 p-3 text-[13px]">
          <b className="block">{row.desc}</b>
          <span className="text-muted">
            {fmtDate(row.date)} · {row.acct} · <b className={row.inn ? 'text-pos' : 'text-neg'}>{inr(row.inn || row.out)}</b> {row.inn ? 'in' : 'out'}
          </span>
        </div>
        {!transfer && <AccountField label="The right account" use="fix" acct={to.acct} mode={to.mode} onChange={setTo} />}
        <Field label="Reason" required hint="Kept in the audit log">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={transfer ? 'Entered by mistake' : 'It was paid from the bank'} />
        </Field>
      </div>
    </Sheet>
  );
}

const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
export function BankingPage() {
  const { c, month, user, toast } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const acct = params.get('acct') || '';
  const view = params.get('view') || 'book';
  const go = (p) => setParams((o) => { const n = new URLSearchParams(o); Object.entries(p).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); return n; });
  const [q, setQ] = useState('');
  const [src, setSrc] = useState('');
  const [span, setSpan] = useState('month');
  const range = c.pRange(month);
  const [dates, setDates] = useState({ from: range.start, to: TODAY });
  const [moving, setMoving] = useState(false);
  const [fix, setFix] = useState(null);
  const m = c.money();
  const [from, to] = span === 'month' ? [range.start, range.end] : span === 'dates' ? [dates.from, dates.to] : ['', '9999-12-31'];
  const st = c.accountStatement(acct, from, to);
  const rows = st.rows.filter((r) => (!src || r.src === src) && textMatch(q, [r.desc, r.ref, r.mode, r.src, r.utr, r.acct, String(r.inn || r.out)])).reverse();
  const picked = m.accounts.find((a) => a.id === acct);
  const mayFix = can(user, 'banking', 'full') || canAsk(user, 'payments');
  const sources = [...new Set(c.cashEntries().map((r) => r.src))];
  const list = (type) => nav(`/today?${new URLSearchParams({ v: 'all', type, ...(acct ? { acct } : {}), ...(from ? { from } : {}), ...(to < TODAY ? { to } : {}) })}`);
  const canFix = (r) => mayFix && r.k && (r.k[0] === 'transfer' || MONEY_RECORDS[r.k[0]]);
  return (
    <>
      <PageHeader
        title="Cash & Bank"
        sub="Every account with its running balance. Entries come by themselves from bills, receipts, expenses and salary."
        actions={
          <>
            {can(user, 'banking', 'full') && view !== 'check' && (
              <Button icon={ArrowLeftRightIcon} onClick={() => setMoving(true)}>
                Move money
              </Button>
            )}
            <Button variant="secondary" icon={ScaleIcon} onClick={() => go({ view: view === 'check' ? '' : 'check' })}>
              {view === 'check' ? 'Back to the book' : 'Bank check'}
            </Button>
          </>
        }
      />
      <MoneyTabs value="bank" />
      <div className={cx('gap-3 sm:grid-cols-2 xl:grid-cols-4', view === 'check' ? 'hidden' : 'grid')} role="group" aria-label="Accounts">
        {[{ id: '', label: 'All accounts', kind: 'all', balance: m.total }, ...m.accounts].map((a) => {
          const bad = a.balance < -0.5;
          const Icon = a.kind === 'cash' ? WalletIcon : LandmarkIcon;
          return (
            <button key={a.id || 'all'} type="button" aria-pressed={acct === a.id} onClick={() => go({ acct: a.id })} className={cx('flex min-h-16 items-center gap-3 rounded-2xl border bg-surface px-4 py-3 text-left shadow-card transition', acct === a.id ? 'border-brand ring-2 ring-brand/20' : 'border-line hover:border-brand/40')}>
              <Icon className={cx('h-5 w-5 shrink-0', bad ? 'text-neg' : 'text-muted')} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-muted">{a.label}</span>
                <b className={cx('num block font-display text-[19px] leading-tight', bad && 'text-neg')}>{inr(a.balance)}</b>
              </span>
            </button>
          );
        })}
      </div>
      {m.below
        .filter((a) => view !== 'check' && (!acct || a.id === acct))
        .map((a) => (
          <Callout key={a.id} tone="neg" title={`${a.label}: balance can't be negative`}>
            {a.counted ? 'Look for a payment that was made from another account, press “Wrong account?” on it and choose the right one. Or a receipt is not entered yet.' : 'Opening balance missing or wrong account chosen. Enter what was in it on the first day: Settings → Money accounts.'}
          </Callout>
        ))}
      {view === 'check' ? (
        <BankCheckPanel acct={acct} onAcct={(id) => go({ acct: id })} />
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
              <Button size="sm" variant="secondary" icon={FileTextIcon} className="ml-auto" onClick={() => downloadPdf('account', acct || 'all', span === 'all' ? {} : { from, to }).catch((e) => toast(e.message, 'neg'))}>
                PDF statement
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={from ? `Opening · ${fmtDate(from)}` : 'Opening'} value={inr(st.opening)} icon={WalletIcon} tone="muted" onClick={() => nav(from ? `/today?${new URLSearchParams({ v: 'all', to: dayBefore(from), ...(acct ? { acct } : {}) })}` : '/sheet?t=opening')} />
              <Stat label="Money in" value={inr(st.inn)} icon={ArrowDownLeftIcon} tone="ok" valueTone="text-pos" onClick={() => list('in')} />
              <Stat label="Money out" value={inr(st.out)} icon={ArrowUpRightIcon} tone="warn" valueTone="text-neg" onClick={() => list('out')} />
              <Stat label="Closing" value={inr(st.closing)} icon={LandmarkIcon} valueTone={st.closing < -0.5 ? 'text-neg' : ''} onClick={() => nav('/profit?t=total')} />
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_200px]">
              <SearchInput value={q} onChange={setQ} placeholder="Search name, bill, UTR or amount" />
              <Select aria-label="Kind of entry" value={src} onChange={(e) => setSrc(e.target.value)} options={[['', 'All entries'], ...sources.map((x) => [x, x])]} />
            </div>
            <DataTable
              exportName={picked ? `account-${accountLabel(picked)}` : 'cash-and-bank'}
              exportRows={() => [
                ['Date', 'Details', 'Kind', 'Reference', 'UTR', 'Account', 'How', 'In', 'Out', 'Balance'],
                ['', 'Opening balance', '', '', '', '', '', '', '', st.opening],
                ...st.rows.map((r) => [r.date, r.desc, r.src, r.ref, r.utr || '', r.acct, r.mode, r.inn || '', r.out || '', Math.round(r.bal * 100) / 100]),
              ]}
              rows={rows}
              rowKey={(r) => `${r.k?.join(':') || r.src}${r.desc}${r.acctId}${r.bal}${r.date}`}
              dense
              onRow={(r) => (r.k ? nav(entryPath({ ...r, key: r.rcpt ? `rcpt:${r.rcpt}` : '' })) : nav('/settings#money'))}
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
                      <span className="block text-[11.5px] font-normal text-muted">{[/\//.test(r.ref) ? r.ref : '', r.utr && r.utr !== r.ref ? r.utr : '', r.via && `by ${r.via}`].filter(Boolean).join(' · ')}</span>
                    </div>
                  ),
                },
                { key: 'src', label: 'Kind', mobile: 'badge', render: (r) => <Badge tone={TONES[r.src]}>{r.src}</Badge> },
                ...(acct ? [] : [{ key: 'acct', label: 'Account', mobile: 'sub', render: (r) => <span className="text-[12px] font-semibold text-muted">{r.acct}</span> }]),
                { key: 'in', label: 'In', num: true, mobile: 'none', render: (r) => (r.inn ? <span className="text-pos">{inr(r.inn)}</span> : '') },
                { key: 'out', label: 'Out', num: true, mobile: 'none', render: (r) => (r.out ? <span className="text-neg">{inr(r.out)}</span> : '') },
                { key: 'amt', label: 'Amount', mobile: 'amount', className: 'hidden', render: (r) => (r.inn ? <span className="text-pos">+{inr(r.inn)}</span> : <span className="text-neg">−{inr(r.out)}</span>) },
                { key: 'bal', label: 'Balance', num: true, render: (r) => <b className={r.bal < -0.5 ? 'text-neg' : ''}>{inr(r.bal)}</b> },
                {
                  key: 'fix',
                  label: '',
                  render: (r) =>
                    canFix(r) && (
                      <Button size="sm" variant="ghost" icon={Undo2Icon} onClick={(e) => (e.stopPropagation(), setFix(r))}>
                        {r.k[0] === 'transfer' ? 'Cancel' : 'Wrong account?'}
                      </Button>
                    ),
                },
              ]}
            />
            <Hint>Money moved between our own accounts is not income or expense. Credit given lowers cash but comes back, so it is not an expense either.</Hint>
          </div>
        </Card>
      )}
      {moving && <TransferSheet from={picked?.id} onClose={() => setMoving(false)} />}
      {fix && <EntrySheet row={fix} onClose={() => setFix(null)} />}
    </>
  );
}
