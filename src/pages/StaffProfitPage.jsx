import { DownloadIcon, MedalIcon, PencilIcon, TargetIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Hint, Input, Modal, Money, PageHeader, Segmented, Select, Sheet, Stat, cx } from '../components/ui.jsx';
import { isAdmin } from '../lib/access.js';
import { saveStaff } from '../lib/actions.js';
import { CATEGORIES } from '../lib/catalog.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { downloadReport } from '../components/reportFiles.jsx';

/** Hawas always; the partners when he allows it in Settings. */
export const seesStaffProfit = (user, S) => user?.role === 'owner' || (user?.role === 'admin' && !!S.settings.staffProfitPartners);

export function TargetBar({ r }) {
  if (!r.target) return <span className="text-[12.5px] text-muted">No target</span>;
  const done = r.bought >= r.target;
  return (
    <div className="min-w-[130px]">
      <div className="flex justify-between gap-2 text-[12.5px]">
        <b className={done ? 'text-ok' : ''}>
          {r.bought} of {r.target}
        </b>
        <span className={cx('num', done ? 'font-bold text-ok' : 'text-muted')}>{r.above > 0 ? `+${r.above} above target` : done ? 'Target reached' : `${r.left} still to buy`}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface2 ring-1 ring-line" role="img" aria-label={`${r.pct}% of the target`}>
        <div className={cx('h-full rounded-full', done ? 'bg-ok' : 'bg-brand')} style={{ width: `${Math.min(100, r.pct)}%` }} />
      </div>
    </div>
  );
}

