// "Sheet & opening": the company's Money Master sheet beside this system, and the position on the first day.
//   Check     – read the sheet (link or file), bring in what is new, compare every total and every row
//   Opening   – cash, banks, investments, credit, dealers' and customers' old balances, typed or from Excel
//   Real money – what is really in each account today, so that the one total of the sheet is shared out
import { ArrowDownToLineIcon, CheckCircle2Icon, CheckIcon, FileSpreadsheetIcon, LinkIcon, PlusIcon, RefreshCwIcon, ScaleIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { EmailCode, ResetDemoCard } from '../components/remove.jsx';
import { Badge, Button, Callout, Card, DataTable, Field, Hint, Input, PageHeader, Select, Sheet, Tabs, cx } from '../components/ui.jsx';
import { addTransfer } from '../lib/actions.js';
import { TODAY, fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { applyMaster, compareMaster, lookAt, newRows, openingOf, readMaster, readTabs, sheetAccount } from '../lib/moneymaster.js';
import { accountLabel, openAccounts } from '../lib/money.js';
import { OPEN_TYPES, applyOpening, checkOpening, openType, openingRows, openingTotals } from '../lib/opening.js';
import { useOpenRef } from '../lib/openref.js';
import { downloadXlsx, readXlsx } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';
import { api, fetchMoneySheet, isServerMode } from '../sync/client.js';

const near = (a, b) => Math.abs(a - b) < 0.75;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ENTRIES = ['purchases', 'sales', 'pay', 'expenses', 'capital', 'credits', 'advances', 'income', 'transfers'];

/** Sheet | System | same or how much apart. */
function Pair({ rows, head }) {
  return (
    <table className="w-full table-fixed text-[13px]">
      <thead>
        <tr className="text-left text-[11.5px] font-bold uppercase tracking-wide text-muted">
          <th className="w-[38%] py-2 pr-2">{head}</th>
          <th className="py-2 text-right">Sheet</th>
          <th className="py-2 text-right">System</th>
          <th className="w-9 sm:w-28" aria-label="Difference" />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const same = near(r.sheet, r.book);
          const show = (v) => (r.plain ? v : inr(v));
          return (
            <tr key={r.label} className={cx('border-t border-line align-top', !same && 'bg-neg-soft')}>
              <td className={cx('py-2.5 pr-2 leading-snug', r.bold && 'font-bold')}>
                {r.label}
                {r.hint && <span className="block text-[11.5px] font-normal text-muted">{r.hint}</span>}
                {!same && <span className="block text-[12px] font-bold text-neg sm:hidden">{r.plain ? Math.abs(r.book - r.sheet) : inr(Math.abs(r.book - r.sheet))} {r.book > r.sheet ? 'more' : 'less'} in the system</span>}
              </td>
              <td className={cx('num py-2.5 text-right', r.bold && 'font-bold')}>{show(r.sheet)}</td>
              <td className={cx('num py-2.5 text-right', r.bold && 'font-bold')}>{show(r.book)}</td>
              <td className="py-2.5 text-right">
                {same ? <CheckIcon className="ml-auto h-4 w-4 text-ok" aria-label="Same" /> : (
                  <>
                    <TriangleAlertIcon className="ml-auto h-4 w-4 text-neg sm:hidden" aria-label="Different" />
                    <span className="num hidden text-[12.5px] font-bold text-neg sm:inline">{r.book > r.sheet ? '+' : '−'}{r.plain ? Math.abs(r.book - r.sheet) : inr(Math.abs(r.book - r.sheet))}</span>
                  </>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Source({ onRead, model }) {
  const { S, act, toast } = useStore();
  const [link, setLink] = useState(S.settings.moneySheet || '');
  const [busy, setBusy] = useState('');
  const take = async (what, bytesOf) => {
    setBusy(what);
    try {
      onRead(readMaster(await readTabs(await bytesOf())), what);
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  const byLink = () =>
    take('link', async () => {
      const bytes = await fetchMoneySheet(link);
      if (link.trim() !== S.settings.moneySheet) act((s) => void (s.settings.moneySheet = link.trim()), { action: 'Saved the link of the Money Master sheet' });
      return bytes;
    });
  return (
    <Card title="Money Master sheet" sub={model ? `Read just now · closing balance ${inr(model.closing)}` : 'The sheet is only read. Nothing is changed in it.'} icon={FileSpreadsheetIcon}>
      <div className="grid gap-3">
        {isServerMode() && (
          <Field label="Link of the Google Sheet" hint="In Google Sheets: Share › Copy link. It is read by link only while “Anyone with the link” can view it.">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className="min-w-0 flex-1" />
              <Button icon={busy === 'link' ? RefreshCwIcon : LinkIcon} disabled={!!busy || !link.trim()} onClick={byLink}>
                {busy === 'link' ? 'Reading…' : model ? 'Read again' : 'Read the sheet'}
              </Button>
            </div>
          </Field>
        )}
        <label className={cx('inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold sm:w-fit', busy && 'pointer-events-none opacity-60')}>
          <FileSpreadsheetIcon className="h-[18px] w-[18px]" /> {busy === 'file' ? 'Reading…' : 'Or upload the file (.xlsx)'}
          <input type="file" accept=".xlsx" className="sr-only" disabled={!!busy} onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) take('file', () => f.arrayBuffer()); }} />
        </label>
      </div>
    </Card>
  );
}

/** The expenses that are about to come in, each with a tick: what is not ticked stays out. */
function ChooseExpenses({ rows, out, onChange }) {
  const sum = rows.filter((x) => !out.has(x.key)).reduce((a, x) => a + x.amount, 0);
  const flip = (key) => {
    const next = new Set(out);
    if (!next.delete(key)) next.add(key);
    onChange(next);
  };
  return (
    <details className="rounded-xl border border-line">
      <summary className="flex min-h-12 cursor-pointer flex-wrap items-center justify-between gap-x-3 px-3.5 py-2.5">
        <b>Choose the expenses</b>
        <span className="text-[12.5px] text-muted">
          {rows.length - out.size} of {rows.length} come in · <b className="num text-ink">{inr(sum)}</b>
        </span>
      </summary>
      <p className="border-t border-line px-3.5 py-2.5 text-[12.5px] text-muted">
        Take the tick away from what should not come in. That amount is then counted as money you still have, so leave out only what was not really spent. Money that will come back is entered under Credit.
      </p>
      <ul className="scroll-thin max-h-[52dvh] divide-y divide-line overflow-y-auto border-t border-line">
        {rows.map((x) => (
          <li key={x.key}>
            <label className={cx('flex min-h-12 cursor-pointer items-center gap-3 px-3.5 py-2', out.has(x.key) && 'bg-surface2 text-muted line-through')}>
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={!out.has(x.key)} onChange={() => flip(x.key)} />
              <span className="min-w-0 flex-1 text-[13px]">
                <b className="font-semibold">{x.desc || x.cat}</b>
                <span className="block text-[12px] text-muted">
                  {fmtDate(x.date)} · {x.cat}
                </span>
              </span>
              <b className="num shrink-0">{inr(x.amount)}</b>
            </label>
          </li>
        ))}
      </ul>
    </details>
  );
}

function BringIn({ model, start, late, onDone }) {
  const { S, act, user, saveNow } = useStore();
  const first = !sheetAccount(S);
  const n = useMemo(() => newRows(model, S, start), [model, S, start]);
  const o = useMemo(() => openingOf(model, start), [model, start]);
  const look = useMemo(() => lookAt(model, start), [model, start]);
  const [acct, setAcct] = useState('');
  const [out, setOut] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const filled = first && ENTRIES.some((k) => (S[k] || []).length);
  const list = [
    [n.purchases.length, 'purchase'],
    [n.sales.length, 'sale'],
    [n.expenses.filter((x) => !out.has(x.key)).length, 'expense'],
    [n.moves.length, 'investment entry', 'investment entries'],
    [n.loans.length, 'credit entry', 'credit entries'],
    [late, 'payment of a bill that is here already', 'payments of bills that are here already'],
  ].filter(([k]) => k);
  const go = async () => {
    setBusy(true);
    let done;
    const skip = n.expenses.filter((x) => out.has(x.key)).map((x) => ({ key: x.key, text: `${x.cat} · ${x.desc}`, amount: x.amount }));
    const ok = act((s) => void (done = applyMaster(s, model, { start, acct, skip }, user)), { action: first ? 'Brought in the Money Master sheet' : 'Brought in new rows of the Money Master sheet', ref: fmtDate(start), detail: list.map(([k, a, b]) => plural(k, a, b)).join(', ') }, null, { undo: false });
    if (ok) {
      const saved = await saveNow();
      setOut(new Set());
      onDone({ ...done, failed: saved?.error || '' });
    }
    setBusy(false);
  };
  if (filled)
    return (
      <div className="grid gap-4">
        <Callout tone="warn" title="The book is not empty">
          It has {ENTRIES.filter((k) => (S[k] || []).length).map((k) => `${S[k].length} ${{ pay: 'payments', capital: 'partner entries', income: 'other income', advances: 'salary advances' }[k] || k}`).join(', ')}. Clear these first, otherwise the sheet and the old entries are counted together. This page stays ready for the next step.
        </Callout>
        <ResetDemoCard Card={Card} />
      </div>
    );
  return (
    <Card title={first ? `Bring in everything from ${fmtDate(start)}` : 'New in the sheet'} icon={ArrowDownToLineIcon}>
      <div className="grid gap-4 text-[13.5px]">
        <p>
          <b>{list.map(([k, a, b]) => plural(k, a, b)).join(', ')}</b> will be entered with the dates and mrc numbers of the sheet.
          {first && ` Only ${fmtDate(start)} till today. Nothing older is entered, only the balances of that morning.`}
        </p>
        {first && (
          <div className="rounded-xl bg-surface2 p-3.5">
            <b>On the morning of {fmtDate(start)}</b>
            <ul className="mt-1.5 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
              {[['Cash + bank', o.cash], ['Investment in the company', o.investors.reduce((a, x) => a + x.amount, 0)], ['Dealers had to give', o.dealers.reduce((a, x) => a + x.amount, 0)], ['Credit given', o.credit.reduce((a, x) => a + x.amount, 0)], ['To pay to customers', o.customers.reduce((a, x) => a + x.amount, 0)], ['Unsold items', o.stock.length]].map(([k, v]) => (
                <li key={k} className="flex justify-between gap-3">
                  <span className="text-muted">{k}</span> <b className="num">{k === 'Unsold items' ? v : inr(v)}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
        {n.expenses.length > 0 && <ChooseExpenses rows={n.expenses} out={out} onChange={setOut} />}
        {first && look.length > 0 && (
          <Callout tone="warn" title="Look at these in the sheet">
            <ul className="list-disc space-y-1 pl-4 font-normal">{look.map((t) => <li key={t}>{t}</li>)}</ul>
          </Callout>
        )}
        {!first && (
          <Field label="Money account of these entries" hint="Choose the account this money really went through. One total for all of them.">
            <Select value={acct || sheetAccount(S).id} onChange={(e) => setAcct(e.target.value)} options={openAccounts(S).map((a) => [a.id, accountLabel(a)])} />
          </Field>
        )}
        <Button icon={ArrowDownToLineIcon} disabled={busy} onClick={go} className="sm:w-fit">
          {busy ? 'Entering and saving…' : first ? 'Bring in' : 'Bring in what is new'}
        </Button>
      </div>
    </Card>
  );
}

/** What was left out on purpose, or deleted here. It can be put back. */
function LeftOut({ rows }) {
  const { S, act } = useStore();
  const nav = useNavigate();
  const inBin = (key) => (S.bin || []).some((b) => b.rows?.some((r) => r.record.sheet === key));
  return (
    <Card title="Left out" sub={`In the sheet, but not in the system: ${inr(rows.reduce((a, x) => a + x.amount, 0))}`} icon={XIcon}>
      <ul className="divide-y divide-line">
        {rows.map((x) => (
          <li key={x.key} className="flex min-h-12 items-center gap-3 py-2">
            <span className="min-w-0 flex-1 text-[13px]">
              <b className="font-semibold">{x.text}</b>
              <span className="block text-[12px] text-muted">{fmtDate(x.date)}</span>
            </span>
            <b className="num shrink-0 text-[13px]">{inr(x.amount)}</b>
            {inBin(x.key) ? (
              <Button size="sm" variant="ghost" onClick={() => nav('/bin')}>Recycle bin</Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => act((s) => void (s.settings.sheetSkip = (s.settings.sheetSkip || []).filter((y) => y.key !== x.key)), { action: 'Counts an entry of the sheet again', ref: x.text, detail: inr(x.amount) }, 'Listed as new. Press “Bring in what is new”.')}>
                Put back
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CheckTab({ model, setModel }) {
  const { S, c } = useStore();
  const openRef = useOpenRef();
  const [done, setDone] = useState(null);
  const start = S.settings.openingDate;
  const inBook = !!sheetAccount(S);
  const cmp = useMemo(() => (model && (inBook || S.purchases.length || S.expenses.length) ? compareMaster(model, S, c, start) : null), [model, S, c, start, inBook]);
  const late = cmp ? cmp.rows.filter((r) => ['Paid to customer', 'Received from dealer'].includes(r.what) && r.sheet > r.book).length : 0;
  const more = cmp ? cmp.fresh + late : 1;
  const excel = () =>
    downloadXlsx(`marcx-sheet-check-${TODAY}`, [
      { name: 'Totals', rows: [['Part', 'What', 'Sheet', 'System', 'Difference'], ...cmp.groups.flatMap((g) => g.rows.map((r) => [g.title, r.label, r.sheet, r.book, Math.round((r.book - r.sheet) * 100) / 100]))] },
      { name: 'Rows', rows: [['What', 'Which', 'Sheet', 'System', 'Note'], ...cmp.rows.map((r) => [r.what, r.text, r.sheet ?? '', r.book ?? '', r.note])] },
    ]);
  return (
    <div className="flex flex-col gap-5">
      <Source model={model} onRead={(m) => (setDone(null), setModel(m))} />
      {done && (
        <Callout tone={done.failed || done.problems.length ? 'warn' : 'ok'} title={done.failed ? 'Entered here, but not saved yet' : 'Entered and saved in Google Drive'}>
          {done.failed || Object.entries({ purchases: 'purchases', sales: 'sales', payments: 'payments to customers', receipts: 'receipts from dealers', expenses: 'expenses', advances: 'salary advances', investments: 'investment entries', credit: 'credit entries' }).filter(([k]) => done.added[k]).map(([k, t]) => `${done.added[k]} ${t}`).join(', ') || 'Nothing new.'}
          {done.problems.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4">{done.problems.map((t) => <li key={t}>{t}</li>)}</ul>}
        </Callout>
      )}
      {model && more > 0 && <BringIn model={model} start={start} late={late} onDone={setDone} />}
      {cmp && (inBook || !ENTRIES.some((k) => (S[k] || []).length)) && (
        <>
          <Callout tone={cmp.ok ? 'ok' : 'warn'} icon={cmp.ok ? CheckCircle2Icon : TriangleAlertIcon} title={cmp.ok ? 'Sheet and system are the same' : `${plural(cmp.off, 'total is', 'totals are')} different, ${plural(cmp.rows.length, 'row')} to look at`} action={<Button size="sm" variant="secondary" icon={FileSpreadsheetIcon} onClick={excel}>Excel</Button>}>
            {cmp.ok ? `Every total and every entry since ${fmtDate(start)}${cmp.left.length ? `, without the ${plural(cmp.left.length, 'entry', 'entries')} you left out` : ''}.` : 'The rows below show which entry is missing or different, and on which side.'}
          </Callout>
          {cmp.rows.length > 0 && (
            <Card title="Rows that are different" icon={TriangleAlertIcon}>
              <DataTable
                exportName="sheet-differences"
                rows={cmp.rows.map((r, i) => ({ ...r, id: `${i}` }))}
                onRow={(r) => r.ref && openRef(r.ref)}
                columns={[
                  { key: 't', label: 'Entry', mobile: 'title', render: (r) => <b>{r.text}</b> },
                  { key: 'w', label: 'What', mobile: 'sub', render: (r) => <Badge tone="warn">{r.what}</Badge> },
                  { key: 'n', label: 'Difference', mobile: 'sub', render: (r) => r.note },
                  { key: 's', label: 'Sheet', num: true, render: (r) => (r.sheet == null ? '—' : inr(r.sheet)) },
                  { key: 'b', label: 'System', num: true, render: (r) => (r.book == null ? '—' : inr(r.book)) },
                ]}
              />
            </Card>
          )}
          {cmp.left.length > 0 && <LeftOut rows={cmp.left} />}
          <div className="grid items-start gap-5 xl:grid-cols-2">
            {cmp.groups.filter((g) => g.rows.length).map((g) => (
              <Card key={g.title} title={g.title} sub={g.sub} icon={ScaleIcon}>
                <Pair rows={g.rows} head={g.title === 'Now' ? 'Today' : g.title} />
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const EMPTY_ROW = (type = 'receivable') => ({ key: Math.random().toString(36).slice(2), type, name: '', amount: '', phone: '', note: '' });
/** The final opening position is changed only by the owner, with a reason and the e-mailed code. */
function ChangeFinal({ args, left, onClose }) {
  const { S, syncNow, toast } = useStore();
  const [reason, setReason] = useState('');
  const [mail, setMail] = useState({ challenge: '', code: '' });
  const [busy, setBusy] = useState(false);
  const was = openingTotals(openingRows(S)).rest;
  const go = async () => {
    setBusy(true);
    try {
      await api.saveOpening({ ...args, rows: args.rows.map(({ key, bad, ...r }) => r), reason, challenge: mail.challenge, code: mail.code }); // eslint-disable-line no-unused-vars
      await syncNow();
      toast('Opening position changed');
      onClose(true);
    } catch (e) {
      toast(e.message, 'neg');
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={() => onClose(false)}
      title="Change the final opening position"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            Cancel
          </Button>
          <Button disabled={busy || reason.trim().length < 4 || mail.code.length !== 6} onClick={go}>
            {busy ? 'Saving…' : 'Change it'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[14px]">
          Left after all this: {inr(was)} → <b>{inr(left)}</b>. The total profit changes by the same amount.
        </p>
        <Field label="Reason" required hint="Kept in the audit log">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <EmailCode purpose="opening" value={mail} onChange={setMail} disabled={reason.trim().length < 4} />
      </div>
    </Sheet>
  );
}

function OpeningTab() {
  const { S, act, user, toast } = useStore();
  const saved = useMemo(() => openingRows(S).map((r) => ({ ...r, key: r.id, amount: r.amount === '' ? '' : String(r.amount) })), [S]);
  const [rows, setRows] = useState(null);
  const [date, setDate] = useState(S.accounts?.find((a) => a.counted && !a.closed)?.openingDate || S.settings.openingDate);
  const list = rows || saved;
  const checked = checkOpening(list.filter((r) => String(r.name).trim() || String(r.amount).trim()));
  const bad = Object.fromEntries(checked.map((r) => [r.key, r.bad]));
  const wrong = checked.filter((r) => r.bad);
  const t = openingTotals(list);
  const set = (key, patch) => setRows(list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const template = () =>
    downloadXlsx('marcx-opening-template', [
      { name: 'Opening', rows: [['Type', 'Name', 'Amount', 'Phone', 'Note'], ...list.filter((r) => r.name).map((r) => [OPEN_TYPES[r.type], r.name, r.amount === '' ? '' : Number(r.amount), r.phone, r.note])] },
      { name: 'How to fill', rows: [['Type', 'What it means'], ['Cash in hand', 'Money in the cash box on that morning'], ['Bank account', 'Balance of each bank on that morning, one line for each'], ['Investment (partner / investor)', 'What each person has in the company: given minus taken back'], ['Credit given (kadam)', 'Money lent that will come back'], ['Dealer owes us', 'What each dealer still has to give for old sales'], ['We owe (customer / seller)', 'What we still have to give for old purchases']] },
    ]).catch((e) => toast(e.message, 'neg'));
  const upload = async (file) => {
    try {
      const got = (await readXlsx(file)).map((o) => ({ ...EMPTY_ROW(openType(o.type)), name: String(o.name ?? '').trim(), amount: o.amount == null ? '' : String(o.amount), phone: String(o.phone ?? ''), note: String(o.note ?? '') })).filter((r) => r.name || r.amount);
      if (!got.length) throw new Error('No rows found. Use the template: the first line must be Type, Name, Amount, Phone, Note.');
      setRows(got);
      toast(`${plural(got.length, 'row')} read. Look at them, then press Save.`);
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  const final = S.settings.openingFinal;
  const owner = user.role === 'owner';
  const [sending, setSending] = useState(false); // change of a final position: reason + code from the e-mail
  const [closing, setClosing] = useState(false);
  const save = () => final ? setSending(true) : act((s) => applyOpening(s, { date, rows: list }, user), { action: 'Saved the opening position', ref: fmtDate(date), detail: `${checked.length} rows · money ${inr(t.money)} · invested ${inr(t.invested)}` }, 'Opening position saved') && setRows(null);
  return (
    <div className="flex flex-col gap-5">
      {final ? (
        <Callout tone="ok" title="The opening position is final">
          Marked by {final.by} on {fmtDateTime(final.at)}. {owner ? 'You can still change it with a reason and the code from the e-mail.' : 'Only Hawas can change it, with the code from the e-mail.'}
        </Callout>
      ) : (
        owner && !rows && saved.length > 0 && (
          <Callout tone="info" title="Is everything here right?" action={<Button size="sm" onClick={() => setClosing(true)}>Mark as final</Button>}>
            After that nobody can change it by mistake. “Left after all this” ({inr(t.rest)}) is the opening profit of every report.
          </Callout>
        )
      )}
      <Card title="What there was on the first day" sub="Cash, banks, investments, credit and old balances. Stock is entered as purchases." icon={ScaleIcon}>
        <div className="mb-4 grid items-end gap-3 sm:grid-cols-[180px_auto_auto_1fr]">
          <Field label="Balances of the morning of" hint={`Books begin on ${fmtDate(S.settings.openingDate)}`}>
            <Input type="date" min={S.settings.openingDate} max={TODAY} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Button variant="secondary" icon={ArrowDownToLineIcon} onClick={template}>Template</Button>
          <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold">
            <FileSpreadsheetIcon className="h-[18px] w-[18px]" /> Upload Excel
            <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); }} />
          </label>
        </div>
        <div className="flex flex-col gap-3">
          {Object.entries(OPEN_TYPES).map(([type, label]) => {
            const mine = list.filter((r) => (openType(r.type) || 'receivable') === type);
            return (
              <section key={type} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-[13.5px]">{label}</b>
                  <Button size="sm" variant="soft" icon={PlusIcon} onClick={() => setRows([...list, EMPTY_ROW(type)])} aria-label={`Add: ${label}`}>
                    Add
                  </Button>
                </div>
                {mine.map((r) => (
                  <div key={r.key} className="mt-2 grid grid-cols-[1fr_1fr_44px] items-center gap-2 border-t border-line pt-2 first:border-t-0 md:border-t-0 md:pt-0 md:grid-cols-[1.3fr_140px_150px_1.3fr_44px]">
                    <Input aria-label="Name" list={`names-${type}`} value={r.name} placeholder={type === 'cash' ? 'Cash' : type === 'bank' ? 'Federal Bank' : 'Name'} onChange={(e) => set(r.key, { name: e.target.value })} className={cx('order-1 col-span-2 md:order-none md:col-span-1', bad[r.key] === 'Name is empty' && '!border-neg')} />
                    <Input aria-label="Amount" type="number" inputMode="decimal" value={r.amount} placeholder="₹" onChange={(e) => set(r.key, { amount: e.target.value })} className={cx('order-3 text-right md:order-none', /^Amount/.test(bad[r.key] || '') && '!border-neg')} />
                    {['receivable', 'payable'].includes(type) ? <Input aria-label="Mobile" inputMode="numeric" value={r.phone} placeholder="Mobile (if known)" onChange={(e) => set(r.key, { phone: e.target.value })} className="order-4 md:order-none" /> : <span className="hidden md:block" />}
                    {['cash', 'bank'].includes(type) ? <span className="order-4 text-[12px] text-muted md:order-none">{r.note}</span> : <Input aria-label="Note" value={r.note} placeholder="Note" onChange={(e) => set(r.key, { note: e.target.value })} className={cx('order-5 md:order-none', ['receivable', 'payable'].includes(type) && 'col-span-2 md:col-span-1')} />}
                    {['cash', 'bank'].includes(type) && r.id ? <span className="order-2 md:order-none" /> : (
                      <button type="button" aria-label={`Remove ${r.name || 'row'}`} className="order-2 grid h-11 w-11 place-items-center rounded-xl text-muted hover:text-neg md:order-none" onClick={() => setRows(list.filter((x) => x.key !== r.key))}>
                        <XIcon className="h-4 w-4" />
                      </button>
                    )}
                    {bad[r.key] && <p className="order-6 col-span-full text-[12px] font-semibold text-neg">{bad[r.key]}</p>}
                  </div>
                ))}
              </section>
            );
          })}
        </div>
        <datalist id="names-investor">{S.investors.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        <datalist id="names-receivable">{S.contacts.filter((k) => k.types.includes('dealer')).map((k) => <option key={k.id} value={k.name} />)}</datalist>
        <datalist id="names-payable">{S.contacts.map((k) => <option key={k.id} value={k.name} />)}</datalist>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-xl bg-surface2 p-3.5 text-[13px] sm:grid-cols-3">
          {[['Cash + bank', t.money], ['Credit given', t.credit], ['Dealers owe us', t.receivable], ['We owe', t.payable], ['Invested', t.invested], ['Left after all this', t.rest]].map(([k, v]) => (
            <div key={k} className="flex flex-wrap justify-between gap-x-2">
              <dt className="text-muted">{k}</dt>
              <dd className="num font-bold">{inr(v)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button icon={CheckIcon} disabled={wrong.length > 0 || !checked.length || (final && (!owner || !rows))} onClick={save}>
            {wrong.length ? `${plural(wrong.length, 'row')} to correct` : 'Save the opening position'}
          </Button>
          {rows && <Button variant="ghost" onClick={() => setRows(null)}>Undo my changes</Button>}
        </div>
        <Hint className="mt-2">A dealer who pays an old balance: enter it under Dealer receipts and tick the old balance. Only entries after this day change the money.</Hint>
      </Card>
      {sending && <ChangeFinal args={{ date, rows: list }} left={t.rest} onClose={(done) => (setSending(false), done && setRows(null))} />}
      {closing && (
        <Sheet
          open
          onClose={() => setClosing(false)}
          title="Mark the opening position as final?"
          footer={
            <>
              <Button variant="secondary" onClick={() => setClosing(false)}>Cancel</Button>
              <Button icon={CheckIcon} onClick={() => act((s) => (s.settings.openingFinal = { at: new Date().toISOString(), by: user.name }), { action: 'Marked the opening position as final', detail: `left after all this ${inr(t.rest)}` }, 'The opening position is final') && setClosing(false)}>Mark as final</Button>
            </>
          }
        >
          <p className="text-[14px]">Left after all this: <b>{inr(t.rest)}</b>. Later changes need the code from your e-mail.</p>
        </Sheet>
      )}
    </div>
  );
}

function RealMoneyTab() {
  const { S, c, act, user } = useStore();
  const box = sheetAccount(S);
  const all = c.money();
  const mine = all.accounts.filter((a) => a.id !== box?.id && !a.closed);
  const [real, setReal] = useState({});
  const [name, setName] = useState('');
  const value = (a) => (real[a.id] === undefined ? String(Math.round(a.balance * 100) / 100) : real[a.id]);
  const total = mine.reduce((s, a) => s + (Number(value(a)) || 0), 0);
  const rest = Math.round((all.total - total) * 100) / 100;
  if (!box) return <Callout tone="info" title="Not needed yet">This is for sharing out the one total of the Money Master sheet. Without the sheet, type the balances under “Opening”.</Callout>;
  const addAccount = () =>
    act(
      (s) => {
        const n = name.trim();
        if (openAccounts(s).some((a) => a.name.toLowerCase() === n.toLowerCase())) throw new Error('This account is in the list already');
        s.accounts.push({ id: `A${Date.now().toString(36)}`, kind: 'bank', name: n, last4: '', opening: 0, openingDate: s.settings.openingDate, counted: true, closed: false });
      },
      { action: 'Added money account', ref: name.trim() },
      `${name.trim()} added. Type what is in it now.`
    ) && setName('');
  const save = () =>
    act(
      (s) => {
        for (const a of mine) {
          const d = Math.round(((Number(value(a)) || 0) - a.balance) * 100) / 100;
          if (Math.abs(d) >= 0.01) addTransfer(s, { from: d > 0 ? box.id : a.id, to: d > 0 ? a.id : box.id, amount: Math.abs(d), date: TODAY, note: 'Counted today' }, user);
        }
      },
      { action: 'Shared out the money of the sheet', ref: fmtDate(TODAY), detail: mine.map((a) => `${accountLabel(a)} ${inr(Number(value(a)) || 0)}`).join(' · ') },
      'Every account now shows what is really in it'
    ) && setReal({});
  return (
    <Card title="What is really there today" sub={`The books say ${inr(all.total)} in all. Count the cash, open each bank app, and type it here.`} icon={ScaleIcon}>
      <div className="grid gap-2">
        {mine.map((a) => (
          <div key={a.id} className="grid grid-cols-[1fr_150px] items-center gap-3 rounded-xl border border-line p-3">
            <span className="min-w-0">
              <b className="block truncate text-[14px]">{a.label}</b>
              <span className="text-[12px] text-muted">in the system {inr(a.balance)}</span>
            </span>
            <Input aria-label={`Really in ${a.label}`} type="number" inputMode="decimal" value={value(a)} onChange={(e) => setReal({ ...real, [a.id]: e.target.value })} className="text-right" />
          </div>
        ))}
        <div className="flex gap-2">
          <Input aria-label="New bank account" value={name} onChange={(e) => setName(e.target.value)} placeholder="Another bank account, e.g. Kotak" className="min-w-0 flex-1" />
          <Button variant="secondary" icon={PlusIcon} disabled={!name.trim()} onClick={addAccount}>Add</Button>
        </div>
      </div>
      <Callout className="mt-4" tone={near(rest, 0) ? 'ok' : 'warn'} title={near(rest, 0) ? 'All of it is found' : `${inr(Math.abs(rest))} ${rest > 0 ? 'is not in any account' : 'more than the books say'}`}>
        {near(rest, 0) ? `${inr(total)} counted, the same as in the books.` : rest > 0 ? 'Probably an expense or a payment that is not entered. It stays in “Money Master (cash + bank)” until you find it.' : 'Probably money received that is not entered. The difference stays visible in “Money Master (cash + bank)”.'}
      </Callout>
      <Button className="mt-4" icon={CheckIcon} disabled={mine.every((a) => near(Number(value(a)) || 0, a.balance))} onClick={save}>Save what I counted</Button>
    </Card>
  );
}

export function SheetPage() {
  const { S } = useStore();
  const [params, setParams] = useSearchParams();
  const [model, setModel] = useState(null);
  const tab = params.get('t') || 'check';
  return (
    <>
      <PageHeader title="Sheet & opening" sub={`Your Money Master sheet beside this system, from ${fmtDate(S.settings.openingDate)}`} />
      <Tabs value={tab} onChange={(t) => setParams(t === 'check' ? {} : { t }, { replace: true })} items={[['check', 'Check with the sheet'], ['opening', 'Opening'], ['real', 'Real money']]} className="mb-4" />
      {tab === 'opening' ? <OpeningTab /> : tab === 'real' ? <RealMoneyTab /> : <CheckTab model={model} setModel={setModel} />}
    </>
  );
}
