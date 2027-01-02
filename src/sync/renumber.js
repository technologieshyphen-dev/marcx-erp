// Bill numbers when two people save at the same moment.
//
// Every browser gives the next number from the counters it knows (state.n). When the server's counter has
// already moved on, the numbers this browser gave are shifted up by the difference — in the record ids and
// everywhere they are mentioned — so both bills are kept, each with its own number.

// R-27, P-119, MX-451 (and its items MX-451-2): the running numbers. PM/26-27/0001, TMP-26-0001, PF-26-0001: numbers of before and inside ones
const NUM_RE = /([A-Z]{1,5}\/\d{2}-\d{2})\/(\d{4,})|\b((?:MX|TMP|PF)-\d{2})-(\d{4,})|\b([A-Z]{1,5})-(\d{1,6})\b/g;

/** { MX: { after: 451, upto: 452, by: 1 } } : the numbers 452 that this browser gave become +1. Nothing else does: R-32 is also a gas. */
export function shiftsFor(clientBase = {}, clientNow = {}, server = {}) {
  const out = {};
  for (const [series, now] of Object.entries(clientNow || {})) {
    const base = +clientBase?.[series] || 0;
    const srv = +server?.[series] || 0;
    if (+now > base && srv > base) out[series] = { after: base, upto: +now, by: srv - base };
  }
  return out;
}

export const hasShifts = (shifts) => !!shifts && Object.keys(shifts).length > 0;

/** Renames numbers inside one text. */
export function renameText(text, shifts) {
  if (typeof text !== 'string' || !/[/-]/.test(text)) return text;
  return text.replace(NUM_RE, (all, doc, docNum, temp, tempNum, plain, plainNum) => {
    const series = doc || temp || plain;
    const num = docNum || tempNum || plainNum;
    const s = Object.hasOwn(shifts, series) ? shifts[series] : null;
    if (!s || +num <= s.after || +num > (s.upto ?? Infinity)) return all;
    return `${series}${doc ? '/' : '-'}${plain ? +num + s.by : String(+num + s.by).padStart(4, '0')}`;
  });
}

/** Deep copy with every number renamed (values and object keys). */
export function renameDeep(value, shifts) {
  if (typeof value === 'string') return renameText(value, shifts);
  if (Array.isArray(value)) return value.map((v) => renameDeep(v, shifts));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [renameText(k, shifts), renameDeep(v, shifts)]));
  return value;
}

/** The whole local book after the server renamed numbers this browser gave. */
export function renameState(state, shifts) {
  // numbers given after that save was sent move as well
  const all = Object.fromEntries(Object.entries(shifts).map(([k, s]) => [k, { ...s, upto: Math.max(+s.upto || 0, +state.n?.[k] || 0) }]));
  const next = renameDeep(state, all);
  next.n = { ...(state.n || {}) };
  for (const [series, s] of Object.entries(shifts)) next.n[series] = (+next.n[series] || 0) + s.by;
  return next;
}
