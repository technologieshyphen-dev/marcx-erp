// Backups, storage meter and the daily job (02:00 India time).
//   Daily   → Backups/Daily/MARCX-2026-12-24.json.zip, 30 days kept
//   Monthly → Periods/<month>/Backup/MARCX-2026-12.xlsx + .json.zip, on the first day of the next period
//             and when a month is closed
import { createEngine } from '../src/lib/engine.js';
import { buildSheets } from '../src/lib/exportAll.js';
import { indiaDate } from '../src/lib/format.js';
import { closeAttendance } from '../src/lib/attendance.js';
import { DATA_VERSION, migrate } from '../src/lib/migrate.js';
import { binFiles, emptyOldBin } from '../src/lib/remove.js';
import { periodOf, periodRange, shiftPeriod } from '../src/lib/periods.js';
import { buildWorkbook, sheetsWorkbook } from './excel.js';
import { BACKUPS, BEFORE, DAILY, RESTORE_TEST, categoryFolder, rulesOf } from './layout.js';
import { mailOn } from '../src/lib/mails.js';
import { companyMail, mailAvailable, noticeMail } from './mail.js';
import { sendLogged } from './notify.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const KEEP_DAYS = 30;
const KEEP_BEFORE = 60;
const GB = 1024 ** 3;

const readSystem = async (r) => (await r.storage.read('system')) || {};
async function updateSystem(r, change) {
  const s = await readSystem(r);
  change(s);
  await r.storage.write('system', s);
  return s;
}

export async function zipJson(name, state, rev) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file(name, JSON.stringify({ format: 'MARCX_ERP_BACKUP', version: 1, createdAt: new Date().toISOString(), rev, data: state }));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** The content of a backup ZIP: { format, data, … }. */
export async function openZip(buffer) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  return JSON.parse(await Object.values(zip.files).find((f) => f.name.endsWith('.json')).async('string'));
}
export const addBackupEntry = (r, entry) => updateSystem(r, (s) => (s.backups = [entry, ...(s.backups || [])].slice(0, 200)));

/** Makes a backup and notes the result (OK / Failed) in the backups list. */
export async function runBackup(r, kind, { period, by = 'System', why = '' } = {}) {
  const at = new Date().toISOString();
  const day = indiaDate();
  // "golive": the copy made at the moment the real work begins. It is kept for good.
  // "before": the copy made right before something big (salaries, prices from Excel, new SKUs …). Each one is kept beside the others.
  const entry = { id: `${kind}-${kind === 'monthly' ? period : day}-${Date.now().toString(36)}`, kind, period: kind === 'monthly' ? period : day, ...(why ? { why } : {}), at, by, ok: false, size: 0, files: [] };
  try {
    const { state, rev } = await r.loadState();
    if (kind === 'monthly') {
      const folder = categoryFolder(period, 'Backup', rulesOf(state));
      const xlsx = await buildWorkbook(state, { company: state.settings?.company, rev, period });
      const zip = await zipJson(`MARCX-${period}.json`, state, rev);
      const a = await r.storage.putTo(folder, { name: `MARCX-${period}.xlsx`, key: `backup-xlsx:${period}`, content: xlsx, mime: XLSX });
      const b = await r.storage.putTo(folder, { name: `MARCX-${period}.json.zip`, key: `backup-zip:${period}`, content: zip, mime: 'application/zip' });
      entry.files = [
        { id: b.id, name: `MARCX-${period}.json.zip`, size: zip.length },
        { id: a.id, name: `MARCX-${period}.xlsx`, size: xlsx.length },
      ];
    } else if (kind === 'golive') {
      const zip = await zipJson(`MARCX-before-live-${day}.json`, state, rev);
      const xlsx = await buildWorkbook(state, { company: state.settings?.company, rev });
      const a = await r.storage.putTo(BACKUPS, { name: `MARCX before Live ${day}.json.zip`, key: `golive:${day}`, content: zip, mime: 'application/zip' });
      const b = await r.storage.putTo(BACKUPS, { name: `MARCX before Live ${day}.xlsx`, key: `golive-xlsx:${day}`, content: xlsx, mime: XLSX });
      entry.files = [{ id: a.id, name: `MARCX before Live ${day}.json.zip`, size: zip.length }, { id: b.id, name: `MARCX before Live ${day}.xlsx`, size: xlsx.length }];
    } else if (kind === 'before') {
      const time = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(11, 19).replace(/:/g, '');
      const name = `MARCX before ${why.replace(/[^\w .-]+/g, ' ').trim()} ${day} ${time}`;
      const zip = await zipJson(`${name}.json`, state, rev);
      const a = await r.storage.putTo(BEFORE, { name: `${name}.json.zip`, key: `before:${entry.id}`, content: zip, mime: 'application/zip' });
      entry.files = [{ id: a.id, name: `${name}.json.zip`, size: zip.length }];
    } else {
      const zip = await zipJson(`MARCX-${day}.json`, state, rev);
      const a = await r.storage.putTo(DAILY, { name: `MARCX-${day}.json.zip`, key: `daily:${day}`, content: zip, mime: 'application/zip' });
      entry.files = [{ id: a.id, name: `MARCX-${day}.json.zip`, size: zip.length }];
    }
    entry.size = entry.files.reduce((n, f) => n + f.size, 0);
    entry.ok = true;
    entry.rev = rev;
    entry.records = Object.fromEntries(['purchases', 'sales', 'units', 'contacts', 'pay', 'expenses'].map((c) => [c, (state[c] || []).length]));
  } catch (e) {
    entry.error = e.message;
    console.error('[backup]', kind, e.message);
  }
  let old = [];
  await updateSystem(r, (s) => {
    // The same day / month again replaces the older entry (the file itself was replaced too).
    let list = (s.backups || []).filter((b) => kind === 'before' || !(b.kind === kind && b.period === entry.period && (entry.ok || !b.ok)));
    list.unshift(entry);
    if (entry.ok) {
      const daily = list.filter((b) => b.kind === 'daily' && b.ok);
      old = [...daily.slice(KEEP_DAYS), ...list.filter((b) => b.kind === 'before' && b.ok).slice(KEEP_BEFORE)];
      list = list.filter((b) => !old.includes(b));
    }
    // the trial entries from before the real start are never dropped from the list
    const keep = (b) => ['start', 'golive'].includes(b.kind);
    s.backups = [...list.filter((b) => !keep(b)).slice(0, 199), ...list.filter(keep)];
  });
  for (const b of old) for (const f of b.files || []) await r.storage.trash(f.id).catch(() => null);
  if (!entry.ok) await tellFailed(r, entry).catch((e) => console.error('[backup mail]', e.message));
  return entry;
}
/** A backup failed: the company mailbox gets a mail, and Alerts shows it (systemAlerts). */
async function tellFailed(r, entry) {
  const to = await companyMail();
  if (!to || !(await mailAvailable())) return;
  const company = (await r.meta())?.settings?.company || 'MARCX ERP';
  await sendLogged(r, [{ to, kind: 'security', ...noticeMail('A backup failed', [`The ${{ daily: 'daily', monthly: 'monthly', before: `backup before “${entry.why}”`, golive: 'backup before “Live”' }[entry.kind] || entry.kind} backup of ${entry.period} was not saved in Google Drive.`, `Reason: ${entry.error}`, 'Open MARCX ERP → Settings → Google Drive and press “Back up now”.'], company) }]);
}

