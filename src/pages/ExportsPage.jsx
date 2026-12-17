import { FileSpreadsheetIcon } from 'lucide-react';
import { useState } from 'react';
import { Button, Callout, Card, Field, Input, PageHeader, Segmented, Select, Toggle } from '../components/ui.jsx';
import { teamsOf } from '../lib/access.js';
import { buildSheets } from '../lib/exportAll.js';
import { TODAY } from '../lib/format.js';
import { periodShort, periodSpan } from '../lib/periods.js';
import { downloadXlsx } from '../lib/xlsx.js';
import { useStore } from '../store.jsx';

export function ExportsPage() {
  const { c, S, month, toast } = useStore();
  const periods = [...new Set([...c.months(), month])].sort().reverse();
  const [mode, setMode] = useState('period');
  const [period, setPeriod] = useState(month);
  const [from, setFrom] = useState(c.pRange(month).start);
  const [to, setTo] = useState(TODAY);
  const [f, setF] = useState({ staff: '', team: '', party: '', status: '' });
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const range = mode === 'period' ? c.pRange(period) : { start: from, end: to };
  const preview = buildSheets(c, S, { from: range.start, to: range.end, ...f });
  const chosen = picked || Object.fromEntries(preview.map((s) => [s.name, true]));
  const run = async () => {
    setBusy(true);
    try {
      const sheets = preview.filter((s) => chosen[s.name]);
      await downloadXlsx(`marcx-${mode === 'period' ? period : `${range.start}_${range.end}`}-all`, sheets);
      toast(`Excel with ${sheets.length} sheets downloaded`);
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader title="Bulk export" sub="One Excel file with a sheet per module, for a 6th → 5th period or any dates. Every list also has its own Excel / CSV button." />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Card title="What to export">
          <div className="grid gap-3">
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                ['period', 'Accounting period'],
                ['dates', 'Custom dates'],
              ]}
            />
            {mode === 'period' ? (
              <Field label="Period">
                <Select value={period} onChange={(e) => setPeriod(e.target.value)} options={periods.map((p) => [p, `${periodShort(p)} · ${periodSpan(p, c.RULES)}`])} />
              </Field>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field label="From">
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label="To">
                  <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </Field>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Staff">
                <Select value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })} options={[['', 'Everyone'], ...S.staff.map((s) => [s.id, s.name])]} />
              </Field>
              <Field label="Team">
                <Select value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })} options={[['', 'All teams'], ...teamsOf(S.settings).map((t) => [t.id, t.name])]} />
              </Field>
              <Field label="Party">
                <Select value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} options={[['', 'All parties'], ...S.contacts.map((k) => [k.id, `${k.name} · ${k.phone}`])]} />
              </Field>
              <Field label="Status">
                <Select
                  value={f.status}
                  onChange={(e) => setF({ ...f, status: e.target.value })}
                  options={[
                    ['', 'Any'],
                    ['confirmed', 'Confirmed'],
                    ['shipped', 'Shipped'],
                    ['delivered', 'Delivered'],
                    ['ordered', 'Not received (bills)'],
                    ['received', 'Received (bills)'],
                    ['cancelled', 'Cancelled'],
                  ]}
                />
              </Field>
            </div>
            <Button icon={FileSpreadsheetIcon} disabled={busy} onClick={run}>
              {busy ? 'Building the file…' : 'Export all to Excel'}
            </Button>
          </div>
        </Card>
        <Card title="Sheets" sub={`${range.start} → ${range.end}`}>
          <div className="grid gap-2 sm:grid-cols-2">
            {preview.map((s) => (
              <Toggle key={s.name} checked={!!chosen[s.name]} onChange={(v) => setPicked({ ...chosen, [s.name]: v })} label={s.name} hint={`${s.rows.length - 1} rows`} />
            ))}
          </div>
        </Card>
      </div>
      <div className="mt-4">
        <Callout>Good habit: export the closed period every month and keep the file as a backup. The Drive folder also keeps an always-up-to-date Excel copy of the whole book.</Callout>
      </div>
    </>
  );
}
