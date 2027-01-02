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
  // purchases have their own numbers (MX-…) now: their sheet remark uses up no sale number
  for (const s of [...(e.sales || []), ...(buySeries(e) ? [] : e.purchases || [])]) {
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

/** One series MX-### for purchases and sales together (settings.numbers, see names.js). */
const oneSeries = (e) => !!e.settings?.numbers && e.n?.MX != null;
/** The running series in use, or null while the older series are used. */
export const saleSeries = (e) => (oneSeries(e) ? 'MX' : PREFIX_RE.test(e.settings?.saleNo?.prefix || '') && e.n?.[e.settings.saleNo.prefix] != null ? e.settings.saleNo.prefix : null);
/** The number the next sale bill gets, for showing it before it is saved. */
export const nextSaleName = (e) => (saleSeries(e) ? `${saleSeries(e)}-${(+e.n[saleSeries(e)] || 0) + 1}` : '');
export function takeSaleNo(e) {
  if (oneSeries(e)) return takeBuyNo(e);
  const p = saleSeries(e);
  e.n[p] = (+e.n[p] || 0) + 1;
  return `${p}-${e.n[p]}`;
}

/** Owner: prefix and next number. A number that is used already can never be given again. */
export function setSaleSeries(e, { prefix, next }) {
  const p = String(prefix || '').trim().toUpperCase();
  if (!PREFIX_RE.test(p)) throw new Error('Prefix: 2 to 5 letters, for example MRC');
  if (['PB', 'PM', 'PR', 'PF', 'CN', 'DN', 'SR', 'RF', 'RR', 'DC', 'CR', 'TR', 'CAP', 'HR', 'PRN', 'MX', 'TMP', 'INV', 'BOS'].includes(p)) throw new Error(`${p} is used for another kind of entry — choose other letters`);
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

// ---- bills: MX-444, MX-445 … -----------------------------------------------------------------------------------------
//   Until 2 January 2027 only purchases, since then purchases and sales take the next number of the same series.
//   settings.purchaseNo = { prefix: 'MX', next: 444 }   the owner lines it up with his sheet
//   n['MX'] = 443                                         the last number given
// The bills of before keep their number (PB/26-27/0061) in the book; people see the number of the sheet: MX-442.
export const BUY = 'MX';
const BUY_ID = /^MX-(\d{1,6})$/;
/** All sheet numbers a purchase carries: "Sheet: mrc-386", "Sheet bill mrc-442", "mrc 442". The first one is its number. */
function buySheetNos(p) {
  if (!p || BUY_ID.test(p.id)) return [];
  const own = sheetNo(p);
  const text = `${p.remark || ''} ${p.notes || ''}`;
  const more = [...text.matchAll(/\bmrc[\s.:#-]*(\d{1,6})\b/gi), ...text.matchAll(/\bsheet\s+(?:bill|no|number|item)\b[\s.:#(-]*(?:no\b[\s.:#-]*)?(\d{1,6})\b/gi)].map((m) => +m[1]);
  return [...new Set([...(own ? [own.no] : []), ...more])];
}
/** The number people know a purchase by: its own MX number, else the number of the sheet, else the old PB number. */
export function buyName(p) {
  const [no] = buySheetNos(p);
  return no ? `${BUY}-${no}` : p?.id || '';
}
/** Is this the number of a purchase bill (and not of a sale)? */
export const isBuyNo = (v) => /^PB\//.test(v || '') || BUY_ID.test(v || '');
/** A number of the book, not a free text: PM/26-27/0001, MRC-440, MX-444. */
export const isDocNo = (v) => /\/|^[A-Z]{1,5}-\d+$|^PF-\d\d-\d+$/.test(v || '');
/** The old number of a bill that is shown with its sheet number, else ''. */
export const oldBuyNo = (p) => (p && buyName(p) !== p.id ? p.id : '');
/** Purchases that keep the PB number, because nobody wrote a sheet number on them. */
export const withoutSheetNo = (e) => (e.purchases || []).filter((p) => !BUY_ID.test(p.id) && buyName(p) === p.id);

export function lastBuyNo(e) {
  let last = +e.n?.[BUY] || 0;
  for (const p of e.purchases || []) last = Math.max(last, +(BUY_ID.exec(p.id)?.[1] || 0), ...buySheetNos(p));
  for (const s of e.sales || []) last = Math.max(last, +(BUY_ID.exec(s.id)?.[1] || 0));
  // a deleted bill keeps its number too
  for (const b of e.bin || []) for (const x of b.rows || []) if (['purchases', 'sales'].includes(x.collection)) last = Math.max(last, +(BUY_ID.exec(x.record?.id)?.[1] || 0));
  return last;
}
export const buySeries = (e) => !!e.settings?.purchaseNo && e.n?.[BUY] != null;
export const nextBuyName = (e) => (buySeries(e) ? `${BUY}-${(+e.n[BUY] || 0) + 1}` : '');
export function takeBuyNo(e) {
  e.n[BUY] = (+e.n[BUY] || 0) + 1;
  // a number that was written on an older bill meanwhile is not given twice
  const taken = (no) => (e.purchases || []).some((p) => p.id === `${BUY}-${no}` || buySheetNos(p).includes(no)) || (e.sales || []).some((s) => s.id === `${BUY}-${no}`);
  while (taken(e.n[BUY])) e.n[BUY]++;
  return `${BUY}-${e.n[BUY]}`;
}
/** Owner: the number of the next bill, to line it up with the sheet again. */
export function setBuySeries(e, next) {
  const last = lastBuyNo({ ...e, n: {} });
  const n = Math.round(+next);
  if (!(n > 0) || n > 999999) throw new Error('Type the next bill number');
  if (n <= last) throw new Error(`${BUY}-${last} is used already. The next number must be ${last + 1} or more`);
  e.settings.purchaseNo = { prefix: BUY, next: n };
  (e.n ||= {})[BUY] = n - 1;
  return `${BUY}-${n}`;
}
/** Once, on the server: purchases go on after the last number of the sheet. → 'MX-444' when it was switched on now, else ''. */
export function startBuySeries(e) {
  if (e.settings?.purchaseNo) return '';
  let last = lastBuyNo(e);
  for (const s of e.sales || []) last = Math.max(last, sheetNo(s)?.no || 0);
  return setBuySeries(e, last + 1);
}

// ---- temporary serial numbers: TMP-26-0001 ------------------------------------------------------------------------------
const OLD_TEMP = /\bMX-(\d{2}-\d{4,})\b/g;
/** They were called MX-26-0001. That looks like a purchase number now. */
export const tempName = (v) => (typeof v === 'string' ? v.replace(OLD_TEMP, 'TMP-$1') : v);
/** Units and counters with the old prefix get the new one; the digits stay. → how many units */
export function renameTemps(e) {
  let n = 0;
  for (const u of e.units || []) {
    const next = [tempName(u.serial), tempName(u.tempId)];
    if (next[0] === u.serial && next[1] === u.tempId) continue;
    Object.assign(u, { serial: next[0], ...(u.tempId ? { tempId: next[1] } : {}) });
    n++;
  }
  for (const k of Object.keys(e.n || {})) {
    const m = /^MX-(\d{2})$/.exec(k);
    if (m) e.n[`TMP-${m[1]}`] = Math.max(+e.n[`TMP-${m[1]}`] || 0, +e.n[k] || 0);
  }
  return n;
}
export const hasOldTemps = (e) => (e.units || []).some((u) => tempName(u.serial) !== u.serial || tempName(u.tempId) !== u.tempId);