export async function listBackups(r) {
  const s = await readSystem(r);
  return { backups: s.backups || [], tests: s.restoreTests || [], lastDaily: s.lastDaily || '' };
}

async function readBackup(r, id) {
  const s = await readSystem(r);
  const b = (s.backups || []).find((x) => x.id === id);
  const file = b?.files?.find((f) => f.name.endsWith('.zip'));
  if (!file) throw httpError(404, 'Backup not found');
  const raw = await r.storage.readById(file.id);
  if (!raw) throw httpError(404, 'The backup file is missing from Drive');
  return { b, pack: await openZip(raw.buffer) };
}

export async function downloadBackup(r, id, name) {
  const s = await readSystem(r);
  const f = (s.backups || []).find((x) => x.id === id)?.files?.find((x) => x.name === name || !name);
  if (!f) throw httpError(404, 'Backup not found');
  const raw = await r.storage.readById(f.id);
  if (!raw) throw httpError(404, 'The backup file is missing from Drive');
  return { name: f.name, mime: f.name.endsWith('.zip') ? 'application/zip' : XLSX, buffer: raw.buffer };
}

/**
 * Restore test: opens the backup, upgrades it, checks that the books add up and writes it into the
 * separate folder "Backups/Restore test". The live data is never touched.
 */
export async function restoreTest(r, id, by) {
  const { b, pack } = await readBackup(r, id);
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail });
  add('File opens', pack.format === 'MARCX_ERP_BACKUP');
  const data = migrate(structuredClone(pack.data));
  add('Data version', data.version === DATA_VERSION, `v${pack.data.version}`);
  add('An owner can sign in', (data.users || []).some((u) => u.role === 'owner' && u.active && u.pass));
  const lists = Object.entries(data).filter(([, v]) => Array.isArray(v));
  const copy = await r.storage.putTo(RESTORE_TEST, { name: 'Restore test copy.json', key: 'restore-test', content: JSON.stringify(data), mime: 'application/json' });
  const back = JSON.parse((await r.storage.readById(copy.id)).buffer.toString('utf8'));
  const lost = lists.filter(([k, v]) => back[k]?.length !== v.length).map(([k]) => k);
  add('Every record comes back', !lost.length, `${lists.reduce((n, [, v]) => n + v.length, 0)} records${lost.length ? ` · missing in ${lost.join(', ')}` : ''}`);
  const engine = createEngine(back);
  const bal = engine.balanceCheck();
  add('Books tally', Math.abs(bal.difference) <= 1, `difference ₹${bal.difference}`);
  const { state: live } = await r.loadState();
  const result = {
    id,
    backup: b.period,
    at: new Date().toISOString(),
    by,
    ok: checks.every((c) => c.ok),
    checks,
    counts: ['purchases', 'sales', 'units', 'contacts', 'pay', 'expenses'].map((k) => ({ name: k, backup: (back[k] || []).length, live: (live[k] || []).length })),
  };
  await updateSystem(r, (s) => (s.restoreTests = [result, ...(s.restoreTests || [])].slice(0, 20)));
  return result;
}

