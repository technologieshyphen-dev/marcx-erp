// Bank check: reads the lines of a bank statement and compares them with one money account.
import { TODAY, inr, uid as newId } from './format.js';
import { accountLabel } from './money.js';

const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const r2 = (n) => Math.round((+n || 0) * 100) / 100;
const DAY = 86400000;
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const shift = (date, n) => new Date(Date.parse(date) + n * DAY).toISOString().slice(0, 10);
const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';

/** 05/12/2026, 5-Dec-26, 05 Dec 2026, 2026-12-05, an Excel date → 2026-12-05, or ''. */
export function readDate(v) {
  if (v instanceof Date) return Number.isNaN(+v) ? '' : v.toISOString().slice(0, 10);
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let [y, mo, d] = m ? [m[1], m[2], m[3]] : [];
  if (!m) {
    m = t.match(/^(\d{1,2})\s*[-/. ]\s*(\d{1,2}|[A-Za-z]{3,9})\s*[-/. ,]\s*(\d{4}|\d{2})(?!\d)/);
    if (!m) return '';
    [d, mo, y] = [m[1], m[2], m[3]];
    if (/\D/.test(mo)) {
      const at = MONTHS.indexOf(mo.slice(0, 3).toLowerCase());
      if (at < 0 || at % 3) return '';
      mo = at / 3 + 1;
    }
  }
  if (String(y).length === 2) y = `20${y}`;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +y < 2000) return '';
  return `${y}-${String(+mo).padStart(2, '0')}-${String(+d).padStart(2, '0')}`;
}

