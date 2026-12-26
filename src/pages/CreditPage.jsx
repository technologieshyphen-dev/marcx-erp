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
  Sheet,
  Stat,
} from '../components/ui.jsx';
import { AccountField, startVia } from '../components/money.jsx';
import { can } from '../lib/access.js';
import { addCredit, addCreditReturn } from '../lib/actions.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { useOpenParams } from '../lib/hooks.js';
import { useStore } from '../store.jsx';
export function CreditPage() {
  let { S, c: eng, act, user } = useStore();
  let { openId, setOpenId } = useOpenParams();
  let [backVia, setBackVia] = useState(() => startVia(S, user, 'in'));
  let [back, setBack] = useState('');
  let [r, i] = useState(false);
  let [a, o] = useState(null);
  let [s, c] = useState({
    to: '',
    amount: '',
    date: TODAY,
    note: '',
    ...startVia(S, user, 'out'),
  });
  let l = S.credits.filter((e) => e.status !== 'cancelled').map((e) => {
    let t = e.returns.reduce((e, t) => e + t.amount, 0);
    return {
      ...e,
      ret: t,
      out: e.amount - t,
    };
  });
  let u = can(user, 'credit', 'full');
  let shown = l.find((e) => e.id === openId);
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
          onRow={(e) => setOpenId(e.id)}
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
                      setBack(String(e.out));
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
                (i(false), c({ ...s, to: '', amount: '', date: TODAY, note: '' }))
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
          <AccountField label="Given from" use="out" acct={s.acct} mode={s.mode} onChange={(v) => c({ ...s, ...v })} />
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
      {shown && (
        <Sheet
          open
          onClose={() => setOpenId('')}
          title={`Credit · ${shown.to}`}
          footer={
            u && shown.out > 0 ? (
              <Button icon={Undo2Icon} onClick={() => (setOpenId(''), setBack(String(shown.out)), o(shown))}>
                Record return
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setOpenId('')}>
                Close
              </Button>
            )
          }
        >
          <div className="grid gap-3 text-[13.5px]">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Given" value={inr(shown.amount)} />
              <Stat label="To come back" value={inr(shown.out)} tone={shown.out > 0 ? 'warn' : 'ok'} />
            </div>
            <ul className="divide-y divide-line rounded-xl border border-line">
              <li className="flex justify-between gap-3 px-3.5 py-2.5">
                <span>
                  {fmtDate(shown.date)} · given from {eng.acctOf(shown)}
                  {shown.note && <span className="block text-muted">{shown.note}</span>}
                </span>
                <b className="num text-neg">{inr(shown.amount)}</b>
              </li>
              {shown.returns.map((x, n) => (
                <li key={n} className="flex justify-between gap-3 px-3.5 py-2.5">
                  <span>
                    {fmtDate(x.date)} · came back to {eng.acctOf(x)}
                  </span>
                  <b className="num text-pos">{inr(x.amount)}</b>
                </li>
              ))}
            </ul>
          </div>
        </Sheet>
      )}
      <Sheet
        open={!!a}
        onClose={() => o(null)}
        title={`Return from ${a?.to || ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => o(null)}>
              Cancel
            </Button>
            <Button onClick={() => act((t) => addCreditReturn(t, a.id, back, TODAY, backVia), { action: 'Credit returned', ref: a.id, detail: inr(back) }, 'Return saved') && o(null)}>Save return</Button>
          </>
        }
      >
        <div className="grid gap-3">
          <Field label="Amount returned" required hint={a ? `Outstanding ${inr(a.out)}` : ''}>
            <Input type="number" inputMode="decimal" value={back} onChange={(e) => setBack(e.target.value)} />
          </Field>
          <AccountField label="Received in" use="in" acct={backVia.acct} mode={backVia.mode} onChange={setBackVia} />
        </div>
      </Sheet>
    </>
  );
}
