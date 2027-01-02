// ERP data repository on top of a storage backend.
// Layout: "meta" document { version, settings, n, ack, rev, collections[], updatedAt, updatedBy }
//         plus one document per collection holding an array of records with a string `id`.
//
// Saving (data safety): the meta document names a reserved "slot" for the next save. A save first creates
// the slot file — Google Drive lets only one request do that — and only then writes. Everyone else waits,
// loads the newer data and applies their change again, so nothing is overwritten and no bill number is
// given twice. The slot file is also a journal: if a save dies half-way, the next one finishes it.
import crypto from 'node:crypto';
import { PARTNER_ACTIONS, canAdd, isAdmin, isPartner, ownWorkOnly, priceShown, seesPast } from '../src/lib/access.js';
import { holdProblem } from '../src/lib/holds.js';
import { skuPriceProblem } from '../src/lib/proforma.js';
import { rangeFor, teamForStaff } from '../src/lib/actions.js';
import { STAMPED } from '../src/lib/live.js';
import { offList, rangeText } from '../src/lib/prices.js';
import { findBySku, skuProblem } from '../src/lib/sku.js';
import { DATA_VERSION, migrate } from '../src/lib/migrate.js';
import { diffState } from '../src/sync/diff.js';
import { hasShifts, renameDeep, renameText, shiftsFor } from '../src/sync/renumber.js';
import { authorizeOp, authorizeSettings, mergeHidden, ownScope, redactFor } from './policy.js';
import { assertDocName } from './storage.js';

const META = 'meta';
const META_KEYS = ['version', 'settings', 'n', 'ack'];
const RESERVED = new Set([META, 'auth', 'seen', 'system', 'deletedlog']);
const WAIT_MS = 45_000; // a save that has not finished after this long is taken over
const BUDGET_MS = 24_000; // give up (the browser tries again) before the server's own time limit
const KEEP_BATCHES = 80;
const httpError = (status, message) => Object.assign(new Error(message), { status });
const setupRequired = () => Object.assign(new Error('The company is not set up yet.'), { status: 409, code: 'setup_required' });

/** Facts about the book itself that stay when its content is replaced or upgraded. */
const lasting = (meta) => Object.fromEntries(['startedAt', 'bookRev'].filter((k) => meta?.[k]).map((k) => [k, meta[k]]));

export const isCollection = (key, value) => Array.isArray(value);

/** Splits a full ERP state object into the meta document and collection arrays. */
export function splitState(state) {
  const meta = {};
  const collections = {};
  for (const [key, value] of Object.entries(state)) {
    if (isCollection(key, value)) collections[key] = value;
    else meta[key] = value;
  }
  return { meta, collections };
}

/** The part of the book this user may load (password hashes, and for limited roles much more, removed). */
export function sanitize(state, user) {
  return redactFor(state, user);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const conflict = (message) => Object.assign(new Error(message), { status: 409, code: 'conflict' });

// Saves inside one server process queue up here, so they rarely have to compete for a slot.
let queue = Promise.resolve();
const inOrder = (fn) => {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => null,
    () => null
  );
  return run;
};

/** Fields where the latest value simply wins when two devices write them together. */
const LAST_WINS = new Set(['lastLogin', 'updatedAt', 'updatedBy']);

/** Puts two people's changes to one field together, or returns undefined when that is not possible. */
function mergeField(key, base, current, wanted) {
  if (same(current, base) || same(current, wanted)) return { value: wanted };
  if (LAST_WINS.has(key)) return { value: wanted };
  if (Array.isArray(current) && Array.isArray(wanted)) {
    const b = Array.isArray(base) ? base : [];
    const grows = (list) => list.length >= b.length && b.every((x, i) => same(x, list[i]));
    if (grows(current) && grows(wanted)) return { value: [...current, ...wanted.slice(b.length)] };
    if (key === 'types') return { value: [...new Set([...current, ...wanted])] };
  }
  return undefined;
}

const NAMES = { units: 'Unit', contacts: 'Contact', sales: 'Invoice', purchases: 'Purchase', pay: 'Payment', receipts: 'Receipt', notes: 'Note', items: 'Item', users: 'Login', expenses: 'Expense', income: 'Other income', settings: 'Settings' };

