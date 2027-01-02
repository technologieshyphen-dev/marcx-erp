// Bank check: the bank's own statement beside our book, and one button to correct each difference.
import { ArrowLeftRightIcon, CheckCheckIcon, CircleHelpIcon, FileUpIcon, LandmarkIcon, MessageSquareTextIcon, PlusIcon, RefreshCwIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { can, isAdmin } from '../lib/access.js';
import { addExpense, addIncome, addTransfer } from '../lib/actions.js';
import { compare, countsOf, lastCheck, lineKey, linesOf, saveBankCheck, updateBankCheck, utrsIn } from '../lib/bankcheck.js';
import { EXPENSE_CATS, INCOME_CATS } from '../lib/constants.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { INVESTOR_CATS } from '../lib/mails.js';
import { HOW, MONEY_RECORDS, accountForMode, accountLabel, openAccounts, saveBankNote } from '../lib/money.js';
import { isDocNo } from '../lib/series.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';
import { rupees } from './income.jsx';
import { Badge, Button, Callout, Card, Empty, Field, Hint, Input, Segmented, Select, Sheet, Stat, Tabs, cx } from './ui.jsx';

const amountOf = (x) => <b className={cx('num shrink-0 text-[15px]', x.inn ? 'text-pos' : 'text-neg')}>{x.inn ? '+' : '−'}{rupees(x.inn || x.out)}</b>;

/** Where an entry of the book is opened. */
export function entryPath(x, S) {
  const [kind, id] = x.k || [];
  if (kind === 'pay') return x.key?.startsWith('rcpt:') ? `/receipts?open=${encodeURIComponent(x.key.split(':')[1])}` : (S?.purchases || []).some((p) => p.id === x.ref) ? `/purchases?open=${encodeURIComponent(x.ref)}` : `/sales?open=${encodeURIComponent(x.ref)}`;
  if (kind === 'saleExp') return `/sales?open=${encodeURIComponent(id)}`;
  const one = encodeURIComponent(id || '');
  return { expense: `/expenses?open=${one}`, income: `/expenses?f=income&open=${one}`, credit: `/credit?open=${one}`, creditBack: `/credit?open=${one}`, advance: '/payroll', salary: '/payroll', capital: '/investors', job: '/stock?f=repair', transfer: '/banking' }[kind] || '/banking';
}

/** "In bank, not in ERP" → an expense, cash that went into or came out of the bank, or the right form for a payment. */
function AddSheet({ line, kind, acct, onClose }) {
  const { S, act, user } = useStore();
  const nav = useNavigate();
  const cash = openAccounts(S).find((a) => a.kind === 'cash');
  const [what, setWhat] = useState(kind === 'cash' ? 'move' : line.out ? 'expense' : kind === 'interest' ? 'income' : 'receipt');
  const back = /cash\s?back|reward/i.test(line.text);
  const [inc, setInc] = useState({ cat: kind === 'interest' ? (back ? 'Cashback / reward' : 'Bank interest') : 'Other', desc: kind === 'interest' ? '' : line.text.slice(0, 60) });
  const [f, setF] = useState({ cat: kind === 'charge' ? 'Office' : 'Other', desc: kind === 'charge' ? 'Bank charges' : line.text.slice(0, 60) });
  const utr = utrsIn(line.text)[0] || '';
  const opts = line.out ? [['expense', 'Expense'], ['move', 'Cash taken out'], ['seller', 'Seller']] : [['receipt', 'Dealer paid'], ['income', 'Other income'], ['move', 'Cash put in']];
  const save = async () => {
    if (what === 'expense') {
      if (await act((s) => addExpense(s, { date: line.date, cat: f.cat, desc: f.desc, amount: line.out, acct, mode: 'Bank', remarks: `From the bank statement: ${line.text.slice(0, 80)}`, byAdmin: isAdmin(user) }), { action: 'Added expense', detail: `${f.cat} ${inr(line.out)} · bank check` }, 'Expense saved', { ask: { title: 'Save this expense?', amount: line.out, lines: [[f.cat, inr(line.out), true], ['For', f.desc], ['Paid by', 'Bank'], ['Date', fmtDate(line.date)]] }, undo: true })) onClose();
    } else if (what === 'move') {
      const [from, to] = line.out ? [acct, cash.id] : [cash.id, acct];
      if (await act((s) => addTransfer(s, { from, to, amount: line.inn || line.out, date: line.date, ref: utr, note: '' }, user), { action: 'Moved money', detail: `${inr(line.inn || line.out)} · bank check` }, 'Money moved', { ask: { title: 'Note this move of money?', amount: line.inn || line.out, lines: [[line.out ? 'Bank to cash' : 'Cash to bank', inr(line.inn || line.out), true], ['Date', fmtDate(line.date)]] }, undo: true })) onClose();
    } else if (what === 'income') {
      if (await act((s) => addIncome(s, { ...inc, amount: line.inn, date: line.date, acct, mode: 'Bank', ref: utr }, user), { action: 'Added other income', ref: inc.cat, detail: `${rupees(line.inn)} · bank check` }, 'Other income saved', { ask: { title: 'Save this income?', amount: line.inn, lines: [[inc.cat, inr(line.inn), true], ['Received by', 'Bank'], ['Date', fmtDate(line.date)]] }, undo: true })) onClose();
    } else if (what === 'receipt') {
      nav('/receipts', { state: { receipt: { amount: line.inn, date: line.date, utr, acct } } });
    } else nav('/payments');
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Enter it in the book"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={what === 'move' ? ArrowLeftRightIcon : PlusIcon} disabled={what === 'move' && !cash} onClick={save}>
            {{ expense: 'Save expense', income: 'Save other income', move: 'Save', receipt: 'Open the receipt form', seller: 'Open payments' }[what]}
          </Button>
        </>
      }
    >
      <div className="grid gap-3.5">
        <div className="flex items-start gap-3 rounded-xl bg-surface2 p-3 text-[13px]">
          <span className="min-w-0 flex-1">
            <b className="block break-words">{line.text}</b>
            <span className="text-muted">{fmtDate(line.date)}</span>
          </span>
          {amountOf(line)}
        </div>
        <Field label="What was it?">
          <Segmented value={what} onChange={setWhat} options={opts} />
        </Field>
        {what === 'expense' && (
          <>
            <Field label="Category">
              <Select value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })} options={EXPENSE_CATS.filter((x) => !INVESTOR_CATS.includes(x))} />
            </Field>
            <Field label="Details">
              <Input value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} />
            </Field>
          </>
        )}
        {what === 'income' && (
          <>
            <Field label="What is it?">
              <Select value={inc.cat} onChange={(e) => setInc({ ...inc, cat: e.target.value })} options={INCOME_CATS} />
            </Field>
            <Field label="Details" required={inc.cat === 'Other'}>
              <Input value={inc.desc} onChange={(e) => setInc({ ...inc, desc: e.target.value })} />
            </Field>
          </>
        )}
        {what === 'move' && (
          <Hint>Money now stays the same, because cash and bank are one balance.</Hint>
        )}
        {what === 'receipt' && <Hint>The form opens with the amount, date and UTR filled in. Choose the dealer and save.</Hint>}
        {what === 'seller' && <Hint>Payments shows every seller with a balance. Choose the bill and enter {inr(line.out)} on {fmtDate(line.date)}{utr && `, UTR ${utr}`}.</Hint>}
      </div>
    </Sheet>
  );
}

