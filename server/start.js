// "Start real business": done once, by the super admin, when the trial entries are over.
//
//   1. everything in the book goes into a backup (ZIP and Excel) that is opened again and counted
//   2. the month, KYC and export folders of the trial move into the same archive folder in Drive
//   3. the book is emptied; bill numbers start again at 0001
//
// Logins, company settings, the partners and their profit split stay. Nothing is deleted from Drive.
// It can never be done a second time: from then on records are only cancelled, never removed.
import { startNumbers } from '../src/lib/names.js';
import { indiaDate } from '../src/lib/format.js';
import { periodOf, periodRange } from '../src/lib/periods.js';
import { OLD_DEMO, DEFAULT_TERMS } from '../src/lib/setup.js';
import { freeLock, takeLock } from './arrange.js';
import { addBackupEntry, openZip, zipJson } from './backup.js';
import { buildWorkbook } from './excel.js';
import { archiveFolder, resetFolder, rulesOf } from './layout.js';

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** The word that must be typed, so that one wrong tap never empties the book. */
export const START_WORD = 'START';
/** Lists the owner may carry over into the real book. */
export const CAN_KEEP = ['items', 'priceList', 'contacts', 'staff'];

const lists = (state) => Object.entries(state).filter(([, v]) => Array.isArray(v));
const count = (state) => lists(state).reduce((n, [, v]) => n + v.length, 0);

/** The empty book made from the trial book. Pure, so it can be checked in a test. */
export function realBook(state, { keep = [], by = 'System', at = new Date().toISOString(), detail = '', reset = false } = {}) {
  const day = indiaDate(new Date(at));
  const out = { ...structuredClone(state), n: {} };
  for (const [name] of lists(state)) if (!['users', 'accounts'].includes(name) && !keep.includes(name)) out[name] = [];
  const logins = state.users || [];
  // A person or partner that a login belongs to stays, otherwise that login would stop working.
  if (!keep.includes('staff')) out.staff = structuredClone((state.staff || []).filter((s) => s.office || logins.some((u) => u.staffId === s.id)));
  out.investors = structuredClone((state.investors || []).filter((i) => i.kind === 'partner' || logins.some((u) => u.investorId === i.id)));
  const s = out.settings;
  s.startedOn = day;
  delete s.sheetSkip;
  // the first bill of the real book is MX-1
  for (const k of ['numbers', 'purchaseNo', 'saleNo']) delete s[k];
  s.openingDate = periodRange(periodOf(day, rulesOf(state)), rulesOf(state)).start;
  // December 2026 is added from the Excel sheet, live payroll begins with January 2027 (or now, if that is later).
  const now = periodOf(day, rulesOf(state));
  s.payrollFrom = now > '2027-01' ? now : '2027-01';
  out.staff.forEach((x) => delete x.openingAdvance);
  out.ack = false;
  // The accounts stay; the money in hand on the real first day is counted and entered again.
  // (the account that held the total of the Money Master sheet goes with its entries, so the sheet can be brought in again)
  out.accounts = (out.accounts || []).filter((a) => !a.closed && !a.sheet).map((a) => (a.kind === 'upi' ? a : { ...a, opening: 0, openingDate: s.openingDate, counted: false }));
  // The first version came with the example address of the demo. It must not be printed on a real bill.
  if (s.address === OLD_DEMO.address) s.address = '';
  if (s.terms === OLD_DEMO.terms) s.terms = DEFAULT_TERMS;
  startNumbers(out);
  out.audit = [{ id: `L${Date.parse(at).toString(36)}start`, at, user: by, action: reset ? 'Reset all demo data' : 'Started the real book', ref: day, detail }];
  return out;
}

export async function startReal(r, user, { confirm = '', keep = [] } = {}) {
  if (user?.role !== 'owner') throw httpError(403, 'Only the super admin can do this');
  if (String(confirm).trim().toUpperCase() !== START_WORD) throw httpError(400, `Type ${START_WORD} to confirm`);
  const before = await r.meta();
  if (before?.startedAt) throw httpError(409, `The real book was already started on ${before.startedAt.slice(0, 10)}. Records are cancelled with a reason from now on.`);
  return emptyBook(r, user, { keep });
}

/** The word for Settings → "Reset all demo data". */
export const RESET_WORD = 'RESET';
/**
 * Settings → "Reset all demo data": the same clean start once more, for entries made while trying things out.
 * The caller has checked the e-mailed code. Not possible after a month was closed: from then on the book is real.
 */
