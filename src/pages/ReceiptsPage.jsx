import {
  DownloadIcon,
  HandIcon,
  ListOrderedIcon,
  PlusIcon,
  PrinterIcon,
  Share2Icon,
  TrashIcon,
} from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Field,
  Hint,
  Input,
  Logo,
  Modal,
  Money,
  PageHeader,
  PeriodTag,
  Segmented,
  Select,
  Stat,
} from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { recordDealerReceipt } from '../lib/actions.js';
import { PAY_MODES } from '../lib/constants.js';
import { TODAY, fmtDate, inr, waLink } from '../lib/format.js';
import { downloadCsv, useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
function DealerReceiptForm({ dealer, onClose }) {
  let { S, c: r, act } = useStore();
  let a = S.contacts.filter((e) => e.types.includes('dealer') || e.types.includes('customer'));
  let [o, s] = useState({
    contact: dealer || a[0]?.id,
    date: TODAY,
    amount: '',
    mode: 'Bank',
    alloc: 'fifo',
    payers: [
      {
        name: '',
        amount: '',
        ref: '',
      },
    ],
    manual: {},
    note: '',
  });
  let c = (e) =>
    s((t) => ({
      ...t,
      ...e,
    }));
  let l = r
    .sales()
    .filter((e) => e.contact === o.contact && r.saleDue(e) > 0)
    .sort((e, t) => e.date.localeCompare(t.date));
  let u = o.payers.reduce((e, t) => e + (+t.amount || 0), 0);
  let d = +o.amount || 0;
  let f = l.map((e) => {
    let t = Math.max(0, r.saleDue(e) - r.holdOf(e));
    let n = o.alloc === 'fifo' ? Math.min(d, t) : +o.manual[e.id] || 0;
    if (o.alloc === 'fifo') {
      d -= n;
    }
    return {
      s: e,
      a: n,
      can: t,
    };
  });
  let p = f.reduce((e, t) => e + t.a, 0);
  let m = Math.max(0, (+o.amount || 0) - p);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Dealer receipt"
      sub="One lump sum, any number of payer accounts. Oldest invoice is paid first; held lines are skipped."
      footer={
        <>
          <div className="mr-auto text-[13px]">
            <span className="text-muted">Allocated</span> <b className="num">{inr(p)}</b>
            {m > 0 && (
              <span className="ml-2 text-accent">
                {'+ '}
                {inr(m)}
                {' kept as advance'}
              </span>
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="ok"
            onClick={() =>
              act(
                (e) => recordDealerReceipt(e, o),
                {
                  action: 'Dealer receipt',
                  ref: r.C(o.contact).name,
                  detail: `${inr(o.amount)} · ${o.alloc}`,
                },
                'Receipt saved and allocated'
              ) && onClose()
            }
          >
            Save receipt
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Dealer" className="sm:col-span-2">
            <Select
              value={o.contact}
              onChange={(e) =>
                c({
                  contact: e.target.value,
                  manual: {},
                })
              }
              options={a.map((e) => [e.id, `${e.name} · due ${inr(r.ledger(e.id).balance)}`])}
            />
          </Field>
          <Field label="Amount received">
            <Input
              type="number"
              value={o.amount}
              onChange={(e) =>
                c({
                  amount: e.target.value,
                })
              }
              autoFocus
            />
          </Field>
          <Field label="Date">
            <Input
              type="date"
              value={o.date}
              onChange={(e) =>
                c({
                  date: e.target.value,
                })
              }
            />
          </Field>
          <Field label="Into">
            <Select
              value={o.mode}
              onChange={(e) =>
                c({
                  mode: e.target.value,
                })
              }
              options={PAY_MODES}
            />
          </Field>
          <Field label="Note" className="sm:col-span-3">
            <Input
              value={o.note}
              onChange={(e) =>
                c({
                  note: e.target.value,
                })
              }
              placeholder="e.g. Lump sum from several accounts"
            />
          </Field>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <b className="text-[13.5px]">Paid from (payer accounts)</b>
            <Button
              size="sm"
              variant="soft"
              icon={PlusIcon}
              onClick={() =>
                c({
                  payers: [
                    ...o.payers,
                    {
                      name: '',
                      amount: '',
                      ref: '',
                    },
                  ],
                })
              }
            >
              Add payer
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            {o.payers.map((e, t) => (
              <div key={t} className="grid grid-cols-[1fr_110px_1fr_auto] gap-2">
                <Input
                  value={e.name}
                  placeholder="Name / account (e.g. Rifan)"
                  onChange={(e) =>
                    c({
                      payers: o.payers.map((n, r) =>
                        r === t
                          ? {
                              ...n,
                              name: e.target.value,
                            }
                          : n
                      ),
                    })
                  }
                />
                <Input
                  type="number"
                  value={e.amount}
                  placeholder="₹"
                  onChange={(e) =>
                    c({
                      payers: o.payers.map((n, r) =>
                        r === t
                          ? {
                              ...n,
                              amount: e.target.value,
                            }
                          : n
                      ),
                    })
                  }
                />
                <Input
                  value={e.ref}
                  placeholder="UTR / ref"
                  onChange={(e) =>
                    c({
                      payers: o.payers.map((n, r) =>
                        r === t
                          ? {
                              ...n,
                              ref: e.target.value,
                            }
                          : n
                      ),
                    })
                  }
                />
                <Button
                  size="icon"
                  variant="ghost"
                  icon={TrashIcon}
                  onClick={() =>
                    c({
                      payers: o.payers.filter((e, n) => n !== t),
                    })
                  }
                  aria-label="Remove payer"
                />
              </div>
            ))}
          </div>
          {u > 0 && Math.abs(u - (+o.amount || 0)) >= 1 && (
            <p className="mt-1.5 text-[12px] font-semibold text-neg">
              {'Payers add up to '}
              {inr(u)}
              {' — must equal '}
              {inr(+o.amount || 0)}
            </p>
          )}
        </div>
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <b className="text-[13.5px]">Allocate to invoices</b>
            <Segmented
              value={o.alloc}
              onChange={(e) =>
                c({
                  alloc: e,
                })
              }
              options={[
                ['fifo', 'Oldest first (FIFO)'],
                ['manual', 'By hand'],
              ]}
              className="w-72"
            />
          </div>
          <DataTable
            dense
            rows={f}
            rowKey={(e) => e.s.id}
            empty="Nothing due from this dealer — the whole amount is kept as advance"
            columns={[
              {
                key: 'id',
                label: 'Invoice',
                mobile: 'title',
                render: (e) => <b>{e.s.id}</b>,
              },
              {
                key: 'd',
                label: 'Date',
                mobile: 'sub',
                render: (e) => fmtDate(e.s.date),
              },
              {
                key: 'due',
                label: 'Due',
                num: true,
                render: (e) => inr(r.saleDue(e.s)),
              },
              {
                key: 'h',
                label: 'On hold',
                num: true,
                render: (e) =>
                  r.holdOf(e.s) ? <span className="text-warn">{inr(r.holdOf(e.s))}</span> : '—',
              },
              {
                key: 'a',
                label: 'This receipt',
                num: true,
                mobile: 'amount',
                render: (e) =>
                  o.alloc === 'manual' ? (
                    <Input
                      type="number"
                      className="h-9 w-28 !py-0 text-right"
                      value={o.manual[e.s.id] || ''}
                      onChange={(t) =>
                        c({
                          manual: {
                            ...o.manual,
                            [e.s.id]: t.target.value,
                          },
                        })
                      }
                    />
                  ) : (
                    <b className={e.a ? 'text-pos' : 'text-muted'}>{inr(e.a)}</b>
                  ),
              },
            ]}
          />
        </div>
      </div>
    </Modal>
  );
}
function LedgerDialog({ id, onClose }) {
  let { c, S } = useStore();
  let i = c.C(id);
  let a = c.ledger(id);
  let o = `${S.settings.brand} — statement for ${i.name}\nBalance due ${inr(a.balance)}${a.hold ? `\nOn hold (disputed) ${inr(a.hold)}` : ''}\nUPI ${S.settings.upi}`;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Ledger · ${i.name}`}
      sub={`${i.place || ''} · ${i.phone}`}
      footer={
        <>
          <a href={waLink(i.phone, o)} target="_blank" rel="noreferrer">
            <Button variant="secondary" icon={Share2Icon}>
              WhatsApp
            </Button>
          </a>
          <Button
            variant="secondary"
            icon={DownloadIcon}
            onClick={() =>
              downloadCsv(`statement-${i.name}`, [
                ['Date', 'Type', 'Ref', 'Debit', 'Credit', 'Balance'],
                ...a.rows.map((e) => [e.date, e.type, e.ref, e.debit, e.credit, e.bal]),
              ])
            }
          >
            CSV
          </Button>
          <Button icon={PrinterIcon} onClick={() => window.print()}>
            Print
          </Button>
        </>
      }
    >
      <div className="print-area flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <Logo paper size="sm" />
          <Badge tone="brand">Dealer statement</Badge>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Balance due" value={inr(a.balance)} tone={a.balance > 0 ? 'neg' : 'ok'} />
          <Stat label="On hold" value={inr(a.hold)} tone="warn" />
          <Stat label="Advance (unallocated)" value={inr(a.advance)} tone="accent" />
        </div>
        <DataTable
          dense
          rows={a.rows}
          rowKey={(e, t) => e.type + e.ref + e.date}
          columns={[
            {
              key: 'd',
              label: 'Date',
              mobile: 'sub',
              render: (e) => fmtDate(e.date),
            },
            {
              key: 't',
              label: 'Type',
              mobile: 'badge',
              render: (e) => (
                <Badge tone={e.type === 'Invoice' ? 'brand' : e.type === 'Receipt' ? 'ok' : 'warn'}>
                  {e.type}
                </Badge>
              ),
            },
            {
              key: 'r',
              label: 'Ref',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.ref}</b>
                  {e.payers?.length > 0 && (
                    <div className="text-[11px] text-muted">{e.payers.map((e) => e.name).join(', ')}</div>
                  )}
                  {e.hold > 0 && (
                    <div className="text-[11px] text-warn">
                      {inr(e.hold)}
                      {' on hold'}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'dr',
              label: 'Debit',
              num: true,
              render: (e) => (e.debit ? inr(e.debit) : ''),
            },
            {
              key: 'cr',
              label: 'Credit',
              num: true,
              render: (e) => (e.credit ? <span className="text-pos">{inr(e.credit)}</span> : ''),
            },
            {
              key: 'b',
              label: 'Balance',
              num: true,
              mobile: 'amount',
              render: (e) => <b>{inr(e.bal)}</b>,
            },
          ]}
        />
      </div>
    </Modal>
  );
}
export function ReceiptsPage() {
  let { S, c: t, user } = useStore();
  let { isNew, setNew } = useOpenParams();
  let [a, o] = useState('');
  let [s, c] = useState('');
  let l = S.contacts
    .filter((e) => e.types.includes('dealer') || e.types.includes('customer'))
    .map((e) => ({
      k: e,
      ...t.ledger(e.id),
      overdue: t.sales().filter((n) => n.contact === e.id && t.saleDue(n) > 0 && t.overdueDays(n) > 0).length,
    }))
    .filter((e) => e.rows.length)
    .sort((e, t) => t.balance - e.balance);
  let u = (S.receipts || [])
    .slice()
    .sort((e, t) => t.date.localeCompare(e.date))
    .slice(0, 12);
  let d = (e) => l.reduce((t, n) => t + n[e], 0);
  return (
    <>
      <PageHeader
        title="Dealer receipts & ledger"
        sub="Receive lump sums from dealers, allocate oldest-first, hold disputed lines, share statements."
        actions={
          can(user, 'receipts', 'full') && (
            <Button
              variant="ok"
              icon={PlusIcon}
              onClick={() => {
                c('');
                setNew(true);
              }}
            >
              New receipt
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total due from dealers" value={inr(d('balance'))} tone="ok" icon={ListOrderedIcon} />
        <Stat label="On hold (disputed)" value={inr(d('hold'))} tone="warn" icon={HandIcon} />
        <Stat label="Advances not allocated" value={inr(d('advance'))} tone="accent" />
        <Stat label="Dealers with overdue bills" value={l.filter((e) => e.overdue).length} tone="neg" />
      </div>
      <Card title="Dealer balances">
        <DataTable
          rows={l}
          rowKey={(e) => e.k.id}
          onRow={(e) => o(e.k.id)}
          columns={[
            {
              key: 'n',
              label: 'Dealer',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.k.name}</b>
                  <div className="text-[11.5px] text-muted">
                    {e.k.place}
                    {' · '}
                    {e.k.days}
                    {' days credit'}
                  </div>
                </div>
              ),
            },
            {
              key: 'o',
              label: 'Overdue bills',
              num: true,
              mobile: 'badge',
              render: (e) =>
                e.overdue ? (
                  <Badge tone="neg">
                    {e.overdue}
                    {' overdue'}
                  </Badge>
                ) : (
                  <Badge tone="ok">OK</Badge>
                ),
            },
            {
              key: 'h',
              label: 'On hold',
              num: true,
              render: (e) => (e.hold ? <span className="text-warn">{inr(e.hold)}</span> : '—'),
            },
            {
              key: 'a',
              label: 'Advance',
              num: true,
              render: (e) => (e.advance ? inr(e.advance) : '—'),
            },
            {
              key: 'b',
              label: 'Balance due',
              num: true,
              mobile: 'amount',
              render: (e) => <Money v={e.balance} plain className="font-bold" />,
            },
            {
              key: 'x',
              label: '',
              render: (e) =>
                can(user, 'receipts', 'full') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(t) => {
                      t.stopPropagation();
                      c(e.k.id);
                      setNew(true);
                    }}
                  >
                    Receive
                  </Button>
                ),
            },
          ]}
          foot={['Total', '', inr(d('hold')), inr(d('advance')), inr(d('balance')), '']}
        />
      </Card>
      <Card title="Recent receipts">
        <DataTable
          dense
          rows={u}
          empty="No lump-sum receipts yet"
          columns={[
            {
              key: 'id',
              label: 'Receipt',
              mobile: 'title',
              render: (e) => <b>{e.id}</b>,
            },
            {
              key: 'd',
              label: 'Date',
              mobile: 'sub',
              render: (e) => (
                <span className="inline-flex items-center gap-1.5">
                  {fmtDate(e.date)} <PeriodTag rec={e} />
                </span>
              ),
            },
            {
              key: 'k',
              label: 'Dealer',
              render: (e) => t.C(e.contact).name,
            },
            {
              key: 'p',
              label: 'Payers',
              render: (e) => (
                <span className="text-[12px] text-muted">
                  {(e.payers || []).map((e) => `${e.name} ${inr(e.amount)}`).join(' · ') || '—'}
                </span>
              ),
            },
            {
              key: 'al',
              label: 'Allocation',
              mobile: 'badge',
              render: (e) => <Badge tone="brand">{e.alloc === 'manual' ? 'By hand' : 'FIFO'}</Badge>,
            },
            {
              key: 'a',
              label: 'Amount',
              num: true,
              mobile: 'amount',
              render: (e) => inr(e.amount),
            },
          ]}
        />
        <Hint className="mt-3">
          Each receipt is split across invoices in the Payments list (same receipt number); anything left over
          stays as the dealer's advance.
        </Hint>
      </Card>
      {!l.length && <Callout tone="info">No dealer activity yet.</Callout>}
      {isNew && <DealerReceiptForm dealer={s} onClose={() => setNew(false)} />}
      {a && <LedgerDialog id={a} onClose={() => o('')} />}
    </>
  );
}
