// The numbers people see: short, no year, no slash. MX-451 (any bill), R-27 (money received), P-119 (money paid to a seller),
// RET-3 (return), D-1 (discount), INV-109 (partner and investor money). Each of them runs on for ever, also in a new year.
//
// Records of before keep the number they were saved with (PR/26-27/0026): it stays in the book, in the links and in the history.
// On every screen, paper, export and message `shown()` writes the short one in its place. The old number is printed only where
// somebody wants to compare it, through `asIs()`.
import { SHORT_SERIES, setWords } from './format.js';
import { BUY, billName, buyName, lastBuyNo, lastSaleNo, setBuySeries } from './series.js';

/** Invisible mark at the start of a text that is printed as it is. */
const KEEP = '\u2063';
export const asIs = (text) => (text ? KEEP + text : '');

const OLD = /\b([A-Z]{1,5})\/(\d{2}-\d{2})\/(\d{3,})((?:-(?:\d{1,2}|ADV|E\d+|ADVBACK))*)(?![\dA-Z])|\b(?:TMP|MX)-\d{2}-\d{4,}\b|\bPF-(\d{2})-(\d{4,})\b/g;
const QUICK = /\/\d{2}-\d{2}\/\d|(?:TMP|MX|PF)-\d{2}-\d{4}/;
const WORDS = { PB: 'PB', U: 'Item', BOS: 'BOS', INV: 'GST', RR: 'RR', RF: 'RF', SR: 'SR' };

/** Item number of a unit: the number of its purchase bill, MX-460, or MX-460-2 when the bill has more items. */
export function itemNo(e, u) {
  if (!u) return '';
  if (u.mx) return u.mx;
  const p = (e?.purchases || []).find((x) => x.id === u.pb);
  if (!p) return '';
  const name = shownIn(e, buyName(p));
  const at = (p.lines || []).indexOf(u.id);
  return (p.lines || []).length > 1 ? `${name}-${at + 1}` : name;
}
/** Gives the items of a purchase their number, once. An item that has one keeps it for life, also when the bill gets more items. */
export function stampItems(e, p) {
  const mine = (p.lines || []).map((id) => (e.units || []).find((u) => u.id === id)).filter(Boolean);
  const name = shownIn(e, buyName(p));
  const used = new Set(mine.map((u) => u.mx).filter(Boolean));
  const alone = mine.length === 1 && !used.size;
  let n = 0;
  let given = 0;
  for (const u of mine) {
    if (u.mx) continue;
    if (!alone) do n++; while (used.has(`${name}-${n}`) || (n === 1 && used.has(name)));
    u.mx = alone ? name : `${name}-${n}`;
    used.add(u.mx);
    given++;
  }
  return given;
}

const maps = new WeakMap();
/** What the old numbers of a book are called now. Worked out once for each state of the book. */
function mapOf(e) {
  let m = maps.get(e);
  if (!m) {
    const buys = new Map((e.purchases || []).map((p) => [p.id, p]));
    const sales = new Map((e.sales || []).map((s) => [s.id, s]));
    const units = new Map();
    const temps = new Map();
    for (const u of e.units || []) {
      units.set(u.id, u);
      if (u.noSerial) temps.set(u.serial, u);
      if (u.tempId) temps.set(u.tempId, u);
    }
    maps.set(e, (m = { buys, sales, units, temps }));
  }
  return m;
}
/** A text with every old number replaced by the one of today. */
export function shownIn(e, text) {
  if (typeof text !== 'string') return text;
  if (text.startsWith(KEEP)) return text.slice(1);
  if (!QUICK.test(text)) return text;
  const m = mapOf(e || {});
  const off = e?.settings?.numbers?.off || {};
  return text.replace(OLD, (all, series, year, no, tail, pfYear, pfNo) => {
    if (pfNo) return `PF-${(off[`PF-${pfYear}`] || 0) + +pfNo}`;
    if (!series) {
      const u = m.temps.get(all);
      return !u ? 'No serial yet' : u.noSerial ? `No serial yet · ${itemNo(e, u)}` : u.serial;
    }
    const id = `${series}/${year}/${no}`;
    if (series === 'U') return itemNo(e, m.units.get(id)) || `Item ${+no}`;
    const bill = series === 'PB' ? buyName(m.buys.get(id)) : m.sales.has(id) ? billName(m.sales.get(id)) : '';
    if (bill && bill !== id) return bill + (tail || '');
    return `${WORDS[series] || SHORT_SERIES[series] || series}-${(off[`${series}/${year}`] || 0) + +no}`;
  });
}

// The browser shows one book. The store says which, and every text on the screen goes through shown() (src/jsx).
let book = {};
export const setBook = (e) => (book = e || {});
export const shown = (text) => shownIn(book, text);
setWords(shown);
/** The number a record was saved with, when people see another one: PR/26-27/0026 of R-26. For small print and exports. */
export const oldNo = (id, now = shown(id)) => (id && now !== id ? asIs(id) : '');

/**
 * Once, on the server: one series MX for purchases and sales, short numbers for the rest, and a number for every item.
 * No bill, date, amount or number of before changes. → 'MX-451' (the next bill) when it was switched on now, else ''.
 */
export function startNumbers(e) {
  if (e.settings?.numbers) return '';
  const n = (e.n ||= {});
  // a series of several years is counted on, so that two records never have the same short number
  const off = {};
  const sum = {};
  for (const k of Object.keys(n).sort()) {
    const m = /^([A-Z]{1,5})\/(\d{2}-\d{2})$/.exec(k) || /^(PF)-(\d{2})$/.exec(k);
    if (!m) continue;
    off[k] = sum[m[1]] || 0;
    sum[m[1]] = off[k] + (+n[k] || 0);
  }
  for (const k of Object.keys(off)) if (!off[k]) delete off[k];
  e.settings.numbers = { since: new Date().toISOString().slice(0, 10), ...(Object.keys(off).length ? { off } : {}) };
  for (const [old, short] of Object.entries({ PR: 'R', PM: 'P', PRN: 'RET', CAP: 'INV', CN: 'CN', DN: 'DN', DC: 'DC', TR: 'TR', CR: 'CR', HR: 'HR', JC: 'JC', PF: 'PF' })) n[short] = Math.max(+n[short] || 0, sum[old] || 0);
  n.D ||= 0;
  // after everything that was given before, purchase or sale: MRC-441 and MX-450 → MX-451
  const prefix = e.settings.saleNo?.prefix;
  setBuySeries(e, Math.max(lastBuyNo(e), prefix ? lastSaleNo(e, prefix) : 0) + 1);
  for (const p of e.purchases || []) stampItems(e, p);
  return `${BUY}-${n[BUY] + 1}`;
}