/** Applies one browser's changed fields on top of the stored record. */
function mergeRecord(collection, existing, op) {
  if (!op.was || !existing) return op.record;
  const out = { ...existing };
  for (const key of Object.keys(op.was)) {
    const wanted = op.record[key];
    const m = mergeField(key, op.was[key], existing[key] ?? null, wanted ?? null);
    if (!m) {
      if (collection === 'units' && key === 'status') throw conflict(`${existing.serial || existing.id} was just changed by someone else (now ${String(existing.status).replace('_', ' ')}${existing.sale ? ` on ${existing.sale}` : ''}). Check the stock and try again.`);
      if (collection === 'units' && ['sale', 'dealer', 'location'].includes(key)) throw conflict(`${existing.serial || existing.id} was just moved or sold by someone else. Check the stock and try again.`);
      throw conflict(`${NAMES[collection] || 'Record'} ${existing.name || existing.id} was changed by someone else at the same moment. The latest copy is loaded — please do your change again.`);
    }
    if (wanted === undefined) delete out[key];
    else out[key] = key in op.record && m.value === wanted ? wanted : m.value;
  }
  out.id = existing.id;
  return out;
}

/** The browser's time of an entry when it is about right, else the server's. */
const near = (at) => (at && Math.abs(Date.parse(at) - Date.now()) < 15 * 60_000 ? at : new Date().toISOString());
const refKey = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export class Repo {
  constructor(storage, { onChange } = {}) {
    this.storage = storage;
    this.onChange = onChange || (() => {});
  }

  async meta() {
    return this.storage.read(META);
  }

  /**
   * One safe save. `prepare(meta)` works out the change from the stored data and returns
   *   { writes: { collection: rows }, next: metaDocument, ops, result } — or { result } when nothing changes.
   * It runs again from the newest data whenever someone else saved first.
   */
  async commit(by, prepare) {
    return inOrder(async () => {
      const started = Date.now();
      for (;;) {
        let meta = await this.meta();
        if (!meta) throw setupRequired();
        if (!meta.slot) meta = await this.#openSlots(meta);
        const plan = await prepare(meta);
        if (!plan.writes && !plan.next) return plan.result;
        const next = { ...(plan.next || meta), rev: (meta.rev || 0) + 1, slot: await this.storage.newSlot(), updatedAt: new Date().toISOString(), updatedBy: by };
        const claim = await this.storage.claimSlot(meta.slot, { token: crypto.randomUUID(), rev: next.rev, at: Date.now(), by, ops: plan.ops || null, docs: plan.full ? plan.writes : null, next });
        if (claim.ok) {
          await Promise.all(Object.entries(plan.writes || {}).map(([name, rows]) => this.storage.write(name, rows)));
          await this.storage.write(META, next);
          this.onChange(this, Object.keys(plan.writes || {}), plan.ops || []);
          return typeof plan.result === 'function' ? plan.result(next) : plan.result;
        }
        if (claim.bad) {
          // The reserved id cannot be used (another Google account was connected): reserve a new one.
          await this.storage.write(META, { ...meta, slot: await this.storage.newSlot() });
          continue;
        }
        await this.#waitFor(meta, claim.journal, started);
      }
    });
  }

  async #openSlots(meta) {
    await this.storage.write(META, { ...meta, slot: await this.storage.newSlot() });
    await sleep(this.storage.kind === 'drive' ? 900 : 20);
    return this.meta();
  }

  /** Waits until the save that holds the slot is finished; finishes it from its journal if it died. */
  async #waitFor(meta, journal, started) {
    const taken = journal?.at || Date.now();
    for (let i = 0; ; i++) {
      await sleep(Math.min(250 + i * 150, 1200) + Math.random() * 150);
      const now = await this.meta();
      if ((now?.rev || 0) > (meta.rev || 0) || now?.slot !== meta.slot) return;
      if (journal && Date.now() - taken > WAIT_MS) return this.#finish(journal);
      if (!journal) journal = await this.storage.readSlot(meta.slot);
      if (Date.now() - started > BUDGET_MS) throw Object.assign(new Error('Someone else is saving right now — your change will be sent again in a moment.'), { status: 503, code: 'busy' });
    }
  }

  async #finish(journal) {
    if (journal.docs) await Promise.all(Object.entries(journal.docs).map(([name, rows]) => this.storage.write(name, rows)));
    else {
      const ops = journal.ops || [];
      const names = [...new Set(ops.map((o) => o.collection))];
      const docs = await this.storage.readMany(names);
      for (const name of names) {
        const rows = Array.isArray(docs[name]) ? docs[name] : [];
        ops.filter((o) => o.collection === name).forEach((o) => putRow(rows, o));
        await this.storage.write(name, rows);
      }
    }
    await this.storage.write(META, journal.next);
    this.onChange(this, [], []);
  }

  /**
   * Writes a complete state (first set-up, restored backup, start of the real book).
   * `guard(meta)` may stop it, looking at the newest stored book; `extra` goes into the meta document.
   */
  async writeState(state, by = 'System', { extra = {}, guard = null } = {}) {
    const { meta, collections } = splitState(state);
    Object.keys(collections).forEach(assertDocName);
    const prepare = async (prev) => {
      if (prev) guard?.(prev);
      const next = { ...meta, ...lasting(prev), ...extra, collections: Object.keys(collections), batches: prev?.batches || [] };
      if (prev) next.bookRev = (prev.rev || 0) + 1; // pages that still show the older book may not save into this one
      if (next.startedAt && !next.settings?.startedOn) next.settings = { ...next.settings, startedOn: next.startedAt.slice(0, 10) };
      return { writes: collections, full: true, next, result: (saved) => saved };
    };
    if (await this.meta()) return this.commit(by, prepare);
    const plan = await prepare(null);
    await Promise.all(Object.entries(collections).map(([name, rows]) => this.storage.write(name, rows)));
    const next = { ...plan.next, rev: 1, slot: await this.storage.newSlot(), updatedAt: new Date().toISOString(), updatedBy: by };
    await this.storage.write(META, next);
    this.onChange(this, Object.keys(collections), []);
    return next;
  }

  async #stateFrom(meta) {
    const docs = await this.storage.readMany(meta.collections || []);
    const state = {};
    for (const k of META_KEYS) if (k in meta) state[k] = meta[k];
    for (const name of meta.collections || []) state[name] = docs[name] || [];
    return state;
  }

  /** Loads the full state. Throws 409 setup_required before the first-run setup. */
  async loadState() {
    const meta = await this.meta();
    if (!meta) throw setupRequired();
    if ((meta.version || 0) < DATA_VERSION) {
      await this.#upgrade();
      return this.loadState();
    }
    return { state: await this.#stateFrom(meta), rev: meta.rev || 0, updatedAt: meta.updatedAt, updatedBy: meta.updatedBy };
  }

  /** One-time upgrade of an older book. A backup copy is saved first. */
  async #upgrade() {
    let backed = false;
    await this.commit('System (upgrade)', async (meta) => {
      if ((meta.version || 0) >= DATA_VERSION) return { result: null };
      const state = await this.#stateFrom(meta);
      if (!backed) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        await this.storage.saveFile('backup', `before-upgrade-v${state.version || 0}-${stamp}.json`, JSON.stringify({ format: 'MARCX_ERP_BACKUP', version: 1, data: state }), 'application/json');
        backed = true;
      }
      const { meta: m, collections } = splitState(migrate(structuredClone(state)));
      return { writes: collections, full: true, next: { ...m, ...lasting(meta), collections: Object.keys(collections), batches: meta.batches || [] }, result: null };
    });
    await this.storage.tidy?.().catch((e) => console.error('[tidy]', e.message));
  }

  async users() {
    return (await this.storage.read('users')) || [];
  }

  async findUserByLogin(login) {
    const needle = String(login || '').trim().toLowerCase();
    const users = await this.users();
    return users.find((u) => [u.username, u.email, u.phone].filter(Boolean).map((v) => String(v).toLowerCase()).includes(needle));
  }

  /**
   * Runs one action on the newest book and saves everything it changed, deletions too. Only for the server's own
   * endpoints, which check the login (and the e-mailed code) themselves. → what `action(state)` returned.
   */
  async mutate(by, action) {
    await this.loadState(); // upgrades an older book first
    return this.commit(by, async (meta) => {
      const state = await this.#stateFrom(meta);
      const after = structuredClone(state);
      const result = await action(after);
      const { ops, meta: patch } = diffState(state, after);
      if (!ops.length && !patch.n && !patch.settings) return { result };
      const names = [...new Set(ops.map((o) => o.collection))];
      const next = { ...meta, collections: [...new Set([...(meta.collections || []), ...names])] };
      if (patch.n) next.n = after.n;
      if (patch.settings) next.settings = after.settings;
      return { writes: Object.fromEntries(names.map((n) => [n, after[n]])), next, ops, result };
    });
  }

  /** Adds a line to the audit log from the server itself (opened ID files, backups …). */
  async log(user, action, ref = '', detail = '') {
    const id = `L${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    const record = { id, at: new Date().toISOString(), user: user?.name || 'System', action, ref, detail };
    return this.applyOps(user || { id: 'system', name: 'System', role: 'owner' }, [{ op: 'create', collection: 'audit', id, index: 0, record }]);
  }

  /**
   * Applies a batch of record operations.
   * ops: [{ op: 'create'|'update'|'delete', collection, id, record?, index?, was? }]
   * metaPatch: { settings?, n?, ack?, version?, nWas?, settingsWas? }
   * batch: id of this batch — the same batch sent twice (lost answer) is applied once.
   * → { rev, changed, renamed? }  renamed = number shifts the browser must apply to its own copy.
   */
  async applyOps(user, ops = [], metaPatch = {}, batch = '') {
    if (!Array.isArray(ops)) throw httpError(400, 'ops must be an array');
    for (const op of ops) {
      if (!op || typeof op !== 'object') throw httpError(400, 'Invalid operation');
      if (!['create', 'update', 'delete'].includes(op.op)) throw httpError(400, `Unknown op "${op.op}"`);
      assertDocName(op.collection);
      if (RESERVED.has(op.collection)) throw httpError(400, 'Reserved collection name');
      const id = op.id ?? op.record?.id;
      if (typeof id !== 'string' || !id) throw httpError(400, 'Every record needs a string id');
      if (op.op !== 'delete' && (!op.record || typeof op.record !== 'object' || Array.isArray(op.record))) throw httpError(400, 'record must be an object');
      if (!user) throw httpError(401, 'Sign in first');
    }
    return this.commit(user?.name || 'System', async (meta) => {
      const done = batch && (meta.batches || []).find((b) => b.id === batch);
      if (done) return { result: { rev: meta.rev || 0, changed: 0, again: true, ...(done.renamed ? { renamed: done.renamed } : {}) } };

      // 1 · bill numbers: shift the ones this browser gave if the counters have moved on meanwhile.
      const shifts = metaPatch?.nWas ? shiftsFor(metaPatch.nWas, metaPatch.n, meta.n) : {};
      const byCollection = new Map();
      for (const raw of ops) {
        const id = raw.id ?? raw.record?.id;
        const op = hasShifts(shifts) ? { ...raw, id: renameText(id, shifts), record: raw.record && renameDeep(raw.record, shifts) } : { ...raw, id };
        if (op.record) op.record = { ...op.record, id: op.id };
        if (!byCollection.has(op.collection)) byCollection.set(op.collection, []);
        byCollection.get(op.collection).push(op);
      }
      const metaChanges = this.authorizeMeta(user, metaPatch, meta);
      if (!byCollection.size && !metaChanges) return { result: { rev: meta.rev || 0, changed: 0 } };

      // 2 · every operation is checked against the stored record before anything is written.
      const names = [...byCollection.keys()];
      const docs = await this.storage.readMany(names);
      if (byCollection.has('items')) sameItems(byCollection, docs.items || []);
      // A staff login does not see the people of the others: a number we know already becomes that person, without a word about him.
      const met = ownWorkOnly(user) && byCollection.has('contacts') && samePeople(byCollection, docs.contacts || []);
      const own = ownWorkOnly(user) ? ownScope(await this.storage.readMany(['purchases', 'contacts']), user, [...byCollection.values()].flat()) : null;
      const newSales = (byCollection.get('sales') || []).filter((o) => o.op === 'create');
      if (newSales.length && !isAdmin(user)) await this.#checkFloor(newSales, meta.settings || {}, docs.units);
      if (!isAdmin(user)) await this.#checkListPrice(user, [...newSales, ...(byCollection.get('proformas') || []).filter((o) => o.op !== 'delete' && o.record?.status !== 'converted')], docs);
      if (newSales.length || byCollection.has('proformas')) await this.#checkHold(newSales, byCollection.get('proformas') || []);
      if (byCollection.has('purchases') && !isAdmin(user)) await this.#checkRange(byCollection, docs);
      const writes = {};
      const applied = [];
      for (const name of names) {
        const rows = Array.isArray(docs[name]) ? docs[name] : [];
        const at = new Map(rows.map((r) => [r?.id, r]));
        for (const op of byCollection.get(name)) {
          const existing = at.get(op.id) || null;
          if (op.op === 'create' && existing) {
            if (same({ ...existing, enteredAt: '', enteredBy: '' }, { ...op.record, enteredAt: '', enteredBy: '' })) continue; // the same record again
            if (isAdmin(user) && !metaPatch?.nWas) op.op = 'update';
            else throw conflict(`${op.id} already exists — the latest copy is loaded, please try again.`);
          }
          if (op.op === 'update' && !existing && op.was) throw conflict(`${op.id} is no longer there. The latest copy is loaded.`);
          if (op.op === 'update' && existing) op.record = mergeRecord(name, existing, op);
          if (!OURS.has(op)) authorizeOp(user, op, existing, { settings: meta.settings || {}, batch: [...byCollection.values()].flat(), own });
          // Who entered it and when comes from the login, not from what the browser says.
          if (op.op === 'create' && STAMPED[name]) Object.assign(op.record, { enteredBy: user.id, enteredAt: near(op.record.enteredAt) });
          if (op.op === 'update' && existing && !OURS.has(op)) op.record = mergeHidden(name, existing, op.record, user);
          if (op.op === 'create' || (op.op === 'update' && name === 'units' && existing?.serial !== op.record.serial)) checkUnique(name, op.record, rows, user);
          if (name === 'items' && op.op !== 'delete' && op.record.sku !== existing?.sku) checkSku(user, op.record, existing, rows, meta.settings);
          // a trimmed copy has fewer rows: its places mean nothing here, new entries go to the end
          const row = { op: op.op, collection: name, id: op.id, record: op.record, index: op.index && !seesPast(user) ? undefined : op.index };
          // what a correction changed, for the e-mail to the investor (server/notify.js)
          if (op.op === 'update' && existing && name === 'capital') row.was = Object.fromEntries(['amount', 'date', 'mode', 'status'].filter((k) => existing[k] !== op.record[k]).map((k) => [k, existing[k] ?? null]));
          putRow(rows, row);
          if (op.op === 'delete') at.delete(op.id);
          else at.set(op.id, op.record);
          applied.push(row);
        }
        writes[name] = rows;
      }

      // 3 · counters, settings and the meta document.
      const next = { ...meta };
      if (metaChanges) {
        if (metaChanges.settings) next.settings = metaChanges.settings;
        if (metaChanges.ack !== undefined) next.ack = metaChanges.ack;
        if (metaChanges.version !== undefined) next.version = metaChanges.version;
        if (metaChanges.n) {
          // Counters only move forward.
          next.n = { ...(meta.n || {}) };
          for (const [k, v] of Object.entries(metaChanges.n)) next.n[k] = Math.max(Number(next.n[k]) || 0, (Number(v) || 0) + (shifts[k]?.by || 0));
        }
      }
      next.collections = [...new Set([...(meta.collections || []), ...names])];
      const renamed = hasShifts(shifts) ? shifts : undefined;
      if (batch) next.batches = [...(meta.batches || []), { id: batch, renamed }].slice(-KEEP_BATCHES);
      return { writes, next, ops: applied, result: (n) => ({ rev: n.rev, changed: applied.length + (metaChanges ? 1 : 0), ...(renamed ? { renamed } : {}), ...(met ? { behind: true } : {}) }) };
    });
  }

  /** A sale below cost + minimum profit can only be posted by an admin — also for logins that do not see costs. */
  async #checkFloor(sales, settings, units) {
    const min = +settings.minProfit || 0;
    if (min <= 0) return;
    const more = await this.storage.readMany([...(units ? [] : ['units']), 'jobs']);
    const stock = new Map((units || more.units || []).map((u) => [u.id, u]));
    const repair = {};
    for (const j of more.jobs || []) if (j.status === 'Done') repair[j.unit] = (repair[j.unit] || 0) + (+j.cost || 0);
    for (const op of sales) {
      for (const l of op.record.lines || []) {
        const u = stock.get(l.unit);
        if (!u) continue;
        const price = op.record.tax === 'full' ? (l.base ?? l.price / 1.18) : +l.price;
        if (price < (+u.price || 0) + (repair[u.id] || 0) + min - 0.5) throw httpError(403, `${u.serial}: the price is below the minimum — use “Send for approval” (the owner or an admin)`);
      }
    }
  }

  /** What is on hold on a proforma is not sold on another bill, and not promised twice: also when two people save at the same moment. */
  async #checkHold(sales, proformas) {
    const book = await this.storage.readMany(['units', 'proformas', 'contacts', 'purchases']);
    for (const o of sales) {
      const wrong = holdProblem(book, (o.record.lines || []).map((l) => l.unit), o.record.pf || '');
      if (wrong) throw conflict(wrong);
    }
    for (const o of proformas.filter((x) => x.op === 'create' && x.record)) {
      const wrong = holdProblem(book, (o.record.lines || []).map((l) => l.unit).filter(Boolean), o.id);
      if (wrong) throw conflict(wrong);
    }
  }

  /** A purchase for more than the purchase price of the list is marked here too, so that it is always under “Bought for more”. */
  async #checkRange(byCollection, docs) {
    const more = await this.storage.readMany(['priceList', 'staff', 'users']);
    if (!(more.priceList || []).length) return;
    const units = new Map([...(docs.units || []), ...(byCollection.get('units') || []).filter((o) => o.record).map((o) => o.record)].map((u) => [u.id, u]));
    for (const { op, record: pb } of byCollection.get('purchases')) {
      if (op !== 'create' || !pb) continue;
      const team = teamForStaff(more, pb.staff);
      const seen = (pb.lines || []).map((id) => units.get(id)).filter(Boolean).map((u) => ({ u, rg: rangeFor(more, { item: u.item, cond: u.cond, team }) })).filter((x) => x.rg);
      const lines = (list) => list.map(({ u, rg }) => ({ unit: u.id, sku: u.sku, serial: u.serial, price: +u.price, min: rg.min, max: rg.max, range: rg.id }));
      const over = lines(seen.filter((x) => +x.u.price > +x.rg.max));
      if (seen.length) pb.range = { status: over.length ? 'pending' : 'ok', reason: over.length ? String(pb.range?.reason || '').slice(0, 300) || 'No reason written' : '', over, below: lines(seen.filter((x) => +x.u.price < +x.rg.min)) };
    }
  }

  /** Logins that are not admins sell at their own price of the list. A quotation keeps the price it was made with. */
  async #checkListPrice(user, docsToCheck, docs) {
    if (!docsToCheck.some((o) => o.record?.lines?.length)) return;
    const more = await this.storage.readMany(['priceList', 'proformas', ...(docs.units ? [] : ['units']), 'items']);
    if (!(more.priceList || []).length) return;
    const book = { priceList: more.priceList, items: more.items || [], units: docs.units || more.units || [] };
    const itemOf = new Map(book.units.map((u) => [u.id, u.item]));
    const at = (l) => +(l.base ?? l.price);
    const offered = new Map((more.proformas || []).filter((p) => p.status !== 'cancelled').map((p) => [p.id, new Set((p.lines || []).map((l) => `${l.unit || l.item}|${at(l)}`))]));
    for (const o of docsToCheck) {
      const quoted = offered.get(o.record.pf || o.id) || new Set();
      const lines = (o.record.lines || []).filter((l) => !quoted.has(`${l.unit || l.item}|${at(l)}`) && !quoted.has(`${itemOf.get(l.unit)}|${at(l)}`));
      const sku = skuPriceProblem(book, lines, user);
      if (sku) throw httpError(403, sku);
      const [bad] = offList(book, lines, { team: user.team, shown: priceShown(user) });
      if (bad) throw httpError(403, `${bad.serial}: the price of the list is ${rangeText(bad.low, bad.list)}. For another price use “Ask for a lower price”`);
    }
  }

  authorizeMeta(user, patch, meta = {}) {
    if (!patch || typeof patch !== 'object') return null;
    const out = {};
    for (const k of ['settings', 'n', 'ack', 'version']) if (patch[k] !== undefined) out[k] = patch[k];
    if (!Object.keys(out).length) return null;
    if (!user) throw httpError(401, 'Sign in first');
    if (user.role === 'investor') {
      if (out.ack !== undefined && Object.keys(out).length === 1) return out;
      throw httpError(403, 'Investor logins are read-only');
    }
    // a partner changes no settings; with a ticked action he gives the next number of it
    if (isPartner(user) && (out.settings || out.version !== undefined || (out.n && !PARTNER_ACTIONS.some(([a]) => canAdd(user, a))))) throw httpError(403, 'Your login is view only');
    if (out.settings) {
      const base = patch.settingsWas || meta.settings || {};
      for (const k of ['live', 'openingFinal']) if (!same(base[k], out.settings[k]) && !(k === 'openingFinal' && !base[k] && user.role === 'owner')) throw httpError(403, '“Live” and the final opening position are changed on their own page only');
      for (const k of ['twoStep', 'loginList', 'codeMails']) if (!same(base[k], out.settings[k])) throw httpError(403, 'Security settings are changed by the owner, with the code from the company mailbox');
      for (const k of ['importUntil', 'approvalMail', 'saleNo', 'purchaseNo', 'numbers', 'periodRules', 'mails', 'priceSheet', 'whatsapp', 'staffSales', 'shortSkus', 'company', 'brand', 'address', 'phone', 'helpPhone', 'email', 'gstin', 'state', 'pan', 'cin', 'bank', 'bankName', 'bankAccount', 'bankIfsc', 'upi', 'logo', 'seal', 'terms']) if (!same(base[k], out.settings[k]) && user.role !== 'owner' && isAdmin(user)) throw httpError(403, 'Only the owner can change this setting');
      authorizeSettings(user, meta.settings || {}, out.settings);
      const current = meta.settings || {};
      // Limited roles load a trimmed copy of the settings: keep everything they could not see.
      if (!isAdmin(user)) out.settings = { ...current, brandCodes: { ...(current.brandCodes || {}), ...(out.settings.brandCodes || {}) } };
      else if (patch.settingsWas) {
        // Only what this admin changed; settings another admin saved meanwhile stay.
        const merged = { ...current };
        for (const k of new Set([...Object.keys(patch.settingsWas), ...Object.keys(out.settings)])) {
          if (same(patch.settingsWas[k], out.settings[k])) continue;
          if (out.settings[k] === undefined) delete merged[k];
          else merged[k] = out.settings[k];
        }
        out.settings = merged;
      }
    }
    if (out.version !== undefined && !isAdmin(user)) delete out.version;
    return Object.keys(out).length ? out : null;
  }
}

/** Puts one applied operation into a list of rows (also used to finish an interrupted save). */
function putRow(rows, op) {
  const at = rows.findIndex((r) => r && r.id === op.id);
  if (op.op === 'delete') {
    if (at >= 0) rows.splice(at, 1);
  } else if (at >= 0) rows[at] = op.record;
  else rows.splice(Number.isInteger(op.index) ? Math.max(0, Math.min(op.index, rows.length)) : rows.length, 0, op.record);
}

/** Things two people must not enter twice, even in the same second. */
/** Two people entered the same new SKU at the same moment: the second bill takes the item of the first one, and no item is made twice. */
function sameItems(byCollection, rows) {
  const same = new Map();
  const items = byCollection.get('items');
  for (const o of items) {
    const twin = o.op === 'create' && !rows.some((r) => r.id === o.id) && rows.find((r) => !r.deleted && r.sku && r.sku === o.record.sku);
    if (twin) same.set(o.id, twin);
  }
  if (!same.size) return;
  byCollection.set('items', items.filter((o) => !same.has(o.id)));
  for (const name of ['units', 'priceList']) for (const o of byCollection.get(name) || []) if (same.has(o.record?.item)) o.record = { ...o.record, item: same.get(o.record.item).id };
}
/** A new or changed SKU: the one format, never twice. The Money Master sheet may bring a code of its own (admins). */
function checkSku(user, item, existing, rows, settings) {
  if (existing && !isAdmin(user)) throw httpError(403, 'Only the owner or an admin can change a SKU');
  const bad = skuProblem(item.sku, item, settings?.brandCodes);
  if (bad && !(isAdmin(user) && item.legacy)) throw httpError(400, `SKU ${item.sku || ''}: ${bad}`);
  const twin = findBySku(rows.filter((r) => r.id !== item.id && !r.deleted), item.sku);
  if (twin && twin.sku.toLowerCase() === String(item.sku).toLowerCase()) throw conflict(`SKU ${item.sku} is already used by ${twin.brand} ${twin.model}`);
}
/** Operations the server added by itself: they need no permission of the login. */
const OURS = new WeakSet();
/** The same for people, when the login may not see who is in the list already. */
function samePeople(byCollection, rows) {
  const twins = new Map();
  const phone = (k) => String(k?.phone || '').replace(/\D/g, '').slice(-10);
  const list = byCollection.get('contacts');
  for (const o of list) {
    const twin = o.op === 'create' && phone(o.record).length === 10 && rows.find((k) => !k.deleted && k.id !== o.id && phone(k) === phone(o.record));
    if (twin) twins.set(o.id, { twin, typed: o.record });
  }
  if (!twins.size) return false;
  const add = [...twins.values()].flatMap(({ twin, typed }) => {
    const rec = { types: [...new Set([...(twin.types || []), ...(typed.types || [])])] };
    for (const k of ['idno', 'pan', 'place']) if (!twin[k] && typed[k]) rec[k] = typed[k];
    const was = Object.fromEntries(Object.keys(rec).map((k) => [k, twin[k] ?? null]));
    return same(rec, was) ? [] : [{ op: 'update', collection: 'contacts', id: twin.id, was, record: { id: twin.id, ...rec } }];
  });
  add.forEach((o) => OURS.add(o));
  byCollection.set('contacts', [...list.filter((o) => !twins.has(o.id)), ...add]);
  for (const ops of byCollection.values()) for (const o of ops) if (twins.has(o.record?.contact)) o.record = { ...o.record, contact: twins.get(o.record.contact).twin.id };
  return true;
}
function checkUnique(name, record, rows, user) {
  if (name === 'units' && record.serial) {
    // A unit that went back to its seller may be bought again.
    const twin = rows.find((r) => r.id !== record.id && !['returned', 'sent_back'].includes(r.status) && String(r.serial).toUpperCase() === String(record.serial).toUpperCase());
    if (twin) throw conflict(`Serial / IMEI ${record.serial} is already in the system${ownWorkOnly(user) ? '. Check the number on the item' : ` (${twin.pb})`}`);
  }
  if (name === 'receipts' && refKey(record.utr).length >= 6) {
    const twin = rows.find((r) => r.id !== record.id && r.status !== 'cancelled' && refKey(r.utr) === refKey(record.utr));
    if (twin) throw conflict(`This payment is already entered${ownWorkOnly(user) ? '' : ` on ${twin.id}`}`);
  }
}
