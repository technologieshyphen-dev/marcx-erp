// Customer documents: every deal of a customer with its files, from the records that already exist.
import { byNo } from './format.js';
import { docHome, docParty } from './actions.js';
import { isKycType } from './kyc.js';

const live = (d) => d.status !== 'removed';

/** Files, deals and what is missing for each customer. One pass over the book, so the list stays fast. */
export function customerIndex(S, c) {
  const by = new Map();
  const of = (id) => {
    if (!by.has(id)) by.set(id, { deals: [], files: [], kyc: [], units: [] });
    return by.get(id);
  };
  const docs = (S.docs || []).filter(live);
  const filesOf = new Map(); // "pb:PB/…" → files
  for (const d of docs) {
    const [k, id] = docHome(d);
    if (isKycType(d.type)) of(docParty(S, d)).kyc.push(d);
    else {
      const key = `${k}:${id}`;
      if (!filesOf.has(key)) filesOf.set(key, []);
      filesOf.get(key).push(d);
      const party = docParty(S, d);
      if (party) of(party).files.push(d);
    }
  }
  const get = (k, id) => filesOf.get(`${k}:${id}`) || [];
  for (const p of c.purchases()) {
    if (!p.contact) continue; // another team's purchase, seen by a staff login
    const units = p.lines.map((u) => c.U(u)).filter(Boolean);
    const x = of(p.contact);
    x.units.push(...units);
    x.deals.push({ kind: 'Purchase', id: p.id, no: c.billNo(p.id), date: p.date, rec: p, units, amount: p.total, by: c.staffName(p.staff), staff: p.staff, team: p.team || '', files: get('pb', p.id) });
  }
  for (const s of c.sales()) {
    const units = s.lines.map((l) => c.U(l.unit)).filter(Boolean);
    const x = of(s.contact);
    x.units.push(...units);
    x.deals.push({ kind: 'Sale', id: s.id, no: c.billNo(s.id), date: s.date, rec: s, units, amount: c.saleTotal(s), by: c.userName(s.by), user: s.by, team: '', files: get('sale', s.id) });
  }
  for (const r of S.receipts || []) {
    const files = get('rcpt', r.id);
    if (r.status === 'cancelled' || (!files.length && !r.shot?.id)) continue;
    of(r.contact).deals.push({ kind: 'Receipt', id: r.id, no: r.id, date: r.date, rec: r, units: [], amount: r.amount, by: r.checkedBy || '', team: '', files });
  }
  for (const [id, x] of by) {
    x.free = get('contact', id);
    x.deals.sort((a, b) => b.date.localeCompare(a.date) || byNo(b.id, a.id));
  }
  return by;
}

const has = (list, ...types) => list.some((d) => types.includes(d.type));
/** One line of the customer list. */
export function customerRow(k, x, c) {
  const deals = (x?.deals || []).filter((d) => d.kind !== 'Receipt');
  const bought = deals.filter((d) => d.kind === 'Purchase');
  const bill = bought.length ? bought.every((d) => d.units.every((u) => c.billStatusOf(u) !== 'pending')) : null;
  return {
    k,
    x: x || { deals: [], files: [], kyc: [], units: [], free: [] },
    deals,
    last: deals[0]?.date || '',
    bill, // null: nothing was bought from them, so no bill is needed
    aadhaar: has(x?.kyc || [], 'aadhaar_front', 'aadhaar_back'),
    pan: has(x?.kyc || [], 'pan'),
    files: (x?.files.length || 0) + (x?.kyc.length || 0),
    seller: bought.length > 0 || k.types.includes('seller'),
  };
}
/** Words for the search box: name, mobile, bill numbers, serials, the original shop. */
export const customerWords = (r) => [r.k.name, r.k.phone, r.k.place, ...r.x.deals.flatMap((d) => [d.id, d.no]), ...r.x.units.flatMap((u) => [u.serial, u.tempId]), ...r.x.files.flatMap((d) => [d.original?.shop, d.original?.billNo, d.typeName])];
