import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { MoneyTabs } from '../components/moneyTabs.jsx';
import { Badge, Button, Card, DataTable, Field, Input, PageHeader, SearchInput, Select, Stat, cx } from '../components/ui.jsx';
import { seesCost } from '../lib/access.js';
import { TODAY, addDays, clock, fmtDate, inr } from '../lib/format.js';
import { textMatch } from '../lib/hooks.js';
import { MOVE_TYPES } from '../lib/moves.js';
import { periodShort } from '../lib/periods.js';
import { useStore } from '../store.jsx';

const TONE = { sale: 'ok', receipt: 'ok', purchase: 'brand', payment: 'warn', expense: 'neg', saleExp: 'neg', repair: 'neg', credit: 'warn', creditBack: 'ok', advance: 'warn', salary: 'warn', invest: 'accent', withdraw: 'accent', drawing: 'accent', profitPaid: 'accent', income: 'ok' };
const STEP = 100;
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);

/** "Today": every money movement of a day in the order of time. "All transactions": every entry of any day, with filters. */
export function TodayPage() {
  const { c, S, user } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const all = params.get('v') === 'all';
  const day = params.get('d') && params.get('d') <= TODAY ? params.get('d') : TODAY;
  const get = (k) => params.get(k) || '';
  const [q, setQ] = useState(get('q'));
  const [show, setShow] = useState(STEP);
  const put = (patch) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
    setShow(STEP);
  };
  const f = { from: get('from'), to: get('to'), type: get('type'), person: get('person'), acct: get('acct'), staff: get('staff'), by: get('by') };
  const rows = useMemo(() => {
    const list = all ? c.moves({ from: f.from || '', to: f.to || '9999-12-31' }) : c.moves({ from: day, to: day }).filter((r) => r.type !== 'opening');
    const kinds = { cash: 'Cash', bank: 'Bank', upi: 'UPI' };
    return list
      .filter((r) => !f.type || r.type === f.type || (f.type === 'in' && r.inn > 0) || (f.type === 'out' && r.out > 0))
      .filter((r) => !f.person || r.person === f.person)
      .filter((r) => !f.acct || (kinds[f.acct] ? r.how === kinds[f.acct] : r.acctId === f.acct))
      .filter((r) => !f.staff || r.staff === f.staff)
      .filter((r) => !f.by || r.by === f.by)
      .filter((r) => !all || textMatch(q, [r.person, r.phone, r.no, r.ref, r.desc, Math.round(r.inn || r.out || r.bill), MOVE_TYPES[r.type]]))
      .sort((a, b) => (all ? b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') : (a.time || '').localeCompare(b.time || '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, all, day, q, params]);
  const inn = sum(rows, (r) => (r.type === 'transfer' ? 0 : r.inn));
  const out = sum(rows, (r) => (r.type === 'transfer' ? 0 : r.out));
  const everything = useMemo(() => c.moves(), [c]);
  const people = useMemo(() => [...new Set(everything.map((r) => r.person).filter(Boolean))].sort(), [everything]);
  const makers = useMemo(() => [...new Set(everything.map((r) => r.by).filter(Boolean))].sort(), [everything]);
  const visible = rows.slice(0, all ? show : 1000);
  const columns = [
    ...(all ? [{ key: 'date', label: 'Date', mobile: 'sub', render: (r) => <span className="whitespace-nowrap">{fmtDate(r.date)}</span> }] : []),
    { key: 'time', label: 'Time', mobile: 'sub', render: (r) => (clock(r.time) ? <span className="num whitespace-nowrap">{clock(r.time)}</span> : '') },
    { key: 'type', label: 'Type', mobile: 'badge', render: (r) => <Badge tone={TONE[r.type] || 'muted'}>{MOVE_TYPES[r.type]}</Badge> },
    { key: 'person', label: 'Who / what', mobile: 'title', render: (r) => <span><b>{r.person || r.desc}</b>{r.person && r.desc && <span className="block text-[12px] text-muted">{r.on ? `for ${r.on}` : r.desc}</span>}</span> },
    { key: 'inn', label: 'In', num: true, mobile: 'none', render: (r) => (r.inn ? <b className="text-pos">{inr(r.inn)}</b> : '') },
    { key: 'out', label: 'Out', num: true, mobile: 'none', render: (r) => (r.out ? <b className="text-neg">{inr(r.out)}</b> : '') },
    { key: 'bill', label: 'Bill value', num: true, mobile: 'none', render: (r) => (r.bill ? <span className="text-muted">{inr(r.bill)}</span> : '') },
    { key: 'acct', label: 'Account', render: (r) => r.acct },
    ...(all ? [{ key: 'bal', label: 'Account balance', num: true, render: (r) => (r.bal == null ? '' : inr(r.bal)) }] : []),
    { key: 'no', label: 'No.', num: true, render: (r) => <span className="whitespace-nowrap font-semibold text-brand">{r.no}</span> },
    { key: 'by', label: 'Entered by', render: (r) => r.by },
    { key: 'amount', label: '', mobile: 'amount', className: 'hidden', render: (r) => (r.inn ? <span className="text-pos">+ {inr(r.inn)}</span> : r.out ? <span className="text-neg">− {inr(r.out)}</span> : <span className="text-muted">{inr(r.bill)}</span>) },
  ];
  const exportRows = () => [
    ['Date', 'Time', 'Type', 'Person', 'For', 'In', 'Out', 'Bill value', 'Account', 'Cash / bank / UPI', 'Balance of that account', 'Entry number', 'Entered by'],
    ...rows.map((r) => [r.date, r.time, MOVE_TYPES[r.type], r.person, r.on || r.desc, r.inn || '', r.out || '', r.bill || '', r.acct, r.how, r.bal ?? '', r.no, r.by]),
  ];
  return (
    <>
      <PageHeader title={all ? 'All transactions' : day === TODAY ? 'Today' : fmtDate(day)} ml={all ? 'Ella idapaadukalum' : 'Innathe idapaadukal'} sub={all ? 'Every entry of every day in one list. Tap a line to open the entry.' : 'Everything that happened on this day, in the order of time.'} />
      <MoneyTabs value={all ? 'all' : 'today'} />
      {all ? (
        <Card>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Field label="From">
              <Input type="date" max={TODAY} value={f.from} onChange={(e) => put({ from: e.target.value })} />
            </Field>
            <Field label="Till">
              <Input type="date" max={TODAY} value={f.to} onChange={(e) => put({ to: e.target.value })} />
            </Field>
            <Field label="Type">
              <Select value={f.type} onChange={(e) => put({ type: e.target.value })} options={[['', 'All types'], ['in', 'All money in'], ['out', 'All money out'], ...Object.entries(MOVE_TYPES)]} />
            </Field>
            <Field label="Person">
              <Select value={f.person} onChange={(e) => put({ person: e.target.value })} options={[['', 'Everybody'], ...people]} />
            </Field>
            <Field label="Account">
              <Select value={f.acct} onChange={(e) => put({ acct: e.target.value })} options={[['', 'All accounts'], ['cash', 'Cash only'], ['bank', 'Bank only'], ['upi', 'UPI only'], ...c.money().accounts.map((a) => [a.id, a.label])]} />
            </Field>
            <Field label="Staff">
              <Select value={f.staff} onChange={(e) => put({ staff: e.target.value })} options={[['', 'All staff'], ...S.staff.map((s) => [s.id, s.name])]} />
            </Field>
            <Field label="Entered by">
              <Select value={f.by} onChange={(e) => put({ by: e.target.value })} options={[['', 'Anybody'], ...makers]} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={(v) => (setQ(v), setShow(STEP))} placeholder="Name, phone, bill number, amount" className="min-w-[220px] flex-1" />
            {c.months().slice(-3).reverse().map((m) => (
              <Button key={m} size="sm" variant={f.from === c.pRange(m).start ? 'soft' : 'secondary'} onClick={() => put({ from: c.pRange(m).start, to: c.pRange(m).end < TODAY ? c.pRange(m).end : TODAY })}>
                {periodShort(m)}
              </Button>
            ))}
            {(q || Object.values(f).some(Boolean)) && (
              <Button size="sm" variant="ghost" onClick={() => (setQ(''), setParams({ v: 'all' }, { replace: true }))}>
                Clear
              </Button>
            )}
          </div>
        </Card>
      ) : (
        <div className="flex items-end gap-2">
          <Button variant="secondary" size="icon" icon={ChevronLeftIcon} aria-label="Day before" onClick={() => put({ d: addDays(day, -1) })} />
          <Field label="Day" className="w-[170px]">
            <Input type="date" max={TODAY} value={day} onChange={(e) => put({ d: e.target.value === TODAY ? '' : e.target.value })} />
          </Field>
          <Button variant="secondary" size="icon" icon={ChevronRightIcon} aria-label="Day after" disabled={day >= TODAY} onClick={() => put({ d: addDays(day, 1) >= TODAY ? '' : addDays(day, 1) })} />
          {day !== TODAY && (
            <Button variant="ghost" onClick={() => put({ d: '' })}>
              Today
            </Button>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Money in" value={inr(inn)} tone="ok" valueTone="text-pos" onClick={() => put({ v: all ? 'all' : '', type: f.type === 'in' ? '' : 'in' })} />
        <Stat label="Money out" value={inr(out)} tone="neg" valueTone="text-neg" onClick={() => put({ v: all ? 'all' : '', type: f.type === 'out' ? '' : 'out' })} />
        <Stat className="col-span-2 sm:col-span-1" label="In minus out" value={`${inn - out < 0 ? '− ' : ''}${inr(Math.abs(inn - out))}`} valueTone={cx(inn - out < 0 && 'text-neg')} onClick={() => nav('/banking')} />
      </div>
      <Card>
        <DataTable exportName={all ? 'all-transactions' : `transactions-${day}`} exportRows={exportRows} rows={visible} rowKey={(r) => r.key} onRow={(r) => r.go && nav(r.go)} empty={all ? 'Nothing fits these filters' : 'Nothing was entered on this day'} columns={seesCost(user) ? columns : columns.filter((x) => x.key !== 'bill')} />
        {all && rows.length > show && (
          <Button variant="secondary" className="mt-3 w-full" onClick={() => setShow(show + 300)}>
            Show more ({rows.length - show} left)
          </Button>
        )}
      </Card>
    </>
  );
}