function TargetSheet({ onClose }) {
  const { S, c, act } = useStore();
  const staff = c.activeStaff().filter((s) => !s.left || s.left >= TODAY);
  const months = [...new Set([...c.months(), c.curPeriod()])].sort();
  const [from, setFrom] = useState(c.curPeriod());
  const [v, setV] = useState(() => Object.fromEntries(staff.map((s) => [s.id, String(c.targetOf(s, c.curPeriod()) || '')])));
  const save = () => {
    const changed = staff.filter((s) => (+v[s.id] || 0) !== c.targetOf(s, from));
    if (!changed.length) return onClose();
    const ok = act((s) => changed.forEach((x) => { const st = s.staff.find((y) => y.id === x.id); saveStaff(s, { ...st, idno: undefined, ...c.salaryAt(st, from), target: +v[x.id] || 0, effectiveFrom: from }); }), { action: 'Changed purchase targets', ref: periodName(from), detail: changed.map((s) => `${s.name} ${c.targetOf(s, from)} → ${+v[s.id] || 0}`).join(' · ') }, 'Targets saved');
    if (ok) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Purchase target per month"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="From month" hint="Earlier months keep their old target">
          <Select value={from} onChange={(e) => setFrom(e.target.value)} options={months.map((m) => [m, `${periodShort(m)} (${periodSpan(m, c.RULES)})`])} />
        </Field>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {staff.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3.5 py-2">
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{s.name}</span>
              <Input type="number" inputMode="numeric" min="0" aria-label={`Target of ${s.name}`} className="!w-24 text-right font-bold" value={v[s.id]} onChange={(e) => setV({ ...v, [s.id]: e.target.value })} />
              <span className="text-[12.5px] text-muted">items</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {[10, 12].map((n) => (
            <Button key={n} size="sm" variant="soft" onClick={() => setV(Object.fromEntries(staff.map((s) => [s.id, v[s.id] || String(n)])))}>
              Fill the empty ones with {n}
            </Button>
          ))}
        </div>
        {S.staff.every((s) => s.office) && <Hint>Add the staff in Payroll first.</Hint>}
      </div>
    </Sheet>
  );
}

function OnePerson({ r, words, onClose, filter }) {
  const { c } = useStore();
  const nav = useNavigate();
  const go = (path) => (onClose(), nav(path));
  const bill = (id) => `/purchases?open=${encodeURIComponent(id)}`;
  const sale = (id) => `/sales?open=${encodeURIComponent(id)}`;
  return (
    <Modal open wide onClose={onClose} title={r.st.name} sub={words}>
      <div className="grid gap-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Purchased" value={r.bought} sub={inr(r.boughtVal)} />
          <Stat label="Sold" value={r.sold} sub={inr(r.saleVal)} tone="ok" />
          <Stat label="Profit" value={inr(r.profit)} valueTone={r.profit < 0 ? 'text-neg' : 'text-pos'} />
          <Stat label="To sell" value={r.toSell.length} sub={inr(r.toSellVal)} tone="warn" />
        </div>
        {r.target > 0 && <TargetBar r={r} />}
        {filter !== 'unsold' && (
          <section>
            <h3 className="mb-2 text-[14px] font-bold">Sold, with the profit of each</h3>
            <DataTable
              dense
              rows={r.rows.map((x, i) => ({ ...x, id: i }))}
              onRow={(x) => go(sale(x.sale.id))}
              empty="Nothing sold in these days"
              columns={[
                { key: 'n', label: 'Item', mobile: 'title', render: (x) => <span><b>{c.uname(x.u)}</b>{x.type !== 'sale' && <Badge tone="neg" className="ml-1.5">{x.type === 'return' ? 'came back' : 'price changed'}</Badge>}<span className="block text-[12px] text-muted">{x.u?.serial}</span></span> },
                { key: 'd', label: 'Sold on', mobile: 'sub', render: (x) => `${fmtDate(x.date)} · ${c.billNo(x.sale.id)}` },
                { key: 'b', label: 'Bought for', num: true, render: (x) => <button type="button" className="underline decoration-dotted underline-offset-4" onClick={(e) => (e.stopPropagation(), go(bill(x.pb.id)))}>{inr(x.cost)}</button> },
                { key: 's', label: 'Sold for', num: true, render: (x) => inr(x.price) },
                { key: 'p', label: 'Profit', num: true, mobile: 'amount', render: (x) => <Money v={x.profit} /> },
              ]}
              foot={['Total', '', '', inr(r.saleVal), inr(r.profit)]}
              footMobile={`Profit ${inr(r.profit)}`}
            />
          </section>
        )}
        {filter !== 'sold' && (
          <section>
            <h3 className="mb-2 text-[14px] font-bold">To sell</h3>
            <DataTable
              dense
              rows={r.toSell.map((x) => ({ ...x, id: x.u.id }))}
              onRow={(x) => go(bill(x.pb.id))}
              empty="Everything is sold"
              columns={[
                { key: 'n', label: 'Item', mobile: 'title', render: (x) => <span><b>{c.uname(x.u)}</b><span className="block text-[12px] text-muted">{x.u.serial}</span></span> },
                { key: 'd', label: 'Bought on', mobile: 'sub', render: (x) => fmtDate(x.pb.date) },
                { key: 'a', label: 'Days in stock', num: true, mobile: 'badge', render: (x) => <Badge tone={x.days > 15 ? 'warn' : 'muted'}>{x.days} days</Badge> },
                { key: 'p', label: 'Purchase price', num: true, mobile: 'amount', render: (x) => inr(x.u.price) },
              ]}
            />
            <Hint className="mt-2">No profit is counted for these until they are sold.</Hint>
          </section>
        )}
        <section>
          <h3 className="mb-2 text-[14px] font-bold">Purchased in these days</h3>
          <DataTable
            dense
            rows={r.units.map((x) => ({ ...x, id: x.u.id }))}
            onRow={(x) => go(bill(x.pb.id))}
            empty="Nothing purchased in these days"
            columns={[
              { key: 'n', label: 'Item', mobile: 'title', render: (x) => <b>{c.uname(x.u)}</b> },
              { key: 'd', label: 'Bought on', mobile: 'sub', render: (x) => `${fmtDate(x.pb.date)} · ${c.C(x.pb.contact).name}` },
              { key: 's', label: '', mobile: 'badge', render: (x) => <Badge tone={x.u.status === 'sold' ? 'ok' : 'warn'}>{x.u.status === 'sold' ? 'Sold' : 'To sell'}</Badge> },
              { key: 'p', label: 'Purchase price', num: true, mobile: 'amount', render: (x) => inr(x.u.price) },
            ]}
          />
        </section>
      </div>
    </Modal>
  );
}

function IncentiveSheet({ onClose }) {
  const { S, act } = useStore();
  const p = S.settings.incentive || {};
  const [f, setF] = useState({ from: p.from || '2027-01-06', to: p.to || '2027-07-05', levels: p.levels?.length ? p.levels.map((l) => ({ ...l })) : [{ amount: 180000, reward: '' }, { amount: 240000, reward: '' }, { amount: 300000, reward: '' }] });
  const set = (i, patch) => setF({ ...f, levels: f.levels.map((l, n) => (n === i ? { ...l, ...patch } : l)) });
  const save = () =>
    act(
      (s) => {
        const levels = f.levels.filter((l) => +l.amount > 0).map((l) => ({ amount: +l.amount, reward: String(l.reward || '').trim() })).sort((a, b) => a.amount - b.amount);
        if (!(f.from && f.to && f.from < f.to)) throw new Error('Choose the first and the last day');
        if (!levels.length) throw new Error('Enter at least one level');
        s.settings.incentive = { from: f.from, to: f.to, levels };
      },
      { action: 'Changed the incentive plan', ref: `${f.from} to ${f.to}`, detail: f.levels.map((l) => `${inr(+l.amount)} ${l.reward}`).join(' · ') },
      'Incentive plan saved'
    ) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title="Incentive plan"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First day">
            <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          </Field>
          <Field label="Last day">
            <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
        </div>
        {f.levels.map((l, i) => (
          <div key={i} className="grid grid-cols-[130px_1fr] gap-3">
            <Field label={`Level ${i + 1}, profit`}>
              <Input type="number" inputMode="numeric" value={l.amount} onChange={(e) => set(i, { amount: e.target.value })} />
            </Field>
            <Field label="Reward">
              <Input value={l.reward} onChange={(e) => set(i, { reward: e.target.value })} placeholder="Family trip to …" />
            </Field>
          </div>
        ))}
        <Button size="sm" variant="soft" onClick={() => setF({ ...f, levels: [...f.levels, { amount: '', reward: '' }] })}>
          Another level
        </Button>
        <Hint>Empty levels are left out. The profit counts on the day of the sale, for the person who bought the item.</Hint>
      </div>
    </Sheet>
  );
}

