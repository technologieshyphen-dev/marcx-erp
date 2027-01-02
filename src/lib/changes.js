// Old value → new value of every changed entry, for the audit log. Written by the app itself with each save.
import { fmtDate, inr } from './format.js';
import { howLabel } from './money.js';

const WATCHED = ['purchases', 'sales', 'pay', 'receipts', 'expenses', 'income', 'credits', 'capital', 'advances', 'salPay', 'notes', 'purchaseReturns', 'transfers', 'contacts', 'items', 'units', 'priceList', 'staff', 'investors', 'shares', 'accounts', 'proformas', 'salarySheets', 'closings', 'attendance', 'leaves', 'jobs'];
const NAME = {
  amount: 'amount', total: 'total', price: 'price', date: 'date', cat: 'category', desc: 'description', mode: 'paid by', acct: 'paid by', remarks: 'remarks', remark: 'remark', note: 'note', notes: 'note', staff: 'bought by', contact: 'name', status: 'status',
  utr: 'UPI / bank number', who: 'person', kind: 'type', tax: 'bill type', serial: 'serial', cond: 'condition', name: 'name', phone: 'phone', place: 'place', gstin: 'GST number', address: 'address', email: 'e-mail', type: 'type', sku: 'SKU', brand: 'brand', model: 'model', variant: 'variant', item: 'item',
  retail: 'retail max', retailMin: 'retail min', wholesale: 'wholesale max', wholesaleMin: 'wholesale min', active: 'active', hidden: 'hidden', location: 'place in stock', opening: 'opening balance', validUntil: 'valid until', deliveryDate: 'delivery date', basic: 'salary', designation: 'designation', left: 'left on', joined: 'joined on', dealer: 'dealer', sale: 'sale bill', closed: 'closed', in: 'check in', out: 'check out', mark: 'marked as', idno: 'ID number', pan: 'PAN',
};
const MONEY = new Set(['amount', 'total', 'price', 'retail', 'retailMin', 'wholesale', 'wholesaleMin', 'opening', 'basic']);
const DATES = new Set(['date', 'validUntil', 'deliveryDate', 'left', 'joined']);
const MASKED = new Set(['idno', 'pan']);
const PEOPLE = new Set(['investors', 'capital', 'shares']);
const SETTING = { company: 'company', address: 'address', phone: 'phone', email: 'e-mail', gstin: 'GST number', state: 'state', bank: 'bank details', upi: 'UPI', minProfit: 'minimum profit', ewayAbove: 'e-way bill above', retypeAbove: 'type again above', kycAbove: 'ID needed above', proformaDays: 'days a proforma is valid', officeStart: 'office starts', officeEnd: 'office closes' };
const LIMIT = 25;

/** → { changed: ['MX-444 · price ₹24,000 → ₹23,500', …], prices?, people? } or {} */
export function changedFields(before, after) {
  const names = (list, id) => (after[list] || []).find((x) => x.id === id)?.name || id;
  const show = (k, v) => {
    if (v === '' || v == null) return 'nothing';
    if (MASKED.has(k)) return `••••${String(v).slice(-4)}`;
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (MONEY.has(k) && Number.isFinite(+v)) return inr(+v);
    if (DATES.has(k) && /^\d{4}-\d\d-\d\d/.test(v)) return fmtDate(String(v).slice(0, 10));
    if (k === 'acct') return howLabel((after.accounts || []).find((a) => a.id === v)?.kind, '') || v;
    if (k === 'staff') return names('staff', v);
    if (k === 'contact' || k === 'dealer') return names('contacts', v);
    if (k === 'who') return names('investors', v);
    return String(v).replace(/\s+/g, ' ').slice(0, 60);
  };
  const out = [];
  let more = 0;
  const flags = {};
  const add = (ref, k, was, now) => (out.length < LIMIT ? out.push(`${ref} · ${NAME[k] || k} ${was} → ${now}`) : more++);
  for (const c of WATCHED) {
    if (before[c] === after[c] || !Array.isArray(after[c])) continue;
    const old = new Map((before[c] || []).map((r) => [r.id, r]));
    for (const r of after[c]) {
      const o = old.get(r.id);
      if (!o || o === r) continue;
      const ref = r.mx || r.serial || r.sku || r.name || r.id;
      for (const k of Object.keys(NAME)) {
        const a = o[k];
        const b = r[k];
        if (a === b || typeof a === 'object' || typeof b === 'object' || (!a && !b)) continue;
        if (c === 'priceList') flags.prices = true;
        if (PEOPLE.has(c) || r.who) flags.people = true;
        add(c === 'priceList' ? (after.items || []).find((i) => i.id === r.item)?.sku || r.id : ref, k, show(k, a), show(k, b));
      }
    }
  }
  if (before.settings !== after.settings)
    for (const k of Object.keys(SETTING)) if (JSON.stringify(before.settings?.[k] ?? '') !== JSON.stringify(after.settings?.[k] ?? '')) add('Settings', SETTING[k], show(k, before.settings?.[k]), show(k, after.settings?.[k]));
  if (!out.length) return {};
  return { changed: more ? [...out, `and ${more} more`] : out, ...flags };
}
