// Turns two versions of the ERP state into record-level create / update / delete operations.
// Every array of records ({ id }) is a collection; other top-level keys (settings, n, …) are metadata.
// Updates also carry the old value of each changed field (`was`), so the server can put two people's
// changes to the same record together, or refuse when both changed the same field.

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

function changedFields(old, record) {
  const was = {};
  for (const k of new Set([...Object.keys(old), ...Object.keys(record)])) {
    if (!same(old[k], record[k])) was[k] = old[k] === undefined ? null : old[k];
  }
  return was;
}

export function diffState(prev, next) {
  const ops = [];
  const meta = {};
  const keys = new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]);
  for (const key of keys) {
    const a = prev?.[key];
    const b = next?.[key];
    if (a === b) continue;
    if (Array.isArray(a) || Array.isArray(b)) {
      const before = new Map((Array.isArray(a) ? a : []).filter((r) => r && r.id != null).map((r) => [String(r.id), r]));
      const seen = new Set();
      (Array.isArray(b) ? b : []).forEach((record, index) => {
        if (!record || record.id == null) return;
        const id = String(record.id);
        seen.add(id);
        const old = before.get(id);
        if (!old) ops.push({ op: 'create', collection: key, id, record, index });
        else if (!same(old, record)) ops.push({ op: 'update', collection: key, id, record, was: changedFields(old, record) });
      });
      for (const id of before.keys()) if (!seen.has(id)) ops.push({ op: 'delete', collection: key, id });
    } else if (!same(a, b)) {
      meta[key] = b;
    }
  }
  // The counters / settings this browser started from (see renumber.js and Repo.applyOps).
  if (meta.n) meta.nWas = prev?.n || {};
  if (meta.settings) meta.settingsWas = prev?.settings || {};
  return { ops, meta, empty: !ops.length && !Object.keys(meta).length };
}
