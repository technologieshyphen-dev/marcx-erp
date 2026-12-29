// Starting with real data:
//   StartRealCard  – Settings, once: trial entries go to the archive in Drive, the book starts empty at 0001
//   StartList      – Home: what is still missing before daily work (company details, money in hand, logins …)
import { ArrowRightIcon, CheckIcon, CircleIcon, RocketIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '../store.jsx';
import { Button, Callout, Card, Field, Hint, Input, Sheet, Toggle, cx } from './ui.jsx';

const WORD = 'START';
const some = (n, one, many) => n > 0 && `${n} ${n === 1 ? one : many}`;

export function StartRealCard() {
  const { S, user, mode, startReal, toast } = useStore();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [keep, setKeep] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trial = [
    some(S.purchases.length, 'purchase', 'purchases'),
    some(S.sales.length, 'sale', 'sales'),
    some(S.pay.length, 'payment', 'payments'),
    some(S.expenses.length, 'expense', 'expenses'),
    some(S.contacts.length, 'contact', 'contacts'),
    some(S.capital.length, 'capital entry', 'capital entries'),
  ].filter(Boolean);
  if (mode !== 'server' || user?.role !== 'owner' || S.settings.startedOn || !trial.length) return null;
  const carry = [
    ['items', 'Items & SKU', S.items.length],
    ['priceList', 'Price ranges', S.priceList.length],
    ['contacts', 'Contacts', S.contacts.length],
    ['staff', 'Staff and salaries', S.staff.filter((s) => !s.office).length],
  ].filter(([, , n]) => n > 0);
  const go = async () => {
    setBusy(true);
    setError('');
    const r = await startReal({ confirm: word, keep });
    if (r.error) {
      setBusy(false);
      return setError(r.error);
    }
    toast('The real book is open. The first bill gets number 0001.');
    // load everything again, so that no open form still holds something from the trial
    setTimeout(() => window.location.assign('/'), 900);
  };
  return (
    <div id="start" className="scroll-mt-36 sm:scroll-mt-24">
      <Card title="Start real business" sub="Once, when the trial entries are over" icon={RocketIcon} actions={<Button icon={RocketIcon} onClick={() => setOpen(true)}>Start…</Button>}>
        <p className="text-[13px]">
          The book now has <b>{trial.join(', ')}</b>. If these were only for trying, start with an empty book: a full backup is made first and the old files stay in Google Drive.
        </p>
        {open && (
          <Sheet
            open
            onClose={() => !busy && setOpen(false)}
            title="Start real business"
            footer={
              <Button disabled={busy || word.trim().toUpperCase() !== WORD} icon={RocketIcon} onClick={go}>
                {busy ? 'Backing up and starting… up to a minute' : 'Back up and start empty'}
              </Button>
            }
          >
            <div className="flex flex-col gap-4 text-[13px]">
              <div>
                <b>Goes to the archive</b>
                <p className="text-muted">{trial.join(', ')}, with stock, documents, investors, the opening balance and the audit log. Bill numbers start again at 0001.</p>
              </div>
              <div>
                <b>Stays</b>
                <p className="text-muted">Logins and passwords, company settings, the partners and their profit split.</p>
              </div>
              {carry.length > 0 && (
                <div className="flex flex-col gap-2">
                  <b>Keep these lists too, if they are real</b>
                  {carry.map(([k, label, n]) => (
                    <Toggle key={k} checked={keep.includes(k)} onChange={(v) => setKeep((x) => (v ? [...x, k] : x.filter((y) => y !== k)))} label={`${label} (${n})`} />
                  ))}
                </div>
              )}
              <Callout tone="warn" title="This can be done only once">
                Afterwards records are only cancelled with a reason, never removed. The backup is in Drive › Backups › “Before the start”.
              </Callout>
              <Field label={`Type ${WORD} to confirm`} required>
                <Input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" autoCapitalize="characters" disabled={busy} />
              </Field>
              {error && (
                <p role="alert" className="font-semibold text-neg">
                  {error}
                </p>
              )}
            </div>
          </Sheet>
        )}
      </Card>
    </div>
  );
}

const HIDE = 'marcx-startlist-hidden';
const isHidden = () => {
  try {
    return localStorage.getItem(HIDE) === '1';
  } catch {
    return false;
  }
};

export function StartList() {
  const { S, user, health, mode } = useStore();
  const nav = useNavigate();
  const [hidden, setHidden] = useState(isHidden);
  if (hidden || !['owner', 'admin'].includes(user?.role) || !S.settings.startedOn) return null;
  const s = S.settings;
  const active = S.users.filter((u) => u.active && !u.deleted).length;
  const steps = [
    ['Money Master sheet or opening balances', 'Bring in the sheet, or type what there was on the first day', (S.accounts || []).some((a) => a.sheet) || (S.capital || []).some((x) => x.opening) || (S.contacts || []).some((k) => +k.opening), '/sheet'],
    ['Company address and phone', 'Printed on every bill', !!(s.address && s.phone), '/settings#company'],
    ['GST number of the company', 'GST bills cannot be made without it', !!s.gstin, '/settings#company'],
    ['Money in hand', 'Opening balance of cash and of each bank account', (S.accounts || []).filter((a) => a.kind !== 'upi' && !a.closed).every((a) => a.counted), '/settings#money'],
    ['Staff and December salaries', 'Staff profiles, then December 2026 once from the Excel sheet', (S.salarySheets || []).length > 0 || (S.salPay || []).length > 0, '/payroll'],
    ['Logins for partners and staff', 'Each person with their own role', active > 1, '/users'],
    ['Items & SKU', 'What you buy and sell. Excel import works too', S.items.length > 0, '/items'],
    ['Price ranges', 'Up to what price each team may buy', S.priceList.length > 0, '/prices'],
    ['Stock you have today', 'Enter it as purchases, with serial or IMEI', S.purchases.length > 0, '/purchases?new=1'],
    ...(mode === 'server' ? [['E-mail codes at sign-in', 'A second lock for owner, admin and CA', !!(health?.mail && s.twoStep), '/settings#security']] : []),
  ];
  const left = steps.filter(([, , ok]) => !ok).length;
  if (!left) return null;
  const hide = () => {
    try {
      localStorage.setItem(HIDE, '1');
    } catch {}
    setHidden(true);
  };
  return (
    <Card
      title="Before daily work"
      sub={`${steps.length - left} of ${steps.length} done`}
      icon={RocketIcon}
      actions={
        <Button size="sm" variant="ghost" onClick={hide}>
          Hide
        </Button>
      }
    >
      <ul className="grid gap-x-6 sm:grid-cols-2">
        {steps.map(([title, sub, ok, to]) => (
          <li key={title} className="border-t border-line first:border-t-0 sm:[&:nth-child(2)]:border-t-0">
            <button type="button" className="flex min-h-11 w-full items-center gap-3 py-2.5 text-left" onClick={() => nav(to)}>
              {ok ? <CheckIcon className="h-5 w-5 shrink-0 text-ok" aria-label="Done" /> : <CircleIcon className="h-5 w-5 shrink-0 text-muted" aria-label="Not done" />}
              <span className="min-w-0 flex-1">
                <b className={cx('block text-[13.5px]', ok && 'text-muted')}>{title}</b>
                {!ok && <span className="block text-[12px] text-muted">{sub}</span>}
              </span>
              {!ok && <ArrowRightIcon className="h-4 w-4 shrink-0 text-brand" />}
            </button>
          </li>
        ))}
      </ul>
      <Hint className="mt-2">This list goes away by itself when everything is done.</Hint>
    </Card>
  );
}