/** "1,23,456.00 Cr" → { value: 123456, side: 'cr' }; '' and '-' → null */
export function readMoney(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? { value: r2(Math.abs(v)), side: v < 0 ? 'minus' : '' } : null;
  const t = String(v ?? '').replace(/₹|INR|Rs\.?/gi, '').trim();
  const m = t.match(/^([-−+(]?)\s*(\d[\d,]*(?:\.\d{1,2})?|\.\d{1,2})\s*\)?\s*(cr|dr|c|d)?\.?$/i);
  if (!m) return null;
  const value = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return { value: r2(value), side: m[3] ? (/^c/i.test(m[3]) ? 'cr' : 'dr') : /[-−(]/.test(m[1]) ? 'minus' : '' };
}

/** The bank's own number of a payment inside its text: 12 digits (UPI, IMPS) or a NEFT / RTGS reference. */
export function utrsIn(text) {
  const t = String(text || '').toUpperCase();
  return [...new Set([...(t.match(/(?<![A-Z0-9])[A-Z]{4}[A-Z0-9]?\d{10,17}(?!\d)/g) || []), ...(t.match(/(?<!\d)\d{12}(?!\d)/g) || []), ...(t.match(/(?<!\d)\d{16,22}(?!\d)/g) || [])])];
}

const ROLE = [
  ['date', /^(txn|tran|transaction|trans|posting|post|entry)?\.?\s*date$/i],
  ['valueDate', /value\s*(date|dt)|^date$/i],
  ['out', /withdraw|debit|paid\s*out|^dr\.?( amount)?$|payments?$/i],
  ['in', /deposit|credit|paid\s*in|^cr\.?( amount)?$|receipts?$/i],
  ['side', /^(dr|cr)\s*[/|]\s*(dr|cr)$|^(txn|tran|transaction)?\s*type$|^d\/c$/i],
  ['balance', /balance/i],
  ['ref', /ref|chq|cheque|utr|instrument|tran(saction)?\s*id/i],
  ['text', /narration|description|particular|detail|remark/i],
  ['amount', /amount|^amt/i],
];
/** Which column is which. The row must name a date, a balance or amount, and money in / out. */
function headOf(row) {
  const cols = {};
  row.forEach((cell, i) => {
    const t = String(cell ?? '').replace(/\s+/g, ' ').replace(/\((inr|rs\.?|₹)\)/i, '').trim();
    if (!t || t.length > 40) return;
    const role = ROLE.find(([, re]) => re.test(t))?.[0];
    if (role && cols[role] == null) cols[role] = i;
  });
  if (cols.date == null) {
    cols.date = cols.valueDate;
  }
  const money = (cols.in != null && cols.out != null) || cols.amount != null;
  return cols.date != null && money ? cols : null;
}

/** Rows of an Excel or CSV statement → { lines, closing }. */
export function readRows(rows) {
  const at = rows.findIndex((r) => Array.isArray(r) && headOf(r));
  assert(at >= 0, 'No statement table found. The file must have a line with Date, Narration, Withdrawal, Deposit and Balance.');
  const cols = headOf(rows[at]);
  const lines = [];
  for (const r of rows.slice(at + 1)) {
    if (!Array.isArray(r)) continue;
    const date = readDate(r[cols.date]) || readDate(r[cols.valueDate]);
    const text = [r[cols.text], r[cols.ref]].map((x) => String(x ?? '').replace(/\s+/g, ' ').trim()).filter((x) => x && x !== '-' && !/^0+$/.test(x)).join(' · ');
    let [inn, out] = [readMoney(r[cols.in])?.value || 0, readMoney(r[cols.out])?.value || 0];
    if (cols.amount != null && !inn && !out) {
      const a = readMoney(r[cols.amount]);
      const side = String(r[cols.side] ?? '').trim();
      const cr = side ? /^c/i.test(side) : a?.side === 'cr' || a?.side === '';
      if (a) [inn, out] = cr ? [a.value, 0] : [0, a.value];
    }
    const b = cols.balance == null ? null : readMoney(r[cols.balance]);
    if (!date) {
      // the rest of a long text, on a line of its own
      if (text && !inn && !out && lines.length && !/total|closing|opening|statement|page/i.test(text)) lines.at(-1).text += ` ${text}`;
      continue;
    }
    if (!inn && !out) continue; // "Opening balance"
    lines.push({ date, text, inn, out, bal: b ? (b.side === 'dr' || b.side === 'minus' ? -b.value : b.value) : null });
  }
  return finish(lines);
}

/**
 * Words of a PDF statement with their places → { lines, closing }.
 * pages: [[{ t, x, x2, y }]] with y growing downwards. A line of the table starts with a date and ends with the
 * amounts; the balance after it tells whether the money came in or went out, whatever the columns look like.
 */
export function readPdfWords(pages) {
  const found = [];
  let head = null; // right edges of the columns for money out and money in
  for (const words of pages) {
    const rows = [];
    for (const w of words.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const row = rows.find((r) => Math.abs(r.y - w.y) < 3);
      if (row) row.w.push(w);
      else rows.push({ y: w.y, w: [w] });
    }
    rows.forEach((r) => {
      r.w.sort((a, b) => a.x - b.x);
      r.text = r.w.map((x) => x.t).join(' ').replace(/\s+/g, ' ').trim();
    });
    const loose = [];
    const mine = [];
    let started = false;
    for (const r of rows) {
      if (/(withdraw|debit|dr\b)/i.test(r.text) && /(deposit|credit|cr\b)/i.test(r.text) && !readDate(r.text)) {
        const [o, i] = [r.w.find((x) => /withdraw|debit|^dr/i.test(x.t)), r.w.find((x) => /deposit|credit|^cr/i.test(x.t))];
        if (o && i && o !== i) head = { out: (o.x + o.x2) / 2, in: (i.x + i.x2) / 2 };
        started = true;
        loose.length = 0;
        continue;
      }
      const date = readDate(r.text);
      const nums = [];
      for (let k = r.w.length - 1; k > 0; k--) {
        const w = r.w[k];
        if (/^(cr|dr)\.?$/i.test(w.t)) {
          nums.tail = w.t;
          continue;
        }
        const n = /\.\d{2}\)?\s*(cr|dr)?\.?$/i.test(w.t) ? readMoney(w.t) : null;
        if (!n) {
          if (/^[-–—]$/.test(w.t)) continue;
          break;
        }
        nums.unshift({ ...n, side: n.side || (nums.tail ? (/^c/i.test(nums.tail) ? 'cr' : 'dr') : ''), w });
        nums.tail = '';
      }
      if (date && nums.length) {
        const first = nums[0].w.x;
        const text = r.w.filter((w) => w.x2 <= first + 1).map((w) => w.t).join(' ').replace(/^\s*\d{1,4}\s+(?=\d{1,2}[-/. ])/, '');
        mine.push({ y: r.y, date, text: stripDate(stripDate(text)), nums, above: !mine.length && loose.some((l) => r.y - l.y < 16 && (/\d/.test(l.text) || l.text.length > 14)) });
        if (mine.length === 1 && !mine[0].above) loose.length = 0; // the second line of the column names
        started = true;
      } else if (started && !nums.length && !/^page\b|total|closing balance|opening balance|statement of|generated|computer/i.test(r.text)) loose.push({ y: r.y, text: r.text });
    }
    // Text that runs over several lines: below the entry, or half above it when the bank centres the row.
    const centred = mine[0]?.above;
    for (const l of loose) {
      const to = centred ? mine.reduce((a, b) => (Math.abs(b.y - l.y) < Math.abs(a.y - l.y) ? b : a), mine[0]) : mine.filter((m) => m.y < l.y).at(-1);
      if (to && Math.abs(to.y - l.y) < 70) to.text = l.y < to.y ? `${l.text} ${to.text}` : `${to.text} ${l.text}`;
    }
    found.push(...mine);
  }
  assert(found.length, 'No entries found in this PDF. Download the statement from net banking (Excel, CSV or PDF) — a photo or scan cannot be read.');
  const lines = [];
  const signed = (n) => (n.side === 'dr' || n.side === 'minus' ? -n.value : n.value);
  const rows = found.filter((f) => !/^(opening|brought|b\/f|closing)\b/i.test(f.text) || f.nums.length > 1);
  const bal = rows.map((f) => (f.nums.length > 1 ? signed(f.nums.at(-1)) : null));
  // newest first or oldest first?
  const fits = (i, j) => bal[i] != null && bal[j] != null && rows[i].nums.slice(0, -1).some((n) => Math.abs(Math.abs(bal[i] - bal[j]) - n.value) < 0.02);
  let [down, up] = [0, 0];
  for (let i = 1; i < rows.length; i++) {
    if (fits(i, i - 1)) down++;
    if (fits(i - 1, i)) up++;
  }
  const newest = up > down;
  const opening = found.find((f) => /^(opening|brought|b\/f)\b/i.test(f.text) && f.nums.length === 1);
  rows.forEach((f, i) => {
    const before = newest ? bal[i + 1] : i ? bal[i - 1] : opening ? signed(opening.nums[0]) : null;
    const amounts = (f.nums.length > 1 ? f.nums.slice(0, -1) : f.nums).filter((n) => n.value > 0);
    if (!amounts.length) return;
    let pick = amounts[0];
    let dir = 0;
    if (before != null && bal[i] != null) {
      const diff = r2(bal[i] - before);
      const hit = amounts.find((n) => Math.abs(Math.abs(diff) - n.value) < 0.02);
      if (hit) [pick, dir] = [hit, Math.sign(diff)];
    }
    if (!dir && pick.side) dir = pick.side === 'cr' ? 1 : -1;
    if (!dir && head) dir = Math.abs((pick.w.x + pick.w.x2) / 2 - head.in) < Math.abs((pick.w.x + pick.w.x2) / 2 - head.out) ? 1 : -1;
    if (!dir) dir = /\bcr\b|credit|deposit|received/i.test(f.text) ? 1 : -1;
    lines.push({ date: f.date, text: f.text.replace(/\s+/g, ' ').trim(), inn: dir > 0 ? pick.value : 0, out: dir > 0 ? 0 : pick.value, bal: bal[i] });
  });
  return finish(lines);
}
const stripDate = (t) => t.replace(/^\s*(\d{1,2}\s*[-/. ]\s*(?:\d{1,2}|[A-Za-z]{3,9})\s*[-/. ,]\s*\d{2,4}|\d{4}-\d{2}-\d{2})(\s+\d{2}:\d{2}(:\d{2})?)?\s*/, '');

