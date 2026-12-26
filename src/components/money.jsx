// Money accounts: choosing one on a form, the "Money now" card, the account list in Settings.
import { ArrowLeftRightIcon, ArrowRightIcon, BanknoteIcon, CheckCircle2Icon, LandmarkIcon, PencilIcon, PlusIcon, SmartphoneIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { can, isAdmin } from '../lib/access.js';
import { addTransfer } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { ACCOUNT_KINDS, MODES_OF, accountForMode, accountLabel, allAccounts, closeAccount, openAccounts, saveAccount } from '../lib/money.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Callout, Card, Field, Hint, Input, Segmented, Select, Sheet, cx } from './ui.jsx';

export const KIND_ICON = { cash: BanknoteIcon, bank: LandmarkIcon, upi: SmartphoneIcon };

// ---------- the account a person used last, for each kind of entry ----------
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
/** Starting account of a form: what this person chose last time, else the usual one. use: 'in' | 'out' | 'expense' | 'salary' | 'capital' */
export function startVia(S, user, use = 'out', mode = '') {
  const list = openAccounts(S);
  const last = lastChoice(user, use);
  const a = list.find((x) => x.id === last?.acct && (!mode || MODES_OF[x.kind].includes(mode)));
  if (a) return { acct: a.id, mode: mode || (MODES_OF[a.kind].includes(last.mode) ? last.mode : MODES_OF[a.kind][0]) };
  const usual = mode || { in: 'UPI', income: 'Bank', out: 'Cash', expense: 'Cash', salary: 'Bank', capital: 'Bank' }[use] || 'Cash';
  const b = accountForMode(S, usual);
  return b ? { acct: b.id, mode: MODES_OF[b.kind].includes(usual) ? usual : MODES_OF[b.kind][0] } : { acct: '', mode: usual };
}

const optionText = (S, a) => (a.kind === 'upi' ? `${a.name} → ${accountLabel(S.accounts.find((b) => b.id === a.bank))}` : accountLabel(a));

/** "Paid from" / "Received in": every money form has it. onChange({ acct, mode }) */
export function AccountField({ label = 'Paid from', acct, mode, onChange, use = 'out', className, hint, only }) {
  const { S, user } = useStore();
  const list = openAccounts(S).filter((a) => !only || only.includes(a.kind) || a.id === acct);
  const cur = allAccounts(S).find((a) => a.id === acct);
  const set = (v) => {
    remember(user, use, v);
    onChange(v);
  };
  const modes = cur ? MODES_OF[cur.kind] : [];
  return (
    <Field label={label} required className={className} hint={hint}>
      <div className="flex gap-2">
        <Select
          aria-label={label}
          className={cx('min-w-0 flex-1', !cur && '!border-warn !bg-warn-soft')}
          value={acct || ''}
          onChange={(e) => {
            const a = list.find((x) => x.id === e.target.value);
            if (a) set({ acct: a.id, mode: MODES_OF[a.kind].includes(mode) ? mode : MODES_OF[a.kind][0] });
          }}
          options={[...(cur ? [] : [['', 'Choose the account…']]), ...list.map((a) => [a.id, optionText(S, a)]), ...(cur && !list.includes(cur) ? [[cur.id, `${accountLabel(cur)} (closed)`]] : [])]}
        />
        {modes.length > 1 && <Select aria-label="How" className="w-[104px] shrink-0" value={modes.includes(mode) ? mode : modes[0]} onChange={(e) => set({ acct, mode: e.target.value })} options={modes} />}
      </div>
    </Field>
  );
}

/** First card on the dashboard: what we really have, account by account. */
export function MoneyNowCard() {
  const { c, S, user } = useStore();
  const nav = useNavigate();
  const m = c.money();
  const missing = m.accounts.filter((a) => !a.counted && !a.closed);
  const last = (S.bankChecks || []).filter((x) => x.status !== 'cancelled').sort((a, b) => b.at.localeCompare(a.at))[0];
  const open = (id) => nav(`/banking${id ? `?acct=${encodeURIComponent(id)}` : ''}`);
  return (
    <section aria-label="Money now" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <button type="button" onClick={() => open('')} className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-brand px-5 py-4 text-left text-brand-ink">
        <span className="text-[12px] font-bold uppercase tracking-[.14em] opacity-85">
          Money now <span className="normal-case tracking-normal opacity-80">· kaiyyil ulla panam</span>
        </span>
        <b className="num font-display text-[30px] leading-none sm:text-[34px]">{inr(m.total)}</b>
      </button>
      <ul className="divide-y divide-line">
        {m.accounts.map((a) => {
          const Icon = KIND_ICON[a.kind];
          const bad = a.balance < -0.5;
          return (
            <li key={a.id}>
              <button type="button" onClick={() => open(a.id)} className={cx('flex min-h-12 w-full items-center gap-3 px-5 py-2.5 text-left transition hover:bg-brand-soft/40', bad && 'bg-neg-soft')}>
                <Icon className={cx('h-5 w-5 shrink-0', bad ? 'text-neg' : 'text-muted')} />
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                  {a.label}
                  {a.upi.length > 0 && <span className="ml-1.5 text-[11.5px] font-normal text-muted">with {a.upi.map((u) => u.name).join(', ')}</span>}
                </span>
                <b className={cx('num font-display text-[17px]', bad && 'text-neg')}>{inr(a.balance)}</b>
                <ArrowRightIcon className="h-4 w-4 shrink-0 text-muted" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-line bg-surface2 px-5 py-3 text-[13px]">
        <span>
          <span className="text-muted">Today in</span> <b className="num text-pos">{inr(m.todayIn)}</b>
        </span>
        <span>
          <span className="text-muted">out</span> <b className="num text-neg">{inr(m.todayOut)}</b>
        </span>
        <span className="ml-auto text-[12px] text-muted">{last ? `Checked with the bank on ${fmtDate(last.at.slice(0, 10))}` : 'Not checked with the bank yet'}</span>
      </div>
      {m.below.map((a) => (
        <div key={a.id} role="alert" className="flex flex-wrap items-center gap-3 border-t border-neg/30 bg-neg-soft px-5 py-3 text-[13px]">
          <TriangleAlertIcon className="h-5 w-5 shrink-0 text-neg" />
          <span className="min-w-0 flex-1">
            <b className="text-neg">{a.label}: balance can&apos;t be negative</b> — opening balance missing or wrong account chosen.
          </span>
          {isAdmin(user) && !a.counted && (
            <Button size="sm" variant="danger" onClick={() => nav('/settings#money')}>
              Enter opening balance
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => open(a.id)}>
            Open the statement
          </Button>
        </div>
      ))}
      {!m.below.length && missing.length > 0 && isAdmin(user) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-[13px]">
          <span className="min-w-0 flex-1">
            <b>Opening balance not entered:</b> {missing.map((a) => a.label).join(', ')}. Enter what was in it on the first day.
          </span>
          <Button size="sm" onClick={() => nav('/settings#money')}>
            Enter now
          </Button>
        </div>
      )}
    </section>
  );
}

function AccountSheet({ account, onClose }) {
  const { S, act } = useStore();
  const banks = openAccounts(S).filter((a) => a.kind === 'bank');
  const [f, setF] = useState(() => ({
    id: account?.id,
    kind: account?.kind || 'bank',
    name: account?.name || '',
    last4: account?.last4 || '',
    bank: account?.bank || banks[0]?.id || '',
    handle: account?.handle || '',
    opening: account ? String(account.counted ? account.opening : '') : '',
    openingDate: account?.openingDate || S.settings.openingDate || TODAY,
  }));
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const save = () => {
    const ok = act((s) => saveAccount(s, f), { action: account ? 'Changed money account' : 'Added money account', ref: f.name, detail: f.kind === 'upi' ? '' : `Opening ${inr(+f.opening || 0)} on ${fmtDate(f.openingDate)}` }, 'Money account saved');
    if (ok) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={account ? `Change ${accountLabel(account)}` : 'Add a money account'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save account</Button>
        </>
      }
    >
      <div className="grid gap-3">
        {!account && <Segmented value={f.kind} onChange={(kind) => set({ kind })} options={Object.entries(ACCOUNT_KINDS)} />}
        <Field label="Name" required hint={f.kind === 'upi' ? 'e.g. GPay shop number' : f.kind === 'cash' ? 'e.g. Cash in hand' : 'e.g. Federal Bank'}>
          <Input value={f.name} onChange={(e) => set({ name: e.target.value })} autoFocus={!account} />
        </Field>
        {f.kind === 'bank' && (
          <Field label="Last 4 digits of the account number" hint="Only the last 4 — never the full number">
            <Input inputMode="numeric" maxLength={4} value={f.last4} onChange={(e) => set({ last4: e.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="1234" />
          </Field>
        )}
        {f.kind === 'upi' ? (
          <>
            <Field label="Pays into this bank account" required>
              <Select value={f.bank} onChange={(e) => set({ bank: e.target.value })} options={banks.map((b) => [b.id, accountLabel(b)])} />
            </Field>
            <Field label="UPI ID (optional)">
              <Input value={f.handle} onChange={(e) => set({ handle: e.target.value })} placeholder="marcx@okhdfcbank" />
            </Field>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Opening balance ₹" required hint="What was in it on that morning">
              <Input type="number" inputMode="decimal" value={f.opening} onChange={(e) => set({ opening: e.target.value })} placeholder="0" />
            </Field>
            <Field label="On this date" required>
              <Input type="date" max={TODAY} value={f.openingDate} onChange={(e) => set({ openingDate: e.target.value })} />
            </Field>
          </div>
        )}
        {f.kind !== 'upi' && <Hint>Count the cash, or look in the bank app, and type that amount. Entries dated before this day are taken as already inside it.</Hint>}
      </div>
    </Sheet>
  );
}

/** Settings → Money accounts. */
export function MoneyAccountsCard() {
  const { S, c, act, user } = useStore();
  const [edit, setEdit] = useState(null);
  const admin = isAdmin(user);
  const bal = Object.fromEntries(c.money().accounts.map((a) => [a.id, a.balance]));
  return (
    <Card
      id="money"
      title="Money accounts"
      sub="Cash, each bank account and UPI. Every payment and receipt goes to one of these."
      icon={LandmarkIcon}
      actions={
        admin && (
          <Button size="sm" icon={PlusIcon} onClick={() => setEdit({})}>
            Add account
          </Button>
        )
      }
    >
      <ul className="grid gap-2">
        {allAccounts(S).map((a) => {
          const Icon = KIND_ICON[a.kind];
          return (
            <li key={a.id} className={cx('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line p-3', a.closed && 'opacity-60')}>
              <Icon className="h-5 w-5 text-muted" />
              <span className="min-w-0 flex-1">
                <b className="block text-[14px]">{optionText(S, a)}</b>
                <span className="text-[12px] text-muted">
                  {a.kind === 'upi' ? a.handle || 'UPI' : a.counted ? `Opening ${inr(a.opening)} on ${fmtDate(a.openingDate)} · now ${inr(bal[a.id] || 0)}` : 'Opening balance not entered yet'}
                </span>
              </span>
              {a.closed ? <Badge>Closed</Badge> : a.kind !== 'upi' && !a.counted ? <Badge tone="warn">Enter opening</Badge> : a.kind !== 'upi' && <CheckCircle2Icon className="h-5 w-5 text-ok" />}
              {admin && (
                <span className="flex w-full gap-1.5 pl-8 sm:w-auto sm:pl-0">
                  {!a.closed && (
                    <Button size="sm" variant={a.counted || a.kind === 'upi' ? 'secondary' : 'primary'} icon={PencilIcon} onClick={() => setEdit(a)}>
                      {a.counted || a.kind === 'upi' ? 'Change' : 'Enter balance'}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => act((s) => closeAccount(s, { id: a.id, balance: bal[a.id] || 0 }), { action: a.closed ? 'Opened money account again' : 'Closed money account', ref: a.name }, a.closed ? 'Open again' : 'Account closed')}>
                    {a.closed ? 'Open again' : 'Close'}
                  </Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {edit && <AccountSheet account={edit.id ? edit : null} onClose={() => setEdit(null)} />}
    </Card>
  );
}

/** Cash put into the bank, cash taken out, or bank to bank. */
export function TransferSheet({ onClose, from }) {
  const { S, act, user } = useStore();
  const list = openAccounts(S).filter((a) => a.kind !== 'upi');
  const [f, setF] = useState({ from: from || list[0]?.id || '', to: list.find((a) => a.id !== (from || list[0]?.id))?.id || '', amount: '', date: TODAY, ref: '', note: '' });
  const set = (x) => setF((o) => ({ ...o, ...x }));
  const opts = list.map((a) => [a.id, accountLabel(a)]);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Move money between accounts"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            icon={ArrowLeftRightIcon}
            onClick={() => act((s) => addTransfer(s, f, user), { action: 'Moved money', detail: `${accountLabel(list.find((a) => a.id === f.from))} → ${accountLabel(list.find((a) => a.id === f.to))} · ${inr(+f.amount || 0)}` }, 'Money moved', { undo: true }) && onClose()}
          >
            Move money
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Callout tone="info">For cash put into the bank, cash taken from the bank, or bank to bank. It is not income and not an expense.</Callout>
        <Field label="Amount" required>
          <Input type="number" inputMode="decimal" autoFocus value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" required>
            <Select value={f.from} onChange={(e) => set({ from: e.target.value })} options={opts} />
          </Field>
          <Field label="To" required>
            <Select value={f.to} onChange={(e) => set({ to: e.target.value })} options={opts} />
          </Field>
          <Field label="Date" required>
            <Input type="date" max={TODAY} value={f.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="Reference">
            <Input value={f.ref} onChange={(e) => set({ ref: e.target.value })} placeholder="UTR / slip no" />
          </Field>
        </div>
        <Field label="Note">
          <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
    </Sheet>
  );
}

export const seesMoney = (user) => can(user, 'banking');