export function IncentiveList({ plan, one }) {
  if (!plan) return null;
  return (
    <ul className="grid gap-3">
      {plan.list.map((r, i) => (
        <li key={r.st?.id || i} className="rounded-xl border border-line px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <b className="text-[14px]">{one || r.st.name}</b>
            <b className={cx('num text-[16px]', r.profit < 0 && 'text-neg')}>{inr(r.profit)}</b>
          </div>
          <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-surface2 ring-1 ring-line">
            <div className="h-full rounded-full bg-ok" style={{ width: `${r.pct}%` }} />
          </div>
          <p className="mt-1.5 text-[12.5px] text-muted">
            {r.reached ? <b className="text-ok">Reached {inr(r.reached.amount)}{r.reached.reward ? `: ${r.reached.reward}` : ''}. </b> : ''}
            {r.next ? `${inr(r.more)} more for ${inr(r.next.amount)}${r.next.reward ? ` (${r.next.reward})` : ''}` : 'Highest level reached'}
          </p>
        </li>
      ))}
    </ul>
  );
}

function OwnerReport() {
  const { S, c, user, month, setMonth, toast } = useStore();
  const [params, setParams] = useSearchParams();
  const m = params.get('m');
  const mode = params.get('from') ? 'days' : params.get('all') ? 'all' : 'month';
  const period = m && c.months().includes(m) ? m : month;
  const when = mode === 'days' ? { from: params.get('from'), to: params.get('to') || TODAY } : mode === 'all' ? { from: S.settings.openingDate, to: TODAY } : period;
  const words = mode === 'month' ? `${periodName(period)}, ${periodSpan(period, c.RULES)}` : `${fmtDate(when.from)} to ${fmtDate(when.to)}`;
  const [cat, setCat] = useState('');
  const [filter, setFilter] = useState('all');
  const [staff, setStaff] = useState('');
  const [open, setOpen] = useState('');
  const [targets, setTargets] = useState(false);
  const [plan, setPlan] = useState(false);
  const [busy, setBusy] = useState('');
  const key = JSON.stringify([when, cat]);
  const r = useMemo(() => c.staffProfit(when, { cat }), [c, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = r.list.filter((x) => (!staff || x.st.id === staff) && (filter === 'sold' ? x.sold : filter === 'unsold' ? x.toSell.length : x.bought || x.sold || x.rows.length || x.toSell.length || x.target)).sort((a, b) => b.profit - a.profit);
  const inc = c.incentive();
  const shown = open && r.list.find((x) => x.st.id === open);
  const file = async (kind) => {
    setBusy(kind);
    await downloadReport({ ...(mode === 'month' ? { period } : when), kind, only: ['staff', 'items'] }).catch((e) => toast(e.message, 'neg'));
    setBusy('');
  };
  return (
    <>
      <PageHeader
        title="Staff profit report"
        sub="Who bought what, what of it is sold, and the profit of each item. The profit belongs to the person who bought it, in the month it is sold."
        actions={
          <>
            <Button variant="secondary" icon={DownloadIcon} disabled={!!busy} onClick={() => file('xlsx')}>
              Excel
            </Button>
            <Button variant="secondary" icon={DownloadIcon} disabled={!!busy} onClick={() => file('pdf')}>
              PDF
            </Button>
            {user.role === 'owner' && (
              <Button icon={TargetIcon} onClick={() => setTargets(true)}>
                Targets
              </Button>
            )}
          </>
        }
      />
      <Card>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Days" className="sm:col-span-2 lg:col-span-1">
            <Select
              value={mode === 'month' ? period : mode}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'all') setParams({ all: '1' }, { replace: true });
                else if (v === 'days') setParams({ from: c.pRange(period).start, to: TODAY }, { replace: true });
                else (setMonth(v), setParams({ m: v }, { replace: true }));
              }}
              options={[...c.months().slice().reverse().map((p) => [p, `${periodName(p)} (${periodSpan(p, c.RULES)})`]), ['all', `Since ${fmtDate(S.settings.openingDate)}`], ['days', 'From … to …']]}
            />
          </Field>
          {mode === 'days' && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="From">
                <Input type="date" max={when.to} value={when.from} onChange={(e) => e.target.value && setParams({ from: e.target.value, to: when.to }, { replace: true })} />
              </Field>
              <Field label="Till">
                <Input type="date" min={when.from} max={TODAY} value={when.to} onChange={(e) => e.target.value && setParams({ from: when.from, to: e.target.value }, { replace: true })} />
              </Field>
            </div>
          )}
          <Field label="Staff">
            <Select value={staff} onChange={(e) => setStaff(e.target.value)} options={[['', 'All staff'], ...S.staff.map((x) => [x.id, x.name])]} />
          </Field>
          <Field label="Kind of item">
            <Select value={cat} onChange={(e) => setCat(e.target.value)} options={[['', 'All kinds'], ...CATEGORIES.map((x) => [x.key, x.label])]} />
          </Field>
          <Field label="Show">
            <Segmented value={filter} onChange={setFilter} options={[['all', 'All'], ['sold', 'Sold'], ['unsold', 'To sell']]} />
          </Field>
        </div>
      </Card>
      <Card title={words}>
        <DataTable
          exportName="staff-profit"
          rows={list}
          rowKey={(x) => x.st.id}
          onRow={(x) => setOpen(x.st.id)}
          empty="Nothing in these days"
          columns={[
            { key: 'n', label: 'Staff', mobile: 'title', render: (x) => <b>{x.st.name}</b> },
            ...(mode === 'month' ? [{ key: 't', label: 'Target', mobile: 'sub', render: (x) => <TargetBar r={x} /> }] : []),
            { key: 'b', label: 'Purchased', num: true, render: (x) => <span>{x.bought}<span className="block text-[12px] text-muted">{inr(x.boughtVal)}</span></span> },
            { key: 's', label: 'Sold', num: true, render: (x) => <span>{x.sold}<span className="block text-[12px] text-muted">{inr(x.saleVal)}</span></span> },
            { key: 'u', label: 'To sell', num: true, render: (x) => <span>{x.toSell.length}<span className="block text-[12px] text-muted">{inr(x.toSellVal)}</span></span> },
            { key: 'p', label: 'Profit', num: true, mobile: 'amount', render: (x) => <Money v={x.profit} className="text-[15px]" /> },
          ]}
          foot={['All staff', ...(mode === 'month' ? [''] : []), r.total.bought, r.total.sold, r.total.toSell, inr(r.total.profit)]}
          footMobile={`All: ${r.total.bought} purchased · ${r.total.sold} sold · profit ${inr(r.total.profit)}`}
        />
        {!staff && !cat && filter === 'all' && (
          <div className="mt-3">
            <Callout tone={r.same ? 'ok' : 'neg'} title={r.same ? 'Checked: the same as the company’s profit from sales' : 'Not the same as the company’s profit from sales'}>
              Staff {inr(r.total.profit)} · company {inr(r.company)}
              {r.lost.length ? ` · ${r.lost.length} line(s) are of bills without a staff name` : ''}
            </Callout>
          </div>
        )}
      </Card>
      <Card
        title="Incentive"
        icon={MedalIcon}
        sub={inc ? `Profit from ${fmtDate(inc.from)} to ${fmtDate(inc.to)}` : 'Six months, with levels and rewards'}
        actions={
          user.role === 'owner' && (
            <Button size="sm" variant="secondary" icon={PencilIcon} onClick={() => setPlan(true)}>
              {inc ? 'Change the plan' : 'Make a plan'}
            </Button>
          )
        }
      >
        {inc ? <IncentiveList plan={inc} /> : <Empty text="No plan yet. Set the days, the levels and the reward of each level." />}
      </Card>
      {shown && <OnePerson r={shown} words={words} filter={filter} onClose={() => setOpen('')} />}
      {targets && <TargetSheet onClose={() => setTargets(false)} />}
      {plan && <IncentiveSheet onClose={() => setPlan(false)} />}
      {isAdmin(user) && user.role !== 'owner' && <Hint>Hawas lets the partners see this page (Settings).</Hint>}
    </>
  );
}

