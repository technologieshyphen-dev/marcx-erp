// Settings → Storage & backup: how full Google Drive is, the backups list, download and restore test.
import { CheckIcon, CloudIcon, DownloadIcon, FolderIcon, RefreshCwIcon, ShieldCheckIcon, XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fmtDateTime } from '../lib/format.js';
import { periodName, shiftPeriod } from '../lib/periods.js';
import { api, downloadBackup } from '../sync/client.js';
import { useStore } from '../store.jsx';
import { Badge, Button, Callout, Card, DataTable, DefList, Hint, Select, Sheet, cx } from './ui.jsx';

export const size = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(n ? 1 : 0, Math.round(n / 1024))} KB`);
const BAR = { ok: 'bg-ok', yellow: 'bg-warn', red: 'bg-neg', stop: 'bg-neg' };

const FOLDERS = [
  ['Live', 'today’s data and the Excel copy “MARCX ERP Data.xlsx”'],
  ['Periods › 2026-12 (06 Dec 2026 - 05 Jan 2027)', 'one folder per month, with:'],
  ['   Purchases', 'a folder per bill: original bill, warranty, photos, checklist, voucher PDF'],
  ['   Sales', 'a folder per bill: invoice and challan PDF'],
  ['   Receipts', 'a folder per receipt: payment screenshot and receipt PDF'],
  ['   Returns · Expenses', 'credit notes and returns · expense bills'],
  ['   Backup', 'the month’s Excel and full backup'],
  ['KYC (private)', 'a folder per seller: covered Aadhaar, PAN'],
  ['Backups › Daily', 'every night, the last 30 days'],
  ['Backups › Before the start', 'the trial entries from before the real business, with their files'],
];

export function StorageCard() {
  const { S, c, toast, loadSystem, mode, health, confirm } = useStore();
  const [st, setSt] = useState(null);
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState('');
  const [test, setTest] = useState(null);
  const [older, setOlder] = useState(null); // progress while older files are being arranged
  const [month, setMonth] = useState(() => shiftPeriod(c.curPeriod(), 0));
  const load = async () => {
    try {
      const [a, b] = await Promise.all([api.storage(), api.backups()]);
      setSt(a);
      setList(b);
    } catch (e) {
      toast(e.message, 'neg');
    }
  };
  useEffect(() => {
    if (mode === 'server') load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const run = async (key, fn, done) => {
    setBusy(key);
    try {
      const r = await fn();
      if (done) toast(done);
      await load();
      loadSystem();
      return r;
    } catch (e) {
      toast(e.message, 'neg');
    } finally {
      setBusy('');
    }
  };
  // Older files go into the month folders in parts of half a minute; asked again until nothing is left.
  const arrange = () =>
    run('arrange', async () => {
      let done = 0;
      for (let i = 0; i < 40; i++) {
        const r = await api.arrange();
        if (r.busy) {
          await new Promise((ok) => setTimeout(ok, 6000));
          continue;
        }
        done += r.done;
        setOlder({ done, left: r.left });
        if (!r.left) break;
        if (!r.done) throw Error(r.error || 'Google Drive did not answer. Try again in a few minutes.');
      }
      setOlder(null);
    }, 'Older files are in their month folders');
  const rows = list?.backups || [];
  // E-mail goes by itself; WhatsApp needs one tap, because the app has no WhatsApp Business account.
  const admins = S.users.filter((u) => u.active && !u.deleted && ['owner', 'admin'].includes(u.role) && u.phone);
  const tell = st && ['red', 'stop'].includes(st.level) && admins.length > 0 && (
    <span className="mt-2 flex flex-wrap gap-2">
      {admins.map((u) => (
        <a key={u.id} href={`https://wa.me/${String(u.phone).replace(/^\+/, '').replace(/^(?=\d{10}$)/, '91')}?text=${encodeURIComponent(`${S.settings.brand || 'MARCX'}: Google Drive is ${st.pct}% full (${size(st.used)} of ${size(st.limit)}). At 98% new photos and PDFs stop. Please free some space.`)}`} target="_blank" rel="noreferrer">
          <Button size="sm" variant="secondary">WhatsApp {u.name.split(' ')[0]}</Button>
        </a>
      ))}
    </span>
  );
  const tested = (id) => (list?.tests || []).find((t) => t.id === id);
  return (
    <div id="storage" className="scroll-mt-36 sm:scroll-mt-24">
      <Card
        title="Storage & backup"
        sub={`Google Drive of ${st?.account || health?.googleAccount || 'the company'} · 15 GB is shared with its Gmail and Photos`}
        icon={CloudIcon}
        actions={
          <Button size="sm" variant="secondary" icon={RefreshCwIcon} disabled={!!busy} onClick={() => run('load', async () => null)}>
            Refresh
          </Button>
        }
      >
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 lg:grid-cols-2">
            {st ? (
              <>
              <div className="flex flex-col gap-3">
                <div>
                  <div className="flex items-baseline justify-between gap-3">
                    <b className="num font-display text-[24px]">{st.pct}% full</b>
                    <span className="num text-[13px] text-muted">
                      {size(st.used)} of {st.limit ? size(st.limit) : 'unlimited'}
                    </span>
                  </div>
                  <div className="relative mt-2 h-3.5 overflow-hidden rounded-full bg-surface2 ring-1 ring-line" role="meter" aria-valuenow={st.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Google Drive space used">
                    <div className={cx('h-full rounded-full', BAR[st.level])} style={{ width: `${Math.min(100, Math.max(1, st.pct))}%` }} />
                    <span aria-hidden className="absolute inset-y-0 left-[80%] w-px bg-ink/40" />
                    <span aria-hidden className="absolute inset-y-0 left-[95%] w-px bg-ink/40" />
                  </div>
                </div>
                {st.level === 'yellow' && <Callout tone="warn" title="More than 80% full">Plan some cleaning on this Google account (old mails, photos).</Callout>}
                {st.level === 'red' && <Callout tone="neg" title="More than 95% full">The owner and the admins are told by e-mail. At 98% the app stops taking new files.{tell}</Callout>}
                {st.level === 'stop' && <Callout tone="neg" title="98% full: new files are stopped">The books are still being saved. Free some space on the Google account.{tell}</Callout>}
                <Hint>The app never buys storage. It only tells you.</Hint>
              </div>
                <DefList
                  rows={[
                    ['MARCX folder', size(st.app)],
                    ['Photos and PDFs', size(st.documents)],
                    ['Files', st.files.toLocaleString('en-IN')],
                    ['Full in about', st.monthsLeft != null ? `${st.monthsLeft} months at this pace` : st.days < 7 ? 'known after a week of use' : 'growing very slowly'],
                  ]}
                />
              </>
            ) : (
              <Hint>Reading Google Drive…</Hint>
            )}
            {st?.arrange && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line px-3.5 py-3 text-[12.5px] lg:col-span-2">
                <span className="min-w-0 flex-1">
                  <b>Older files and bills</b>
                  <span className="block text-muted">
                    {older
                      ? `Arranging… ${older.done} done, ${older.left} left`
                      : st.arrange.left
                        ? `${st.arrange.left} still to go into the month folders. It goes on by itself at every visit and every night.`
                        : `All in their month folders.${st.arrange.missing ? ` ${st.arrange.missing} file(s) are no longer in Drive.` : ''}`}
                  </span>
                </span>
                <Button size="sm" variant="secondary" icon={FolderIcon} disabled={!!busy} onClick={() => confirm({ title: 'Put the older files into their month folders?', text: 'Files are only moved inside the company’s Google Drive. Nothing is deleted.', money: false, yes: 'Yes, move them', run: async () => void arrange() })}>
                  {busy === 'arrange' ? 'Working…' : st.arrange.left ? 'Do it now' : 'Check again'}
                </Button>
              </div>
            )}
            <details className="rounded-2xl border border-line px-3.5 py-3 text-[12.5px] lg:col-span-2">
              <summary className="flex cursor-pointer items-center gap-2 font-semibold">
                <FolderIcon className="h-4 w-4 text-brand" /> How the folders are arranged
                {health?.folder?.link && (
                  <a href={health.folder.link} target="_blank" rel="noreferrer" className="ml-auto text-brand underline" onClick={(e) => e.stopPropagation()}>
                    Open in Drive
                  </a>
                )}
              </summary>
              <ul className="mt-2 flex flex-col gap-1">
                {FOLDERS.map(([a, b]) => (
                  <li key={a} className={a.startsWith(' ') ? 'pl-5' : ''}>
                    <b>{a.trim()}</b> <span className="text-muted">— {b}</span>
                  </li>
                ))}
              </ul>
            </details>
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" icon={ShieldCheckIcon} disabled={!!busy} onClick={() => run('daily', () => api.backupNow({ kind: 'daily' }), 'Backup saved in Google Drive')}>
                {busy === 'daily' ? 'Backing up…' : 'Back up now'}
              </Button>
              <span className="flex items-center gap-2 sm:ml-auto">
                <Select aria-label="Month to back up" className="h-9 !py-0" value={month} onChange={(e) => setMonth(e.target.value)} options={c.months().slice().reverse().map((m) => [m, periodName(m)])} />
                <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run('monthly', () => api.backupNow({ kind: 'monthly', period: month }), 'Month backup saved')}>
                  {busy === 'monthly' ? 'Working…' : 'Month backup'}
                </Button>
              </span>
            </div>
            <Hint>By itself: every night at 2:00 (India time), and on the {S.settings.periodRules?.at(-1)?.startDay || 6}th for the month that ended. Also when you press “Close month”.</Hint>
            <DataTable
              dense
              rows={rows.slice(0, 40)}
              empty={list ? 'No backup yet — press “Back up now”' : 'Loading…'}
              columns={[
                { key: 'p', label: 'Backup', mobile: 'title', render: (b) => <b>{b.kind === 'monthly' ? periodName(b.period) : b.period}</b> },
                { key: 'k', label: 'Kind', mobile: 'sub', render: (b) => (b.kind === 'before' ? `Before “${b.why}”` : { monthly: 'Month', start: 'Before the real start', golive: 'Before “Live”' }[b.kind] || 'Daily') },
                { key: 'at', label: 'Made', mobile: 'sub', render: (b) => fmtDateTime(b.at) },
                { key: 's', label: 'Size', num: true, mobile: 'amount', render: (b) => (b.ok ? size(b.size) : '') },
                {
                  key: 'ok',
                  label: '',
                  mobile: 'badge',
                  render: (b) => (
                    <span className="flex gap-1">
                      <Badge tone={b.ok ? 'ok' : 'neg'}>{b.ok ? 'OK' : `Failed · ${b.error || ''}`}</Badge>
                      {tested(b.id) && <Badge tone={tested(b.id).ok ? 'ok' : 'neg'}>{tested(b.id).ok ? 'Tested' : 'Test failed'}</Badge>}
                    </span>
                  ),
                },
                {
                  key: 'x',
                  label: '',
                  render: (b) =>
                    b.ok && (
                      <span className="flex justify-end gap-1">
                        {b.files.map((f) => (
                          <Button key={f.name} size="sm" variant="ghost" icon={DownloadIcon} onClick={() => run('dl', () => downloadBackup(b.id, f.name))}>
                            {f.name.endsWith('.zip') ? 'ZIP' : 'Excel'}
                          </Button>
                        ))}
                        <Button size="sm" variant="ghost" disabled={!!busy} onClick={async () => setTest(await run(`t${b.id}`, () => api.testBackup(b.id)))}>
                          {busy === `t${b.id}` ? 'Testing…' : 'Restore test'}
                        </Button>
                      </span>
                    ),
                },
              ]}
            />
          </div>
        </div>
        {test && (
          <Sheet open onClose={() => setTest(null)} title={test.ok ? 'This backup works ✓' : 'Problem in this backup'}>
            <p className="mb-3 text-[13px] text-muted">Opened in a separate test copy. The live data was not touched.</p>
            <ul className="flex flex-col gap-1.5 text-[13px]">
              {test.checks.map((k) => (
                <li key={k.name} className="flex items-center gap-2">
                  {k.ok ? <CheckIcon className="h-4 w-4 text-ok" /> : <XIcon className="h-4 w-4 text-neg" />}
                  <b>{k.name}</b> <span className="text-muted">{k.detail}</span>
                </li>
              ))}
            </ul>
            <table className="mt-4 w-full text-[12.5px]">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1">Records</th>
                  <th className="text-right">In the backup</th>
                  <th className="text-right">Now</th>
                </tr>
              </thead>
              <tbody>
                {test.counts.map((r) => (
                  <tr key={r.name} className="border-t border-line">
                    <td className="py-1.5 capitalize">{r.name === 'pay' ? 'payments' : r.name}</td>
                    <td className="num text-right">{r.backup}</td>
                    <td className="num text-right">{r.live}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Sheet>
        )}
      </Card>
    </div>
  );
}
