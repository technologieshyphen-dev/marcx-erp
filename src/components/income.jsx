// Bank interest, cashback …: money in that is not a sale.
import { EntryDate } from './entry.jsx';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { can } from '../lib/access.js';
import { addIncome } from '../lib/actions.js';
import { INCOME_CATS } from '../lib/constants.js';
import { TODAY, fmtDate, inr, inr2 } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { periodName } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { AccountField, startVia } from './money.jsx';
import { useRemove } from './remove.jsx';
import { Badge, Button, Card, DataTable, DefList, Field, Hint, Input, Modal, PeriodTag, SearchInput, Sheet, cx } from './ui.jsx';

/** With paise when there are any: interest is hardly ever a round amount. */
export const rupees = (n) => (Math.abs(n % 1) > 0.004 ? inr2(n) : inr(n));

/** `first`: values from a line of the bank statement. */
export function IncomeForm({ first, onClose }) {
  const { S, c, act, user } = useStore();
  const [f, setF] = useState(() => ({ cat: INCOME_CATS[0], amount: '', date: TODAY, desc: '', ref: '', ...startVia(S, user, 'income', 'Bank'), ...first }));
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const save = async () => await act((s) => addIncome(s, f, user), { action: 'Added other income', ref: f.cat, detail: `${rupees(+f.amount || 0)} · ${c.acctOf(f)}` }, 'Other income saved', { ask: { amount: +f.amount, title: 'Save this income?', lines: [[f.cat, rupees(+f.amount || 0), true], f.desc && ['From', f.desc], ['Received by', c.acctOf(f)], ['Date', fmtDate(f.date)]].filter(Boolean) }, undo: true }) && onClose();
  return (
    <Modal
      open
      onClose={onClose}
      title="Add income"
      sub="Money in that is not a sale, e.g. interest from the bank"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ok" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="What is it?" required>
          <div className="flex flex-wrap gap-1.5">
            {INCOME_CATS.map((x) => (
              <button key={x} type="button" aria-pressed={f.cat === x} onClick={() => set({ cat: x })} className={cx('min-h-10 rounded-xl border px-3 text-[13px] font-semibold', f.cat === x ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-surface text-muted')}>
                {x}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" required>
            <Input type="number" inputMode="decimal" min="0" step="0.01" autoFocus={!first} value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
          </Field>
          <EntryDate value={f.date} onChange={(date) => set({ date })} />
        </div>
        <AccountField label="Received by" use="income" acct={f.acct} mode={f.mode} onChange={set} />
        <Field label="Details" required={f.cat === 'Other'}>
          <Input value={f.desc} onChange={(e) => set({ desc: e.target.value })} placeholder={f.cat === 'Bank interest' ? 'Interest October to December' : ''} />
        </Field>
        <Field label="UTR / reference">
          <Input value={f.ref} onChange={(e) => set({ ref: e.target.value })} />
        </Field>
        <Hint>Sold something, or earned a commission? Make a bill under Sales instead, because GST may apply. Money from a dealer goes to Dealer receipts.</Hint>
      </div>
    </Modal>
  );
}

export function IncomeCard({ openId, onOpen }) {
  const { S, c, month, user } = useStore();
  const [q, setQ] = useState('');
  const del = useRemove('income');
  const all = (S.income || []).filter((x) => c.pOf(x) === month);
  const rows = all.filter((x) => textMatch(q, [x.cat, x.desc, x.ref, c.acctOf(x), String(x.amount)])).sort((a, b) => b.date.localeCompare(a.date));
  const total = rows.reduce((a, x) => a + x.amount, 0);
  const shown = (S.income || []).find((x) => x.id === openId);
  return (
    <Card title="Other income" sub={`${periodName(month)} · added to the profit of this period`}>
      <div className="flex flex-col gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search details, UTR, amount…" />
        <DataTable
          exportName="other-income"
          rows={rows}
          pick={del.pick}
          onRow={(x) => onOpen(x.id)}
          empty="Nothing in this month. Press “Add income” when the bank pays interest."
          columns={[
            { key: 'date', label: 'Date', mobile: 'sub', render: (x) => (<span className="inline-flex items-center gap-1.5">{fmtDate(x.date)} <PeriodTag rec={x} /></span>) },
            { key: 'cat', label: 'Kind', mobile: 'badge', render: (x) => <Badge tone="ok">{x.cat}</Badge> },
            { key: 'desc', label: 'Details', mobile: 'title', render: (x) => <b className="font-semibold">{x.desc}</b> },
            { key: 'acct', label: 'Received in', render: (x) => c.acctOf(x) },
            { key: 'ref', label: 'UTR', render: (x) => x.ref || '—' },
            { key: 'amt', label: 'Amount', num: true, mobile: 'amount', render: (x) => <span className="text-pos">{rupees(x.amount)}</span> },
          ]}
          foot={[`${rows.length} entries`, '', '', '', '', rupees(total)]}
          footMobile={`${rows.length} entries · ${rupees(total)}`}
        />
      </div>
      {shown && (
        <Sheet
          open
          onClose={() => onOpen('')}
          title={shown.desc}
          footer={
            <>
              {del.allowed && (
                <Button variant="ghost" className="mr-auto text-neg" onClick={() => (onOpen(''), del.ask(shown.id))}>
                  {del.word}
                </Button>
              )}
              <Button variant="secondary" onClick={() => onOpen('')}>
                Close
              </Button>
            </>
          }
        >
          <DefList
            rows={[
              ['Amount', rupees(shown.amount), true],
              ['Kind', shown.cat],
              ['Date', fmtDate(shown.date)],
              ['Received in', c.acctOf(shown)],
              ...(shown.ref ? [['UTR / reference', shown.ref]] : []),
              ...(shown.by ? [['Entered by', shown.by]] : []),
            ]}
          />
          <Hint className="mt-3">Wrong amount? Delete it and enter it again.{can(user, 'banking') ? ' Was it cash and not the bank? Correct it in Cash & Bank.' : ''}</Hint>
        </Sheet>
      )}
      {del.ui}
    </Card>
  );
}

export const IncomeButton = ({ onClick }) => (
  <Button variant="ok" icon={PlusIcon} onClick={onClick}>
    Add income
  </Button>
);