/** Oldest first, with the closing balance and how many lines do not add up with the balance beside them. */
function finish(list) {
  assert(list.length, 'The statement has no entries');
  const chain = (l) => l.slice(1).filter((x, i) => x.bal != null && l[i].bal != null && Math.abs(l[i].bal + x.inn - x.out - x.bal) > 0.02).length;
  const turned = list.slice().reverse();
  const lines = list[0].date > list.at(-1).date || (list[0].date === list.at(-1).date && chain(turned) < chain(list)) ? turned : list;
  return { lines: lines.map((l, i) => ({ ...l, id: i })), from: lines.reduce((a, l) => (l.date < a ? l.date : a), lines[0].date), to: lines.reduce((a, l) => (l.date > a ? l.date : a), ''), closing: lines.at(-1).bal, broken: chain(lines) };
}

// ---------------------------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------------------------
/** Entries of one account, a receipt that was split over several invoices counts as one payment. */
export function bookEntries(eng, acct) {
  const out = [];
  const byKey = new Map();
  for (const r of eng.cashEntries()) {
    if (r.acctId !== acct || r.src === 'Opening') continue;
    const dir = r.inn ? 'in' : 'out';
    const key = r.rcpt ? `rcpt:${r.rcpt}:${dir}` : `${(r.k || [r.src, r.ref]).join(':')}:${dir}:${r.inn || r.out}`;
    const old = r.rcpt && byKey.get(key);
    if (old) {
      old.inn = r2(old.inn + r.inn);
      old.out = r2(old.out + r.out);
      continue;
    }
    const x = { key, date: r.date, desc: r.desc, src: r.src, ref: r.ref, utr: r.utr || '', inn: r.inn, out: r.out, k: r.k, acct: r.acct, acctId: r.acctId };
    let n = 2;
    while (byKey.has(x.key)) x.key = `${key}#${n++}`;
    byKey.set(x.key, x);
    out.push(x);
  }
  return out;
}