// ---- storage meter ----
export const levelOf = (pct) => (pct >= 98 ? 'stop' : pct >= 95 ? 'red' : pct >= 80 ? 'yellow' : 'ok');

export async function storageStatus(r, { fresh = false } = {}) {
  const u = await r.storage.usage(fresh);
  const pct = u.limit ? (u.used / u.limit) * 100 : 0;
  const s = await readSystem(r);
  const history = s.usage || [];
  // "Full in about … months" from how much the account grew over the days we have noted.
  let monthsLeft = null;
  const first = history.find((h) => Date.parse(h.day) <= Date.now() - 6 * 864e5);
  if (first && u.limit) {
    const days = (Date.now() - Date.parse(first.day)) / 864e5;
    const perMonth = ((u.used - first.used) / days) * 30.4;
    if (perMonth > 1024 * 100) monthsLeft = Math.max(0, (u.limit - u.used) / perMonth);
  }
  return { ...u, pct: Math.round(pct * 10) / 10, level: levelOf(pct), monthsLeft: monthsLeft == null ? null : Math.round(monthsLeft * 10) / 10, days: history.length, checkedAt: new Date().toISOString() };
}

/** New files are refused at 98% (saving the books still works). */
export async function assertRoom(r) {
  const u = await r.storage.usage().catch(() => null);
  if (u?.limit && (u.used / u.limit) * 100 >= 98) throw httpError(507, 'Google Drive is 98% full — new files cannot be added. Free some space on the Google account; the books are still being saved.');
}

