import { ArrowUpRightIcon, PlusIcon, ScaleIcon } from 'lucide-react';
import { useState } from 'react';
import { InvestorStatementCard } from '../components/shared.jsx';
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Field,
  Input,
  Modal,
  Money,
  PageHeader,
  PeriodTag,
  Segmented,
  Select,
  Sheet,
  Stat,
  Toggle,
} from '../components/ui.jsx';
import { can, isOwnOnly } from '../lib/access.js';
import { addInvestment, addWithdrawal } from '../lib/actions.js';
import { PAY_MODES } from '../lib/constants.js';
import { TODAY, addDays, daysBetween, fmtDate, inr } from '../lib/format.js';
import { useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
const SHARIAH_RULES = [
  [
    'R1',
    'No fixed return',
    'Investors get an agreed % of actual profit. A fixed amount or fixed %/month on capital is riba — refused.',
  ],
  ['R2', 'Ratio agreed in advance', 'Stored on the contract; any change needs a new version.'],
  ['R3', 'Profit when sold', 'Profit counts only when a funded unit is sold (realised).'],
  [
    'R4',
    'Loss sharing',
    'Mudarabah: loss reduces the investor’s capital (unless Marcx’s negligence). Musharakah: by capital ratio.',
  ],
  ['R5', 'Capital first', 'Past losses are recovered from later profit before new profit is shared.'],
  [
    'R6',
    'No guarantee',
    'No capital guarantee. R7: pay-outs on agreed dates are on-account. R8: exit at book value.',
  ],
];
function InvestmentForm({ onClose }) {
  let { S, act } = useStore();
  let [r, i] = useState({
    inv: S.investors[0]?.id || '',
    newName: '',
    phone: '',
    partner: false,
    date: TODAY,
    amount: '',
    type: 'Mudarabah',
    returnType: 'share',
    share: 50,
    due: addDays(TODAY, 365),
    remark: '',
    mode: 'Bank',
  });
  let a = (e) =>
    i((t) => ({
      ...t,
      ...e,
    }));
  return (
    <Modal
      open
      onClose={onClose}
      title="New investment"
      sub="Shariah-compliant contract · capital posts to Cash & Bank"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act(
                (e) => addInvestment(e, r),
                {
                  action: 'New investor contract',
                  detail: `${inr(r.amount)} ${r.type}`,
                },
                'Contract saved'
              ) && onClose()
            }
          >
            Save contract
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Investor">
          <Select
            value={r.inv}
            onChange={(e) =>
              a({
                inv: e.target.value,
              })
            }
            options={[
              ...S.investors.map((e) => [e.id, e.name + (e.partner ? ' (partner)' : '')]),
              ['', '+ New investor'],
            ]}
          />
        </Field>
        {!r.inv && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <Input
                value={r.newName}
                onChange={(e) =>
                  a({
                    newName: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Mobile">
              <Input
                value={r.phone}
                onChange={(e) =>
                  a({
                    phone: e.target.value.replace(/\D/g, '').slice(0, 10),
                  })
                }
              />
            </Field>
            <div className="sm:col-span-2">
              <Toggle
                checked={r.partner}
                onChange={(e) =>
                  a({
                    partner: e,
                  })
                }
                label="Main partner"
              />
            </div>
          </div>
        )}
        <Field label="Contract type">
          <Segmented
            value={r.type}
            onChange={(e) =>
              a({
                type: e,
              })
            }
            options={[
              ['Mudarabah', 'Mudarabah'],
              ['Musharakah', 'Musharakah'],
            ]}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Capital">
            <Input
              type="number"
              value={r.amount}
              onChange={(e) =>
                a({
                  amount: e.target.value,
                })
              }
            />
          </Field>
          <Field label="Date">
            <Input
              type="date"
              value={r.date}
              onChange={(e) =>
                a({
                  date: e.target.value,
                })
              }
            />
          </Field>
          <Field label="Received into">
            <Select
              value={r.mode}
              onChange={(e) =>
                a({
                  mode: e.target.value,
                })
              }
              options={PAY_MODES}
            />
          </Field>
          <Field label="Remark">
            <Input
              value={r.remark}
              onChange={(e) =>
                a({
                  remark: e.target.value,
                })
              }
              placeholder="e.g. Partner capital in cash"
            />
          </Field>
        </div>
        <Field label="Return">
          <Segmented
            value={r.returnType}
            onChange={(e) =>
              a({
                returnType: e,
              })
            }
            options={[
              ['share', '% of actual profit'],
              ['fixed', 'Fixed amount / % per month'],
            ]}
          />
        </Field>
        {r.returnType === 'fixed' ? (
          <Callout tone="neg" title="Not allowed (R1)">
            A fixed return on capital is riba. Saving will be refused — use a share of actual profit.
          </Callout>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Investor's profit share %">
              <Input
                type="number"
                min="1"
                max="99"
                value={r.share}
                onChange={(e) =>
                  a({
                    share: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Pay-out date">
              <Input
                type="date"
                value={r.due}
                onChange={(e) =>
                  a({
                    due: e.target.value,
                  })
                }
              />
            </Field>
          </div>
        )}
        <p className="text-[12px] text-muted">Confirm the contract wording with a Shariah advisor.</p>
      </div>
    </Modal>
  );
}
function WithdrawalForm({ contract, onClose }) {
  let { act, c } = useStore();
  let [i, a] = useState({
    contract: contract.id,
    kind: 'profit',
    amount: '',
    mode: 'Bank',
    date: TODAY,
    remark: '',
  });
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Withdrawal · ${c.contractLabel(contract.id)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              act(
                (e) => addWithdrawal(e, i),
                {
                  action: 'Investor withdrawal',
                  ref: contract.id,
                  detail: `${i.kind} ${inr(i.amount)}`,
                },
                'Withdrawal saved'
              ) && onClose()
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Segmented
          value={i.kind}
          onChange={(e) =>
            a({
              ...i,
              kind: e,
            })
          }
          options={[
            ['profit', 'Profit paid'],
            ['capital', 'Capital back'],
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount">
            <Input
              type="number"
              value={i.amount}
              onChange={(e) =>
                a({
                  ...i,
                  amount: e.target.value,
                })
              }
              autoFocus
            />
          </Field>
          <Field label="Mode">
            <Select
              value={i.mode}
              onChange={(e) =>
                a({
                  ...i,
                  mode: e.target.value,
                })
              }
              options={PAY_MODES}
            />
          </Field>
        </div>
        <Field label="Date">
          <Input
            type="date"
            value={i.date}
            onChange={(e) =>
              a({
                ...i,
                date: e.target.value,
              })
            }
          />
        </Field>
        <Field label="Remark">
          <Input
            value={i.remark}
            onChange={(e) =>
              a({
                ...i,
                remark: e.target.value,
              })
            }
            placeholder="e.g. Personal use"
          />
        </Field>
      </div>
    </Sheet>
  );
}
export function InvestorsPage() {
  let { c: e, S, user } = useStore();
  let { isNew, setNew } = useOpenParams();
  let [a, o] = useState('');
  let [s, c] = useState(null);
  let l = isOwnOnly(user, 'investors');
  let u = S.contracts
    .filter((e) => !l || e.inv === user.investorId)
    .map((n) => ({
      ct: n,
      inv: e.byId(S.investors, n.inv),
      st: e.statement(n),
      dd: daysBetween(TODAY, n.due),
    }));
  let d = e.position();
  let f = can(user, 'investors', 'full');
  return (
    <>
      <PageHeader
        title="Investors & partners"
        sub="Investor money funds purchases. Every unit knows whose money paid for it."
        actions={
          f && (
            <Button icon={PlusIcon} onClick={() => setNew(true)}>
              New investment
            </Button>
          )
        }
      />
      {!l && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat
            label="(A) Investors' money"
            value={inr(d.A)}
            sub="capital in − capital withdrawn"
            icon={ArrowUpRightIcon}
          />
          <Stat
            label="(B) Company has"
            value={inr(d.B)}
            sub="cash + credit + stock + incoming + receivable"
            tone="ok"
          />
          <Stat
            label="Profit / Loss (B − A)"
            value={inr(d.pl)}
            icon={ScaleIcon}
            tone={d.pl < 0 ? 'neg' : 'brand'}
            valueTone={d.pl < 0 ? 'text-neg' : 'text-pos'}
            sub={`Owed to sellers ${inr(d.payable)} (pending, not loss)`}
          />
        </div>
      )}
      <Card
        title="Investments"
        sub="Balance = investment − withdrawal ± profit share. Tap for the statement."
      >
        <DataTable
          rows={u}
          rowKey={(e) => e.ct.id}
          onRow={(e) => o(e.ct.id)}
          columns={[
            {
              key: 'n',
              label: 'Investor',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.inv.name}</b>
                  {e.inv.partner && (
                    <Badge tone="accent" className="ml-1.5">
                      Partner
                    </Badge>
                  )}
                </div>
              ),
            },
            {
              key: 't',
              label: 'Investment',
              mobile: 'sub',
              render: (e) => (
                <div>
                  {fmtDate(e.ct.date)}
                  {' · '}
                  {e.ct.type}
                  {' · '}
                  {e.ct.share}%{e.ct.remark && <div className="text-[11.5px] text-muted">{e.ct.remark}</div>}
                </div>
              ),
            },
            {
              key: 'cap',
              label: 'Capital',
              num: true,
              render: (e) => inr(e.ct.amount),
            },
            {
              key: 'w',
              label: 'Withdrawn',
              num: true,
              render: (e) => inr(e.st.wCap),
            },
            {
              key: 'e',
              label: 'Profit share',
              num: true,
              render: (e) => <span className="text-pos">{inr(e.st.earned)}</span>,
            },
            {
              key: 'l',
              label: 'Loss borne',
              num: true,
              render: (e) => <span className={e.st.loss ? 'text-neg' : 'text-muted'}>{inr(e.st.loss)}</span>,
            },
            {
              key: 'pp',
              label: 'Profit paid',
              num: true,
              render: (e) => inr(e.st.wPro),
            },
            {
              key: 'bal',
              label: 'Balance owed',
              num: true,
              mobile: 'amount',
              render: (e) => <b>{inr(e.st.bal)}</b>,
            },
            {
              key: 'stk',
              label: 'In stock now',
              num: true,
              render: (e) => inr(e.st.inStock),
            },
            {
              key: 'due',
              label: 'Pay-out',
              mobile: 'badge',
              render: (e) => (
                <Badge tone={e.dd < 0 ? 'neg' : e.dd <= 7 ? 'warn' : 'muted'}>
                  {fmtDate(e.ct.due)}
                  {e.dd <= 7 ? ` · ${e.dd < 0 ? 'overdue' : `${e.dd}d`}` : ''}
                </Badge>
              ),
            },
          ]}
        />
      </Card>
      {!l && (
        <Card title="Investments & withdrawals" sub="Every money movement with its remark and period">
          <DataTable
            dense
            rows={[
              ...S.contracts.map((e) => ({
                id: e.id,
                date: e.date,
                inv: e.inv,
                kind: 'Investment',
                amt: e.amount,
                remark: e.remark,
                mode: e.mode,
              })),
              ...S.withdrawals.map((n) => ({
                id: n.id,
                date: n.date,
                inv: e.byId(S.contracts, n.contract)?.inv,
                kind: n.kind === 'profit' ? 'Profit paid' : 'Withdrawal',
                amt: -n.amount,
                remark: n.remark,
                mode: n.mode,
              })),
            ].sort((e, t) => t.date.localeCompare(e.date))}
            columns={[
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
                key: 'n',
                label: 'Investor',
                mobile: 'title',
                render: (n) => <b>{e.byId(S.investors, n.inv)?.name}</b>,
              },
              {
                key: 'k',
                label: 'Type',
                mobile: 'badge',
                render: (e) => <Badge tone={e.amt > 0 ? 'ok' : 'warn'}>{e.kind}</Badge>,
              },
              {
                key: 'r',
                label: 'Remark',
                render: (e) => (
                  <span className="text-muted">
                    {e.remark || '—'}
                    {e.mode ? ` · ${e.mode}` : ''}
                  </span>
                ),
              },
              {
                key: 'a',
                label: 'Amount',
                num: true,
                mobile: 'amount',
                render: (e) => <Money v={e.amt} />,
              },
            ]}
          />
        </Card>
      )}
      {!l && (
        <Card title="Shariah rules applied" sub="Enforced by the system">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {SHARIAH_RULES.map(([e, t, n]) => (
              <div key={e} className="rounded-xl border border-line p-3.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-brand px-1.5 py-0.5 font-mono text-[11px] font-bold text-brand-ink">
                    {e}
                  </span>
                  <b className="text-[13px]">{t}</b>
                </div>
                <p className="mt-1.5 text-[12.5px] text-muted">{n}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
      {isNew && <InvestmentForm onClose={() => setNew(false)} />}
      {a &&
        (() => {
          let n = e.byId(S.contracts, a);
          return (
            <Modal
              open
              wide
              onClose={() => o('')}
              title={`${e.byId(S.investors, n.inv).name} · statement`}
              sub={`Contract ${n.id}`}
              footer={
                f && (
                  <Button variant="secondary" onClick={() => c(n)}>
                    Record withdrawal
                  </Button>
                )
              }
            >
              <InvestorStatementCard contract={n} />
            </Modal>
          );
        })()}
      {s && <WithdrawalForm contract={s} onClose={() => c(null)} />}
    </>
  );
}