const clean = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const CHARGE = /\bchrg|charge|\bfee\b|\bamc\b|min(imum)? bal|sms alert|\bcgst|\bsgst|gst on/i;
const INTEREST = /\binterest\b|\bint\.?\s*(pd|paid|cr|credit|coll|\d)|\bsb\s?int\b|\bint[:.]?pd\b|credit\s*int|cash\s?back|reward/i;
const CASH = /\batm\b|cash|\bself\b|\bcdm\b/i;
/** What a bank line probably is, so that the right form opens. */
export const lineKind = (l) => (l.out && CHARGE.test(l.text) ? 'charge' : l.inn && INTEREST.test(l.text) ? 'interest' : CASH.test(l.text) ? 'cash' : l.inn ? 'in' : 'out');

/**
 * Compares bank lines with the book. → { pairs: [{ line, entries, by }], bankOnly: [{ line, kind, hint, elsewhere }],
 * erpOnly: [entry], closing: { bank, erp } }
 */
export function compare(e, eng, { acct, lines, from, to, days = 3 }) {
  const all = bookEntries(eng, acct).filter((x) => x.date >= shift(from, -7) && x.date <= shift(to, 7));
  const free = new Set(all);
  const pairs = [];
  let left = [];
  const same = (l, x) => (l.inn ? Math.abs(x.inn - l.inn) < 0.01 : Math.abs(x.out - l.out) < 0.01) && !!l.inn === !!x.inn;
  const take = (line, entries, by) => {
    pairs.push({ line, entries, by });
    entries.forEach((x) => free.delete(x));
  };
  // 1. the UTR says it is the same payment
  for (const l of lines) {
    const t = clean(l.text);
    const hits = [...free].filter((x) => clean(x.utr).length >= 6 && t.includes(clean(x.utr)) && !!l.inn === !!x.inn);
    const total = r2(hits.reduce((a, x) => a + x.inn + x.out, 0));
    const one = hits.find((x) => same(l, x));
    if (one) take(l, [one], 'UTR');
    else if (hits.length > 1 && Math.abs(total - l.inn - l.out) < 0.01) take(l, hits, 'UTR');
    else left.push(l);
  }
  // 2. the same amount within a few days; the nearest date and a matching name first
  const name = (x) => clean(x.desc.split(' · ')[1]).slice(0, 5);
  const near = [];
  for (const l of left)
    for (const x of free) {
      const gap = Math.abs(dayDiff(l.date, x.date));
      if (!same(l, x) || gap > days) continue;
      // two different UTR numbers can never be the same payment
      const u = utrsIn(l.text);
      if (/^\d{12}$/.test(x.utr) && u.some((z) => /^\d{12}$/.test(z)) && !u.includes(x.utr)) continue;
      near.push({ l, x, score: gap - (name(x).length > 2 && clean(l.text).includes(name(x)) ? 2.5 : 0) });
    }
  const done = new Set();
  for (const { l, x } of near.sort((a, b) => a.score - b.score || a.l.id - b.l.id)) {
    if (done.has(l) || !free.has(x)) continue;
    done.add(l);
    take(l, [x], 'amount and date');
  }
  left = left.filter((l) => !done.has(l));
  // 3. one bank line that was entered in parts for the same person
  for (const l of left.slice()) {
    const groups = {};
    for (const x of free) if (!!x.inn === !!l.inn && Math.abs(dayDiff(l.date, x.date)) <= 1) (groups[x.desc.split(' · ').slice(0, 2).join()] ||= []).push(x);
    const hit = Object.values(groups).find((g) => g.length > 1 && Math.abs(g.reduce((a, x) => a + x.inn + x.out, 0) - l.inn - l.out) < 0.01);
    if (!hit) continue;
    take(l, hit, 'amount in parts');
    left = left.filter((y) => y !== l);
  }
  // what is missing in the book: say what it probably is
  const others = (e.accounts || []).filter((a) => a.id !== acct && a.kind !== 'upi').flatMap((a) => bookEntries(eng, a.id).filter((x) => x.src !== 'Transfer'));
  const used = new Set();
  const bankOnly = left.map((line) => {
    const t = clean(line.text);
    const twin = [...free].find((x) => clean(x.utr).length >= 6 && t.includes(clean(x.utr)));
    const elsewhere = twin ? null : others.find((x) => !used.has(x) && same(line, x) && (clean(x.utr).length >= 6 && t.includes(clean(x.utr)) ? true : Math.abs(dayDiff(line.date, x.date)) <= 1));
    if (elsewhere) used.add(elsewhere);
    return { line, kind: lineKind(line), elsewhere: elsewhere || null, hint: twin ? `The book has ${inr(twin.inn || twin.out)} for the same UTR: correct the amount there` : elsewhere ? `The book has it in ${elsewhere.acct}` : '' };
  });
  const erpOnly = [...free].filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const bank = lines.at(-1)?.bal ?? null;
  return { pairs, bankOnly, erpOnly, closing: { bank, erp: r2(eng.accountStatement(acct, '', to).closing) } };
}

