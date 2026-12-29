// The opening position: what the business had, owed and was owed on the day the books began.
// Money accounts, investments, credit given, dealers who owe us, customers we owe. One list, typed or from Excel.
// Only the money accounts hold money; for everything else no money moves, because it moved before that day.
import { TODAY, nextDocNo } from './format.js';
import { createEngine } from './engine.js';
import { accountForMode, allAccounts, openAccounts } from './money.js';
import { periodOf } from './periods.js';

export const OPEN_TYPES = {
  cash: 'Cash in hand',
  bank: 'Bank account',
  investor: 'Investment (partner / investor)',
  credit: 'Credit given (kadam)',
  receivable: 'Dealer owes us',
  payable: 'We owe (customer / seller)',
};
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const r2 = (v) => Math.round(v * 100) / 100;
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** Names are the same person whatever the capitals, spaces and dots. */
export const nameKey = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** What is entered now, as rows of the list. */
export function openingRows(S) {
  const name = (list, id) => (list || []).find((x) => x.id === id)?.name || '';
  return [
    ...openAccounts(S)
      .filter((a) => a.kind !== 'upi')
      .map((a) => ({ id: a.id, type: a.kind, name: a.name, amount: a.counted ? +a.opening || 0 : '', phone: '', note: a.last4 ? `••${a.last4}` : '' })),
    ...(S.capital || []).filter((x) => x.opening && x.status !== 'cancelled').map((x) => ({ id: x.id, type: 'investor', name: name(S.investors, x.who), amount: x.kind === 'withdrawn' ? -x.amount : x.amount, phone: '', note: x.remark || '' })),
    ...(S.credits || []).filter((x) => x.opening && x.status !== 'cancelled').map((x) => ({ id: x.id, type: 'credit', name: x.to, amount: x.amount, phone: '', note: x.note || '' })),
    ...(S.contacts || []).filter((k) => +k.opening && !k.deleted).map((k) => ({ id: k.id, type: k.opening > 0 ? 'receivable' : 'payable', name: k.name, amount: Math.abs(k.opening), phone: k.phone || '', note: k.openingNote || '' })),
  ];
}

/** "Dealer owes us", "kadam", "Bank" … as typed in an Excel file → the type, or ''. */
export function openType(text) {
  const t = String(text || '').toLowerCase();
  if (OPEN_TYPES[t]) return t;
  if (/we owe|to pay|payable|customer|kodukk/.test(t)) return 'payable';
  if (/dealer|owes us|receiv|to get|kitt/.test(t)) return 'receivable';
  if (/invest|partner|capital/.test(t)) return 'investor';
  if (/credit|kadam|loan/.test(t)) return 'credit';
  if (/cash/.test(t)) return 'cash';
  if (/bank|account|gpay|upi/.test(t)) return 'bank';
  return '';
}

/** A partner or investor of that name; a new name becomes an investor without a profit share. */
export function personOf(e, name) {
  const key = nameKey(name);
  const list = e.investors || [];
  const short = (s) => nameKey(String(s).split('(')[0]);
  const p = list.find((x) => nameKey(x.name) === key) || list.find((x) => short(x.name) === key);
  if (p) return p;
  const n = { id: uid('I'), name: String(name).trim(), phone: '', kind: 'investor', note: '', terms: [] };
  (e.investors ||= []).push(n);
  return n;
}

/** The contact with this mobile number or, without a number, with this name. Made when missing. */
export function contactOf(e, { name, phone = '', place = '', type = 'seller' }) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  const ph = /^[6-9]\d{9}$/.test(digits) ? digits : '';
  const key = nameKey(name);
  const live = (e.contacts || []).filter((k) => !k.deleted);
  const same = live.filter((k) => nameKey(k.name) === key);
  let k = (ph && same.find((x) => x.phone === ph)) || same.find((x) => !x.phone || !ph);
  const taken = !k && ph ? live.find((x) => x.phone === ph) : null;
  if (!k) {
    k = { id: uid('K'), types: [], name: String(name).trim(), phone: taken ? '' : ph, place: String(place || '').trim(), state: e.settings.state, gstin: '', idno: '', days: 15 };
    (e.contacts ||= []).push(k);
  }
  if (!k.phone && ph && !taken) k.phone = ph;
  if (!k.place && place) k.place = String(place).trim();
  if (!k.types.includes(type)) k.types.push(type);
  return { contact: k, taken };
}

/** Checks the rows of the list → the same rows with `bad`: what is wrong, or ''. */
export function checkOpening(rows) {
  const seen = new Set();
  return rows.map((r) => {
    const type = openType(r.type);
    const amount = typeof r.amount === 'number' ? r.amount : Number(String(r.amount ?? '').replace(/[₹,\s]/g, '') || NaN);
    const name = String(r.name || '').trim() || (type === 'cash' ? 'Cash' : '');
    let bad = '';
    // an account of the list that is not counted yet: it stays as it is
    const skip = !!r.id && ['cash', 'bank'].includes(type) && !Number.isFinite(amount);
    if (!type) bad = 'Choose the type';
    else if (!name) bad = 'Name is empty';
    else if (!Number.isFinite(amount) && !skip) bad = 'Amount is empty';
    else if (amount < 0 && !['bank', 'investor'].includes(type)) bad = 'Amount cannot be below zero';
    const key = `${['receivable', 'payable'].includes(type) ? 'party' : type}|${nameKey(name)}|${String(r.phone || '').replace(/\D/g, '').slice(-10)}`;
    if (!bad && seen.has(key)) bad = 'This name is in the list twice';
    seen.add(key);
    return { ...r, type, name, amount: Number.isFinite(amount) ? r2(amount) : 0, bad, skip };
  });
}

