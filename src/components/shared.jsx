import { UserCheckIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { startVia, AccountField } from './money.jsx';
import { GSTIN_RE, MOBILE_RE, STATE_CODES, TODAY, inr, stateFromGstin } from '../lib/format.js';
import { maskId } from '../lib/kyc.js';
import { KycBadge } from './documents.jsx';
import { useStore } from '../store.jsx';
import { Button, DefList, Field, Input, Select, Sheet, cx } from './ui.jsx';
/** Balance check summary: what the business has − what it owes = capital + retained profit. */
export function PositionCard({ compact }) {
  let { c } = useStore();
  let b = c.balanceCheck();
  let ok = Math.abs(b.difference) <= 1;
  return (
    <div className="flex flex-col gap-3">
      <div className={cx('rounded-2xl p-4 text-white', ok ? 'bg-gradient-to-br from-brand to-[rgb(var(--nav))]' : 'bg-gradient-to-br from-neg to-[#7a0f1c]')}>
        <div className="text-[11px] font-bold uppercase tracking-[0.12em] opacity-80">Net worth of the business</div>
        <div className="num mt-1 font-display text-[28px] font-extrabold leading-none">{inr(b.netAssets)}</div>
        <div className="mt-2 text-[12px] opacity-85">{ok ? 'Books tally: assets − liabilities = capital + retained profit' : `Books do not tally · difference ${inr(b.difference)}`}</div>
      </div>
      {!compact && (
        <DefList
          rows={[
            ['Cash + bank', inr(b.cash)],
            ['Stock at cost', inr(b.stock)],
            ['To receive from buyers', inr(b.receivables)],
            ['Credit given (to come back)', inr(b.credit)],
            ["Partners' capital", inr(b.partnersCap)],
            ["Investors' capital", inr(b.investorsCap)],
            ['Retained profit', inr(b.retained), true],
          ]}
        />
      )}
      <div className="flex items-center justify-between rounded-xl bg-warn-soft px-3.5 py-2.5 text-[12.5px]">
        <span className="font-semibold text-warn">Owed to sellers (pending, not a loss)</span>
        <b className="num">{inr(b.payables)}</b>
      </div>
    </div>
  );
}
export function ContactPicker({ value, onChange, kind, showGstin, showType }) {
  let { S } = useStore();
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
        name: c.name,
        place: c.place,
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
        type: value.type,
      });
    }
  }, [s]);
  let l = s.length >= 10 && !MOBILE_RE.test(s);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field
        label="Mobile number"
        required
        error={l ? '10 digits starting 6–9' : ''}
        hint={c ? '' : 'Typing a known number fills the details'}
      >
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-muted">
            +91
          </span>
          <Input
            inputMode="numeric"
            maxLength={10}
            value={s}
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
      </Field>
      <Field label="Name" required>
        <Input
          value={value.name || ''}
          onChange={(e) => o('name', e.target.value)}
          placeholder={kind === 'seller' ? 'Seller name' : 'Buyer / dealer name'}
        />
      </Field>
      <Field label="Place">
        <Input
          value={value.place || ''}
          onChange={(e) => o('place', e.target.value)}
          placeholder="Town / city"
        />
      </Field>
      {kind === 'seller' ? (
        <Field label="Aadhaar (last 4 digits) or PAN" hint="Only the last 4 digits of an Aadhaar number are kept. The ID photo goes in step 5.">
          <Input value={c && value.idno === c.idno ? maskId(value.idno || value.pan) : value.idno || ''} onChange={(e) => onChange({ ...value, idno: e.target.value, pan: '' })} placeholder="1234" autoComplete="off" />
        </Field>
      ) : (
        <Field label="State" hint={GSTIN_RE.test(value.gstin || '') ? 'From the GSTIN' : 'Place of supply · another state → IGST'}>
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
        <Field label="Buyer GSTIN (GST dealers)" hint="Entered once — prints on their GST bills (B2B)" error={(value.gstin || '').length === 15 && !GSTIN_RE.test(value.gstin) ? 'GSTIN format looks wrong' : ''}>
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
      <AccountField label={from === 'in' ? 'Received in' : 'Paid from'} use={from} acct={acct} mode={mode} onChange={onChange} />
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
          <AccountField className="col-span-2" label={from === 'in' ? 'Received in' : 'Paid from'} use={from} acct={a.acct} mode={a.mode} onChange={(v) => o({ ...a, ...v })} />
          <Field label="Date">
            <Input
              type="date"
              value={a.date}
              max={TODAY}
              onChange={(e) =>
                o({
                  ...a,
                  date: e.target.value,
                })
              }
            />
          </Field>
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
