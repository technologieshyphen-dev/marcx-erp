import { DownloadIcon, TrophyIcon } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Hint,
  Input,
  Modal,
  Money,
  PageHeader,
  PeriodChip,
  Segmented,
  Stat,
} from '../components/ui.jsx';
import { isOwnOnly } from '../lib/access.js';
import { fmtDate, inr } from '../lib/format.js';
import { downloadExcel } from '../lib/xlsx.js';
import { periodName, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { useOpenRef } from '../lib/openref.js';
export function PerformancePage() {
  const openRef = useOpenRef();
  let { c: e, user, month } = useStore();
  let [r, i] = useState('period');
  let a = e.pRange(month);
  let [o, s] = useState({
    from: a.start,
    to: a.end,
  });
  let [c, l] = useState(null);
  let u = r === 'period' ? month : r === 'range' ? o : null;
  let d = isOwnOnly(user, 'performance');
  let f = e.staffPerf(u).filter((e) => !e.st.office && (!d || e.st.id === user.staffId));
  let p = (e) => f.reduce((t, n) => t + n[e], 0);
  let m = f
    .slice()
    .sort((e, t) => t.profit - e.profit)
    .filter((e) => e.profit > 0)[0];
  let h = f.map((e) => ({
    name: e.st.name,
    Bought: e.bought,
    Sold: e.sold,
    Target: e.target ?? 0,
  }));
  let g =
    r === 'period'
      ? `${periodName(month)} · ${periodSpan(month, e.RULES)}`
      : r === 'range'
        ? `${fmtDate(o.from)} – ${fmtDate(o.to)}`
        : 'All time';
  return (
    <>
      <PageHeader
        title="Staff performance"
        sub={`What each person bought, what sold, what is still in the room, and the profit. ${g}`}
        actions={
          <Button
            variant="secondary"
            icon={DownloadIcon}
            onClick={() =>
              downloadExcel('marcx-staff-performance', [
                [
                  'Staff',
                  'Target',
                  'Bought',
                  'Bought value',
                  'Sold',
                  'Still to sell',
                  'Unsold value',
                  'Profit on sold',
                  'Avg days to sell',
                  'Incentive',
                ],
                ...f.map((e) => [
                  e.st.name,
                  e.target ?? '',
                  e.bought,
                  e.boughtVal,
                  e.sold,
                  e.unsold,
                  Math.round(e.unsoldVal),
                  Math.round(e.profit),
                  e.daysToSell.toFixed(1),
                  e.incentive ?? '',
                ]),
              ])
            }
          >
            Excel
          </Button>
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Segmented
          value={r}
          onChange={i}
          options={[
            ['period', 'Selected period'],
            ['range', 'Date range'],
            ['all', 'All time'],
          ]}
          className="sm:w-96"
        />
        {r === 'range' && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="From">
              <Input
                type="date"
                value={o.from}
                onChange={(e) =>
                  s({
                    ...o,
                    from: e.target.value,
                  })
                }
              />
            </Field>
            <Field label="To">
              <Input
                type="date"
                value={o.to}
                onChange={(e) =>
                  s({
                    ...o,
                    to: e.target.value,
                  })
                }
              />
            </Field>
          </div>
        )}
      </div>
      {r === 'period' && <PeriodChip />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Items bought" value={p('bought')} sub={inr(p('boughtVal'))} />
        <Stat label="Sold" value={p('sold')} tone="ok" />
        <Stat label="Still in the room" value={p('unsold')} sub={inr(p('unsoldVal'))} tone="accent" />
        <Stat
          label="Top profit"
          value={m ? m.st.name : '—'}
          sub={m ? inr(m.profit) : ''}
          icon={TrophyIcon}
          tone="brand"
        />
      </div>
      <Card title="Bought vs sold vs target" sub="Tap a name in the table for every unit">
        <div className="h-[260px] w-full">
          <ResponsiveContainer>
            <BarChart
              data={h}
              margin={{
                top: 8,
                right: 4,
                left: -16,
                bottom: 0,
              }}
              barGap={3}
            >
              <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
              <XAxis
                dataKey="name"
                tickLine={false}
                axisLine={false}
                tick={{
                  fill: 'rgb(var(--muted))',
                  fontSize: 12,
                }}
              />
              <YAxis
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                tick={{
                  fill: 'rgb(var(--muted))',
                  fontSize: 11,
                }}
              />
              <Tooltip
                cursor={{
                  fill: 'rgb(var(--brand) / .06)',
                }}
                contentStyle={{
                  borderRadius: 12,
                  border: '1px solid rgb(var(--line))',
                  background: 'rgb(var(--surface))',
                  fontSize: 12,
                }}
              />
              <Legend
                wrapperStyle={{
                  fontSize: 12,
                }}
              />
              <Bar dataKey="Bought" fill="rgb(var(--brand))" radius={[6, 6, 0, 0]} maxBarSize={26} />
              <Bar dataKey="Sold" fill="rgb(var(--ok))" radius={[6, 6, 0, 0]} maxBarSize={26} />
              {r === 'period' && (
                <Bar dataKey="Target" fill="rgb(var(--accent) / .55)" radius={[6, 6, 0, 0]} maxBarSize={26} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card>
        <DataTable
            exportName="staff-performance"
          rows={f}
          rowKey={(e) => e.st.id}
          onRow={(e) => l(e)}
          columns={[
            {
              key: 'n',
              label: 'Staff',
              mobile: 'title',
              render: (e) => <b>{e.st.name}</b>,
            },
            ...(r === 'period'
              ? [
                  {
                    key: 'tg',
                    label: 'Target',
                    num: true,
                    render: (e) => (
                      <span className={e.bought >= e.target ? 'font-bold text-pos' : ''}>
                        {e.bought}/{e.target}
                      </span>
                    ),
                  },
                ]
              : []),
            {
              key: 'b',
              label: 'Bought',
              num: true,
              mobile: 'sub',
              render: (e) => `${e.bought} · ${inr(e.boughtVal)}`,
            },
            {
              key: 's',
              label: 'Sold',
              num: true,
              render: (e) => e.sold,
            },
            {
              key: 'u',
              label: 'Still to sell',
              num: true,
              render: (e) => <span className={e.unsold ? 'font-bold text-warn' : ''}>{e.unsold}</span>,
            },
            {
              key: 'dt',
              label: 'Avg days to sell',
              num: true,
              render: (e) => (e.sold ? e.daysToSell.toFixed(1) : '—'),
            },
            {
              key: 'm',
              label: 'Margin %',
              num: true,
              render: (e) => (e.sold && Number.isFinite(e.marginPct) ? `${e.marginPct.toFixed(1)}%` : '—'),
            },
            ...(r === 'period'
              ? [
                  {
                    key: 'i',
                    label: 'Incentive',
                    num: true,
                    render: (e) => (e.incentive ? inr(e.incentive) : '—'),
                  },
                ]
              : []),
            {
              key: 'p',
              label: 'Profit on sold',
              num: true,
              mobile: 'amount',
              render: (e) => <Money v={e.profit} />,
            },
          ]}
        />
        <Hint className="mt-3">
          Counts by purchase date in the period (6th → 5th). A unit bought on 3 Jan 2027 belongs to December
          2026.
        </Hint>
      </Card>
      {c && (
        <Modal open wide onClose={() => l(null)} title={`${c.st.name} · units`} sub={g}>
          <DataTable
            exportName={`units-${c.st.name}`}
            dense
            rows={c.units}
            rowKey={(e) => e.id}
            onRow={(e) => openRef(e.id)}
            columns={[
              {
                key: 'i',
                label: 'Item',
                mobile: 'title',
                render: (t) => (
                  <div>
                    <b>{e.uname(t)}</b>
                    <div className="font-mono text-[11px] text-muted">
                      {t.sku}
                      {' · '}
                      {t.serial}
                    </div>
                  </div>
                ),
              },
              {
                key: 'b',
                label: 'Bought',
                mobile: 'sub',
                render: (t) => fmtDate(e.P(t.pb).date),
              },
              {
                key: 'c',
                label: 'Cost',
                num: true,
                render: (t) => inr(e.unitCost(t)),
              },
              {
                key: 'st',
                label: 'Status',
                mobile: 'badge',
                render: (t) => (
                  <Badge tone={t.status === 'sold' ? 'ok' : 'warn'}>
                    {t.status === 'sold' ? `Sold ${fmtDate(e.SL(t.sale)?.date)}` : 'In room'}
                  </Badge>
                ),
              },
              {
                key: 'p',
                label: 'Profit',
                num: true,
                mobile: 'amount',
                render: (e) => {
                  let t = c.soldList.find((t) => t.u.id === e.id);
                  return t ? <Money v={t.profit} /> : '—';
                },
              },
            ]}
          />
        </Modal>
      )}
    </>
  );
}