/** Saves the check. The lines of the newest check of an account are kept, older checks keep only their result. */
export function saveBankCheck(e, { acct, file, lines, from, to, result, notes = {} }, user) {
  const a = (e.accounts || []).find((x) => x.id === acct);
  assert(a?.kind === 'bank', 'Choose the bank account of this statement');
  assert(lines?.length, 'The statement has no entries');
  assert(to <= TODAY, 'The statement has dates in the future — check the file');
  for (const x of e.bankChecks || []) if (x.acct === acct && x.lines) delete x.lines;
  const rec = {
    id: newId('BC'),
    acct,
    at: new Date().toISOString(),
    by: user?.name || '',
    file: String(file || '').slice(0, 80),
    from,
    to,
    ...countsOf(result),
    lines: lines.map((l) => ({ d: l.date, t: l.text.slice(0, 160), i: l.inn, o: l.out, b: l.bal })),
    notes,
  };
  (e.bankChecks ||= []).push(rec);
  return rec.id;
}
export const countsOf = (r) => ({ matched: r.pairs.length, bankOnly: r.bankOnly.length, erpOnly: r.erpOnly.length, bank: r.closing.bank, erp: r.closing.erp });
export const linesOf = (rec) => (rec?.lines || []).map((l, id) => ({ id, date: l.d, text: l.t, inn: l.i, out: l.o, bal: l.b }));
/** A remark on a difference ("cheque not cleared yet") or the new counts after corrections. */
export function updateBankCheck(e, { id, notes, result }) {
  const rec = (e.bankChecks || []).find((x) => x.id === id);
  assert(rec, 'Bank check not found');
  if (notes) rec.notes = Object.fromEntries(Object.entries({ ...rec.notes, ...notes }).filter(([, v]) => String(v || '').trim()));
  if (result) Object.assign(rec, countsOf(result), { at: new Date().toISOString() });
  return rec.id;
}
export const lineKey = (l) => `${l.date}|${l.inn}|${l.out}|${l.text.slice(0, 40)}`;
/** The last check of one account, or of any account. */
export const lastCheck = (e, acct = '') => (e.bankChecks || []).filter((x) => !acct || x.acct === acct).sort((a, b) => b.at.localeCompare(a.at))[0] || null;
export const checkLabel = (e, rec) => accountLabel((e.accounts || []).find((a) => a.id === rec.acct));

/** Text of a CSV (or tab separated) file → rows. */
export function readCsv(text) {
  const t = text.replace(/^\uFEFF/, '');
  const sample = t.split(/\r?\n/).slice(0, 40).join('\n');
  const sep = [',', '\t', ';', '|'].map((s) => [s, sample.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') (cell += '"', i++);
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) (quoted = true), (cell = '');
    else if (ch === sep) (rows.at(-1).push(cell.trim()), (cell = ''));
    else if (ch === '\n') (rows.at(-1).push(cell.trim()), (cell = ''), rows.push([]));
    else if (ch !== '\r') cell += ch;
  }
  rows.at(-1).push(cell.trim());
  return rows;
}
