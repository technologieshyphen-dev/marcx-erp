import { HandCoinsIcon, PlusIcon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  Callout,
  Card,
  DataTable,
  Field,
  Input,
  PageHeader,
  PromptDialog,
  Sheet,
  Stat,
} from '../components/ui.jsx';
import { can } from '../lib/access.js';
import { addCredit, addCreditReturn } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { useStore } from '../store.jsx';
export function CreditPage() {
  let { S, act, user } = useStore();
  let [r, i] = useState(false);
  let [a, o] = useState(null);
  let [s, c] = useState({
    to: '',
    amount: '',
    date: TODAY,
    note: '',
  });
  let l = S.credits.map((e) => {
    let t = e.returns.reduce((e, t) => e + t.amount, 0);
    return {
      ...e,
      ret: t,
      out: e.amount - t,
    };
  });
  let u = can(user, 'credit', 'full');
  return (
    <>
      <PageHeader
        title="Credit given"
        sub="Money lent that will come back (Kadam). An asset — never an expense, never in profit."
        actions={
          u && (
            <Button icon={PlusIcon} onClick={() => i(true)}>
              Give credit
            </Button>
          )
        }
      />
      <div className="grid grid-cols-3 gap-3">
        <Stat
          label="Given"
          value={inr(l.reduce((e, t) => e + t.amount, 0))}
          icon={HandCoinsIcon}
          tone="accent"
        />
        <Stat label="Returned" value={inr(l.reduce((e, t) => e + t.ret, 0))} tone="ok" />
        <Stat label="To come back" value={inr(l.reduce((e, t) => e + t.out, 0))} tone="warn" />
      </div>
      <Card>
        <DataTable
            exportName="credit-given"
          rows={l}
          columns={[
            {
              key: 'to',
              label: 'Given to',
              mobile: 'title',
              render: (e) => (
                <div>
                  <b>{e.to}</b>
                  {e.note && <div className="text-[11.5px] text-muted">{e.note}</div>}
                </div>
              ),
            },
            {
              key: 'date',
              label: 'Date',
              mobile: 'sub',
              render: (e) => fmtDate(e.date),
            },
            {
              key: 'amount',
              label: 'Given',
              num: true,
              render: (e) => inr(e.amount),
            },
            {
              key: 'ret',
              label: 'Returned',
              num: true,
              render: (e) => <span className="text-pos">{inr(e.ret)}</span>,
            },
            {
              key: 'out',
              label: 'Outstanding',
              num: true,
              mobile: 'amount',
              render: (e) => <span className={e.out ? 'text-neg' : 'text-muted'}>{inr(e.out)}</span>,
            },
            {
              key: 'a',
              label: '',
              mobile: 'badge',
              render: (e) =>
                u &&
                e.out > 0 && (
                  <Button
                    size="sm"
                    variant="soft"
                    icon={Undo2Icon}
                    onClick={(t) => {
                      t.stopPropagation();
                      o(e);
                    }}
                  >
                    Record return
                  </Button>
                ),
            },
          ]}
        />
        <div className="mt-3">
          <Callout tone="info">
            Credit lowers cash but leaves the partners position (B) and profit unchanged — it is still the
            company's money.
          </Callout>
        </div>
      </Card>
      <Sheet
        open={r}
        onClose={() => i(false)}
        title="Give credit"
        footer={
          <>
            <Button variant="secondary" onClick={() => i(false)}>
              Cancel
            </Button>
            <Button
              onClick={() =>
                act(
                  (e) => addCredit(e, s),
                  {
                    action: 'Gave credit',
                    detail: `${s.to} ${inr(s.amount)}`,
                  },
                  'Credit saved'
                ) &&
                (i(false),
                c({
                  to: '',
                  amount: '',
                  date: TODAY,
                  note: '',
                }))
              }
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Given to">
            <Input
              value={s.to}
              onChange={(e) =>
                c({
                  ...s,
                  to: e.target.value,
                })
              }
              placeholder="e.g. Code Station"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount">
              <Input
                type="number"
                value={s.amount}
                onChange={(e) =>
                  c({
                    ...s,
                    amount: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="Date">
              <Input
                type="date"
                value={s.date}
                onChange={(e) =>
                  c({
                    ...s,
                    date: e.target.value,
                  })
                }
              />
            </Field>
          </div>
          <Field label="Note">
            <Input
              value={s.note}
              onChange={(e) =>
                c({
                  ...s,
                  note: e.target.value,
                })
              }
              placeholder="Room advance / personal credit"
            />
          </Field>
        </div>
      </Sheet>
      <PromptDialog
        open={!!a}
        onClose={() => o(null)}
        title={`Return from ${a?.to}`}
        label="Amount returned"
        type="number"
        initial={String(a?.out || '')}
        hint={a ? `Outstanding ${inr(a.out)}` : ''}
        onOk={(e) =>
          act(
            (t) => addCreditReturn(t, a.id, e),
            {
              action: 'Credit returned',
              ref: a.id,
              detail: inr(e),
            },
            'Return saved'
          ) && o(null)
        }
      />
    </>
  );
}