export const human = (n) => (n >= GB ? `${(n / GB).toFixed(1)} GB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function warnAdmins(r, state, st) {
  if (!['red', 'stop'].includes(st.level) || !mailOn(state.settings, 'storage') || !(await mailAvailable())) return false;
  const to = (state.users || []).filter((u) => u.active && ['owner', 'admin'].includes(u.role) && u.email).map((u) => u.email);
  const text = `Google Drive (${st.account}) is ${st.pct}% full: ${human(st.used)} of ${human(st.limit)}.\n\nAt 98% the app stops taking new photos and PDFs. The books are still saved. Please delete old mails / photos on that Google account, or decide about more space.\n\nNothing is bought automatically.`;
  await sendLogged(r, to.map((mail) => ({ to: mail, kind: 'storage', subject: `MARCX ERP: Google Drive ${st.pct}% full`, text })));
  return to.length > 0;
}

/** Register of one category for one month, kept in that category's folder: "Purchases 2026-12.xlsx". */
const REGISTERS = {
  Purchases: { sheets: ['Purchases', 'No seller ID'], from: ['purchases', 'units', 'pay', 'purchaseReturns'] },
  Sales: { sheets: ['Sales', 'Credit & debit notes'], from: ['sales', 'notes', 'pay'] },
  Receipts: { sheets: ['Receipts', 'Payments'], from: ['receipts', 'pay'] },
  Returns: { sheets: ['Returns'], from: ['notes', 'purchaseReturns'] },
  Expenses: { sheets: ['Expenses', 'Other income'], from: ['expenses', 'income'] },
};
export async function writeRegisters(r, state, period, changed = null) {
  const rules = rulesOf(state);
  const { start, end } = periodRange(period, rules);
  const wanted = Object.entries(REGISTERS).filter(([, x]) => !changed || x.from.some((c) => changed.includes(c)));
  if (!wanted.length) return 0;
  const all = buildSheets(createEngine(state), state, { from: start, to: end });
  let n = 0;
  for (const [category, x] of wanted) {
    const sheets = all.filter((s) => x.sheets.includes(s.name));
    if (!sheets.some((s) => s.rows.length > 1)) continue;
    const buf = await sheetsWorkbook(sheets);
    await r.storage.putTo(categoryFolder(period, category, rules), { name: `${category} ${period}.xlsx`, key: `register:${category}:${period}`, content: buf, mime: XLSX });
    n++;
  }
  return n;
}

/** The nightly job. Safe to call again: each part runs once a day / month. */
export async function dailyJob(r, { force = false, url = '' } = {}) {
  const day = indiaDate();
  const sys = await readSystem(r);
  const done = { day };
  const { state } = await r.loadState();
  const rules = rulesOf(state);
  const has = (kind, period) => (sys.backups || []).some((b) => b.kind === kind && b.period === period && b.ok);
  if (force || !has('daily', day)) done.daily = (await runBackup(r, 'daily')).ok;
  // The month that just ended, if its backup is not there yet (6th at 02:00, or the next day that works).
  const last = shiftPeriod(periodOf(day, rules), -1);
  const opened = periodOf(state.settings?.openingDate || day, rules);
  if (last >= opened && !has('monthly', last)) {
    done.monthly = (await runBackup(r, 'monthly', { period: last })).ok;
    await writeRegisters(r, state, last).catch((e) => console.error('[registers]', e.message));
  }
  // Who forgot to check out yesterday is checked out at closing time.
  if ((state.attendance || []).some((a) => a.in && !a.out && a.date < day)) done.checkedOut = await r.mutate('System', (s) => closeAttendance(s)).catch((e) => (console.error('[attendance]', e.message), 0));
  const { reportIfDue } = await import('./reports.js');
  const rep = await reportIfDue(r, { url }).catch((e) => ({ ok: false, error: e.message }));
  if (rep) done.report = rep.ok ? rep.period : rep.error;
  const { syncPrices } = await import('./pricesheet.js');
  const prices = await syncPrices(r).catch((e) => ({ error: e.message }));
  if (prices?.link) done.prices = prices.error || prices.at;
  const st = await storageStatus(r, { fresh: true }).catch((e) => ({ error: e.message }));
  let warned = false;
  if (!st.error && sys.warnedOn !== day) warned = await warnAdmins(r, state, st).catch(() => false);
  await updateSystem(r, (s) => {
    s.lastDaily = new Date().toISOString();
    if (!st.error) s.usage = [...(s.usage || []).filter((h) => h.day !== day), { day, used: st.used, app: st.app }].slice(-400);
    if (warned) s.warnedOn = day;
  });
  // Recycle bin: what is older than 30 days goes for good, its files into the Google Drive bin.
  if ((state.bin || []).some((b) => b.until < new Date().toISOString())) {
    const old = await r.mutate('System', (s) => emptyOldBin(s)).catch((e) => (console.error('[bin]', e.message), []));
    for (const id of old.flatMap(binFiles)) await r.storage.trash(id).catch((e) => console.error('[bin]', e.message));
    done.bin = old.length;
  }
  done.journal = await r.storage.cleanJournal().catch(() => 0);
  const { arrange } = await import('./arrange.js');
  done.arranged = await arrange(r, { budgetMs: 18_000 }).catch((e) => ({ error: e.message }));
  done.storage = st.error ? st.error : `${st.pct}%`;
  return done;
}

/** What the dashboard and Alerts show about storage and backups (admins and CA). */
export async function systemAlerts(r) {
  const [st, s] = await Promise.all([storageStatus(r), readSystem(r)]);
  const alerts = [];
  const { reportAlerts } = await import('./reports.js');
  const { state } = await r.loadState();
  alerts.push(...reportAlerts(s, state));
  const used = `${human(st.used)} of ${human(st.limit)} used`;
  if (st.level === 'yellow') alerts.push({ lvl: 'warn', t: `Google Drive ${st.pct}% full`, d: `${used}${st.monthsLeft != null ? ` · full in about ${st.monthsLeft} months` : ''}`, go: '/settings#storage' });
  if (st.level === 'red') alerts.push({ lvl: 'crit', t: `Google Drive ${st.pct}% full — act now`, d: `${used}. At 98% new photos and PDFs stop.`, go: '/settings#storage' });
  if (st.level === 'stop') alerts.push({ lvl: 'crit', t: `Google Drive ${st.pct}% full — new files are stopped`, d: `${used}. The books are still saved. Free some space.`, go: '/settings#storage' });
  for (const kind of ['daily', 'monthly']) {
    const last = (s.backups || []).find((b) => b.kind === kind);
    if (last && !last.ok) alerts.push({ lvl: 'crit', t: `${kind === 'daily' ? 'Daily' : 'Monthly'} backup failed · ${last.period}`, d: last.error || 'Try again from Settings → Storage & backup', go: '/settings#storage' });
  }
  const lastDaily = s.lastDaily ? Date.now() - Date.parse(s.lastDaily) : 0;
  if (lastDaily > 3 * 864e5) alerts.push({ lvl: 'warn', t: 'No automatic backup for 3 days', d: 'Open Settings → Storage & backup and press “Back up now”.', go: '/settings#storage' });
  return { storage: st, alerts };
}
