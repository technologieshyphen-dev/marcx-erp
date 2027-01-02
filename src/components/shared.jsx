import { EntryDate } from './entry.jsx';
import { UserCheckIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { startVia, AccountField } from './money.jsx';
import { GSTIN_RE, MOBILE_RE, STATE_CODES, TODAY, inr, stateFromGstin } from '../lib/format.js';
import { maskId } from '../lib/kyc.js';
import { asIs, shown } from '../lib/names.js';
import { AiMark } from './ai.jsx';
import { KycBadge } from './documents.jsx';
import { useStore } from '../store.jsx';
import { Button, Field, Input, Select, Sheet, cx } from './ui.jsx';
/** A number as people know it, and the one it was saved with small under it: R-26, "old PR/26-27/0026". */
export function No({ id, now, className }) {
  const name = now || shown(id);
  return (
    <span className={cx('whitespace-nowrap font-semibold text-brand', className)}>
      {name}
      {id && name !== id && (
        <span data-noexport="" className="block text-[11.5px] font-normal text-muted">
          old {asIs(id)}
        </span>
      )}
    </span>
  );
}
export function ContactPicker({ value, onChange, kind, showGstin, showType, noPhone, ai = {}, children }) {
  let { S } = useStore();
  let [looking, setLooking] = useState(false); // a name is being typed: show who is in the list already
  // "No mobile – old record": the name alone, for the bills of December without a number
  let without = !!noPhone && !!value.noPhone;
  let words = String(value.name || '').trim().toLowerCase();
  let same =
    (without || looking) && words.length > 1 && !value._filled && !value.use
      ? S.contacts
          .filter((k) => !k.deleted && k.name.toLowerCase().includes(words))
          .sort((a, b) => (kind === 'seller' ? b.types.includes('seller') - a.types.includes('seller') : a.types.includes('seller') - b.types.includes('seller')) || a.name.toLowerCase().indexOf(words) - b.name.toLowerCase().indexOf(words) || a.name.localeCompare(b.name))
          .slice(0, 6)
      : [];
  let choose = (k) => {
    setLooking(false);
    // with a number: the number fills the rest. Without one: the old entry itself is taken.
    onChange(k.phone ? { phone: k.phone, type: value.type } : { ...value, use: k.id, noPhone: !!noPhone, phone: '', name: k.name, place: k.place || '', idno: k.idno || '', pan: k.pan || '', gstin: k.gstin || '', state: k.state || value.state });
  };
  let o = (n, r) =>
    onChange({
      ...value,
      [n]: r,
    });
  let s = String(value.phone || '');
  let c = MOBILE_RE.test(s) ? S.contacts.find((e) => e.phone === s) : null;
  useEffect(() => {
    if (c && value._filled !== c.id) {
      onChange({
        ...value,
        id: c.id,
        use: undefined,
        name: c.name,
        place: c.place,
        address: c.address || '',
        state: c.state,
        gstin: c.gstin,
        idno: c.idno || '',
        pan: c.pan || '',
        type: value.type || c.types.find((e) => e !== 'seller') || 'dealer',
        _filled: c.id,
      });
    }
    if (!c && value._filled) {
      onChange({
        phone: s,
        name: '',
        place: '',
        state: S.settings.state,
        gstin: '',
        idno: '',
        pan: '',
        type: value.type,
      });
    }
  }, [s]);
  let l = s.length >= 10 && !MOBILE_RE.test(s);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field
        label="Mobile number"
        required={!without}
        error={l ? '10 digits starting 6–9' : ''}
        hint={c ? '' : 'Typing a known number fills everything'}
      >
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-muted">
            +91
          </span>
          <Input
            inputMode="numeric"
            maxLength={10}
            value={s}
            disabled={without}
            onChange={(e) => o('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
            className="pl-11"
            placeholder="10-digit mobile"
          />
        </div>
        {c && (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ok">
            <UserCheckIcon className="h-3.5 w-3.5" />
            {' Known contact · '}
            {c.name}
            {kind === 'seller' && <KycBadge contact={c.id} />}
          </span>
        )}
        {noPhone && (
          <label className="mt-1 flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px] font-semibold">
            <input type="checkbox" className="h-5 w-5" checked={without} onChange={(e) => onChange({ ...value, noPhone: e.target.checked, phone: '', use: '' })} />
            No mobile, old record
          </label>
        )}
      </Field>
      <Field label="Name" mark={<AiMark on={ai.name} />} required hint={kind === 'seller' && !c && !words ? 'Or search an old seller by name' : ''}>
        <Input
          value={value.name || ''}
          onChange={(e) => {
            setLooking(true);
            onChange({ ...value, name: e.target.value, ...(value.use ? { use: undefined } : {}) });
          }}
          placeholder={kind === 'seller' ? 'Seller name' : 'Buyer / dealer name'}
          autoComplete="off"
        />
        {same.length > 0 && (
          <span className="mt-1.5 flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {same.map((k) => (
              <button key={k.id} type="button" className="flex min-h-10 items-baseline gap-2 px-3 py-2 text-left text-[13px] hover:bg-brand-soft/50" onClick={() => choose(k)}>
                <b className="text-brand">{k.name}</b>
                <span className="text-[12px] text-muted">{[k.phone || 'no mobile', k.place].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
          </span>
        )}
      </Field>
      {children && <div className="sm:col-span-2 empty:hidden">{children}</div>}
      <Field label="Place" mark={<AiMark on={ai.place} />}>
        <Input
          value={value.place || ''}
          onChange={(e) => o('place', e.target.value)}
          placeholder="Town / city"
        />
      </Field>
      {kind === 'seller' ? (
        <Field label="Aadhaar (last 4 digits) or PAN" mark={<AiMark on={ai.idno} />} hint="Only the last 4 digits of an Aadhaar number are kept. The ID photo goes in step 5.">
          <Input value={c && value.idno === c.idno ? maskId(value.idno || value.pan) : value.idno || ''} onChange={(e) => onChange({ ...value, idno: e.target.value, pan: '' })} placeholder="1234" autoComplete="off" />
        </Field>
      ) : (
        <Field label="State" hint={GSTIN_RE.test(value.gstin || '') ? 'From the GST number' : 'Decides which GST is printed'}>
          <Select
            disabled={GSTIN_RE.test(value.gstin || '')}
            value={(GSTIN_RE.test(value.gstin || '') && stateFromGstin(value.gstin)) || value.state || S.settings.state}
            onChange={(e) => o('state', e.target.value)}
            options={STATE_CODES.map((e) => e[1])}
          />
        </Field>
      )}
      {showType && (
        <Field label="Buyer type">
          <Select
            value={value.type || 'dealer'}
            onChange={(e) => o('type', e.target.value)}
            options={[
              ['dealer', 'Dealer'],
              ['customer', 'Direct buyer'],
            ]}
          />
        </Field>
      )}
      {showGstin && (
        <Field label="GST number of the buyer" hint="Only for a dealer with GST. Entered once" error={(value.gstin || '').length === 15 && !GSTIN_RE.test(value.gstin) ? 'This GST number looks wrong' : ''}>
          <Input
            value={value.gstin || ''}
            onChange={(e) => o('gstin', e.target.value.toUpperCase().slice(0, 15))}
            placeholder="32ABCDE1234F1Z5"
            className="font-mono uppercase"
          />
        </Field>
      )}
    </div>
  );
}
/** Amount + money account + reference. `from`: 'in' = money we receive, 'out' = money we pay. */
export function PaymentFields({ amount, acct, mode, refNo, onChange, max, label = 'Paid now', from = 'out' }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[1.2fr_1.3fr_1fr]">
      <Field label={label} hint={max == null ? '' : `Up to ${inr(max)}`}>
        <div className="flex gap-1.5">
          <Input
            inputMode="decimal"
            type="number"
            min="0"
            value={amount}
            onChange={(e) =>
              onChange({
                amount: e.target.value,
              })
            }
            placeholder="0"
          />
          {max != null && (
            <>
              <Button
                variant="secondary"
                size="sm"
                className="h-auto"
                onClick={() =>
                  onChange({
                    amount: '0',
                  })
                }
              >
                0
              </Button>
              <Button
                variant="soft"
                size="sm"
                className="h-auto"
                onClick={() =>
                  onChange({
                    amount: String(max),
                  })
                }
              >
                Full
              </Button>
            </>
          )}
        </div>
      </Field>
      <AccountField label={from === 'in' ? 'Received by' : 'Paid by'} use={from} acct={acct} mode={mode} onChange={onChange} />
      <Field label="Reference">
        <Input
          value={refNo || ''}
          onChange={(e) =>
            onChange({
              ref: e.target.value,
            })
          }
          placeholder="UPI / cheque no"
        />
      </Field>
    </div>
  );
}
export function PaymentDialog({ open, onClose, title, max, onSave, from = 'out' }) {
  let { S, user } = useStore();
  let [a, o] = useState({
    amount: '',
    mode: 'UPI',
    ref: '',
    date: TODAY,
  });
  useEffect(() => {
    if (open) {
      o({
        amount: String(Math.round(max || 0)),
        ...startVia(S, user, from),
        ref: '',
        date: TODAY,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, max]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(a)}>Save payment</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Amount" hint={`Balance ${inr(max)}`}>
          <Input
            type="number"
            inputMode="decimal"
            value={a.amount}
            onChange={(e) =>
              o({
                ...a,
                amount: e.target.value,
              })
            }
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <AccountField className="col-span-2" label={from === 'in' ? 'Received by' : 'Paid by'} use={from} acct={a.acct} mode={a.mode} onChange={(v) => o({ ...a, ...v })} />
          <EntryDate value={a.date} onChange={(date) => o({ ...a, date })} />
        </div>
        <Field label="Reference (optional)">
          <Input
            value={a.ref}
            onChange={(e) =>
              o({
                ...a,
                ref: e.target.value,
              })
            }
            placeholder="UPI ref / cheque no"
          />
        </Field>
      </div>
    </Sheet>
  );
}
export function StepRow({ n, children, right }) {
  return (
    <div className="mb-3 flex items-center gap-2.5">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-[11px] font-bold text-brand-ink">
        {n}
      </span>
      <h3 className="mr-auto text-[14px] font-bold">{children}</h3>
      {right}
    </div>
  );
}
export const Panel = ({ children, className }) => (
  <div className={cx('rounded-2xl border border-line bg-surface2/50 p-4', className)}>{children}</div>
);