/** A staff login: only their own report. The figures come from the server. */
function MyReport() {
  const { S, c, month, setMonth } = useStore();
  const mine = S.mine;
  if (mine?.kind !== 'staff') return <Empty text="Your login is not linked to a staff member yet. Ask Hawas." />;
  const r = mine.months[month] || { units: [], rows: [], bought: 0, sold: 0, target: 0 };
  return (
    <>
      <PageHeader title="My report" ml="Ente joli" sub={`${periodName(month)}, ${periodSpan(month, c.RULES)}`} />
      <Field label="Month" className="max-w-xs">
        <Select value={month} onChange={(e) => setMonth(e.target.value)} options={c.months().slice().reverse().map((p) => [p, periodName(p)])} />
      </Field>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Purchased" value={r.bought} />
        <Stat label="Sold" value={r.sold} tone="ok" />
        <Stat label="To sell" value={mine.toSell.length} tone="warn" />
        {mine.showProfit && <Stat label="My profit" value={inr(r.profit)} valueTone={r.profit < 0 ? 'text-neg' : 'text-pos'} />}
      </div>
      <Card title="Target of this month" icon={TargetIcon}>
        <TargetBar r={r} />
      </Card>
      {mine.incentive && (
        <Card title="Incentive" icon={MedalIcon} sub={`Profit from ${fmtDate(mine.incentive.from)} to ${fmtDate(mine.incentive.to)}`}>
          <IncentiveList plan={mine.incentive} one="My profit" />
        </Card>
      )}
      <Card title="To sell" sub="What I bought and is not sold yet">
        <DataTable rows={mine.toSell} rowKey={(x) => x.unit} empty="Everything is sold" columns={[
          { key: 'n', label: 'Item', mobile: 'title', render: (x) => <span><b>{x.name}</b><span className="block text-[12px] text-muted">{x.serial}</span></span> },
          { key: 'd', label: 'Bought on', mobile: 'sub', render: (x) => fmtDate(x.date) },
          { key: 'a', label: 'Days', num: true, mobile: 'badge', render: (x) => <Badge tone={x.days > 15 ? 'warn' : 'muted'}>{x.days} days</Badge> },
          { key: 'p', label: 'Price', num: true, mobile: 'amount', render: (x) => inr(x.price) },
        ]} />
      </Card>
      <Card title="Sold this month">
        <DataTable rows={r.rows.map((x, i) => ({ ...x, id: i }))} empty="Nothing sold in this month" columns={[
          { key: 'n', label: 'Item', mobile: 'title', render: (x) => <span><b>{x.name}</b>{x.type === 'return' && <Badge tone="neg" className="ml-1.5">came back</Badge>}<span className="block text-[12px] text-muted">{x.serial}</span></span> },
          { key: 'd', label: 'Sold on', mobile: 'sub', render: (x) => fmtDate(x.date) },
          ...(mine.showProfit ? [{ key: 'p', label: 'Profit', num: true, mobile: 'amount', render: (x) => <Money v={x.profit} /> }] : []),
        ]} />
      </Card>
    </>
  );
}

export function StaffProfitPage() {
  const { user, S } = useStore();
  if (user.role === 'staff') return <MyReport />;
  return seesStaffProfit(user, S) ? <OwnerReport /> : <Empty text="Only Hawas sees this report. He can open it for the partners in Settings." />;
}