export async function resetDemo(r, user, { confirm = '', keep = [] } = {}) {
  if (user?.role !== 'owner') throw httpError(403, 'Only the super admin can do this');
  if (String(confirm).trim() !== RESET_WORD) throw httpError(400, `Type ${RESET_WORD} to confirm`);
  const { state } = await r.loadState();
  const closed = (state.closings || []).find((c) => c.status === 'closed');
  if (closed) throw httpError(409, `The month ${closed.id} is closed, so this is a real book now. Delete or cancel single records instead.`);
  return emptyBook(r, user, { keep: ['items', 'priceList', ...keep], reset: true });
}

const LOCK_WAIT_MS = Number(process.env.LOCK_WAIT_MS) || 2500;

async function emptyBook(r, user, { keep = [], reset = false }) {
  const wanted = CAN_KEEP.filter((k) => Array.isArray(keep) && keep.includes(k));
  // Files are not moved while the month folders are being filled.
  // The e-mailed code works only once, so a short wait is better than asking the person to start again.
  let lock = null;
  for (let i = 0; i < 8 && !lock; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, LOCK_WAIT_MS));
    lock = await takeLock(r);
  }
  if (!lock) throw httpError(503, 'Drive folders are being arranged. Please try again in one minute.');
  let moved = null;
  try {
    const { state, rev } = await r.loadState();
    const at = new Date().toISOString();
    const day = indiaDate();
    const time = at.slice(11, 19).replace(/:/g, '');
    const what = reset ? `reset-${day}-${time}` : `trial-${day}`;
    const folder = reset ? resetFolder(day, time) : archiveFolder(day);
    const zipName = `MARCX-${what}.json.zip`;
    const zip = await zipJson(`MARCX-${what}.json`, state, rev);
    const a = await r.storage.saveTo(folder, { name: zipName, content: zip, mime: 'application/zip' });
    const xlsx = await buildWorkbook(state, { company: state.settings?.company, rev });
    const b = await r.storage.saveTo(folder, { name: `MARCX-${what}.xlsx`, content: xlsx, mime: XLSX });
    // Opened again from Drive: the book is emptied only when every record is really in the backup.
    const file = await r.storage.readById(a.id);
    const back = file && (await openZip(file.buffer)).data;
    const lost = back ? lists(state).filter(([k, v]) => back[k]?.length !== v.length).map(([k]) => k) : ['file'];
    if (lost.length) throw httpError(502, `The backup could not be checked (${lost.join(', ')}). Nothing was changed.`);
    moved = await r.storage.archive(folder);
    const detail = `${count(state)} ${reset ? 'demo' : 'trial'} records kept in Drive › Backups › ${folder.at(-1).name}${wanted.length ? ` · carried over: ${wanted.join(', ')}` : ''}`;
    const next = realBook(state, { keep: wanted, by: user.name, at, detail, reset });
    const meta = await r.writeState(next, user.name, {
      extra: { startedAt: at },
      guard: (now) => {
        if (now.startedAt && !reset) throw httpError(409, 'The real book was already started.');
        if ((now.rev || 0) !== rev) throw httpError(409, 'Somebody saved something at the same moment. Nothing was changed — please try again.');
      },
    });
    moved = null;
    const files = [
      { id: a.id, name: zipName, size: zip.length },
      { id: b.id, name: b.name, size: xlsx.length },
    ];
    await addBackupEntry(r, {
      id: `${reset ? 'reset' : 'start'}-${day}-${Date.now().toString(36)}`, kind: 'start', period: day, at, by: user.name, ok: true, rev, files,
      size: files.reduce((n, f) => n + f.size, 0),
      records: Object.fromEntries(['purchases', 'sales', 'units', 'contacts', 'pay', 'expenses'].map((c) => [c, (state[c] || []).length])),
    }).catch((e) => console.error('[start] backup list', e.message));
    return { rev: meta.rev, archived: count(state), folder: folder.map((f) => f.name).join(' › ') };
  } catch (e) {
    if (moved) await r.storage.unarchive(moved).catch((x) => console.error('[start] folders back', x.message));
    throw e;
  } finally {
    await freeLock(r, lock, { left: 0, done: 0, moved: 0, made: 0, failed: 0, missing: 0 }).catch((e) => console.error('[start] lock', e.message));
  }
}
