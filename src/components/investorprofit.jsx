// The page of an investor: his money in the business, and the two buttons "Pay profit" and "Pay commission".
// The app works nothing out here: the owner types the amount. Only the owner sees this.
import { BanknoteIcon, HandCoinsIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { payInvestor } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { mailOn } from '../lib/mails.js';
import { useStore } from '../store.jsx';
import { EntryDate } from './entry.jsx';
import { AccountField, startVia } from './money.jsx';
import { useRemove } from './remove.jsx';
import { Badge, Button, Field, Hint, Input, Sheet, Stat } from './ui.jsx';

/** One payment: amount, date, how, note. cat: 'Investor profit' | 'Investor commission' */
function PaySheet({ p, cat, closing, onClose }) {
  const { S, c, act, user } = useStore();
  const word = cat === 'Investor profit' ? 'profit' : 'commission';
  const [f, setF] = useState({ amount: '', date: TODAY, remark: '', ...startVia(S, user, 'capital') });
  const mail = p.email && mailOn(S.settings, word);
  const save = async () => await act((s) => payInvestor(s, { who: p.id, cat, ...f }), { action: `Paid investor ${word}`, ref: p.name, detail: inr(+f.amount) }, `${inr(+f.amount)} ${word} paid to ${p.name}`, { ask: { title: `Pay ${word} to ${p.name}?`, amount: +f.amount, lines: [['Investor', p.name], ['Amount', inr(+f.amount || 0), true], ['Paid by', c.acctOf(f)], ['Date', fmtDate(f.date)]], text: 'It is an expense: Money now and the profit go down. The investor gets an e-mail. It cannot be edited later, only taken back with a new entry.' } }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pay ${word} to ${p.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!(+f.amount > 0)} onClick={save}>
            Save{+f.amount > 0 ? ` ${inr(+f.amount)}` : ''}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Amount ₹" required>
          <Input type="number" inputMode="decimal" min="0" autoFocus className="!h-12 text-[18px] font-bold" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
        <AccountField label="Paid by" use="capital" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
        <Field label="Note">
          <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} placeholder="If you want" />
        </Field>
        <Hint>
          It is saved as an expense “{cat}”, and Money now goes down. The {inr(closing)} in the business stays as it is. {mail ? `${p.name} gets an e-mail at ${p.email}.` : p.email ? 'The e-mail for this is switched off in Settings.' : 'No e-mail is sent, because no address is entered (Edit).'}
        </Hint>
      </div>
    </Sheet>
  );
}

export function InvestorProfit({ id }) {
  const { c } = useStore();
  const p = c.person(id);
  const ids = c.withParts(id);
  const L = c.capLedger(ids);
  const del = useRemove('expenses');
  const [pay, setPay] = useState('');
  const paid = c.paidTo(ids).slice().reverse();
  const put = L.introduced + L.rows.filter((r) => r.kind === 'moved_in').reduce((a, r) => a + r.credit, 0);
  const out = L.withdrawn + L.drawings + L.paid + L.rows.filter((r) => r.kind === 'moved_out').reduce((a, r) => a + r.debit, 0);
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Total put in" value={inr(put)} tone="ok" />
        <Stat label="Total taken out" value={inr(out)} tone="warn" />
        <Stat className="col-span-2 sm:col-span-1" label="In the business now" value={inr(L.closing)} valueTone={L.closing < 0 ? 'text-neg' : ''} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Button icon={BanknoteIcon} className="!h-12" onClick={() => setPay('Investor profit')}>
          Pay profit
        </Button>
        <Button icon={HandCoinsIcon} variant="secondary" className="!h-12" onClick={() => setPay('Investor commission')}>
          Pay commission
        </Button>
      </div>
      <section aria-label="Paid till now" className="grid gap-2">
        <h3 className="text-[15px] font-bold">
          Paid till now <span className="num font-normal text-muted">{inr(paid.reduce((a, x) => a + x.amount, 0))}</span>
        </h3>
        {paid.length ? (
          <ul className="divide-y divide-line rounded-2xl border border-line text-[13.5px]">
            {paid.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <b>{fmtDate(x.date)}</b> <Badge tone={x.cat === 'Investor profit' ? 'ok' : 'accent'}>{x.cat === 'Investor profit' ? 'Profit' : 'Commission'}</Badge>
                  <span className="block text-[12px] text-muted">{[c.acctOf(x), x.remarks].filter(Boolean).join(' · ')}</span>
                </span>
                <b className="num">{inr(x.amount)}</b>
                <Button size="icon-sm" variant="ghost" className="min-h-10 min-w-10 text-neg" icon={Trash2Icon} aria-label={`${del.word} this payment`} onClick={() => del.ask(x.id)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-line px-4 py-6 text-center text-[13.5px] text-muted">No profit or commission is paid yet</p>
        )}
      </section>
      {pay && <PaySheet p={p} cat={pay} closing={L.closing} onClose={() => setPay('')} />}
      {del.ui}
    </div>
  );
}