/** Saves the whole list. Entries that are no longer in it are taken out. */
export function applyOpening(e, { date, rows, approved = false }, user) {
  assert(['owner', 'admin'].includes(user?.role), 'Only Hawas or Rifan can enter the opening position');
  assert(!e.settings.openingFinal || approved, 'The opening position is final. Hawas changes it with the code from the e-mail');
  const start = e.settings.openingDate;
  assert(/^\d{4}-\d{2}-\d{2}$/.test(date || '') && date <= TODAY, 'Choose the date (not in the future)');
  assert(date >= start, `The books begin on ${start.split('-').reverse().join('-')}. Change that date in Settings first`);
  assert(!(e.closings || []).some((c) => c.status === 'closed' && c.id >= periodOf(start, e.settings.periodRules)), 'A month is closed already. Open it again first');
  const list = checkOpening(rows.filter((r) => String(r.name || '').trim() || String(r.amount ?? '').trim()));
  const wrong = list.find((r) => r.bad);
  assert(!wrong, `${wrong?.name || 'A row'}: ${wrong?.bad}`);
  const kept = new Set();
  for (const r of list) {
    if (r.skip) continue;
    if (r.type === 'cash' || r.type === 'bank') {
      const all = openAccounts(e).filter((a) => a.kind === r.type);
      let a = all.find((x) => x.id === r.id) || all.find((x) => nameKey(x.name) === nameKey(r.name)) || (r.type === 'cash' && all.length === 1 ? all[0] : null);
      if (!a) {
        a = { id: uid('A'), kind: r.type, name: r.name, ...(r.type === 'bank' ? { last4: '' } : {}), closed: false };
        (e.accounts ||= []).push(a);
      }
      Object.assign(a, { opening: r.amount, openingDate: date, counted: true });
    } else if (r.type === 'investor') {
      const p = personOf(e, r.name);
      let x = (e.capital || []).find((c) => c.opening && c.status !== 'cancelled' && c.who === p.id);
      if (!r.amount && !x) continue;
      if (!x) {
        x = { id: nextDocNo(e, 'CAP', start), who: p.id, opening: true, status: 'ok', mode: 'Bank', acct: accountForMode(e, 'Bank')?.id || '' };
        (e.capital ||= []).push(x);
      }
      Object.assign(x, { date: start, kind: r.amount < 0 ? 'withdrawn' : 'introduced', amount: Math.abs(r.amount), remark: r.note || '', status: 'ok' });
      kept.add(x.id);
    } else if (r.type === 'credit') {
      let x = (e.credits || []).find((c) => c.opening && c.status !== 'cancelled' && nameKey(c.to) === nameKey(r.name));
      if (!r.amount && !x) continue;
      if (!x) {
        x = { id: uid('CR'), to: r.name, returns: [], opening: true, mode: 'Bank', acct: accountForMode(e, 'Bank')?.id || '' };
        (e.credits ||= []).push(x);
      }
      const back = x.returns.reduce((s, y) => s + y.amount, 0);
      assert(r.amount >= back - 0.5, `${r.name}: ${back} is given back already`);
      Object.assign(x, { date: start, amount: r.amount, note: r.note || '' });
      kept.add(x.id);
    } else {
      const k = (e.contacts || []).find((c) => c.id === r.id && nameKey(c.name) === nameKey(r.name)) || contactOf(e, { name: r.name, phone: r.phone, type: r.type === 'receivable' ? 'dealer' : 'seller' }).contact;
      const paid = e.pay.filter((p) => p.doc === `OPEN:${k.id}` && p.status !== 'cancelled').reduce((s, p) => s + p.amount, 0);
      const next = r.type === 'receivable' ? r.amount : -r.amount;
      assert(!paid || (Math.sign(next) === Math.sign(k.opening) && r.amount >= paid - 0.5), `${r.name}: ${paid} of the old balance is paid already`);
      Object.assign(k, { opening: next, openingNote: r.note || '' });
      kept.add(k.id);
    }
  }
  for (const x of e.capital || []) if (x.opening && !kept.has(x.id)) x.status = 'cancelled';
  for (const x of e.credits || []) {
    if (!x.opening || x.status === 'cancelled' || kept.has(x.id)) continue;
    assert(!x.returns.length, `${x.to}: something is given back already, so it must stay in the list`);
    x.status = 'cancelled';
  }
  const eng = createEngine(e);
  for (const k of e.contacts || []) {
    if (!+k.opening || kept.has(k.id)) continue;
    assert(Math.abs(Math.abs(k.opening) - eng.openDue(k.id) - eng.openOwe(k.id)) < 0.5, `${k.name}: part of the old balance is paid already, so it must stay in the list`);
    k.opening = 0;
  }
  for (const a of allAccounts(e)) if (a.kind !== 'upi' && !a.closed && !a.counted && date > start) a.openingDate = date;
  return list.length;
}

/** Totals of the list, as the balance sheet of the first day. */
export function openingTotals(rows) {
  const sum = (types) => rows.filter((r) => types.includes(openType(r.type))).reduce((s, r) => s + (Number(String(r.amount ?? '').replace(/[₹,\s]/g, '')) || 0), 0);
  const money = sum(['cash', 'bank']);
  const have = money + sum(['credit', 'receivable']);
  const owe = sum(['payable']);
  const invested = sum(['investor']);
  return { money, credit: sum(['credit']), receivable: sum(['receivable']), payable: owe, invested, rest: have - owe - invested };
}
