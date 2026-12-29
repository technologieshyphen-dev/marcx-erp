// Reports page: every report of a month or of any days, two months side by side, the reports saved in Google Drive.
import { CloudUploadIcon, DownloadIcon, ExternalLinkIcon, FileSpreadsheetIcon, FileTextIcon, MessageCircleIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { can, isAdmin } from '../lib/access.js';
import { TODAY, fmtDate, fmtDateTime, inr } from '../lib/format.js';
import { REPORTS, buildReports, compareMonths, reportRange } from '../lib/monthreport.js';
import { refPath } from '../lib/openref.js';
import { periodName, periodShort, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { api } from '../sync/client.js';
import { downloadReport } from './reportFiles.jsx';
import { Badge, Button, Callout, Card, DataTable, Empty, Field, Input, Select, cx } from './ui.jsx';

/** The page behind each report. */
const PAGE = { profit: '/profit', total: '/profit?t=total', sales: '/sales', items: '/sales', purchases: '/purchases', stock: '/stock', expenses: '/expenses', payroll: '/payroll', receipts: '/receipts', dealers: '/dues', payments: '/payments', sellers: '/dues?f=sellers', credit: '/credit', capital: '/investors', cash: '/banking', gst: '/gst', staff: '/staff-profit', attendance: '/attendance' };
const NEEDS = { profit: 'partners', total: 'partners', capital: 'partners', staff: 'staffprofit', payroll: 'payroll', attendance: 'attendance', credit: 'credit' };
/** Reports this login may open. */
export const reportsFor = (user, S) => Object.keys(REPORTS).filter((id) => can(user, NEEDS[id] || 'reports') && (id !== 'staff' || user.role === 'owner' || (user.role === 'admin' && S.settings.staffProfitPartners)));

/** The month or the days a report is for. value: '2026-12' or { from, to } */
export function WhenPicker({ value, onChange }) {
  const { c } = useStore();
  const days = typeof value === 'object';
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Month" className="w-full sm:w-72">
        <Select value={days ? 'days' : value} onChange={(e) => onChange(e.target.value === 'days' ? { from: c.pRange(c.curPeriod()).start, to: TODAY } : e.target.value)} options={[...c.months().slice().reverse().map((m) => [m, `${periodName(m)} (${periodSpan(m, c.RULES)})`]), ['days', 'From … to …']]} />
      </Field>
      {days && (
        <>
          <Field label="From">
            <Input type="date" max={value.to} value={value.from} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
          </Field>
          <Field label="Till">
            <Input type="date" min={value.from} max={TODAY} value={value.to} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
          </Field>
        </>
      )}
    </div>
  );
}

const cell = (v, money) => {
  if (v === '' || v == null) return '';
  if (typeof v === 'number') return money ? inr(v) : v.toLocaleString('en-IN');
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v;
};
const COUNTS = new Set(['Days', 'Target', 'Bought', 'Sold', 'Still to buy', 'To sell', 'Present', 'Half days', 'Leave', 'Absent', 'Holidays', 'Weekly off']);

export function ReportTable({ r }) {
  const { S, user } = useStore();
  const nav = useNavigate();
  const right = new Set(r.right || []);
  const strong = new Set(r.strong || []);
  const go = (row) => row.map((x) => (typeof x === 'string' && x.length > 2 ? refPath(S, user, x) : '')).find(Boolean);
  if (!r.rows.length) return <Empty text="Nothing in these days" />;
  return (
    <div className="scroll-thin overflow-x-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-surface2 text-left">
            {r.head.map((h, i) => (
              <th key={h + i} className={cx('whitespace-nowrap px-3 py-2.5 font-semibold text-muted', right.has(i) && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.rows.map((row, n) => {
            const to = go(row);
            return (
              <tr key={n} className={cx('border-t border-line align-top', strong.has(row[0]) && 'bg-surface2/60 font-bold', to && 'cursor-pointer hover:bg-brand-soft/40')} onClick={to ? () => nav(to) : undefined}>
                {row.map((v, i) => (
                  <td key={i} className={cx('px-3 py-2.5', right.has(i) ? 'num whitespace-nowrap text-right' : /^(\d{4}-\d{2}-\d{2}|[A-Z]{2,5}[-/][\d/-]+)$/.test(v) ? 'whitespace-nowrap' : 'min-w-[84px]', typeof v === 'number' && v < 0 && 'text-neg')}>
                    {i === 0 && to ? (
                      <button type="button" className="text-left font-semibold text-brand" onClick={(e) => (e.stopPropagation(), nav(to))}>
                        {cell(v, right.has(i))}
                      </button>
                    ) : (
                      cell(v, right.has(i) && !COUNTS.has(r.head[i]))
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {r.foot && (
          <tfoot>
            <tr className="border-t-2 border-line bg-surface2 font-bold">
              {r.foot.map((v, i) => (
                <td key={i} className={cx('px-3 py-2.5', right.has(i) && 'num whitespace-nowrap text-right')}>
                  {cell(v, right.has(i) && !COUNTS.has(r.head[i]))}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

const shareText = (S, name, entry) => `${S.settings.company}: ${name} report\n${entry?.folder || entry?.files?.map((f) => f.link).filter(Boolean).join('\n') || ''}`;

/** Every report, month by month or for any days, and the whole month in one PDF and one Excel file. */
export function MonthReport({ onSaved }) {
  const { S, c, user, month, setMonth, toast } = useStore();
  const nav = useNavigate();
  const [when, setWhen] = useState(month);
  const [id, setId] = useState('profit');
  const [busy, setBusy] = useState('');
  const mine = reportsFor(user, S);
  const shown = mine.includes(id) ? id : mine[0];
  const key = JSON.stringify([when, shown]);
  const report = useMemo(() => {
    try {
      return buildReports(S, when, [shown])[0];
    } catch (e) {
      return { title: REPORTS[shown], head: ['Report'], rows: [], error: e.message };
    }
  }, [S, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const range = reportRange(S, when);
  const set = (w) => {
    setWhen(w);
    if (typeof w === 'string') setMonth(w);
  };
  const files = can(user, 'gst', 'full');
  const get = async (kind, only) => {
    setBusy(kind + (only ? 1 : ''));
    try {
      await downloadReport({ ...(typeof when === 'string' ? { period: when } : when), kind, ...(only ? { only } : {}) });
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  const save = async () => {
    setBusy('save');
    try {
      await api.saveReport(when);
      toast(`${periodName(when)} report saved to Drive`);
      onSaved?.();
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <Card data-noprint>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <WhenPicker value={when} onChange={set} />
          {files && (
            <div className="flex flex-wrap gap-2">
              <Button icon={FileTextIcon} disabled={!!busy} onClick={() => get('pdf')}>
                {busy === 'pdf' ? 'Making…' : 'Month report PDF'}
              </Button>
              <Button variant="secondary" icon={FileSpreadsheetIcon} disabled={!!busy} onClick={() => get('xlsx')}>
                {busy === 'xlsx' ? 'Making…' : 'Month report Excel'}
              </Button>
              {isAdmin(user) && typeof when === 'string' && (
                <Button variant="secondary" icon={CloudUploadIcon} disabled={!!busy} onClick={save}>
                  {busy === 'save' ? 'Saving to Drive…' : 'Save report now'}
                </Button>
              )}
            </div>
          )}
        </div>
      </Card>
      <div className="grid items-start gap-5 lg:grid-cols-[230px_1fr]">
        <nav aria-label="Reports" data-noprint className="scroll-thin flex gap-2 overflow-x-auto lg:flex-col lg:gap-0.5 lg:rounded-2xl lg:border lg:border-line lg:bg-surface lg:p-2 lg:shadow-card">
          {mine.map((x) => (
            <button key={x} type="button" aria-current={x === shown || undefined} onClick={() => setId(x)} className={cx('min-h-10 shrink-0 whitespace-nowrap rounded-xl px-3.5 text-left text-[13.5px] font-semibold lg:whitespace-normal', x === shown ? 'bg-brand text-brand-ink' : 'border border-line bg-surface text-ink/80 hover:bg-brand-soft/50 lg:border-0')}>
              {REPORTS[x]}
            </button>
          ))}
        </nav>
        <Card
          title={report.title}
          sub={`${range.name}${report.sub && report.sub !== range.name ? `. ${report.sub}` : ''}`}
          className="print-area min-w-0"
          actions={
            <span className="flex flex-wrap gap-2" data-noprint>
              {files && (
                <>
                  <Button size="sm" variant="secondary" icon={DownloadIcon} disabled={!!busy} onClick={() => get('xlsx', [shown])}>
                    Excel
                  </Button>
                  <Button size="sm" variant="secondary" icon={DownloadIcon} disabled={!!busy} onClick={() => get('pdf', [shown])}>
                    PDF
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" iconRight={ExternalLinkIcon} onClick={() => nav(PAGE[shown])}>
                Open the page
              </Button>
            </span>
          }
        >
          {report.error ? <Callout tone="neg">{report.error}</Callout> : <ReportTable r={report} />}
        </Card>
      </div>
      {c.months().length < 2 && <p className="text-[12.5px] text-muted">Months before {periodName(c.months()[0])} are not in this system.</p>}
    </>
  );
}

export function CompareMonths() {
  const { S, c } = useStore();
  const months = c.months();
  const [a, setA] = useState(months.at(-2) || months[0]);
  const [b, setB] = useState(months.at(-1));
  const rows = useMemo(() => compareMonths(S, a, b), [S, a, b]);
  const show = (r, v) => (r.count ? v : `${v < 0 ? '− ' : ''}${inr(Math.abs(v))}`);
  const list = months.slice().reverse().map((m) => [m, periodName(m)]);
  return (
    <Card title="Two months side by side">
      <div className="mb-4 grid grid-cols-2 gap-3 sm:w-96">
        <Field label="Month">
          <Select value={a} onChange={(e) => setA(e.target.value)} options={list} />
        </Field>
        <Field label="And month">
          <Select value={b} onChange={(e) => setB(e.target.value)} options={list} />
        </Field>
      </div>
      {months.length < 2 && (
        <div className="mb-3">
          <Callout>There is only one month in the books so far. From next month on you see both here.</Callout>
        </div>
      )}
      <DataTable
        exportName={`compare-${a}-${b}`}
        rows={rows}
        rowKey={(r) => r.label}
        columns={[
          { key: 'l', label: '', mobile: 'title', render: (r) => <b>{r.label}</b> },
          { key: 'a', label: periodShort(a), num: true, render: (r) => show(r, r.a) },
          { key: 'b', label: periodShort(b), num: true, render: (r) => show(r, r.b) },
          { key: 'd', label: 'Difference', num: true, mobile: 'amount', render: (r) => <span className={cx(Math.abs(r.diff) < 0.5 && 'text-muted')}>{r.diff > 0 ? '+ ' : ''}{show(r, r.diff)}</span> },
        ]}
      />
    </Card>
  );
}

/** The files saved in Google Drive, month by month. */
export function SavedReports() {
  const { S, c, user, toast } = useStore();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState('');
  const load = () =>
    api
      .reports()
      .then((r) => setList(r.reports))
      .catch((e) => (setList([]), toast(e.message, 'neg')));
  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (period) => {
    setBusy(period);
    try {
      await api.saveReport(period);
      toast(`${periodName(period)} report saved to Drive`);
    } catch (e) {
      toast(e.message, 'neg');
    }
    await load();
    setBusy('');
  };
  if (!list) return <Card title="Saved reports">Loading…</Card>;
  const all = [...new Set([...c.months(), ...list.map((x) => x.period)])].sort().reverse();
  return (
    <Card title="Reports saved in Google Drive" sub="Saved by itself when a month is over. You can save again at any time: the files of that month are replaced.">
      <ul className="divide-y divide-line rounded-xl border border-line">
        {all.map((p) => {
          const x = list.find((r) => r.period === p);
          return (
            <li key={p} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
              <span className="min-w-[180px] flex-1">
                <b className="block text-[14.5px]">{periodName(p)}</b>
                <span className="block text-[12.5px] text-muted">{x ? `${x.ok ? 'Saved' : 'Tried'} ${fmtDateTime(x.at)} by ${x.by}` : p === c.curPeriod() ? 'The month is still running' : 'Not saved yet'}</span>
                {(x?.error || x?.lastError) && <span className="block text-[12.5px] font-semibold text-neg">{x.error || `Last try failed: ${x.lastError}`}</span>}
              </span>
              {x && !x.ok && <Badge tone="neg">Not saved</Badge>}
              <span className="flex flex-wrap gap-2">
                {x?.files?.map((f) => (
                  <a key={f.id} href={f.link} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] font-semibold hover:border-brand/40 hover:text-brand">
                    {/pdf$/.test(f.name) ? 'PDF' : /xlsx$/.test(f.name) ? 'Excel' : 'Backup'} <ExternalLinkIcon className="h-3.5 w-3.5" />
                  </a>
                ))}
                {x?.ok && (
                  <a href={`https://wa.me/?text=${encodeURIComponent(shareText(S, x.name, x))}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] font-semibold hover:border-brand/40 hover:text-brand">
                    <MessageCircleIcon className="h-4 w-4" /> WhatsApp
                  </a>
                )}
                {isAdmin(user) && (
                  <Button size="sm" className="min-h-10" variant={x?.ok ? 'ghost' : 'primary'} disabled={!!busy} onClick={() => save(p)}>
                    {busy === p ? 'Saving…' : x?.ok ? 'Save again' : 'Save report now'}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