/** The entry is in the book with another label: "It was paid by …". */
export function LabelSheet({ entry, how = '', why = '', onClose }) {
  const { S, user } = useStore();
  const change = useChange();
  const [to, setTo] = useState(how);
  const [reason, setReason] = useState(why);
  const [kind, id] = entry.k || [];
  const save = async () => await change('moveEntry', { kind, id, acct: accountForMode(S, to)?.id, mode: to, reason }, { ref: entry.ref || entry.desc, summary: `${entry.acct} → ${to} · ${inr(entry.inn || entry.out)}`, okMessage: `Now it says ${to}` }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title="How was it paid?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!to || to === entry.acct || reason.trim().length < 4} onClick={save}>
            {isAdmin(user) ? 'Change it' : 'Send for approval'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3.5">
        <div className="flex items-start gap-3 rounded-xl bg-surface2 p-3 text-[13px]">
          <span className="min-w-0 flex-1">
            <b className="block">{entry.desc}</b>
            <span className="text-muted">
              {fmtDate(entry.date)} · now it says {entry.acct}
            </span>
          </span>
          {amountOf(entry)}
        </div>
        <Field label="It was paid by" required>
          <Segmented value={to} onChange={setTo} options={HOW.map((h) => [h, h])} />
        </Field>
        <Field label="Reason" required hint="Kept in the audit log. Money now does not change">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="It was paid from the bank" />
        </Field>
      </div>
    </Sheet>
  );
}

function Upload({ acct, onRead }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null); // the PDF that needs a password
  const [pass, setPass] = useState('');
  const read = async (file, password) => {
    setBusy(true);
    try {
      const { readStatement } = await import('../lib/statement-file.js');
      const st = await readStatement(file, password);
      if (st.to > TODAY) throw new Error('The statement has dates in the future — check the file');
      setAsk(null);
      setPass('');
      onRead({ ...st, file: file.name });
    } catch (e) {
      if (e.password) setAsk(file);
      if (!e.password || password) toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <label className={cx('inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 text-[14px] font-semibold text-brand-ink', (busy || !acct) && 'pointer-events-none opacity-60')}>
        <FileUpIcon className="h-[18px] w-[18px]" /> {busy ? 'Reading…' : 'Upload the bank statement'}
        <input type="file" className="sr-only" accept=".xlsx,.xls,.csv,.txt,.pdf,text/csv,application/pdf" onChange={(e) => (e.target.files[0] && read(e.target.files[0]), (e.target.value = ''))} />
      </label>
      {ask && (
        <Sheet
          open
          onClose={() => setAsk(null)}
          title="This PDF has a password"
          footer={
            <Button disabled={!pass || busy} onClick={() => read(ask, pass)}>
              {busy ? 'Opening…' : 'Open it'}
            </Button>
          }
        >
          <Field label="Password of the PDF" hint="The bank tells you what it is (often the customer ID). It is used once on this device and never saved.">
            <Input type="password" autoComplete="off" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} />
          </Field>
        </Sheet>
      )}
    </>
  );
}

