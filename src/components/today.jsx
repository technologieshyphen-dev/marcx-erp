// "Today": what this person has to do now — own purchases, bills and IDs to collect, payments, follow-ups, old stock.
import { CameraIcon, CheckIcon, PackageCheckIcon, PhoneIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { FOLLOWUP_KINDS, closeFollowup, receivePurchase } from '../lib/actions.js';
import { can, seesCost } from '../lib/access.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { useStore } from '../store.jsx';
import { AddDocSheet } from './documents.jsx';
import { AddSerialSheet } from './unitExtras.jsx';
import { Badge, Button, Card, PromptDialog, cx } from './ui.jsx';

const SHOW = 4;

function Group({ title, count, tone = 'muted', empty, more, children }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-[13px] font-bold">
        {title}
        <Badge tone={count ? tone : 'ok'}>{count || '✓'}</Badge>
        {more && count > SHOW && (
          <button type="button" className="ml-auto text-[12px] font-semibold text-brand" onClick={more}>
            All {count}
          </button>
        )}
      </h3>
      {count ? <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">{children}</ul> : <p className="text-[12.5px] text-muted">{empty}</p>}
    </section>
  );
}

function Row({ title, sub, right, onClick, action, late }) {
  return (
    <li className="flex items-center gap-2 px-3 py-2.5">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={onClick}>
        <b className="block truncate text-[13px]">{title}</b>
        <span className={cx('block truncate text-[12px]', late ? 'font-semibold text-neg' : 'text-muted')}>{sub}</span>
      </button>
      {right && <b className="num shrink-0 text-[13px]">{right}</b>}
      {action}
    </li>
  );
}

export function TodayList({ compact }) {
  const { c, S, user, act } = useStore();
  const nav = useNavigate();
  const [adding, setAdding] = useState(null);
  const [done, setDone] = useState(null);
  const [serialFor, setSerialFor] = useState(null);
  const me = user.staffId;
  const mine = c.purchases().filter((p) => p.staff === me && p.contact);
  const goods = (p) => p.lines.map((id) => c.uname(c.U(id))).filter(Boolean).join(', ');
  const open = (p) => nav(`/purchases?open=${encodeURIComponent(p.id)}`);
  const today = mine.filter((p) => p.date === TODAY);
  const coming = c.incomingUnits().filter((u) => c.P(u.pb)?.staff === me);
  const comingPb = [...new Set(coming.map((u) => u.pb))].map((id) => c.P(id));
  const noBill = c.unitsWithoutBill().filter((u) => c.P(u.pb)?.staff === me);
  const need = mine
    .map((p) => ({ p, bill: noBill.filter((u) => u.pb === p.id), id: !c.kycOf(p.contact).length }))
    .filter((x) => x.bill.length || (x.id && recent(x.p)))
    .sort((a, b) => a.p.date.localeCompare(b.p.date));
  const due = mine.filter((p) => c.pbDue(p) > 0).sort((a, b) => a.date.localeCompare(b.date));
  const follow = (S.followups || []).filter((f) => f.status === 'open' && f.assignee === user.id && f.due <= TODAY).sort((a, b) => a.due.localeCompare(b.due));
  const old = c
    .stockUnits()
    .filter((u) => u.status === 'in_stock' && c.P(u.pb)?.staff === me && c.unitAge(u) > S.settings.stockDays)
    .sort((a, b) => c.unitAge(b) - c.unitAge(a));
  const noSerial = c.serialPending().filter((u) => c.P(u.pb)?.staff === me);
  if (compact && ![today, comingPb, need, due, follow, old, noSerial].some((x) => x.length)) return null;
  const call = (k) => (
    <a href={`tel:${k.phone}`} aria-label={`Call ${k.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-brand hover:bg-brand-soft">
      <PhoneIcon className="h-4 w-4" />
    </a>
  );
  return (
    <Card title={compact ? 'My work today' : 'Today'} sub={compact ? 'Only what you bought or follow' : 'Finish these first'} className="mb-4">
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
        <Group title="My purchases today" count={today.length} tone="brand" empty="Nothing bought yet today." more={() => nav('/purchases')}>
          {today.slice(0, SHOW).map((p) => (
            <Row key={p.id} title={goods(p)} sub={`${c.C(p.contact).name} · ${c.billNo(p.id)}`} right={p.total != null && inr(p.total)} onClick={() => open(p)} />
          ))}
        </Group>
        <Group title="Goods to receive" count={comingPb.length} tone="info" empty="No goods on the way." more={() => nav('/purchases?f=incoming')}>
          {comingPb.slice(0, SHOW).map((p) => (
            <Row
              key={p.id}
              title={goods(p)}
              sub={`${c.C(p.contact).name} · bought ${fmtDate(p.date)}`}
              onClick={() => open(p)}
              action={
                can(user, 'purchases', 'own') && (
                  <Button size="sm" variant="secondary" icon={PackageCheckIcon} onClick={() => act((s) => receivePurchase(s, p.id), { action: 'Marked goods received', ref: p.id }, 'Goods received', { ask: { title: `Are the goods of ${c.billNo(p.id)} here?`, text: 'Then they are in stock.', yes: 'Yes, received' } })}>
                    Got it
                  </Button>
                )
              }
            />
          ))}
        </Group>
        <Group title="Bills and IDs to collect" count={need.length} tone="warn" empty="All bills and seller IDs are here." more={() => nav('/bills')}>
          {need.slice(0, SHOW).map(({ p, bill, id }) => (
            <Row
              key={p.id}
              title={`${c.C(p.contact).name} · ${[bill.length && 'bill', id && 'ID'].filter(Boolean).join(' + ')}`}
              sub={goods(p)}
              onClick={() => open(p)}
              action={
                <>
                  {call(c.C(p.contact))}
                  <Button size="sm" icon={CameraIcon} onClick={() => setAdding(bill.length ? { pb: p.id, unit: bill[0].id } : { pb: p.id, kycOnly: true })}>
                    Add
                  </Button>
                </>
              }
            />
          ))}
        </Group>
        {noSerial.length > 0 && (
          <Group title="Serial number pending" count={noSerial.length} tone="warn" more={() => nav('/stock?f=noserial')}>
            {noSerial.slice(0, SHOW).map((u) => (
              <Row
                key={u.id}
                title={c.uname(u)}
                sub={`${u.serial} · ${u.noSerial.reason}`}
                onClick={() => nav(`/stock?unit=${encodeURIComponent(u.id)}`)}
                action={
                  <Button size="sm" onClick={() => setSerialFor(u)}>
                    Add serial
                  </Button>
                }
              />
            ))}
          </Group>
        )}
        <Group title="Payments due to sellers" count={due.length} tone="neg" empty="Every seller is paid." more={() => nav('/purchases?f=due')}>
          {due.slice(0, SHOW).map((p) => (
            <Row key={p.id} title={c.C(p.contact).name} sub={`${c.billNo(p.id)} · ${fmtDate(p.date)}`} right={inr(c.pbDue(p))} onClick={() => open(p)} action={call(c.C(p.contact))} />
          ))}
        </Group>
        <Group title="Follow-ups" count={follow.length} tone="warn" empty="No calls due today." more={() => nav('/followups')}>
          {follow.slice(0, SHOW).map((f) => (
            <Row
              key={f.id}
              title={`${c.C(f.party).name} · ${FOLLOWUP_KINDS[f.kind]}`}
              sub={f.due < TODAY ? `Late since ${fmtDate(f.due)} · ${f.note}` : f.note}
              late={f.due < TODAY}
              onClick={() => nav(`/party/${f.party}`)}
              action={
                <>
                  {call(c.C(f.party))}
                  <Button size="icon-sm" variant="ok" icon={CheckIcon} aria-label="Done" onClick={() => setDone(f)} />
                </>
              }
            />
          ))}
        </Group>
        <Group title={`Old stock (over ${S.settings.stockDays} days)`} count={old.length} tone="warn" empty="Nothing of yours is waiting long." more={() => nav('/stock')}>
          {old.slice(0, SHOW).map((u) => (
            <Row key={u.id} title={c.uname(u)} sub={`${c.unitAge(u)} days · ${u.serial}`} right={seesCost(user) && inr(c.unitCost(u))} onClick={() => nav(`/stock?unit=${encodeURIComponent(u.id)}`)} />
          ))}
        </Group>
      </div>
      {serialFor && <AddSerialSheet unit={serialFor} onClose={() => setSerialFor(null)} />}
      {adding && <AddDocSheet {...adding} onClose={() => setAdding(null)} />}
      <PromptDialog open={!!done} onClose={() => setDone(null)} title="Mark done" label="Result" okText="Done" onOk={(result) => act((s) => closeFollowup(s, { id: done.id, result }, user), { action: 'Follow-up done', ref: c.C(done.party).name, detail: result }, 'Done') && setDone(null)} />
    </Card>
  );
}
/** A missing ID is worth chasing for purchases of the last 90 days; older ones are in Seller bills & ID. */
const recent = (p) => (Date.parse(TODAY) - Date.parse(p.date)) / 864e5 <= 90;
