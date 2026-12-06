import { PrinterIcon, Share2Icon, UserCheckIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PAY_MODES } from '../lib/constants.js';
import { MOBILE_RE, STATE_CODES, TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { Badge, Button, DataTable, DefList, Field, Input, Logo, Money, Select, Sheet, cx } from './ui.jsx';
export function InvestorStatementCard({ contract }) {
  let { c, S } = useStore();
  let r = c.byId(S.investors, contract.inv);
  let i = c.statement(contract);
  let a = `MARCX — Investor statement\n${r.name} · ${contract.type} · ${contract.share}% of profit\nCapital ${inr(contract.amount)}\nCapital withdrawn ${inr(i.wCap)}\nLoss borne ${inr(i.loss)}\nProfit earned ${inr(i.earned)}\nProfit paid ${inr(i.wPro)}\nBalance owed ${inr(i.bal)}\nMoney still in stock ${inr(i.inStock)}`;
  return (
    <div className="print-area flex flex-col gap-4">
      <Logo paper size="sm" className="hidden print:block" />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="brand">{contract.type}</Badge>
        <Badge tone="accent">{contract.share}% of actual profit</Badge>
        <Badge>
          {'Since '}
          {fmtDate(contract.date)}
        </Badge>
        <Badge>
          {'Pay-out '}
          {fmtDate(contract.due)}
        </Badge>
      </div>
      <DefList
        rows={[
          ['Capital invested', inr(contract.amount)],
          ['− Capital withdrawn', inr(i.wCap)],
          ['− Loss borne', <span className="text-neg">{inr(i.loss)}</span>],
          ['+ Profit earned (your share)', <span className="text-pos">{inr(i.earned)}</span>],
          ['− Profit paid', inr(i.wPro)],
          ['= Balance owed to you', inr(i.bal), true],
          ['Your money still in stock (paid value)', inr(i.inStock)],
        ]}
      />
      <div>
        <h3 className="mb-2 text-[13.5px] font-bold">Funded sales</h3>
        <DataTable
          dense
          rows={i.lines}
          rowKey={(e) => e.s.id + e.l.unit + e.note}
          empty="No funded item sold yet — profit counts only when a funded item is sold (R3)."
          columns={[
            {
              key: 'inv',
              label: 'Invoice',
              mobile: 'title',
              render: (e) => (
                <span>
                  {e.s.id}{' '}
                  <span className="text-muted">
                    {'· '}
                    {fmtDate(e.s.date)}
                  </span>
                </span>
              ),
            },
            {
              key: 'item',
              label: 'Item',
              mobile: 'sub',
              render: (e) => c.uname(c.U(e.l.unit)),
            },
            {
              key: 'p',
              label: 'Sale profit',
              num: true,
              render: (e) => <Money v={e.fp} />,
            },
            {
              key: 'share',
              label: 'Your share',
              num: true,
              mobile: 'amount',
              render: (e) => <Money v={e.inv} />,
            },
            {
              key: 'note',
              label: 'Rule',
              render: (e) => <span className="text-[12px] text-muted">{e.note}</span>,
            },
          ]}
        />
      </div>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button variant="secondary" size="sm" icon={PrinterIcon} onClick={() => window.print()}>
          Print / PDF
        </Button>
        {r.phone && (
          <a href={waLink(r.phone, a)} target="_blank" rel="noreferrer">
            <Button variant="ok" size="sm" icon={Share2Icon}>
              Share on WhatsApp
            </Button>
          </a>
        )}
      </div>
    </div>
  );
}
export function PositionCard({ compact }) {
  let { c } = useStore();
  let n = c.position();
  return (
    <div className="flex flex-col gap-3">
      <div
        className={cx(
          'rounded-2xl p-4 text-white',
          n.pl < 0
            ? 'bg-gradient-to-br from-neg to-[#7a0f1c]'
            : 'bg-gradient-to-br from-brand to-[rgb(var(--nav))]'
        )}
      >
        <div className="text-[11px] font-bold uppercase tracking-[0.12em] opacity-80">
          Profit / Loss = B − A
        </div>
        <div className="num mt-1 font-display text-[28px] font-extrabold leading-none">{inr(n.pl)}</div>
        <div className="mt-2 text-[12px] opacity-85">
          {n.pl < 0 ? 'Company has less than investors put in' : 'Company has more than investors put in'}
        </div>
      </div>
      {!compact && (
        <DefList
          rows={[
            ["(A) Investors' money", inr(n.A), true],
            ['Capital in', inr(n.capIn)],
            ['− Capital withdrawn', inr(n.capOut)],
            ['(B) Company has', inr(n.B), true],
            ['Cash + bank', inr(n.cash)],
            ['+ Credit to come back', inr(n.credit)],
            ['+ Stock room (paid)', inr(n.stock)],
            ['+ Incoming, already paid', inr(n.transit)],
            ['+ To receive from buyers', inr(n.recv)],
          ]}
        />
      )}
      <div className="flex items-center justify-between rounded-xl bg-warn-soft px-3.5 py-2.5 text-[12.5px]">
        <span className="font-semibold text-warn">Owed to sellers (pending, not a loss)</span>
        <b className="num">{inr(n.payable)}</b>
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
        <Field label="Aadhaar / ID number" required hint="Used-goods KYC — prints on the purchase voucher">
          <Input
            value={value.idno || ''}
            onChange={(e) => o('idno', e.target.value)}
            placeholder="XXXX-XXXX-1234"
          />
        </Field>
      ) : (
        <Field label="State" hint="Outside Kerala → IGST">
          <Select
            value={value.state || S.settings.state}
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
        <Field label="Buyer GSTIN (optional)" hint="Entered once — prints on their tax invoices (B2B)">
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
export function PaymentFields({ amount, mode, refNo, onChange, max, label = 'Paid now' }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr_1fr]">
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
      <Field label="Mode">
        <Select
          value={mode}
          onChange={(e) =>
            onChange({
              mode: e.target.value,
            })
          }
          options={PAY_MODES}
        />
      </Field>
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
export function PaymentDialog({ open, onClose, title, max, onSave }) {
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
        mode: 'UPI',
        ref: '',
        date: TODAY,
      });
    }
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
          <Field label="Mode">
            <Select
              value={a.mode}
              onChange={(e) =>
                o({
                  ...a,
                  mode: e.target.value,
                })
              }
              options={PAY_MODES}
            />
          </Field>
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
