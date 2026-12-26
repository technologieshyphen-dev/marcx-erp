// Fills the month folders with what is older than the folder plan: files uploaded before it are moved to their
// month / KYC folder, and bills, vouchers, receipts, notes and registers without a PDF get one.
//
// It looks at what is in Drive and does only what is missing, so it can stop at any point and be run again.
// Each run has a time limit (a server request may last 60 seconds); the next run goes on from there.
import crypto from 'node:crypto';
import { DOC_TYPES } from '../src/lib/actions.js';
import { isKycType } from '../src/lib/kyc.js';
import { periodOf } from '../src/lib/periods.js';
import { writeRegisters } from './backup.js';
import { clean, expenseFolder, kycFolder, purchaseFolder, rulesOf } from './layout.js';
import { pdfsOf, shotPlace } from './pdf.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const LOCK_MS = 75_000;
const keyOf = (folder) => folder.at(-1).key;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** What is still to do. Pure: only compares the book with the list of files. */
export function planOf(state, { files, folders }) {
  const get = (c, id) => (state[c] || []).find((x) => x.id === id);
  const byId = new Map(files.map((f) => [f.id, f]));
  const roleOf = new Map(folders.map((f) => [f.id, f.appProperties?.marcx || '']));
  const sits = (id, folder) => (byId.get(id)?.parents || []).some((p) => roleOf.get(p) === keyOf(folder));
  const have = new Set(files.map((f) => f.appProperties?.marcxKey).filter(Boolean));
  const jobs = [];
  let missing = 0;
  const move = (id, folder, name) => {
    if (!byId.has(id)) return void missing++; // deleted in Drive by hand
    if (!sits(id, folder)) jobs.push({ do: 'move', id, folder, name });
  };
  for (const d of state.docs || []) {
    if (d.status === 'removed' || !d.fileId) continue;
    const pb = get('purchases', d.pb);
    const kyc = isKycType(d.type);
    const contact = kyc && get('contacts', d.contact || pb?.contact);
    const folder = kyc ? contact && kycFolder(contact) : pb && purchaseFolder(state, pb);
    if (folder) move(d.fileId, folder, `${clean(d.type === 'bill' ? 'Original purchase bill' : DOC_TYPES[d.type] || 'File')} ${String(d.at || '').slice(0, 10)} ${d.fileId.replace(/\W/g, '').slice(-6)}.${EXT[d.mime] || 'jpg'}`);
  }
  for (const x of state.receipts || []) if (x.shot?.id) { const to = shotPlace(state, x); move(x.shot.id, to.folder, to.name); }
  for (const e of state.expenses || []) if (e.bill?.id && e.date) move(e.bill.id, expenseFolder(state, e.date), '');
  for (const c of ['purchases', 'sales', 'receipts', 'notes', 'purchaseReturns', 'pay']) {
    for (const x of state[c] || []) {
      if (!x.date) continue;
      for (const f of pdfsOf(state, c, x.id)) if (!have.has(f.key)) jobs.push({ do: 'pdf', ...f });
    }
  }
  // one Excel register per month and category
  const rules = rulesOf(state);
  const months = new Set(['purchases', 'sales', 'receipts', 'expenses', 'notes'].flatMap((c) => (state[c] || []).filter((x) => x.date).map((x) => x.periodOverride || periodOf(x.date, rules))));
  const made = new Set([...have].filter((k) => k.startsWith('register:')).map((k) => k.split(':')[2]));
  for (const m of [...months].sort()) if (!made.has(m)) jobs.push({ do: 'register', month: m });
  return { jobs, missing };
}

const readSystem = async (r) => (await r.storage.read('system')) || {};

/** Only one job at a time may move files in Drive. → token, or null when another one is running. */
export async function takeLock(r) {
  const sys = await readSystem(r);
  if (sys.arrange?.lock && Date.now() - sys.arrange.lock.at < LOCK_MS) return null;
  // Two servers can start together: whoever is still noted after a moment goes on.
  const token = crypto.randomUUID();
  await r.storage.write('system', { ...sys, arrange: { ...sys.arrange, lock: { at: Date.now(), token } } });
  if (r.storage.kind === 'drive') await wait(900);
  return (await readSystem(r)).arrange?.lock?.token === token ? token : null;
}
export async function freeLock(r, token, last) {
  const now = await readSystem(r);
  if (now.arrange?.lock && now.arrange.lock.token !== token) return;
  await r.storage.write('system', { ...now, arrange: { last: last ? { ...last, at: new Date().toISOString() } : now.arrange?.last || null, lock: null } });
}

/** @returns {{ left, done, moved, made, failed, missing, busy? }} */
export async function arrange(r, { budgetMs = 40_000 } = {}) {
  if (r.storage.kind !== 'drive') return { left: 0, done: 0 };
  const start = Date.now();
  const token = await takeLock(r);
  if (!token) return { ...(await readSystem(r)).arrange?.last, busy: true };

  const { state } = await r.loadState();
  const { jobs, missing } = planOf(state, await r.storage.inventory());
  const out = { left: jobs.length, done: 0, moved: 0, made: 0, failed: 0, missing };
  const queue = [...jobs];
  let error = '';
  const worker = async () => {
    while (queue.length && Date.now() - start < budgetMs) {
      const j = queue.shift();
      try {
        if (j.do === 'move') (await r.storage.moveTo(j.id, j.folder, j.name || undefined), out.moved++);
        else if (j.do === 'pdf') (await r.storage.putTo(j.folder, { name: j.name, key: j.key, content: await j.make(), mime: 'application/pdf' }), out.made++);
        else if (j.do === 'register') (await writeRegisters(r, state, j.month), out.made++);
        out.done++;
      } catch (e) {
        out.failed++;
        error ||= e.message;
        console.error('[arrange]', j.do, j.key || j.id || j.month, e.message);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  out.left = jobs.length - out.done;
  if (!queue.length && !out.failed) await r.storage.dropEmpty(['bills', 'documents']).catch((e) => console.error('[arrange]', e.message));
  await freeLock(r, token, { ...out, ...(error ? { error } : {}) });
  return { ...out, ...(error ? { error } : {}) };
}

export const arrangeStatus = async (r) => (await readSystem(r)).arrange?.last || null;
