// ERP data repository on top of a storage backend.
// Layout: "meta" document { version, settings, n, ack, rev, collections[], updatedAt, updatedBy }
//         plus one document per collection holding an array of records with a string `id`.
import { can } from '../src/lib/access.js';
import { assertDocName } from './storage.js';

const META = 'meta';
const META_KEYS = ['version', 'settings', 'n', 'ack'];
const httpError = (status, message) => Object.assign(new Error(message), { status });
const setupRequired = () => Object.assign(new Error('The company is not set up yet.'), { status: 409, code: 'setup_required' });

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

/** Removes password hashes from every user except the signed-in one. */
export function sanitize(state, user) {
  return {
    ...state,
    users: (state.users || []).map((u) => (user && u.id === user.id ? u : (({ pass, ...rest }) => rest)(u))),
  };
}

export class Repo {
  constructor(storage, { onChange } = {}) {
    this.storage = storage;
    this.onChange = onChange || (() => {});
  }

  async meta() {
    return this.storage.read(META);
  }

  /** Writes a complete state (seed, reset or import). */
  async writeState(state, by = 'System') {
    const { meta, collections } = splitState(state);
    const prev = await this.meta();
    Object.keys(collections).forEach(assertDocName);
    await Promise.all(Object.entries(collections).map(([name, rows]) => this.storage.write(name, rows)));
    const next = {
      ...meta,
      rev: (prev?.rev || 0) + 1,
      collections: Object.keys(collections),
      updatedAt: new Date().toISOString(),
      updatedBy: by,
    };
    await this.storage.write(META, next);
    this.onChange(this);
    return next;
  }

  /** Loads the full state. Throws 409 setup_required before the first-run setup. */
  async loadState() {
    const meta = await this.meta();
    if (!meta) throw setupRequired();
    const docs = await this.storage.readMany(meta.collections || []);
    const state = {};
    for (const k of META_KEYS) if (k in meta) state[k] = meta[k];
    for (const name of meta.collections || []) state[name] = docs[name] || [];
    return { state, rev: meta.rev || 0, updatedAt: meta.updatedAt, updatedBy: meta.updatedBy };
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
   * Applies a batch of record operations.
   * ops: [{ op: 'create'|'update'|'delete', collection, id, record?, index? }]
   * metaPatch: { settings?, n?, ack?, version? }
   */
  async applyOps(user, ops = [], metaPatch = {}) {
    if (!Array.isArray(ops)) throw httpError(400, 'ops must be an array');
    const meta = await this.meta();
    if (!meta) throw setupRequired();
    const byCollection = new Map();
    for (const op of ops) {
      if (!op || typeof op !== 'object') throw httpError(400, 'Invalid operation');
      if (!['create', 'update', 'delete'].includes(op.op)) throw httpError(400, `Unknown op "${op.op}"`);
      assertDocName(op.collection);
      if (op.collection === META || op.collection === 'auth') throw httpError(400, 'Reserved collection name');
      const id = op.id ?? op.record?.id;
      if (typeof id !== 'string' || !id) throw httpError(400, 'Every record needs a string id');
      if (op.op !== 'delete' && (!op.record || typeof op.record !== 'object' || Array.isArray(op.record))) throw httpError(400, 'record must be an object');
      this.authorize(user, op);
      if (!byCollection.has(op.collection)) byCollection.set(op.collection, []);
      byCollection.get(op.collection).push({ ...op, id });
    }
    const metaChanges = this.authorizeMeta(user, metaPatch);
    if (!byCollection.size && !metaChanges) return { rev: meta.rev || 0, changed: 0 };

    const names = [...byCollection.keys()];
    const docs = await this.storage.readMany(names);
    let changed = 0;
    const writes = [];
    for (const name of names) {
      const rows = Array.isArray(docs[name]) ? docs[name] : [];
      for (const op of byCollection.get(name)) {
        const at = rows.findIndex((r) => r && r.id === op.id);
        if (op.op === 'delete') {
          if (at >= 0) rows.splice(at, 1), changed++;
          continue;
        }
        const record = { ...op.record, id: op.id };
        if (at >= 0) {
          // Password hashes are never sent to other users' browsers, so keep the stored one when absent.
          if (name === 'users' && !('pass' in op.record) && rows[at].pass) record.pass = rows[at].pass;
          rows[at] = record;
        } else {
          const index = Number.isInteger(op.index) ? Math.max(0, Math.min(op.index, rows.length)) : rows.length;
          rows.splice(index, 0, record);
        }
        changed++;
      }
      writes.push(this.storage.write(name, rows));
    }
    await Promise.all(writes);
    const next = { ...meta };
    if (metaChanges) {
      if (metaChanges.settings) next.settings = metaChanges.settings;
      if (metaChanges.ack !== undefined) next.ack = metaChanges.ack;
      if (metaChanges.version !== undefined) next.version = metaChanges.version;
      if (metaChanges.n) {
        // Document counters only move forward, even when two people save at the same time.
        next.n = { ...(meta.n || {}) };
        for (const [k, v] of Object.entries(metaChanges.n)) next.n[k] = Math.max(Number(next.n[k]) || 0, Number(v) || 0);
      }
    }
    next.collections = [...new Set([...(meta.collections || []), ...names])];
    next.rev = (meta.rev || 0) + 1;
    next.updatedAt = new Date().toISOString();
    next.updatedBy = user?.name || 'System';
    await this.storage.write(META, next);
    this.onChange(this);
    return { rev: next.rev, changed: changed + (metaChanges ? 1 : 0) };
  }

  authorize(user, op) {
    if (!user) throw httpError(401, 'Sign in first');
    const own = op.collection === 'users' && (op.id === user.id || op.record?.id === user.id);
    if (op.collection === 'audit') {
      if (op.op !== 'create') throw httpError(403, 'The audit log is append-only');
      return;
    }
    if (op.collection === 'users') {
      if (can(user, 'users', 'full')) return;
      if (own && op.op === 'update') return; // last login, own password
      throw httpError(403, 'Only an owner can change users');
    }
    if (user.role === 'investor') throw httpError(403, 'Investor logins are read-only');
  }

  authorizeMeta(user, patch) {
    if (!patch || typeof patch !== 'object') return null;
    const out = {};
    for (const k of ['settings', 'n', 'ack', 'version']) if (patch[k] !== undefined) out[k] = patch[k];
    if (!Object.keys(out).length) return null;
    if (!user) throw httpError(401, 'Sign in first');
    if (user.role === 'investor') {
      if (out.ack !== undefined && Object.keys(out).length === 1) return out;
      throw httpError(403, 'Investor logins are read-only');
    }
    if (out.settings && !(can(user, 'settings', 'full') || can(user, 'items', 'full'))) {
      throw httpError(403, 'Your role cannot change company settings');
    }
    return out;
  }
}
