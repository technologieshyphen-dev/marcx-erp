// The company's own "Money Master" workbook (Google Sheets) → entries of this system, and the check of one against the other.
//
//   readMaster(tabs)              rows of the workbook → purchases, sales, expenses, investments, credit, dealers …
//   openingOf(model, start)       what there was on the morning of `start`, worked out from the sheet
//   applyMaster(state, model, …)  enters everything from `start` on. Can be repeated: only what is new is added
//   compareMaster(model, S, c)    both side by side, and every row that is different
//
// The sheet counts money on the date of the bill, wherever the payment date is not written. The same rule is used here
// for the opening balance, so that both show the same closing balance.
import { addAdvance, addExpense, createPurchase, createSale, deliverSale, addCredit, addCreditReturn, recordDealerReceipt, recordPayment } from './actions.js';
import { TODAY, fmtDate, inr, nextDocNo } from './format.js';
import { createEngine } from './engine.js';
import { findBySku, findItem, makeSku } from './sku.js';
import { categoryOf } from './catalog.js';
import { payVia } from './money.js';
import { applyOpening, contactOf, nameKey, personOf } from './opening.js';

const r2 = (v) => Math.round(v * 100) / 100;
const sum = (list, f) => r2(list.reduce((a, x) => a + (f(x) || 0), 0));
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const text = (v) => (v == null || v instanceof Date ? '' : String(v)).replace(/\s+/g, ' ').trim();
const num = (v) => {
  if (typeof v === 'number') return r2(v);
  const t = text(v).replace(/[₹,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(t) ? r2(Number(t)) : 0;
};
const iso = (v) => {
  if (v instanceof Date && !Number.isNaN(+v)) return new Date(Math.round(+v / 60000) * 60000).toISOString().slice(0, 10);
  const m = text(v).match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}/.test(text(v)) ? text(v).slice(0, 10) : '';
};
const title = (s) => text(s).toLowerCase().replace(/(^|[\s./-])\p{L}/gu, (m) => m.toUpperCase());
const mrc = (v) => text(v).toLowerCase().replace(/\s+/g, '');

// ---------- reading ---------------------------------------------------------------------------

/** Looks for the row with these headings; → { row, at: { key: column } } or null. */
function headings(rows, want, upto = 8) {
  for (let i = 0; i < Math.min(upto, rows.length); i++) {
    const cells = (rows[i] || []).map((c) => text(c).toLowerCase());
    const at = {};
    for (const [k, re] of Object.entries(want)) {
      const n = cells.findIndex((c) => re.test(c));
      if (n >= 0) at[k] = n;
    }
    if (Object.keys(at).length === Object.keys(want).length) return { row: i, at };
  }
  return null;
}
const tabOf = (tabs, re) => tabs.find((t) => re.test(t.name.trim().toLowerCase()));

/** tabs: [{ name, rows: [[cell …] …] }] with dates as Date and formulas as their results. */
export function readMaster(tabs) {
  const problems = [];
  const need = (re, label, want) => {
    const t = tabOf(tabs, re);
    if (!t) throw new Error(`The tab “${label}” is not in this file. Is it the Money Master sheet?`);
    const h = headings(t.rows, want);
    if (!h) throw new Error(`The headings of “${label}” were changed: ${Object.keys(want).join(', ')} are needed`);
    return { rows: t.rows.slice(h.row + 1), at: h.at, first: h.row + 2 };
  };
  /** A row without a date, or with a date that is still to come, gets the date of the row above. */
  const dates = (label) => {
    let last = '';
    return (cell, what) => {
      let d = iso(cell);
      if (!d || d > TODAY) {
        problems.push({ date: last || TODAY, text: `${label}: ${what} has ${d ? `the date ${fmtDate(d)}, which is still to come` : 'no date'}. Entered with ${fmtDate(last || TODAY)}.` });
        d = last || TODAY;
      }
      last = d;
      return d;
    };
  };

  const buy = need(/^daily ?sales$/, 'Daily Sales', { no: /^invoice/, name: /^customer name/, place: /^place/, phone: /^contact/, sku: /^sku/, product: /^product/, qty: /^qty/, price: /given price/, staff: /^handled/, paid1: /^paid/, paid2: /^2nd/, total: /^total/, exp: /^expense/, comm: /^commission/ });
  const buyDate = dates('Daily Sales');
  const purchases = [];
  for (const r of buy.rows) {
    const a = buy.at;
    const no = mrc(r[a.no]);
    if (!/^mrc-?\d/.test(no)) continue;
    const price = num(r[a.price]);
    const paid = num(r[a.total]);
    const p = {
      no, date: buyDate(r[0], no), name: text(r[a.name]), place: title(r[a.place]), phone: text(r[a.phone]), sku: text(r[a.sku]), product: text(r[a.product]), qty: Math.max(1, Math.round(num(r[a.qty]) || 1)),
      price, staff: text(r[a.staff]), paid, first: Math.min(paid, num(r[a.paid1])), second: iso(r[a.paid2 - 1]), exp: num(r[a.exp]), comm: num(r[a.comm]),
    };
    if (purchases.some((x) => x.no === no)) problems.push({ date: p.date, text: `${no} is in Daily Sales twice. Only the first row is used.` });
    else purchases.push(p);
  }

  const sell = need(/^profit ?report$/, 'Profit Report', { no: /^invoice/, date: /^date/, cost: /^customer cost/, sold: /^sold price/, dealer: /^where sold/, exp: /^expense/, comm: /^commission/, recv: /^received amount/, note: /^payment mode/ });
  const sellDate = dates('Profit Report');
  const sales = [];
  for (const r of sell.rows) {
    const a = sell.at;
    const no = mrc(r[a.no]);
    if (!/^mrc-?\d/.test(no)) continue;
    const s = { no, date: sellDate(r[a.date], no), cost: num(r[a.cost]), sold: num(r[a.sold]), dealer: text(r[a.dealer]), exp: num(r[a.exp]), comm: num(r[a.comm]), recv: num(r[a.recv]), note: text(r[a.note]) };
    if (sales.some((x) => x.no === no)) problems.push({ date: s.date, text: `${no} is in Profit Report twice. Only the first row is used.` });
    else sales.push(s);
  }

  const exp = need(/^expenses?$/, 'Expenses', { cat: /^category/, desc: /^description/, mode: /^payment mode/, amount: /^amount/, remarks: /^remarks/ });
  const expDate = dates('Expenses');
  const expenses = [];
  const again = {};
  for (const r of exp.rows) {
    const a = exp.at;
    const amount = num(r[a.amount]);
    if (!amount) continue;
    const x = { cat: text(r[a.cat]), desc: text(r[a.desc]), mode: text(r[a.mode]), amount, remarks: text(r[a.remarks]) };
    x.date = expDate(r[a.cat - 1], `“${x.desc || x.cat}” ${inr(amount)}`);
    if (/^no dashboard$/i.test(x.remarks)) continue; // the sheet does not count these at all
    const key = `X|${x.date}|${nameKey(x.cat)}|${nameKey(x.desc)}|${amount}`;
    again[key] = (again[key] || 0) + 1;
    expenses.push({ ...x, key: `${key}|${again[key]}` });
  }

  const mv = tabOf(tabs, /^investment ?& ?credit$/);
  if (!mv) throw new Error('The tab “Investment&credit” is not in this file. Is it the Money Master sheet?');
  const mh = mv.rows.findIndex((r) => (r || []).filter((c) => /^date$/i.test(text(c))).length >= 2);
  if (mh < 0) throw new Error('The headings of “Investment&credit” were changed: two columns “Date” are needed');
  const [inCol, outCol] = mv.rows[mh].map((c, i) => (/^date$/i.test(text(c)) ? i : -1)).filter((i) => i >= 0);
  const moves = [];
  for (const [col, side] of [[inCol, 'in'], [outCol, 'out']]) {
    const dateOf = dates('Investment&credit');
    for (const r of mv.rows.slice(mh + 1)) {
      const amount = num(r?.[col + 2]);
      if (!amount) continue;
      const kind = text(r[col + 1]).toLowerCase();
      const who = text(r[col + 3]);
      const type = side === 'in' ? (kind === 'investment' ? 'invest' : /credit.*return/.test(kind) ? 'creditBack' : '') : kind === 'withdraw' ? 'withdraw' : kind === 'credit' ? 'credit' : '';
      const date = dateOf(r[col], `${kind || side} ${who} ${inr(amount)}`);
      if (!type) {
        problems.push({ date, text: `Investment&credit: ${fmtDate(date)} ${who} ${inr(amount)} has the type “${kind}”. The sheet does not count it, so it is left out.` });
        continue;
      }
      const m = { type, date, amount, who, note: text(r[col + 4]) };
      const key = `M|${type}|${date}|${nameKey(who)}|${amount}`;
      again[key] = (again[key] || 0) + 1;
      moves.push({ ...m, key: `${key}|${again[key]}` });
    }
  }
  const loan = (who) => nameKey(who.replace(/credit/i, '')) || 'credit';
  for (const m of moves) if (m.type.startsWith('credit')) Object.assign(m, { loan: loan(m.who), who: title(m.who.replace(/credit/i, '')) || 'Credit' });

  // what the sheet says today about the dealers
  const dl = tabOf(tabs, /^dealers ?\/? ?buyers?$/);
  const dealers = [];
  const dh = dl && headings(dl.rows, { name: /^dealer ?\/ ?buyer/, total: /^total sales/, left: /^pending .*(inni|thar)/ });
  if (dh) {
    for (const r of dl.rows.slice(dh.row + 1)) {
      const name = text(r[dh.at.name]);
      if (/^total$/i.test(name)) break;
      if (!name || /blank|puthiya|new dealer/i.test(name)) continue;
      dealers.push({ name, left: num(r[dh.at.left]) });
    }
  } else problems.push({ text: 'The dealer totals were not found in DEALERSBUYERS. What dealers owe from before is taken from Profit Report.' });

  // closing balance as the sheet shows it
  let closing = null;
  for (const t of tabs.filter((x) => /dashboard/i.test(x.name))) {
    for (let i = 0; i < Math.min(60, t.rows.length) && closing == null; i++) {
      const at = (t.rows[i] || []).findIndex((c) => /^net closing balance$/i.test(text(c)));
      if (at < 0) continue;
      const near = [t.rows[i + 1]?.[at], ...(t.rows[i] || []).slice(at + 1)].find((c) => typeof c === 'number');
      if (near != null) closing = r2(near);
    }
  }
  if (closing == null) throw new Error('“NET CLOSING BALANCE” was not found on the dashboard of this file');

  const pay = tabOf(tabs, /^salary ?payroll$/);
  const ph = pay && headings(pay.rows, { name: /^staff name/, basic: /^basic/, allow: /^(travel|allow)/, target: /target/, rate: /per extra/ }, 12);
  const staff = !ph ? [] : pay.rows.slice(ph.row + 1).map((r) => ({ name: title(r?.[ph.at.name]), basic: num(r?.[ph.at.basic]), allow: num(r?.[ph.at.allow]), target: num(r?.[ph.at.target]), rate: num(r?.[ph.at.rate]) })).filter((x) => x.name);

  // Old bills are settled in the sheet, whatever their rows say: only customers from this date on are still to be paid.
  const cc = tabOf(tabs, /^cross ?check$/);
  const cut = (cc?.rows || []).slice(0, 8).find((r) => /customer pending/i.test(text(r?.[0])));
  const model = { closing, purchases, sales, expenses, moves, dealers, staff, problems, payFrom: iso(cut?.[1]) };

  for (const p of purchases) if (!p.name && p.price) problems.push({ date: p.date, text: `${p.no} (${p.product}, ${inr(p.price)}) has no customer name.` });
  return model;
}

/** "14/12 2:43pm 32500 (…) + 14/12 5:15pm 20100 (…)" → the parts with their dates. What is left over has no date. */
export function receiptParts(note, total, saleDate) {
  const [y, m] = saleDate.split('-').map(Number);
  const when = (d, mo) => {
    const day = `${+mo < m - 6 ? y + 1 : y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    return +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 && day <= TODAY ? day : '';
  };
  const out = [];
  for (const seg of String(note || '').split(/\s*[+|]\s*/)) {
    const a = seg.match(/^(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}:\d{2}\s*[ap]m))?\s+([\d,]{3,})\b(.*)$/i);
    const b = !a && seg.match(/^([\d,]{3,})\s*\((?:[^)]*?\s)?(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}:\d{2}\s*[ap]m))?(.*)$/i);
    const p = a ? { date: when(a[1], a[2]), time: a[3], amount: num(a[4]), rest: a[5] } : b ? { date: when(b[2], b[3]), time: b[4], amount: num(b[1]), rest: b[5] } : null;
    if (!p?.date) continue;
    out.push({ date: p.date, time: (p.time || '').toLowerCase().replace(/\s/g, ''), amount: p.amount, utr: (seg.match(/(?:UTR|UPI ref)[\s:]*([A-Z0-9]{8,})/i) || [])[1] || '', note: seg });
  }
  const dated = sum(out, (p) => p.amount);
  if (dated > total + 0.5) return total ? [{ date: saleDate, time: '', amount: total, utr: '', note: note || '' }] : [];
  if (total - dated > 0.5) out.unshift({ date: saleDate, time: '', amount: r2(total - dated), utr: '', note: out.length ? '' : note || '' });
  return out;
}

const SALARY = /salary|advance/i;
/** Name of a member of staff in the category column, e.g. RIFAN. */
const staffKey = (model) => new Set(model.staff.map((s) => nameKey(s.name)));
const isAdvance = (x, names) => names.has(nameKey(x.cat)) && (SALARY.test(x.desc) || !x.desc);
function category(x) {
  const c = x.cat.toLowerCase();
  const t = `${c} ${x.desc.toLowerCase()}`;
  if (/^leads?$/.test(c)) return 'Leads/Ads';
  if (/^commission$/.test(c)) return 'Commission';
  if (/^kuri$/.test(c)) return 'Kuri';
  if (/charity/.test(t)) return 'Charity';
  if (/\b(tea|snacks?|refreshment|food|lunch)\b/.test(t)) return 'Tea/Food';
  if (/recharge/.test(t)) return 'Recharge';
  if (/current bill|electric|kseb/.test(t)) return 'Electricity';
  if (/\brent\b/.test(t)) return 'Rent';
  if (/^(delivery|petrol)$/.test(c) || /\b(petrol|auto|porter)\b/.test(t)) return 'Delivery / vehicle';
  if (/repair|service charge/.test(t)) return 'Repairs';
  return c === 'office' ? 'Office' : 'Other';
}

// ---------- the first day ---------------------------------------------------------------------

const from = (list, start) => list.filter((x) => x.date >= start);
const before = (list, start) => list.filter((x) => x.date < start);
const signedMove = (m) => (m.type === 'invest' || m.type === 'creditBack' ? m.amount : -m.amount);
const byWho = (moves, plus, minus, key = (m) => nameKey(m.who)) => {
  const out = {};
  for (const m of moves) {
    if (m.type !== plus && m.type !== minus) continue;
    const k = key(m);
    out[k] ||= { key: k, name: m.who, amount: 0 };
    out[k].amount = r2(out[k].amount + (m.type === plus ? m.amount : -m.amount));
  }
  return Object.values(out);
};
const invested = (moves) => byWho(moves, 'invest', 'withdraw').map((x) => ({ ...x, name: title(x.name) }));
const lent = (moves) => byWho(moves, 'credit', 'creditBack', (m) => m.loan);

/** Everything there was on the morning of `start`. */
export function openingOf(model, start) {
  const movement = sum(from(model.sales, start), (s) => s.recv - s.exp - s.comm) - sum(from(model.purchases, start), (p) => p.paid) - sum(from(model.expenses, start), (x) => x.amount) + sum(from(model.moves, start), signedMove);
  const later = {};
  for (const s of from(model.sales, start)) later[nameKey(s.dealer)] = (later[nameKey(s.dealer)] || 0) + s.sold - s.recv;
  const old = model.dealers.length ? model.dealers : Object.values(before(model.sales, start).filter((s) => s.dealer).reduce((o, s) => ((o[nameKey(s.dealer)] ||= { name: s.dealer, left: later[nameKey(s.dealer)] || 0 }).left += s.sold - s.recv, o), {}));
  const soldBefore = new Set(before(model.sales, start).map((s) => s.no));
  const customers = {};
  for (const p of before(model.purchases, start)) {
    if (!soldBefore.has(p.no) || p.price - p.paid < 0.5 || (model.payFrom && p.date < model.payFrom)) continue;
    (customers[nameKey(p.name)] ||= { name: p.name || p.no, phone: p.phone, amount: 0 }).amount += p.price - p.paid;
  }
  return {
    cash: r2(model.closing - movement),
    investors: invested(before(model.moves, start)).filter((x) => x.amount),
    credit: lent(before(model.moves, start)).filter((x) => x.amount),
    dealers: old.map((d) => ({ name: d.name, amount: r2(d.left - (later[nameKey(d.name)] || 0)) })).filter((d) => Math.abs(d.amount) >= 0.5),
    customers: Object.values(customers),
    /** bought before, still not sold on that morning */
    stock: before(model.purchases, start).filter((p) => !soldBefore.has(p.no) && p.price),
  };
}

// ---------- entering --------------------------------------------------------------------------

export const SHEET_ACCOUNT = 'Money Master (cash + bank)';
export const sheetAccount = (S) => (S.accounts || []).find((a) => a.sheet && !a.closed) || null;
const live = (x) => x.status !== 'cancelled' && !x.deleted;
const near = (a, b) => Math.abs(a - b) < 0.75;

/** Record that belongs to a row of the sheet: the one made from it, else one entered by hand with the same date and amount. */
function finder(list, dateOf, amountOf) {
  const byKey = new Map(list.filter((x) => x.sheet).map((x) => [x.sheet, x]));
  const free = list.filter((x) => !x.sheet && live(x));
  return (key, date, amount, same = () => true) => {
    if (byKey.has(key)) return byKey.get(key);
    const i = free.findIndex((x) => dateOf(x) === date && near(amountOf(x), amount) && same(x));
    return i < 0 ? null : free.splice(i, 1)[0];
  };
}
const saleSum = (s) => s.lines.reduce((a, l) => a + l.price, 0);
/** The expense or salary advance of this row; advances and expenses are looked up in one list. */
const costs = (S) => [...(S.expenses || []).map((x) => ({ rec: x, sheet: x.sheet, status: x.status === 'void' ? 'cancelled' : x.status, deleted: x.deleted, date: x.date, amount: x.amount })), ...(S.advances || []).map((x) => ({ rec: x, sheet: x.sheet, status: x.status, deleted: x.deleted, date: x.date, amount: x.amount }))];

/**
 * Rows a person has left out, or deleted here after they came in: settings.sheetSkip = [{ key, text, amount }].
 * They are taken out of the sheet's side too, with their money, so that both sides can be the same without them.
 */
export function leaveOut(model, S) {
  if (model.left) return model;
  const skip = new Set((S.settings?.sheetSkip || []).map((x) => x.key));
  const gone = (list, key) => list.filter((x) => skip.has(x[key]));
  const expenses = gone(model.expenses, 'key');
  const purchases = gone(model.purchases, 'no');
  const sales = model.sales.filter((s) => purchases.some((p) => p.no === s.no));
  const dealers = model.dealers.map((d) => ({ ...d, left: r2(d.left - sum(sales.filter((s) => nameKey(s.dealer) === nameKey(d.name)), (s) => s.sold - s.recv)) }));
  const left = [
    ...expenses.map((x) => ({ key: x.key, date: x.date, text: `${x.cat} · ${x.desc}`, amount: x.amount })),
    ...purchases.map((p) => ({ key: p.no, date: p.date, text: `${p.no} · ${p.name || p.product}`, amount: p.price * p.qty })),
  ];
  return {
    ...model,
    left,
    sheetClosing: model.closing,
    closing: r2(model.closing + sum(expenses, (x) => x.amount) + sum(purchases, (p) => p.paid) - sum(sales, (s) => s.recv - s.exp - s.comm)),
    expenses: model.expenses.filter((x) => !skip.has(x.key)),
    purchases: model.purchases.filter((p) => !skip.has(p.no)),
    sales: model.sales.filter((s) => !sales.includes(s)),
    dealers,
  };
}

/** What would be added now, without changing anything. */
export function newRows(model, S, start) {
  model = leaveOut(model, S);
  const o = openingOf(model, start);
  const fp = finder(S.purchases || [], (x) => x.date, (x) => x.total);
  const fs = finder(S.sales || [], (x) => x.date, saleSum);
  const fx = finder(costs(S), (x) => x.date, (x) => x.amount);
  const fc = finder((S.capital || []).filter((x) => !x.opening), (x) => x.date, (x) => x.amount);
  const purchases = [...o.stock, ...from(model.purchases, start)].filter((p) => p.price && !fp(p.no, p.date, p.price * p.qty));
  const sales = from(model.sales, start).filter((s) => s.sold && !fs(s.no, s.date, s.sold));
  const expenses = from(model.expenses, start).filter((x) => !fx(x.key, x.date, x.amount));
  const moves = from(model.moves, start).filter((m) => !m.type.startsWith('credit') && !fc(m.key, m.date, m.amount, (x) => (x.kind === 'introduced') === (m.type === 'invest')));
  const loans = from(model.moves, start).filter((m) => m.type.startsWith('credit') && !loanRecord(S, m));
  return { purchases, sales, expenses, moves, loans, opening: o };
}
const loanRecord = (S, m) =>
  m.type === 'credit'
    ? (S.credits || []).find((x) => x.sheet === m.key || (!x.sheet && !x.opening && live(x) && x.date === m.date && near(x.amount, m.amount)))
    : (S.credits || []).flatMap((x) => (live(x) ? x.returns : [])).find((x) => x.sheet === m.key || (!x.sheet && x.date === m.date && near(x.amount, m.amount)));

/** Enters the sheet from `start` on. → { added: {…}, problems: [text] } */
export function applyMaster(e, model, { start = e.settings.openingDate, acct = '', skip = [] } = {}, user) {
  if (!['owner', 'admin'].includes(user?.role)) throw new Error('Only the owner or an admin can bring in the sheet');
  if (skip.length) e.settings.sheetSkip = [...(e.settings.sheetSkip || []).filter((x) => !skip.some((y) => y.key === x.key)), ...skip];
  model = leaveOut(model, e);
  const problems = [];
  const attempt = (what, fn) => {
    try {
      return fn();
    } catch (x) {
      problems.push(`${what}: ${x.message}`);
      return null;
    }
  };
  const added = { purchases: 0, sales: 0, payments: 0, receipts: 0, expenses: 0, advances: 0, investments: 0, credit: 0 };
  const o = openingOf(model, start);
  let box = sheetAccount(e);
  const first = !box;

  // --- people and items
  const staffOf = (name) => {
    const key = nameKey(name);
    if (!key || key === 'office') return e.staff.find((s) => s.office)?.id || 'S1';
    let s = e.staff.find((x) => !x.office && nameKey(x.name) === key) || e.staff.find((x) => !x.office && nameKey(String(x.name).split(' ')[0]) === key);
    if (!s) {
      const p = model.staff.find((x) => nameKey(x.name) === key) || {};
      s = { id: uid('S'), name: title(name), phone: '', designation: '', joined: start, salaryType: 'monthly', history: [{ from: createEngine(e).curPeriod() < '2026-12' ? createEngine(e).curPeriod() : '2026-12', basic: p.basic || 0, allow: p.allow || 0, other: 0, target: p.target || 0, rate: p.rate || 0, profitPct: 0, bonus: 0 }] };
      e.staff.push(s);
    }
    return s.id;
  };
  if (first) model.staff.forEach((s) => staffOf(s.name));
  const itemOf = (p) => {
    const sku = p.sku || p.product.slice(0, 24) || p.no;
    let it = findBySku(e.items, sku);
    if (!it) {
      const name = text(p.product || sku);
      const guess = itemWords(name);
      // the new SKU when brand and model are clear; the code of the sheet stays with the item, so the next sheet finds it
      const fresh = makeSku(guess, e.settings.brandCodes, e.items);
      it = fresh && findItem(e.items, { sku: fresh }, e.settings.brandCodes);
      if (it) it.codes = [...(it.codes || []), sku];
      else {
        it = { id: uid('IT'), sku: fresh || sku, ...(fresh ? { codes: [sku] } : {}), cat: guess.cat, brand: guess.brand, model: guess.model, hsn: guess.hsn, gst: 18, buy: 0, sell: 0, legacy: !fresh };
        e.items.push(it);
      }
    }
    return it.id;
  };

  // --- the first day
  if (first) {
    box = { id: uid('A'), kind: 'bank', name: SHEET_ACCOUNT, last4: '', opening: o.cash, openingDate: start, counted: true, closed: false, sheet: true };
    e.accounts.push(box);
    // the whole amount of the sheet is in this one account, so the others start with nothing until the money is shared out
    for (const a of e.accounts) if (a !== box && a.kind !== 'upi' && !a.closed && !a.counted) Object.assign(a, { opening: 0, openingDate: start, counted: true });
    const note = `Money Master, before ${fmtDate(start)}`;
    const party = (list, type) => list.map((x) => ({ type, name: x.name, phone: x.phone || '', amount: Math.abs(x.amount), note }));
    applyOpening(e, {
      date: start,
      rows: [
        ...o.investors.map((x) => ({ type: 'investor', name: x.name, amount: x.amount, note })),
        ...o.credit.filter((x) => x.amount > 0).map((x) => ({ type: 'credit', name: x.name, amount: x.amount, note })),
        ...party(o.dealers.filter((x) => x.amount > 0), 'receivable'),
        ...party([...o.dealers.filter((x) => x.amount < 0), ...o.customers], 'payable'),
      ],
    }, user);
  }
  const via = payVia(e, { acct: acct || box.id });

  // --- purchases and what was paid to the customers
  const fp = finder(e.purchases, (x) => x.date, (x) => x.total);
  for (const p of [...o.stock, ...from(model.purchases, start)].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!p.price) {
      problems.push(`${p.no}: no price in the sheet, so it is not entered`);
      continue;
    }
    attempt(p.no, () => {
      let rec = fp(p.no, p.date, p.price * p.qty);
      if (!rec) {
        const who = contactOf(e, { name: p.name || `Name missing (${p.no})`, phone: p.phone, place: p.place });
        if (who.taken) problems.push(`${p.no}: the number ${p.phone} belongs to ${who.taken.name} already, so ${p.name} is saved without a number`);
        const id = createPurchase(e, {
          date: p.date, staff: staffOf(p.staff), seller: { use: who.contact.id }, goods: 'received', byAdmin: true, kycReason: 'From the Money Master sheet', rangeReason: 'From the Money Master sheet', notes: `Money Master ${p.no}`,
          lines: Array.from({ length: p.qty }, () => ({ item: itemOf(p), price: p.price, cond: 'New box', noSerial: true, noSerialReason: `Not in the sheet (${p.no})` })),
        }, user.name);
        rec = e.purchases.find((x) => x.id === id);
        added.purchases++;
      }
      rec.sheet = p.no;
      if (!live(rec)) return;
      const paid = createEngine(e).pbPaid(rec);
      let left = r2(p.paid - paid);
      if (left < 0.5) return;
      const parts = paid < 0.5 && p.first ? [[p.date, p.first], [p.second || p.date, r2(p.paid - p.first)]] : [[p.second || p.date, left]];
      for (const [date, amount] of parts) {
        if (amount < 0.5) continue;
        recordPayment(e, { kind: 'out', doc: rec.id, amount, date: date > TODAY ? TODAY : date, ...via, ref: '' });
        added.payments++;
      }
    });
  }

  // --- sales, then the money of the dealers: one receipt for each transfer, set against its bills
  const fs = finder(e.sales, (x) => x.date, saleSum);
  const transfers = new Map();
  for (const s of from(model.sales, start).sort((a, b) => a.date.localeCompare(b.date))) {
    attempt(s.no, () => {
      let rec = fs(s.no, s.date, s.sold);
      if (!rec) {
        if (!s.sold) throw new Error('no sold price in the sheet, so it is not entered');
        const pb = e.purchases.find((x) => x.sheet === s.no && live(x));
        if (!pb) throw new Error('sold, but the purchase with this number is not in Daily Sales');
        const units = pb.lines.filter((u) => ['in_stock', 'at_dealer'].includes(e.units.find((x) => x.id === u)?.status));
        if (!units.length) throw new Error(`the item of ${pb.id} is not in stock`);
        const each = r2(s.sold / units.length);
        const id = createSale(e, {
          no: s.no.toUpperCase(), date: s.date, tax: 'bos', byAdmin: true, floorReason: 'From the Money Master sheet', billOverride: true, useAdvance: false, buyer: { use: contactOf(e, { name: s.dealer || 'Dealer missing', type: 'dealer' }).contact.id, type: 'dealer' },
          lines: units.map((unit, i) => ({ unit, price: i ? each : r2(s.sold - each * (units.length - 1)) })), exp: s.exp, comm: s.comm, expAcct: via.acct, acct: via.acct, expMode: via.mode, mode: via.mode, notes: `Money Master ${s.no}`,
        }, user.name);
        deliverSale(e, id, s.date);
        rec = e.sales.find((x) => x.id === id);
        added.sales++;
      }
      rec.sheet = s.no;
      if (!live(rec)) return;
      const eng = createEngine(e);
      const got = eng.docPaid(rec.id);
      const left = r2(Math.min(s.recv - got, eng.saleDue(rec)));
      if (left < 0.5) return;
      for (const p of got < 0.5 ? receiptParts(s.note, left, s.date) : [{ date: TODAY, time: '', amount: left, utr: '', note: s.note }]) {
        const key = p.utr ? `${rec.contact}|${p.date}|${p.utr}` : p.time ? `${rec.contact}|${p.date}|${p.time}` : `${rec.contact}|${p.date}|${rec.id}`;
        const t = transfers.get(key) || transfers.set(key, { contact: rec.contact, date: p.date, manual: {}, utr: '', notes: [] }).get(key);
        t.manual[rec.id] = r2((t.manual[rec.id] || 0) + p.amount);
        t.utr ||= p.utr;
        if (p.note) t.notes.push(p.note);
      }
    });
  }
  const used = new Set();
  for (const t of [...transfers.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    attempt(`Receipt ${fmtDate(t.date)}`, () => {
      const utr = t.utr && !used.has(t.utr) ? t.utr : '';
      if (utr) used.add(utr);
      recordDealerReceipt(e, { contact: t.contact, date: t.date, amount: sum(Object.values(t.manual), (v) => v), alloc: 'manual', manual: t.manual, ...via, utr, note: [...new Set(t.notes)].join(' + ').slice(0, 280) });
      added.receipts++;
    });
  }

  // --- expenses; what staff took as salary advance goes on their salary account
  const names = staffKey(model);
  const fx = finder(costs(e), (x) => x.date, (x) => x.amount);
  for (const x of from(model.expenses, start)) {
    attempt(`${fmtDate(x.date)} ${x.desc || x.cat}`, () => {
      const hit = fx(x.key, x.date, x.amount);
      if (hit) return void (hit.rec.sheet = x.key);
      if (isAdvance(x, names)) {
        const id = addAdvance(e, { staff: staffOf(x.cat), date: x.date, amount: x.amount, ...via, note: x.remarks || x.desc });
        e.advances.find((a) => a.id === id).sheet = x.key;
        added.advances++;
      } else {
        const person = names.has(nameKey(x.cat));
        const id = addExpense(e, { date: x.date, cat: category(x), desc: person ? `${x.cat} · ${x.desc}` : x.desc || x.cat, amount: x.amount, ...via, remarks: x.remarks, byAdmin: true });
        e.expenses.find((a) => a.id === id).sheet = x.key;
        added.expenses++;
      }
    });
  }

  // --- investors and credit
  const fc = finder(e.capital.filter((x) => !x.opening), (x) => x.date, (x) => x.amount);
  for (const m of from(model.moves, start).sort((a, b) => a.date.localeCompare(b.date))) {
    attempt(`${fmtDate(m.date)} ${m.who}`, () => {
      if (m.type === 'invest' || m.type === 'withdraw') {
        const hit = fc(m.key, m.date, m.amount, (x) => (x.kind === 'introduced') === (m.type === 'invest'));
        if (hit) return void (hit.sheet = m.key);
        e.capital.push({ id: nextDocNo(e, 'CAP', m.date), date: m.date, who: personOf(e, title(m.who)).id, kind: m.type === 'invest' ? 'introduced' : 'withdrawn', amount: m.amount, ...via, remark: m.note, status: 'ok', sheet: m.key });
        added.investments++;
        return;
      }
      const hit = loanRecord(e, m);
      if (hit) return void (hit.sheet = m.key);
      if (m.type === 'credit') {
        const id = addCredit(e, { to: m.who, date: m.date, amount: m.amount, ...via, note: m.note });
        e.credits.find((c) => c.id === id).sheet = m.key;
      } else {
        let left = m.amount;
        for (const c of e.credits.filter((c) => live(c) && nameKey(c.to) === m.loan)) {
          const open = r2(c.amount - c.returns.reduce((a, r) => a + r.amount, 0));
          if (open < 0.5 || left < 0.5) continue;
          addCreditReturn(e, c.id, Math.min(open, left), m.date, via);
          c.returns.at(-1).sheet = m.key;
          left = r2(left - open);
        }
        if (left >= 0.5) throw new Error(`${inr(left)} came back, but no credit to ${m.who} is open`);
      }
      added.credit++;
    });
  }
  return { added, problems, first };
}

const BRANDS = ['daikin', 'bluestar', 'blustar', 'blue star', 'voltas', 'acvoltas', 'lloyd', 'loyd', 'lg', 'aclg', 'panasonic', 'samsung', 'sony', 'vivo', 'iphone', 'ipad', 'macbook', 'mac', 'oneplus', 'hitachi', 'carrier', 'godrej', 'haier'];
const BRAND_NAME = { blustar: 'Blue Star', bluestar: 'Blue Star', 'blue star': 'Blue Star', acvoltas: 'Voltas', loyd: 'Lloyd', lg: 'LG', aclg: 'LG', iphone: 'Apple', ipad: 'Apple', macbook: 'Apple', mac: 'Apple' };
/** "daikin 1.5 ton 3 star" → category, brand and model of a new item. */
function itemWords(name) {
  const t = name.toLowerCase();
  const b = BRANDS.find((x) => new RegExp(`(^|[^a-z])${x}`).test(t)) || '';
  const cat = /iphone/.test(t) ? 'iPhone' : /ipad/.test(t) ? 'iPad' : /macbook|^mac/.test(t) ? 'MacBook' : /laptop/.test(t) ? 'Laptop' : /\bwatch\b/.test(t) ? 'Watch' : /\btv\b|bravia|inch|qled/.test(t) ? 'TV' : /fridge|\bltr\b|refrigerator/.test(t) ? 'Fridge' : /washing/.test(t) ? 'WM' : /\bton\b|\bstar\b|\bac\b/.test(t) ? 'AC' : 'Android';
  const brand = BRAND_NAME[b] || title(b) || title(name.split(' ')[0]);
  const model = ['iphone', 'ipad', 'macbook', 'mac'].includes(b) ? name : text(name.replace(new RegExp(b || '^\\S+', 'i'), ' ')) || name;
  return { cat, brand, model, hsn: categoryOf(cat).hsn };
}

// ---------- the check -------------------------------------------------------------------------

/** Both side by side. → { groups: [{ title, rows: [{ label, sheet, book, plain, hint }] }], rows: [{ what, sheet, book, note }], ok } */
export function compareMaster(model, S, c, start = S.settings.openingDate) {
  model = leaveOut(model, S);
  const groups = [];
  const names = staffKey(model);
  const lines = [];
  const range = (list, p) => list.filter((x) => x.date >= p.start && x.date <= p.end);
  const wages = (p) => sum(range((S.advances || []).filter(live), p), (x) => x.amount) + sum(range((S.salPay || []).filter(live), p), (x) => x.amount);
  for (const m of c.months()) {
    const p = c.pRange(m);
    const pl = c.monthPL(m);
    const inP = (list) => range(from(list, start), p);
    const [b, s, x] = [inP(model.purchases), inP(model.sales), inP(model.expenses)];
    const own = c.purchases().filter((q) => q.date >= p.start && q.date <= p.end && q.date >= start);
    const sold = c.sales().filter((q) => q.date >= p.start && q.date <= p.end);
    const cost = sum(s, (q) => q.cost);
    const turnover = sum(s, (q) => q.sold);
    const extra = sum(s, (q) => q.exp + q.comm);
    const office = sum(x, (q) => q.amount);
    const paidStaff = wages(p);
    const row = (label, sheet, book, more = {}) => ({ label, sheet: r2(sheet), book: r2(book), ...more });
    groups.push({
      title: c.pName(m),
      sub: `${fmtDate(p.start)} – ${fmtDate(p.end)}`,
      rows: [
        row('Items bought', b.length, sum(own, (q) => (q.sheet ? 1 : q.lines.length)), { plain: true }),
        row('Bought for', sum(b, (q) => q.price * q.qty), sum(own, (q) => c.pbNet(q))),
        row('Items sold', s.length, sold.length, { plain: true }),
        row('Sales (turnover)', turnover, pl.turnover),
        row('Cost of what was sold', cost, pl.costs),
        row('Sale expenses and commission', extra, pl.sexp),
        row('Office expenses', office, pl.opex + paidStaff, { hint: paidStaff ? `with ${inr(paidStaff)} salary and advances, as the sheet counts them` : '' }),
        row('Final profit', turnover - cost - extra - office, pl.turnover - pl.costs - pl.sexp - pl.opex - paidStaff + pl.oinc, { bold: true, hint: pl.oinc ? `the system has ${inr(pl.oinc)} other income` : '' }),
      ],
    });
  }

  const soldNos = new Set(model.sales.map((s) => s.no));
  const unsold = model.purchases.filter((p) => p.price && !soldNos.has(p.no));
  const toPay = sum(model.purchases.filter((p) => !model.payFrom || p.date >= model.payFrom), (p) => p.price * p.qty - p.paid);
  const inv = invested(model.moves);
  const credit = lent(model.moves);
  const owed = model.dealers.length ? model.dealers.map((d) => ({ ...d, amount: d.left })) : openingOf(model, start).dealers;
  const b = c.balanceCheck();
  const stock = [...c.stockUnits(), ...c.incomingUnits()];
  const book = {
    closing: c.money().total,
    credit: b.credit,
    dealers: sum(S.contacts || [], (k) => (k.types.includes('dealer') || k.types.includes('customer') || +k.opening > 0 ? c.sales().filter((s) => s.contact === k.id).reduce((a, s) => a + c.saleDue(s), 0) + c.openDue(k.id) : 0)) - sum((S.pay || []).filter((p) => p.kind === 'in' && !p.type && !p.doc && live(p)), (p) => p.amount),
    toPay: sum(c.purchases(), (p) => c.pbDue(p)) + c.openOweAll(),
    stock: sum(stock, (u) => u.price),
    invested: b.partnersCap + b.investorsCap,
  };
  const sheet = { closing: model.closing, credit: sum(credit, (x) => x.amount), dealers: sum(owed, (x) => x.amount), toPay, stock: sum(unsold, (p) => p.price * p.qty), invested: sum(inv, (x) => x.amount) };
  const worth = (x) => x.closing + x.credit + x.dealers + x.stock - x.toPay - x.invested;
  groups.unshift({
    title: 'Now',
    sub: 'What there is today',
    rows: [
      { label: 'Closing balance (cash + bank)', sheet: sheet.closing, book: r2(book.closing), bold: true, hint: model.left.length ? `${inr(model.sheetClosing)} in the sheet, plus what was left out` : '' },
      { label: 'Dealers still have to give', sheet: sheet.dealers, book: r2(book.dealers) },
      { label: 'Credit to come back', sheet: sheet.credit, book: r2(book.credit) },
      { label: 'Items in stock', sheet: unsold.reduce((a, p) => a + p.qty, 0), book: stock.length, plain: true },
      { label: 'Stock value', sheet: sheet.stock, book: r2(book.stock) },
      { label: 'Still to pay to customers', sheet: r2(sheet.toPay), book: r2(book.toPay) },
      { label: 'Investment in the company', sheet: sheet.invested, book: r2(book.invested) },
      { label: 'Company profit / loss till today', sheet: r2(worth(sheet)), book: r2(worth(book)), bold: true },
    ],
  });

  // person by person
  const people = {};
  const add = (key, label, side, amount) => ((people[key] ||= { label, sheet: 0, book: 0 })[side] = r2(people[key][side] + amount));
  const short = (s) => nameKey(String(s).split('(')[0]);
  inv.forEach((x) => add(x.key, x.name, 'sheet', x.amount));
  (S.investors || []).forEach((p) => add(people[nameKey(p.name)] ? nameKey(p.name) : short(p.name), p.name, 'book', c.capBalance(p.id)));
  groups.push({ title: 'Investors', rows: Object.values(people).filter((r) => r.sheet || r.book) });
  const dealers = {};
  owed.forEach((d) => (dealers[nameKey(d.name)] = { label: d.name, sheet: d.amount, book: 0 }));
  (S.contacts || []).forEach((k) => {
    const due = r2(c.sales().filter((s) => s.contact === k.id).reduce((a, s) => a + c.saleDue(s), 0) + c.openDue(k.id) - c.ledger(k.id).advance);
    if (!due) return;
    (dealers[nameKey(k.name)] ||= { label: k.name, sheet: 0, book: 0 }).book += due;
  });
  groups.push({ title: 'Dealers', rows: Object.values(dealers).filter((r) => r.sheet || r.book) });
  const loans = {};
  credit.forEach((x) => (loans[x.key] = { label: x.name, sheet: x.amount, book: 0 }));
  (S.credits || []).filter(live).forEach((x) => ((loans[nameKey(x.to)] ||= { label: x.to, sheet: 0, book: 0 }).book += x.amount - x.returns.reduce((a, r) => a + r.amount, 0)));
  groups.push({ title: 'Credit given', rows: Object.values(loans).filter((r) => r.sheet || r.book) });

  // row by row
  const n = newRows(model, S, start);
  const line = (what, text2, sheetAmt, bookAmt, note, ref = '') => lines.push({ what, text: text2, sheet: sheetAmt, book: bookAmt, note, ref });
  n.purchases.forEach((p) => line('Purchase', `${p.no} · ${p.name || 'no name'} · ${p.product}`, p.price * p.qty, null, `${fmtDate(p.date)} · not in the system`));
  n.sales.forEach((s) => line('Sale', `${s.no} · ${s.dealer}`, s.sold, null, `${fmtDate(s.date)} · not in the system`));
  n.expenses.forEach((x) => line(isAdvance(x, names) ? 'Salary advance' : 'Expense', `${x.cat} · ${x.desc}`, x.amount, null, `${fmtDate(x.date)} · not in the system`));
  [...n.moves, ...n.loans].forEach((m) => line({ invest: 'Investment', withdraw: 'Withdraw', credit: 'Credit', creditBack: 'Credit back' }[m.type], m.who, m.amount, null, `${fmtDate(m.date)} · not in the system`));
  const bought = new Map(model.purchases.map((p) => [p.no, p]));
  const soldRows = new Map(model.sales.map((s) => [s.no, s]));
  const fp = finder(S.purchases || [], (x) => x.date, (x) => x.total);
  const fs = finder(S.sales || [], (x) => x.date, saleSum);
  const seen = new Set();
  for (const p of [...n.opening.stock, ...from(model.purchases, start)]) {
    const rec = p.price && fp(p.no, p.date, p.price * p.qty);
    if (!rec) continue;
    seen.add(rec.id);
    if (!live(rec)) line('Purchase', `${p.no} · ${rec.id}`, p.price * p.qty, 0, 'cancelled in the system', rec.id);
    else if (!near(rec.total, p.price * p.qty)) line('Purchase', `${p.no} · ${rec.id}`, p.price * p.qty, rec.total, 'price is different', rec.id);
    else if (!near(c.pbPaid(rec), p.paid)) line('Paid to customer', `${p.no} · ${p.name || rec.id}`, p.paid, r2(c.pbPaid(rec)), 'payment is different', rec.id);
  }
  for (const s of from(model.sales, start)) {
    const rec = s.sold && fs(s.no, s.date, s.sold);
    if (!rec) continue;
    seen.add(rec.id);
    if (!live(rec)) line('Sale', `${s.no} · ${s.dealer}`, s.sold, 0, 'cancelled in the system', rec.id);
    else if (!near(saleSum(rec), s.sold)) line('Sale', `${s.no} · ${s.dealer}`, s.sold, saleSum(rec), 'price is different', rec.id);
    else if (!near(c.docPaid(rec.id), s.recv)) line('Received from dealer', `${s.no} · ${s.dealer}`, s.recv, r2(c.docPaid(rec.id)), 'amount received is different', rec.id);
    const p = bought.get(s.no);
    if (p && !near(p.price * p.qty, s.cost)) line('Cost', `${s.no}`, s.cost, p.price * p.qty, 'Daily Sales and Profit Report of the sheet do not have the same cost');
  }
  c.purchases().filter((p) => p.date >= start && !seen.has(p.id) && !bought.has(p.sheet)).forEach((p) => line('Purchase', `${p.id} · ${c.C(p.contact).name}`, null, p.total, `${fmtDate(p.date)} · not in the sheet`, p.id));
  c.sales().filter((s) => !seen.has(s.id) && !soldRows.has(s.sheet)).forEach((s) => line('Sale', `${s.id} · ${c.C(s.contact).name}`, null, saleSum(s), `${fmtDate(s.date)} · not in the sheet`, s.id));
  const fx = finder(costs(S), (x) => x.date, (x) => x.amount);
  const hits = new Set(from(model.expenses, start).map((x) => fx(x.key, x.date, x.amount)?.rec.id).filter(Boolean));
  costs(S).filter((x) => live(x) && x.date >= start && (!x.status || x.status === 'ok') && !hits.has(x.rec.id)).forEach((x) => line(x.rec.staff ? 'Salary advance' : 'Expense', x.rec.staff ? c.staffName(x.rec.staff) : `${x.rec.cat} · ${x.rec.desc}`, null, x.amount, `${fmtDate(x.date)} · not in the sheet`, x.rec.id));
  const fc = finder((S.capital || []).filter((x) => !x.opening), (x) => x.date, (x) => x.amount);
  const caps = new Set(from(model.moves, start).filter((m) => !m.type.startsWith('credit')).map((m) => fc(m.key, m.date, m.amount, (x) => (x.kind === 'introduced') === (m.type === 'invest'))?.id).filter(Boolean));
  (S.capital || []).filter((x) => live(x) && !x.opening && x.date >= start && ['introduced', 'withdrawn', 'drawings', 'profit_paid'].includes(x.kind) && !caps.has(x.id)).forEach((x) => line(x.kind === 'introduced' ? 'Investment' : 'Withdraw', c.person(x.who).name, null, x.amount, `${fmtDate(x.date)} · not in the sheet`, x.id));
  const off = groups.flatMap((g) => g.rows).filter((r) => !near(r.sheet, r.book)).length;
  return { groups, rows: lines, left: model.left, off, ok: !off && !lines.length, fresh: n.purchases.length + n.sales.length + n.expenses.length + n.moves.length + n.loans.length };
}

/** Things in the sheet a person should look at: said once, before the entries are made. */
export function lookAt(model, start) {
  const names = staffKey(model);
  const out = model.problems.filter((p) => !p.date || p.date >= start).map((p) => p.text);
  const odd = from(model.expenses, start).filter((x) => names.has(nameKey(x.cat)) && !isAdvance(x, names) && x.amount >= 5000);
  if (odd.length) out.push(`${odd.map((x) => `${x.cat} “${x.desc}” ${inr(x.amount)}`).join(' and ')}: the sheet counts ${odd.length === 1 ? 'this' : 'these'} as office expense. If the money comes back, it is credit and not a loss.`);
  for (const s of from(model.sales, start)) if (s.sold && s.sold < s.cost) out.push(`${s.no} was sold for ${inr(s.sold)}, below its cost ${inr(s.cost)}.`);
  return out;
}

/** The workbook file (.xlsx) → tabs for readMaster. ExcelJS is loaded only here. */
export async function readTabs(bytes) {
  const ExcelJS = await import('exceljs/dist/exceljs.min.js').then((m) => m.default || m);
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes);
  } catch {
    throw new Error('This file cannot be opened. In Google Sheets choose File › Download › Microsoft Excel (.xlsx)');
  }
  const plain = (v) => {
    if (v == null || typeof v !== 'object' || v instanceof Date) return v ?? null;
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) return plain(v.result);
    if (v.richText) return v.richText.map((x) => x.text).join('');
    if ('text' in v) return plain(v.text);
    return null; // errors
  };
  return wb.worksheets.map((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const cells = [];
      row.eachCell({ includeEmpty: false }, (cell, i) => (cells[i - 1] = plain(cell.value)));
      rows[n - 1] = cells;
    });
    return { name: ws.name, rows: Array.from(rows, (r) => Array.from(r || [], (x) => x ?? null)) };
  });
}
