// One running number for all sale bills, like the owner's sheet: MRC-386, MRC-387 …
//   settings.saleNo = { prefix: 'MRC', next: 440 }   set by the owner, or taken from the sheet numbers in the remarks
//   n['MRC'] = 439                                    the last number given
// Without a prefix the older series stay (INV/26-27/0001, BOS/26-27/0001).
const PREFIX_RE = /^[A-Z]{2,5}$/;

/** "Sheet: mrc-386" in the remark (or note) of a December bill → { prefix: 'MRC', no: 386 }, or null. */
export function sheetNo(s) {
  if (!s) return null;
  const own = /^([a-z]{2,5})-?(\d{1,6})$/i.exec(s.sheet || ''); // brought in from the Money Master sheet
  const m = own || /\bsheet\b[\s:.#(-]*([a-z]{2,5})[\s-]*(\d{1,6})\b/i.exec(`${s.remark || ''} ${s.notes || ''}`);
  return m ? { prefix: m[1].toUpperCase(), no: +m[2] } : null;
}
/** The number people know the bill by: the sheet's MRC number for the bills of December, else its own number. */
export function billName(s) {
  const n = sheetNo(s);
  return n ? `${n.prefix}-${n.no}` : s?.id || '';
}

/**
 * The highest number used so far with this prefix: in the book, in the sheet's numbers, by the counter.
 * The sheet gives an item its number when it is bought, so the numbers of purchases count too.
 */
export function lastSaleNo(e, prefix) {
  let last = +e.n?.[prefix] || 0;
  const own = new RegExp(`^${prefix}-(\\d+)$`);
  for (const s of e.sales || []) {
    const m = own.exec(s.id);
    if (m) last = Math.max(last, +m[1]);
  }
  for (const s of [...(e.sales || []), ...(e.purchases || [])]) {
    const n = sheetNo(s);
    if (n?.prefix === prefix) last = Math.max(last, n.no);
  }
  return last;
}
/** The prefix most sheet remarks carry, or ''. */
export function sheetPrefix(e) {
  const seen = {};
  for (const s of e.sales || []) {
    const n = sheetNo(s);
    if (n) seen[n.prefix] = (seen[n.prefix] || 0) + 1;
  }
  return Object.entries(seen).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** The running series in use, or null while the older series are used. */
export const saleSeries = (e) => (PREFIX_RE.test(e.settings?.saleNo?.prefix || '') && e.n?.[e.settings.saleNo.prefix] != null ? e.settings.saleNo.prefix : null);
/** The number the next sale bill gets, for showing it before it is saved. */
export const nextSaleName = (e) => (saleSeries(e) ? `${saleSeries(e)}-${(+e.n[saleSeries(e)] || 0) + 1}` : '');
export function takeSaleNo(e) {
  const p = saleSeries(e);
  e.n[p] = (+e.n[p] || 0) + 1;
  return `${p}-${e.n[p]}`;
}

/** Owner: prefix and next number. A number that is used already can never be given again. */
export function setSaleSeries(e, { prefix, next }) {
  const p = String(prefix || '').trim().toUpperCase();
  if (!PREFIX_RE.test(p)) throw new Error('Prefix: 2 to 5 letters, for example MRC');
  if (['PB', 'PM', 'PR', 'PF', 'CN', 'DN', 'SR', 'RF', 'RR', 'DC', 'CR', 'TR', 'CAP', 'HR', 'PRN', 'MX', 'INV', 'BOS'].includes(p)) throw new Error(`${p} is used for another kind of entry — choose other letters`);
  const last = lastSaleNo({ ...e, n: {} }, p);
  const n = Math.round(+next);
  if (!(n > 0)) throw new Error('Type the next bill number');
  if (n <= last) throw new Error(`${p}-${last} is used already. The next number must be ${last + 1} or more`);
  e.settings.saleNo = { prefix: p, next: n };
  (e.n ||= {})[p] = n - 1;
  return `${p}-${n}`;
}
/**
 * Once, on the server: a book whose bills carry the sheet's numbers goes on with that series.
 * → 'MRC-440' when it was switched on now, else ''.
 */
export function startSaleSeries(e) {
  if (e.settings?.saleNo?.prefix) return '';
  const p = sheetPrefix(e);
  return p ? setSaleSeries(e, { prefix: p, next: lastSaleNo(e, p) + 1 }) : '';
}
