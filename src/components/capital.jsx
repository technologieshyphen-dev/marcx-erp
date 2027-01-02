// Shared pieces for partners' and investors' capital accounts.
import { BanIcon, PencilIcon, PrinterIcon, Share2Icon } from 'lucide-react';
import { useRef, useState } from 'react';
import { CAPITAL_KINDS, GROUPS } from '../lib/capital.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { shown } from '../lib/names.js';
import { addCapitalEntry, moveCapital } from '../lib/actions.js';
import { useStore } from '../store.jsx';
import { EntryDate } from './entry.jsx';
import { AccountField, startVia } from './money.jsx';
import { capitalMail } from '../lib/mails.js';
import { useChange } from '../lib/useChange.js';
import { MailLine } from './mails.jsx';
import { useRemove } from './remove.jsx';
import { Badge, Button, DataTable, Field, Hint, Input, Modal, Segmented, Select, Sheet, Stat } from './ui.jsx';

const esc = (s) => shown(String(s ?? '')).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Opens a clean printable page (Save as PDF from the print dialog). */
export function printTable(title, sub, head, rows, foot = []) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  const td = (v, i) => `<td style="text-align:${i === 0 || typeof v === 'string' && !/^[−\-₹\d]/.test(v) ? 'left' : 'right'}">${esc(v)}</td>`;
  w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
    body{font:13px system-ui,sans-serif;margin:32px;color:#111}h1{font-size:20px;margin:0}p{color:#555;margin:4px 0 16px}
    table{width:100%;border-collapse:collapse}th,td{padding:6px 8px;border-bottom:1px solid #ddd}th{background:#f3f4f6;text-align:left;font-size:11px;text-transform:uppercase}
    tfoot td{font-weight:700;background:#f9fafb}</style></head><body>
    <h1>${esc(title)}</h1><p>${esc(sub)}</p>
    <table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('')}</tbody>
    ${foot.length ? `<tfoot><tr>${foot.map(td).join('')}</tr></tfoot>` : ''}</table>
    <p style="margin-top:24px">Printed ${new Date().toLocaleString('en-IN')}</p></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

/** The statement of a person: own account and the accounts that belong to it, with a running balance. */
export function StatementBody({ who }) {
  const { c, S, user } = useStore();
  const del = useRemove('capital');
  const delPaid = useRemove('expenses');
  const p = c.person(who);
  const ids = c.withParts(who);
  const [part, setPart] = useState('');
  const [edit, setEdit] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(TODAY);
  const L = c.capLedger(part || ids, from, to || '9999-12-31');
  // Profit and commission paid as an expense: part of the history, but the money put in stays as it is.
  const paid = c.paidTo(part || ids).filter((x) => x.date >= from && x.date <= (to || '9999-12-31'));
  const history = [...L.rows, ...paid.map((x) => ({ ...x, isPaid: true, label: x.cat === 'Investor profit' ? 'Profit paid' : 'Commission paid', credit: 0, debit: 0, remark: [x.span?.from && `${fmtDate(x.span.from)} to ${fmtDate(x.span.to)}`, x.remarks].filter(Boolean).join(' · ') }))].sort((a, b) => a.date.localeCompare(b.date) || (a.isPaid ? 1 : 0) - (b.isPaid ? 1 : 0));
  let run = L.opening;
  history.forEach((r) => (r.isPaid ? (r.bal = run) : (run = r.bal)));
  const mayVoid = user.role === 'owner';
  const title = part ? c.person(part).name : p.name;
  const text = `${S.settings.brand || 'MARCX'} · Statement of ${title}\n${from ? `From ${fmtDate(from)} ` : ''}till ${fmtDate(to)}\nMoney put in ${inr(L.introduced)}\nTaken back ${inr(L.withdrawn + L.drawings)}\nProfit written to the account ${inr(L.credited)}\nProfit paid ${inr(L.paid)}\nBalance ${inr(L.closing)}`;
  const print = () =>
    printTable(
      `Statement of ${title}`,
      `${S.settings.company} · ${from ? fmtDate(from) : 'from the beginning'} till ${fmtDate(to)}`,
      ['Date', 'Entry number', 'What', 'Remark', 'Plus', 'Minus', 'Balance'],
      [['', '', 'Opening balance', '', '', '', inr(L.opening)], ...history.map((r) => [fmtDate(r.date), r.isPaid ? '' : r.id, r.isPaid ? `${r.label} ${inr(r.amount)}` : r.label, r.remark || '', r.credit ? inr(r.credit) : '', r.debit ? inr(r.debit) : '', inr(r.bal)])],
      ['', '', 'Closing balance', '', '', '', inr(L.closing)]
    );
  return (
    <div className="grid gap-4">
      {ids.length > 1 && <Segmented value={part} onChange={setPart} options={[['', `${p.name} in all`], ...ids.map((id) => [id, c.person(id).name])]} />}
      <div className={`grid grid-cols-2 gap-3 ${paid.length ? 'sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-4'}`}>
        <Stat label="Money put in" value={inr(L.introduced)} tone="ok" />
        <Stat label="Taken back" value={inr(L.withdrawn + L.drawings)} sub={L.drawings ? `drawings ${inr(L.drawings)}` : ''} tone="warn" />
        <Stat label="Profit share" value={inr(L.credited - L.debited)} sub={L.paid ? `paid ${inr(L.paid)}` : ''} />
        {paid.length > 0 && <Stat label="Paid out to them" value={inr(paid.reduce((a, x) => a + x.amount, 0))} sub="profit and commission" tone="accent" />}
        <Stat label="Balance now" value={inr(L.closing)} valueTone={L.closing < 0 ? 'text-neg' : ''} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From" className="w-[150px]">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Till" className="w-[150px]">
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button variant="secondary" icon={PrinterIcon} onClick={print}>
          Print / PDF
        </Button>
        {user.role !== 'investor' && (
          <a href={waLink(p.phone || '', text)} target="_blank" rel="noreferrer">
            <Button variant="secondary" icon={Share2Icon}>
              WhatsApp
            </Button>
          </a>
        )}
      </div>
      <DataTable
        dense
        exportName={`statement-${title}`}
        rows={[{ id: 'open', date: from || '', label: 'Opening balance', bal: L.opening, credit: 0, debit: 0 }, ...history]}
        columns={[
          { key: 'date', label: 'Date', mobile: 'sub', render: (r) => (r.date ? fmtDate(r.date) : '') },
          {
            key: 'e',
            label: 'Entry',
            mobile: 'title',
            render: (r) => (
              <div>
                <b>{r.label}</b> {r.closing && <Badge tone="muted">month closed</Badge>}
                {!part && ids.length > 1 && r.who && r.who !== who && <Badge tone="muted">{c.person(r.who).name}</Badge>}
                {r.id !== 'open' && <div className="text-[12px] text-muted">{[r.isPaid ? 'an expense, the balance stays the same' : r.id, r.remark].filter(Boolean).join(' · ')}</div>}
              </div>
            ),
          },
          { key: 'mode', label: 'How', render: (r) => c.acctOf(r) },
          { key: 'in', label: 'Plus', num: true, render: (r) => (r.credit ? inr(r.credit) : '') },
          { key: 'out', label: 'Minus', num: true, render: (r) => (r.debit ? inr(r.debit) : '') },
          ...(paid.length ? [{ key: 'pd', label: 'Paid to them', num: true, render: (r) => (r.isPaid ? inr(r.amount) : '') }] : []),
          { key: 'bal', label: 'Balance', num: true, mobile: 'amount', render: (r) => inr(r.bal) },
          {
            key: 'x',
            label: '',
            render: (r) =>
              mayVoid && r.id !== 'open' && !r.closing && !(r.opening && S.settings.openingFinal) && !(r.share && ['profit_credit', 'loss_debit'].includes(r.kind)) && (
                <span className="flex flex-wrap gap-1">
                  {!r.isPaid && !r.opening && !r.share && !r.forMonth && !r.pair && KIND_WORDS[r.kind] && (
                    <Button size="sm" variant="ghost" icon={PencilIcon} onClick={() => setEdit(r.id)}>
                      Edit
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={BanIcon} className="text-neg" onClick={() => (r.isPaid ? delPaid : del).ask(r.id)}>
                    {r.isPaid ? 'Delete' : 'Cancel entry'}
                  </Button>
                </span>
              ),
          },
        ]}
      />
      {del.ui}
      {delPaid.ui}
      {edit && <EditCapital id={edit} onClose={() => setEdit('')} />}
    </div>
  );
}
export function CapitalStatement({ who, onClose }) {
  const { c } = useStore();
  const p = c.person(who);
  return (
    <Modal open wide onClose={onClose} title={p.name} sub={p.kind === 'partner' ? `Partner · ${c.splitAt(c.curPeriod())[p.id] ?? 0}% of the final profit` : GROUPS[c.groupOf(p)].one}>
      <StatementBody who={who} />
    </Modal>
  );
}

const KIND_WORDS = { introduced: 'Money put in', withdrawn: 'Money taken back', drawings: 'Partner drawing', profit_paid: 'Profit paid' };
/** Names in their groups, for a list to choose from. */
export function PersonSelect({ value, onChange, only, skip, ...rest }) {
  const { c } = useStore();
  const all = c.capitalGroups().list.filter((g) => !only || only.includes(g.id));
  const row = (p, owner) => <option key={p.id} value={p.id}>{owner ? `${p.name} (part of ${owner.name})` : p.name}</option>;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      <option value="">Choose…</option>
      {all.map((g) => (
        <optgroup key={g.id} label={g.label}>
          {g.rows.flatMap((r) => [row(r.p), ...r.parts.map((x) => row(x.p, r.p))]).filter((x) => x.key !== skip)}
        </optgroup>
      ))}
    </Select>
  );
}

/** Money put in or taken back, partner drawing: it moves cash or bank. */
export function CapitalEntryForm({ who: whoIn = '', kind = 'introduced', onClose }) {
  const { S, c, act, user } = useStore();
  const [f, setF] = useState({ who: whoIn, kind, date: TODAY, amount: '', ...startVia(S, user, 'capital'), remark: '' });
  const p = f.who ? c.person(f.who) : null;
  const group = p ? c.groupOf(p) : '';
  const kinds = ['introduced', 'withdrawn', ...(!p || p.kind === 'partner' ? ['drawings'] : [])];
  const skip = useRef(false); // "Do not send this time"
  const mail = p && capitalMail(f.kind, p.kind === 'partner' || !!c.ownerOf(p));
  const save = async () =>
    await act((s) => addCapitalEntry(s, { ...f, noMail: skip.current }), { action: CAPITAL_KINDS[f.kind].label, ref: p.name, detail: inr(+f.amount) }, 'Saved', {
      ask: {
        title: `${CAPITAL_KINDS[f.kind].label}: ${p.name}?`,
        amount: +f.amount,
        lines: [['Who', p.name], ['Amount', inr(+f.amount || 0), true], [CAPITAL_KINDS[f.kind].cash === 'in' ? 'Received by' : 'Paid by', c.acctOf(f)], ['Date', fmtDate(f.date)], ['His total in MARCX', `${inr(c.putIn(c.withParts(c.ownerOf(p) || p.id)))} → ${inr(c.putIn(c.withParts(c.ownerOf(p) || p.id)) + (CAPITAL_KINDS[f.kind].cash === 'in' ? 1 : -1) * (+f.amount || 0))}`], f.remark && ['Remark', f.remark]].filter(Boolean),
        extra: group !== 'company' && <MailLine who={p.id} kind={mail} skip={skip} />,
      },
    }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title="Money in or out"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!f.who || !(+f.amount > 0)} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="What" required>
          <Segmented value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={kinds.map((k) => [k, KIND_WORDS[k]])} />
        </Field>
        <Field label="Who" required hint={p ? `${GROUPS[group].one} · balance now ${inr(c.capBalance(p.id))}` : 'Partner, outside investor or company money'}>
          <PersonSelect value={f.who} onChange={(who) => setF({ ...f, who, kind: f.kind === 'drawings' && c.person(who).kind !== 'partner' ? 'withdrawn' : f.kind })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" required>
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
          <AccountField className="col-span-2" label={CAPITAL_KINDS[f.kind].cash === 'in' ? 'Received by' : 'Paid by'} use="capital" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
          <Field label="Remark" className="col-span-2">
            <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} />
          </Field>
        </div>
        {f.kind === 'drawings' && <Hint>A drawing is not an expense. It goes off the partner’s own account.</Hint>}
      </div>
    </Sheet>
  );
}

/** Correct a saved entry: amount, date, how it was paid, remark. The person gets a short correction by e-mail. */
function EditCapital({ id, onClose }) {
  const { S, c } = useStore();
  const change = useChange();
  const x = S.capital.find((y) => y.id === id);
  const p = c.person(x.who);
  const [f, setF] = useState({ amount: String(x.amount), date: x.date, acct: x.acct || '', mode: x.mode, remark: x.remark || '', reason: '' });
  // somebody who never got a mail about this entry would not understand a correction
  const skip = useRef(!(S.mails || []).some((m) => m.ref === x.id && m.ok));
  const word = KIND_WORDS[x.kind];
  const save = async () =>
    await change('editCapital', { id, ...f, amount: +f.amount, get noMail() { return skip.current; } }, {
      ref: `${p.name} · ${x.id}`,
      okMessage: 'Entry corrected',
      ask: {
        title: `Correct the entry of ${p.name}?`,
        amount: +f.amount,
        lines: [['Who', p.name], ['What', word], ['Amount', +f.amount === x.amount ? inr(x.amount) : `${inr(x.amount)} → ${inr(+f.amount || 0)}`, true], ['Date', f.date === x.date ? fmtDate(x.date) : `${fmtDate(x.date)} → ${fmtDate(f.date)}`], ['How', c.acctOf(f)], ['Reason', f.reason]],
        extra: <MailLine who={x.who} kind={capitalMail(x.kind, p.kind === 'partner' || !!c.ownerOf(p))} skip={skip} />,
      },
    }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Correct ${word.toLowerCase()} of ${p.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!(+f.amount > 0) || f.reason.trim().length < 4} onClick={save}>
            Save change
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount" required>
          <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
        <AccountField className="col-span-2" label={CAPITAL_KINDS[x.kind].cash === 'in' ? 'Received by' : 'Paid by'} use="capital" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
        <Field label="Remark" className="col-span-2">
          <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} />
        </Field>
        <Field label="Why is it changed?" required className="col-span-2">
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Typed the wrong amount" />
        </Field>
      </div>
    </Sheet>
  );
}

/** From one capital account to another. No cash moves. */
export function MoveCapitalForm({ from = '', onClose }) {
  const { c, act } = useStore();
  const [f, setF] = useState({ from, to: '', amount: '', date: TODAY, remark: '' });
  return (
    <Sheet
      open
      onClose={onClose}
      title="Move between accounts"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!f.from || !f.to || !(+f.amount > 0)} onClick={async () => await act((s) => moveCapital(s, f), { action: 'Moved between capital accounts', ref: `${c.person(f.from).name} → ${c.person(f.to).name}`, detail: inr(+f.amount) }, 'Moved. The cash stays as it is', { ask: { title: 'Move between these accounts?', lines: [['From', c.person(f.from).name], ['To', c.person(f.to).name], ['Amount', inr(+f.amount || 0), true], ['Date', fmtDate(f.date)]], amount: +f.amount } }) && onClose()}>
            Move
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="From" required hint={f.from ? `Balance ${inr(c.capBalance(f.from))}` : ''}>
          <PersonSelect value={f.from} skip={f.to} onChange={(v) => setF({ ...f, from: v })} />
        </Field>
        <Field label="To" required hint={f.to ? `Balance ${inr(c.capBalance(f.to))}` : ''}>
          <PersonSelect value={f.to} skip={f.from} onChange={(v) => setF({ ...f, to: v })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" required>
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
        </div>
        <Field label="Remark">
          <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} />
        </Field>
        <Hint>Only the names change. Cash, bank and profit stay exactly as they are.</Hint>
      </div>
    </Sheet>
  );
}
