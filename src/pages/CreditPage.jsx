import { HandCoinsIcon, PencilIcon, PlusIcon, Trash2Icon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';
import { EnteredBy, EntryDate } from '../components/entry.jsx';
import { AccountField, startVia } from '../components/money.jsx';
import { useRemove } from '../components/remove.jsx';
import { Badge, Button, Callout, Card, DataTable, Field, Input, PageHeader, SearchInput, Segmented, Sheet, Stat } from '../components/ui.jsx';
import { canAdd, canAsk } from '../lib/access.js';
import { addCredit, addCreditReturn } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { textMatch, useFilterParam, useOpenParams } from '../lib/hooks.js';
import { returnKey } from '../lib/remove.js';
import { useChange } from '../lib/useChange.js';
import { useStore } from '../store.jsx';

function CreditForm({ edit, onClose }) {
  const { S, c, act, user } = useStore();
  const change = useChange();
  const [f, setF] = useState(edit ? { to: edit.to, amount: String(edit.amount), date: edit.date, note: edit.note || '', acct: edit.acct, mode: edit.mode, reason: '' } : { to: '', amount: '', date: TODAY, note: '', ...startVia(S, user, 'out') });
  const save = async () =>
    edit
      ? await change('editCredit', { id: edit.id, to: f.to, amount: f.amount, date: f.date, note: f.note, acct: f.acct, mode: f.mode, reason: f.reason }, { ref: edit.to, summary: `${inr(edit.amount)} → ${inr(+f.amount)}`, okMessage: 'Credit corrected', ask: { amount: +f.amount, title: `Change the credit of ${edit.to}?`, lines: [['Given to', f.to], ['Amount', Math.abs(edit.amount - f.amount) > 0.5 ? `${inr(edit.amount)} → ${inr(+f.amount)}` : inr(+f.amount), true], ['Given by', c.acctOf(f)], ['Date', fmtDate(f.date)], ['Reason', f.reason]] } }) && onClose()
      : await act((s) => addCredit(s, f), { action: 'Gave credit', ref: f.to, detail: inr(+f.amount) }, 'Credit saved', { ask: { amount: +f.amount, title: `Give credit to ${f.to}?`, lines: [['Given to', f.to], ['Amount', inr(+f.amount || 0), true], ['Given by', c.acctOf(f)], ['Date', fmtDate(f.date)], f.note && ['Note', f.note]].filter(Boolean) } }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={edit ? 'Correct credit' : 'Give credit'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Given to" required>
          <Input value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="Name" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" required>
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <EntryDate value={f.date} edit={!!edit} onChange={(date) => setF({ ...f, date })} />
        </div>
        <AccountField label="Given by" use="out" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
        <Field label="Note">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Room advance, personal …" />
        </Field>
        {edit && (
          <Field label="Reason for the change" required>
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
      </div>
    </Sheet>
  );
}

function ReturnForm({ credit, onClose }) {
  const { S, c, act, user } = useStore();
  const [f, setF] = useState({ amount: String(credit.out), date: TODAY, note: '', ...startVia(S, user, 'in') });
  return (
    <Sheet
      open
      onClose={onClose}
      title={`${credit.to} gave money back`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={async () => await act((s) => addCreditReturn(s, credit.id, f.amount, f.date, { acct: f.acct, mode: f.mode, note: f.note, by: user.id }), { action: 'Credit came back', ref: credit.to, detail: `${inr(+f.amount)} on ${fmtDate(f.date)}${f.note ? ` · ${f.note}` : ''}` }, 'Saved', { ask: { title: `Credit back from ${credit.to}?`, amount: +f.amount, lines: [['From', credit.to], ['Amount', inr(+f.amount || 0), true], ['Received by', c.acctOf(f)], ['Date', fmtDate(f.date)]] } }) && onClose()}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[13px] text-muted">
          Still to come back: <b className="text-ink">{inr(credit.out)}</b>
          {credit.note ? ` · ${credit.note}` : ''}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount that came back" required>
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <EntryDate label="Date" value={f.date} min={credit.date} onChange={(date) => setF({ ...f, date })} />
        </div>
        <AccountField label="Received by" use="in" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
        <Field label="Remarks">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="How or why" />
        </Field>
      </div>
    </Sheet>
  );
}

export function CreditPage() {
  const { S, c, user } = useStore();
  const { isNew, setNew, openId, setOpenId } = useOpenParams();
  const [view, setView] = useFilterParam('open');
  const [q, setQ] = useState('');
  const [back, setBack] = useState(null);
  const [edit, setEdit] = useState(null);
  const del = useRemove('credits');
  const one = useRemove('creditReturns');
  const list = S.credits
    .filter((x) => x.status !== 'cancelled')
    .map((x) => {
      const ret = x.returns.reduce((a, r) => a + r.amount, 0);
      return { ...x, ret, out: x.amount - ret };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const mayAdd = canAdd(user, 'credit');
  const shown = list.find((x) => x.id === openId);
  const rows = list.filter((x) => (view === 'all' || (view === 'open' ? x.out > 0.5 : x.out <= 0.5)) && textMatch(q, [x.to, x.note, x.amount]));
  const locked = (x) => x.opening && S.settings.openingFinal;
  return (
    <>
      <PageHeader
        title="Credit given"
        ml="Kadam"
        sub="Money lent that comes back. It is never an expense and never profit."
        actions={
          mayAdd && (
            <Button icon={PlusIcon} onClick={() => setNew(true)}>
              Give credit
            </Button>
          )
        }
      />
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Still to come back" value={inr(list.reduce((a, x) => a + x.out, 0))} tone="warn" icon={HandCoinsIcon} onClick={() => setView('open')} />
        <Stat label="Given" value={inr(list.reduce((a, x) => a + x.amount, 0))} onClick={() => setView('all')} />
        <Stat label="Came back" value={inr(list.reduce((a, x) => a + x.ret, 0))} tone="ok" onClick={() => setView('done')} />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap gap-3">
          <Segmented value={view} onChange={setView} options={[['open', 'Still open'], ['done', 'Came back'], ['all', 'All']]} />
          <SearchInput value={q} onChange={setQ} placeholder="Name, note, amount" className="min-w-[200px] flex-1" />
        </div>
        <DataTable
          exportName="credit-given"
          rows={rows}
          onRow={(x) => setOpenId(x.id)}
          empty={view === 'open' ? 'Nothing is open' : 'Nothing here'}
          columns={[
            { key: 'to', label: 'Given to', mobile: 'title', render: (x) => <span><b>{x.to}</b>{x.opening && <Badge className="ml-1.5">from before</Badge>}{x.note && <span className="block text-[12px] text-muted">{x.note}</span>}</span> },
            { key: 'date', label: 'Date', mobile: 'sub', render: (x) => fmtDate(x.date) },
            { key: 'amount', label: 'Given', num: true, render: (x) => inr(x.amount) },
            { key: 'ret', label: 'Came back', num: true, render: (x) => (x.ret ? inr(x.ret) : '') },
            { key: 'out', label: 'Still open', num: true, mobile: 'amount', render: (x) => <b className={x.out > 0.5 ? 'text-neg' : 'text-muted'}>{inr(x.out)}</b> },
            { key: 'a', label: '', render: (x) => mayAdd && x.out > 0.5 && <Button size="sm" variant="soft" icon={Undo2Icon} onClick={(e) => (e.stopPropagation(), setBack(x))}>Record return</Button> },
          ]}
          foot={['Total', '', inr(rows.reduce((a, x) => a + x.amount, 0)), inr(rows.reduce((a, x) => a + x.ret, 0)), inr(rows.reduce((a, x) => a + x.out, 0)), '']}
          footMobile={`Still open ${inr(rows.reduce((a, x) => a + x.out, 0))}`}
        />
      </Card>
      <Callout>Credit takes money out of the cash, but it still belongs to the company. So the total profit stays the same, when it is given and when it comes back.</Callout>
      {shown && (
        <Sheet
          open
          onClose={() => setOpenId('')}
          title={`Credit to ${shown.to}`}
          footer={
            <>
              {del.allowed && !locked(shown) && (
                <Button variant="ghost" className="mr-auto text-neg" icon={Trash2Icon} onClick={() => del.ask(shown.id)}>
                  {del.word}
                </Button>
              )}
              {canAsk(user, 'credit') && !locked(shown) && (
                <Button variant="secondary" icon={PencilIcon} onClick={() => setEdit(shown)}>
                  Correct
                </Button>
              )}
              {mayAdd && shown.out > 0.5 && (
                <Button icon={Undo2Icon} onClick={() => setBack(shown)}>
                  Record return
                </Button>
              )}
            </>
          }
        >
          <div className="grid gap-3 text-[13.5px]">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Given" value={inr(shown.amount)} />
              <Stat label="Still to come back" value={inr(shown.out)} tone={shown.out > 0.5 ? 'warn' : 'ok'} />
            </div>
            <ul className="divide-y divide-line rounded-xl border border-line">
              <li className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                <span>
                  <b>Given</b> on {fmtDate(shown.date)}
                  <span className="block text-muted">{shown.opening ? 'before the books began' : `from ${c.acctOf(shown)}`}{shown.note ? ` · ${shown.note}` : ''}</span>
                  <EnteredBy rec={shown} />
                </span>
                <b className="num shrink-0 whitespace-nowrap text-neg">− {inr(shown.amount)}</b>
              </li>
              {S.credits.find((x) => x.id === shown.id).returns.map((x, i) => (
                <li key={x.id || i} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                  <span className="min-w-0 flex-1">
                    <b>Came back</b> on {fmtDate(x.date)}
                    <span className="block text-muted">into {c.acctOf(x)}{x.note ? ` · ${x.note}` : ''}</span>
                    <EnteredBy rec={x} />
                    {one.allowed && (
                      <button type="button" className="mt-1 flex min-h-9 items-center gap-1.5 text-[12.5px] font-semibold text-neg" onClick={() => one.ask(returnKey(shown, i))}>
                        <Trash2Icon className="h-3.5 w-3.5" /> {one.word} only this line
                      </button>
                    )}
                  </span>
                  <b className="num shrink-0 whitespace-nowrap text-pos">+ {inr(x.amount)}</b>
                </li>
              ))}
            </ul>
          </div>
        </Sheet>
      )}
      {isNew && <CreditForm onClose={() => setNew(false)} />}
      {edit && <CreditForm edit={edit} onClose={() => setEdit(null)} />}
      {back && <ReturnForm credit={list.find((x) => x.id === back.id) || back} onClose={() => setBack(null)} />}
      {del.ui}
      {one.ui}
    </>
  );
}
