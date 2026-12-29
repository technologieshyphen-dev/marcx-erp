// The monthly report file: one PDF and one Excel file with every report of the month, saved with a full backup in
//   MARCX ERP Data / Reports / 2026-12 December
// by itself when the month is over, or with "Save report now".
import { daysBetween, fmtDate, indiaDate } from '../src/lib/format.js';
import { buildReports, chosenReports, reportRange, reportSheets } from '../src/lib/monthreport.js';
import { periodName, periodOf, periodRange, shiftPeriod } from '../src/lib/periods.js';
import { zipJson } from './backup.js';
import { sheetsWorkbook } from './excel.js';
import { reportFolder, rulesOf } from './layout.js';
import { mailReport } from './notify.js';
import { reportPdf } from './pdf.js';
import { sendReportNote } from './whatsapp.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const readSystem = async (r) => (await r.storage.read('system')) || {};
async function updateSystem(r, change) {
  const s = await readSystem(r);
  change(s);
  await r.storage.write('system', s);
}

/** { pdf, xlsx, name } of a month '2026-12' or { from, to }. */
export async function makeReport(state, when, only = chosenReports(state.settings)) {
  const range = reportRange(state, when);
  const list = buildReports(state, when, only);
  const title = range.period ? `${range.name} report` : `Report ${range.name}`;
  const sub = `${fmtDate(range.from)} to ${fmtDate(range.to)}`;
  return { name: title, list, pdf: () => reportPdf(state, { title, sub, list }), xlsx: () => sheetsWorkbook(reportSheets(list)) };
}

export const monthFileName = (period) => `${period} ${periodName(period).split(' ')[0]}`;

/** Makes the files of a month and puts them into its folder. Doing it again replaces them. */
export async function saveMonthReport(r, period, { by = 'System', url = '' } = {}) {
  const at = new Date().toISOString();
  const entry = { id: `rep-${period}`, period, name: periodName(period), at, by, ok: false, files: [] };
  let state = null;
  try {
    const got = await r.loadState();
    state = got.state;
    const rep = await makeReport(state, period);
    const [pdf, xlsx, zip] = await Promise.all([rep.pdf(), rep.xlsx(), zipJson(`MARCX-${period}.json`, state, got.rev)]);
    const folder = reportFolder(period, state.settings?.reports?.folder);
    const base = `MARCX ${monthFileName(period)}`;
    for (const [name, key, content, mime] of [
      [`${base} report.pdf`, `report-pdf:${period}`, pdf, 'application/pdf'],
      [`${base} report.xlsx`, `report-xlsx:${period}`, xlsx, XLSX],
      [`${base} full backup.json.zip`, `report-zip:${period}`, zip, 'application/zip'],
    ]) {
      const f = await r.storage.putTo(folder, { name, key, content, mime });
      entry.files.push({ id: f.id, name, size: content.length, link: f.webViewLink || f.link || '' });
    }
    entry.folder = await r.storage.folderLink(folder).catch(() => '');
    entry.reports = rep.list.length;
    entry.ok = true;
  } catch (e) {
    entry.error = e.message;
    console.error('[report]', period, e.message);
  }
  await updateSystem(r, (s) => {
    const old = (s.reports || []).find((x) => x.period === period);
    // a failed try never hides the files of an earlier good one
    const next = entry.ok || !old?.ok ? entry : { ...old, lastError: entry.error, triedAt: at };
    s.reports = [next, ...(s.reports || []).filter((x) => x.period !== period)].sort((a, b) => b.period.localeCompare(a.period)).slice(0, 240);
  });
  if (state) await mailReport(r, state, { ok: entry.ok, name: entry.name, links: [...(entry.folder ? [{ name: 'Folder in Google Drive', link: entry.folder }] : []), ...entry.files], error: entry.error, url }).catch((e) => console.error('[mail]', e.message));
  if (state && entry.ok) await sendReportNote(r, state, period, entry.name).catch((e) => console.error('[whatsapp]', e.message));
  return entry;
}
export async function listReports(r) {
  return { reports: (await readSystem(r)).reports || [] };
}

/** The month whose report is due today, or ''. It is due on the report day (default: the last day of the month, the 5th). */
export function dueReport(state, sys, day = indiaDate()) {
  const rules = rulesOf(state);
  const cur = periodOf(day, rules);
  const first = periodOf(state.settings?.openingDate || day, rules);
  // a report saved by hand before the month was over is not the report of the whole month
  const done = (p) => (sys.reports || []).some((x) => x.period === p && x.ok && (!x.at || indiaDate(new Date(x.at)) > periodRange(p, rules).end));
  const last = shiftPeriod(cur, -1);
  if (last < first || done(last)) return '';
  // "report day" in Settings: 0 = as soon as the month is over, 1 = one day later …
  const after = Math.max(0, Math.min(20, +state.settings?.reports?.after || 0));
  return daysBetween(periodRange(last, rules).end, day) > after ? last : '';
}
/** Night job, and also when an admin opens the app: makes the report that is due. */
export async function reportIfDue(r, { url = '', state = null } = {}) {
  const sys = await readSystem(r);
  const st = state || (await r.loadState()).state;
  if (st.settings?.reports?.off) return null;
  const p = dueReport(st, sys);
  if (!p) return null;
  // not more often than every 20 minutes, also when several people open the app
  const tried = sys.reportTry?.period === p ? Date.parse(sys.reportTry.at) : 0;
  if (Date.now() - tried < 20 * 60_000) return null;
  await updateSystem(r, (s) => (s.reportTry = { period: p, at: new Date().toISOString() }));
  return saveMonthReport(r, p, { url });
}
export function reportAlerts(sys, state) {
  const out = [];
  const last = (sys.reports || [])[0];
  if (!last) return out;
  const days = (Date.now() - Date.parse(last.at)) / 864e5;
  if (!last.ok) out.push({ lvl: 'crit', t: `${last.name} report not saved – try again`, d: `${last.error || ''} The system tries again every night.`, go: '/reports?f=saved' });
  else if (days < 7) out.push({ lvl: 'info', t: `${last.name} report saved to Drive`, d: `PDF, Excel and a full backup of ${periodRange(last.period, rulesOf(state)).end.split('-').reverse().join('-')}.`, go: '/reports?f=saved' });
  return out;
}