export function BankCheckPanel({ acct: chosen, onAcct }) {
  const { S, c, user, act } = useStore();
  const nav = useNavigate();
  const banks = openAccounts(S).filter((a) => a.kind === 'bank');
  const acct = banks.some((a) => a.id === chosen) ? chosen : banks[0]?.id || '';
  const saved = lastCheck(S, acct);
  const [fresh, setFresh] = useState(null); // read just now, not saved
  const [tab, setTab] = useState('bank');
  const [add, setAdd] = useState(null);
  const [move, setMove] = useState(null);
  const [note, setNote] = useState(null); // { key, text }
  useEffect(() => setFresh(null), [acct]);
  const st = useMemo(() => fresh || (saved?.lines ? { lines: linesOf(saved), from: saved.from, to: saved.to, file: saved.file, broken: 0 } : null), [fresh, saved]);
  const r = useMemo(() => (st ? compare(S, c, { acct, ...st }) : null), [S, c, acct, st]);
  if (!banks.length) return <Empty icon={LandmarkIcon} text="There is no bank in this book." />;
  const full = can(user, 'banking', 'full');
  const notes = (!fresh && saved?.notes) || {};
  const account = banks.find((a) => a.id === acct);
  const save = () => act((s) => saveBankCheck(s, { acct, ...st, result: r }, user), { action: 'Checked with the bank', ref: accountLabel(account), detail: `${fmtDate(st.from)} – ${fmtDate(st.to)} · ${r.pairs.length} matched, ${r.bankOnly.length} only in bank, ${r.erpOnly.length} only in ERP` }, 'Bank check saved') && setFresh(null);
  const stale = !fresh && saved && r && JSON.stringify(countsOf(r)) !== JSON.stringify({ matched: saved.matched, bankOnly: saved.bankOnly, erpOnly: saved.erpOnly, bank: saved.bank });
  const openNote = (key) => setNote({ key, text: notes[key] || '' });
  const Remark = ({ id }) =>
    notes[id] ? (
      <button type="button" className="mt-1 block text-left text-[12px] font-semibold text-accent-ink underline decoration-dotted dark:text-accent" onClick={() => openNote(id)}>
        “{notes[id]}”
      </button>
    ) : null;
  const noted = (S.settings.bankNotes || []).some((x) => x.date === st?.to && x.amount === r?.closing.bank);
  const canMove = (x) => x?.k && MONEY_RECORDS[x.k[0]];
  return (
    <>
      <Card
        title="Bank check"
        sub={saved ? `Last checked on ${fmtDate(saved.at.slice(0, 10))} by ${saved.by}` : 'Compare the statement of the bank with our entries.'}
        icon={CheckCheckIcon}
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            {banks.length > 1 && (
              <Field label="Bank" className="min-w-[200px] flex-1 sm:max-w-xs">
                <Select value={acct} onChange={(e) => onAcct(e.target.value)} options={banks.map((a) => [a.id, accountLabel(a)])} />
              </Field>
            )}
            {full && <Upload acct={acct} onRead={(x) => (setFresh(x), setTab('bank'))} />}
          </div>
          {!st ? (
            <Empty icon={FileUpIcon} text="Upload the Excel, CSV or PDF statement from net banking. It is matched by UTR, amount and date." />
          ) : (
            <>
              {fresh && (
                <Callout
                  tone={st.broken ? 'warn' : 'info'}
                  title={`${st.lines.length} entries read · ${fmtDate(st.from)} to ${fmtDate(st.to)}`}
                  action={
                    <Button size="sm" icon={CheckCheckIcon} onClick={save}>
                      Save this check
                    </Button>
                  }
                >
                  {st.broken ? `${st.broken} line(s) do not add up with the balance beside them. Compare them with the file, or upload the Excel or CSV of the same dates.` : 'Every line adds up with the balance of the bank. Save the check, then correct the differences below.'}
                </Callout>
              )}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label={`In the bank · ${fmtDate(st.to)}`} value={r.closing.bank == null ? '—' : inr(r.closing.bank)} icon={LandmarkIcon} />
                <Stat label="Matched" value={r.pairs.length} sub={`of ${st.lines.length} in the bank`} tone="ok" onClick={() => setTab('ok')} />
                <Stat label="In bank, not in ERP" value={r.bankOnly.length} tone={r.bankOnly.length ? 'neg' : 'ok'} onClick={() => setTab('bank')} />
                <Stat label="In ERP, not in bank" value={r.erpOnly.length} tone={r.erpOnly.length ? 'warn' : 'ok'} onClick={() => setTab('erp')} />
              </div>
              {r.closing.bank != null && !noted && isAdmin(user) && (
                <Button size="sm" variant="secondary" className="justify-self-start self-start" onClick={() => act((s) => saveBankNote(s, { amount: r.closing.bank, date: st.to, note: 'From the bank statement' }, user.name), { action: 'Noted the bank balance', detail: `${inr(r.closing.bank)} on ${fmtDate(st.to)}` }, 'Noted. It stands in Settings → Money')}>
                  Note this bank balance
                </Button>
              )}
              <Tabs
                value={tab}
                onChange={setTab}
                items={[
                  ['bank', 'In bank, not in ERP', r.bankOnly.length, 'neg'],
                  ['erp', 'In ERP, not in bank', r.erpOnly.length, 'neg'],
                  ['ok', 'Matched', r.pairs.length],
                ]}
              />
              <ul className="divide-y divide-line rounded-xl border border-line">
                {tab === 'bank' &&
                  r.bankOnly.map(({ line, kind, elsewhere, hint }) => (
                    <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 text-[13px]">
                      <span className="min-w-[200px] flex-1">
                        <b className="block break-words font-semibold">{line.text || 'No text'}</b>
                        <span className="text-muted">{fmtDate(line.date)}</span>
                        {hint && <span className="block font-semibold text-warn">{hint}</span>}
                        <Remark id={lineKey(line)} />
                      </span>
                      {amountOf(line)}
                      {full && (
                        <span className="flex gap-1.5">
                          {!fresh && <Button size="icon-sm" variant="ghost" className="min-h-9 min-w-9" icon={MessageSquareTextIcon} aria-label="Write a remark" onClick={() => openNote(lineKey(line))} />}
                          {canMove(elsewhere) ? (
                            <Button size="sm" icon={ArrowLeftRightIcon} onClick={() => setMove({ entry: elsewhere, how: 'Bank' })}>
                              It was paid by bank
                            </Button>
                          ) : (
                            <Button size="sm" icon={PlusIcon} onClick={() => setAdd({ line, kind })}>
                              Enter it
                            </Button>
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                {tab === 'erp' &&
                  r.erpOnly.map((x) => (
                    <li key={x.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 text-[13px]">
                      <span className="min-w-[200px] flex-1">
                        <b className="block font-semibold">{x.desc}</b>
                        <span className="text-muted">{[fmtDate(x.date), isDocNo(x.ref) && c.billNo(x.ref), x.utr].filter(Boolean).join(' · ')}</span>
                        <Remark id={x.key} />
                      </span>
                      {amountOf(x)}
                      <span className="flex gap-1.5">
                        {full && !fresh && <Button size="icon-sm" variant="ghost" className="min-h-9 min-w-9" icon={MessageSquareTextIcon} aria-label="Write a remark" onClick={() => openNote(x.key)} />}
                        <Button size="sm" variant="ghost" onClick={() => nav(entryPath(x, S))}>
                          Open
                        </Button>
                        {full && canMove(x) && (
                          <Button size="sm" variant="secondary" onClick={() => setMove({ entry: x, how: 'Cash' })}>
                            It was cash
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                {tab === 'ok' &&
                  r.pairs.map(({ line, entries, by }) => (
                    <li key={line.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-[13px]">
                      <span className="min-w-[200px] flex-1">
                        <b className="block font-semibold">{entries.map((x) => x.desc).join(' + ')}</b>
                        <span className="block break-words text-muted">
                          {fmtDate(line.date)} · {line.text}
                        </span>
                      </span>
                      <Badge tone={by === 'UTR' ? 'ok' : 'muted'}>{by}</Badge>
                      {amountOf(line)}
                    </li>
                  ))}
                {!{ bank: r.bankOnly, erp: r.erpOnly, ok: r.pairs }[tab].length && <li className="px-4 py-8 text-center text-[13.5px] text-muted">{tab === 'ok' ? 'Nothing matched. Is this the statement of this account?' : 'Nothing here. All clear.'}</li>}
              </ul>
              {stale && full && (
                <div className="flex flex-wrap items-center gap-3">
                  <Hint className="flex-1">You corrected something since the last check.</Hint>
                  <Button icon={RefreshCwIcon} onClick={() => act((s) => updateBankCheck(s, { id: saved.id, result: r }), { action: 'Checked with the bank', ref: accountLabel(account), detail: `${r.pairs.length} matched, ${r.bankOnly.length} only in bank, ${r.erpOnly.length} only in ERP` }, 'Bank check updated')}>
                    Save the new result
                  </Button>
                </div>
              )}
              <Hint>
                <CircleHelpIcon className="mr-1 inline h-4 w-4" />
                In ERP but not in the bank: a cheque that is not cleared yet, or it was paid in cash. Write a remark when it is right as it is.
              </Hint>
            </>
          )}
        </div>
      </Card>
      {add && <AddSheet {...add} acct={acct} onClose={() => setAdd(null)} />}
      {move && <LabelSheet {...move} why="Seen in the bank statement" onClose={() => setMove(null)} />}
      {note && (
        <Sheet
          open
          onClose={() => setNote(null)}
          title="Remark"
          footer={
            <Button onClick={() => act((s) => updateBankCheck(s, { id: saved.id, notes: { [note.key]: note.text.trim().slice(0, 200) } }), { action: 'Bank check remark', ref: accountLabel(account), detail: note.text }, 'Remark saved') && setNote(null)}>Save</Button>
          }
        >
          <Field label="Why is it different?">
            <Input autoFocus value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} placeholder="Cheque not cleared yet" />
          </Field>
        </Sheet>
      )}
    </>
  );
}

