import { DEFAULT_TEAMS, STRONG_ROLES, addAreasFor, priceShown } from './access.js';
import { CAPITAL_KINDS, GROUPS } from './capital.js';
import { NO_GSTIN } from './company.js';
import { INCOME_CATS } from './constants.js';
import { categoryOf } from './catalog.js';
import { CODE, brandList, findBySku, findItem, skuProblem, suggestSku, modelName } from './sku.js';
import { createEngine } from './engine.js';
import { GSTIN_RE, LOGIN_PHONE_RE, MOBILE_RE, TODAY, addDays, inr, nextDocNo, stateFromGstin, byNo } from './format.js';
import { holdProblem, pfState } from './holds.js';
import { AADHAAR_TYPES, PAN_RE, isKycType, kycLevel, normalizeId } from './kyc.js';
import { accountForMode, payVia } from './money.js';
import { INVESTOR_CATS, PAID_TO_INVESTOR } from './mails.js';
import { offList, pricesFor, rangeText } from './prices.js';
import { DEFAULT_PERIOD_RULES, periodOf, validPeriodRules, validatePeriodRule } from './periods.js';
import { EXTRA, payOrder } from './dues.js';
import { stampItems } from './names.js';
import { buyName, buySeries, saleSeries, takeBuyNo, takeSaleNo } from './series.js';
const assert = (e, t) => {
  if (!e) {
    throw Error(t);
  }
};
const byId = (e, t) => (e || []).find((e) => e.id === t);
const paidOn = (e, t) =>
  e.pay
    .filter((p) => p.doc === t && p.status !== 'cancelled')
    .reduce((a, p) => a + (p.type === 'refund' || p.type === 'sellerRefund' ? -p.amount : p.amount), 0);
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const newId = (e) => e + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const rulesOf = (e) => e.settings.periodRules || DEFAULT_PERIOD_RULES;
const checkPeriodOverride = (e, t) =>
  t ? (assert(PERIOD_RE.test(t), 'Period override must look like 2026-12'), t) : '';
export function upsertContact(e, t, n) {
  // A person who is in the list already (perhaps without a mobile number): taken as he is.
  if (t.use) {
    let k = byId(e.contacts, t.use);
    assert(k, 'Contact not found');
    if (n && !k.types.includes(n)) k.types.push(n);
    return k.id;
  }
  let r = String(t.phone || '')
    .replace(/\D/g, '')
    .slice(-10);
  // "No mobile – old record": the name alone; the number can be added later.
  let noPhone = !!t.noPhone && !r;
  assert(noPhone || MOBILE_RE.test(r), 'Mobile number must be 10 digits starting 6–9');
  assert(String(t.name || '').trim(), 'Name is required');
  if (t.gstin) {
    assert(
      GSTIN_RE.test(t.gstin.toUpperCase()),
      'GSTIN format looks wrong (15 characters, e.g. 32ABCDE1234F1Z5)'
    );
  }
  let sameName = (k) => k.name.trim().toLowerCase() === t.name.trim().toLowerCase();
  let i = noPhone ? e.contacts.find((k) => !k.deleted && k.id !== t.id && !k.phone && sameName(k)) : e.contacts.find((e) => e.phone === r);
  if (noPhone && t.id) i = byId(e.contacts, t.id);
  if (t.id && (!i || i.id === t.id)) {
    i = byId(e.contacts, t.id);
  } else if (t.id && i && i.id !== t.id) {
    throw Error('Another contact already uses this mobile number');
  }
  if (!i) {
    i = {
      id: newId('K'),
      types: [],
      name: '',
      phone: r,
      place: '',
      state: e.settings.state,
      gstin: '',
      idno: '',
      days: 15,
    };
    e.contacts.push(i);
  }
  let pan = String(t.pan ?? '').trim().toUpperCase();
  assert(!pan || /[•X*]/.test(pan) || PAN_RE.test(pan), 'PAN looks wrong (10 characters, e.g. ABCDE1234F)');
  let gstin = (t.gstin ?? i.gstin ?? '').toUpperCase();
  // The number decides the state: a Tamil Nadu GSTIN (33…) is always place of supply Tamil Nadu.
  let stateName = (gstin && stateFromGstin(gstin)) || t.state || i.state || e.settings.state;
  // Only the last 4 digits of an Aadhaar number are ever stored.
  let id = t.idno != null && !/•/.test(t.idno) ? normalizeId(t.idno) : {};
  Object.assign(i, {
    name: t.name.trim(),
    phone: r,
    place: t.place ?? i.place,
    address: String(t.address ?? i.address ?? '').trim(),
    state: stateName,
    gstin,
    idno: id.idno ?? i.idno ?? '',
    days: t.days != null && t.days !== '' ? +t.days : i.days,
  });
  if (id.pan || PAN_RE.test(pan)) i.pan = id.pan || pan;
  if (i.deleted) Object.assign(i, { deleted: false, deletedReason: '', deletedAt: '' });
  if (t.types) {
    i.types = t.types;
  }
  if (n && !i.types.includes(n)) {
    i.types.push(n);
  }
  assert(i.types.length, 'Choose at least one contact type');
  return i.id;
}
/** Adds or changes an item. A new or changed SKU has the one format (sku.js); an old SKU that stays as it is may stay. */
export function addItem(e, t) {
  assert(t.cat, 'Choose a category');
  assert(String(t.brand || '').trim(), 'Brand is required');
  assert(String(t.model || '').trim(), 'Model / spec is required');
  let was = t.id ? byId(e.items, t.id) : null;
  assert(!t.id || was, 'Item not found');
  let own = e.settings.brandCodes;
  let sku = String(t.sku || '').trim();
  let same = was && sku.toLowerCase() === String(was.sku || '').toLowerCase();
  if (same) sku = was.sku;
  else {
    let s = suggestSku(t, own, e.items);
    assert(sku || !s.need, `${String(t.brand).trim()} ${String(t.model).trim()}: write ${s.need} in the model, then the SKU is made by itself`);
    sku = (sku || s.sku).toUpperCase();
    let bad = skuProblem(sku, t, own);
    assert(!bad, `SKU ${sku}: ${bad}`);
  }
  let r = was ? findBySku(e.items.filter((x) => x.id !== t.id), sku) : findItem(e.items, { ...t, sku }, own);
  assert(!r, `SKU ${sku} is already used by ${r?.brand} ${r?.model}`);
  let i = categoryOf(t.cat);
  let variant = String(t.variant || '').trim();
  // the name of the item is one text ("1.5 ton 3 star"); the variant is remembered beside it, for the Excel file
  let model = modelName(t, sku, own);
  let a = {
    sku,
    cat: i.key,
    brand: t.brand.trim(),
    model,
    hsn: t.hsn || i.hsn,
    gst: +t.gst || i.gst,
    buy: +t.buy || 0,
    sell: +t.sell || 0,
    legacy: !!(same && was.legacy),
    ...(variant || was?.variant ? { variant: variant || (was.model === model ? was.variant : '') } : {}),
  };
  if (was) {
    if (!same) {
      a.codes = [...new Set([...(was.codes || []), was.sku])].filter((x) => x && x.toLowerCase() !== sku.toLowerCase());
      a.codesTill = addDays(TODAY, 90);
      for (let u of e.units || []) if (u.item === was.id) Object.assign(u, { sku, cat: i.key });
      for (let p of e.priceList || []) if (p.item === was.id) p.sku = sku;
    }
    Object.assign(was, a);
    return t.id;
  }
  let o = newId('IT');
  e.items.push({
    id: o,
    ...a,
  });
  return o;
}
/** The code of a brand, used for new SKUs. SKUs that are there already do not change. */
export function setBrandCode(e, t, n) {
  let brand = String(t || '').trim();
  let code = String(n || '').trim().toUpperCase();
  assert(brand, 'Brand is required');
  assert(CODE.test(code), 'The code of a brand has 2 to 5 letters');
  let twin = brandList(e.settings.brandCodes, e.items || []).find((x) => x.code === code && x.brand.toLowerCase() !== brand.toLowerCase());
  assert(!twin, `${code} is the code of ${twin?.brand}`);
  e.settings.brandCodes = {
    ...(e.settings.brandCodes || {}),
    [brand]: code,
  };
}
/** Units that left us for good (bill cancelled, sent back to the seller): the same item may be entered again. */
export const MAX_REMARK = 300;
/** Remarks as saved on a bill: the text and whether it is printed. */
export function remarkOf(t, field = 'remark') {
  if (t[field] == null) return {};
  let text = String(t[field]).replace(/\r/g, '').trim();
  assert(text.length <= MAX_REMARK, `Remarks can have ${MAX_REMARK} letters at most`);
  return { [field]: text, [`${field}Print`]: t[`${field}Print`] !== false };
}
/** Changes the remark of a saved bill, voucher, challan or receipt. It never changes money, so no approval; it is logged. */
export function setRemark(e, { collection, id, field = 'remark', remark, print }) {
  assert(['purchases', 'sales', 'receipts'].includes(collection) && ['remark', 'challanRemark'].includes(field), 'Not possible here');
  let r = byId(e[collection], id);
  assert(r && r.status !== 'cancelled', 'Not found or cancelled');
  Object.assign(r, remarkOf({ [field]: remark, [`${field}Print`]: print }, field));
  return id;
}
const GONE = ['returned', 'sent_back'];

/** Does this purchase need the seller's ID photo? → { need, level }. Rule: Settings → "Seller ID required above ₹". */
export function kycNeed(e, contactId, total, newFiles = []) {
  let level = newFiles.some((f) => isKycType(f.type)) ? 'files' : kycLevel(e, contactId);
  let above = +e.settings.kycAbove || 0;
  return { need: total > above && level !== 'files', level, above };
}
/** Inside code of a unit whose serial cannot be read: TMP-26-0001. People see “No serial yet · MX-450” (names.js). */
export function nextTempId(e, date) {
  let r = `TMP-${String(date || TODAY).slice(2, 4)}`;
  e.n[r] ||= e.n[r.replace('TMP', 'MX')] || 0; // the count goes on from the old name
  let id;
  do {
    e.n[r] = (e.n[r] || 0) + 1;
    id = `${r}-${String(e.n[r]).padStart(4, '0')}`;
  } while (e.units.some((u) => String(u.serial).toUpperCase() === id));
  return id;
}
/** The serial is found later: it takes the place of the temporary number. Free while the unit is unsold, always logged. */
export function addSerial(e, { unit, serial, approvedBy }, user) {
  let u = byId(e.units, unit);
  assert(u, 'Unit not found');
  assert(u.noSerial, `${u.serial} already has its serial number — correct it from the purchase bill`);
  assert(u.status !== 'sold' || approvedBy, 'This unit is already sold — an admin must approve the serial number');
  let v = String(serial || '').trim().toUpperCase();
  assert(v, 'Type or scan the serial number');
  assert(!/^(MX|TMP)-\d{2}-\d{4,}$/.test(v), 'That is a temporary number — type the serial on the machine');
  let twin = e.units.find((x) => x.id !== u.id && String(x.serial).toUpperCase() === v && !GONE.includes(x.status));
  assert(!twin, `Serial / IMEI ${v} is already in the system (${buyName(byId(e.purchases, twin?.pb)) || twin?.pb})`);
  Object.assign(u, { tempId: u.serial, serial: v, serialAdded: { at: new Date().toISOString(), by: user?.name || approvedBy || '', reason: u.noSerial.reason } });
  delete u.noSerial;
  return u.id;
}
/** "Paid from investor money": one investor or a split. Together not more than the bill. */
export function checkFund(e, list, total) {
  let out = (list || []).filter((x) => x.who && +x.amount > 0).map((x) => ({ who: x.who, amount: r2(+x.amount) }));
  out.forEach((x) => assert(byId(e.investors, x.who), 'Investor not found'));
  assert(new Set(out.map((x) => x.who)).size === out.length, 'This investor is chosen twice');
  assert(out.reduce((a, x) => a + x.amount, 0) <= total + 0.5, `Investor money cannot be more than the bill (${inr(total)})`);
  return out;
}
export function createPurchase(e, t, n) {
  assert(t.date, 'Date is required');
  assert(t.staff, 'Choose the staff member who bought it (needed for targets & incentive)');
  assert(t.lines?.length, 'Add at least one item');
  let r = upsertContact(e, t.noPhone ? { ...t.seller, noPhone: true } : t.seller, 'seller');
  let i = new Set();
  t.lines.forEach((t, n) => {
    let r = String(t.serial || '')
      .trim()
      .toUpperCase();
    if (t.noSerial) {
      assert(String(t.noSerialReason || '').trim().length >= 3, `Item ${n + 1}: write why there is no serial number (e.g. sticker removed)`);
      r = '';
    } else assert(r, `Item ${n + 1}: type the serial / IMEI, or tick “No serial number”`);
    assert(!r || !i.has(r), `Item ${n + 1}: serial ${r} is entered twice`);
    assert(
      !r || !e.units.some((e) => e.serial.toUpperCase() === r && !GONE.includes(e.status)),
      `Serial / IMEI ${r} is already in the system — duplicate refused`
    );
    assert(t.item || (t.brand && t.model), `Item ${n + 1}: choose an SKU or type brand and model`);
    assert(+t.price > 0, `Item ${n + 1}: enter the agreed price`);
    if (r) i.add(r);
  });
  let a = t.lines.reduce((e, t) => e + +t.price, 0);
  let o = +t.payNow || 0;
  assert(o >= 0 && o <= a, 'Paid now cannot be more than the bill total');
  let kyc = t.kycOnFile ? { need: false } : kycNeed(e, r, a, t.kycFiles || []);
  let kycReason = String(t.kycReason || '').trim();
  assert(!kyc.need || t.byAdmin || kycReason.length >= 4, `Seller ID photo is needed${kyc.above ? ` for purchases above ${inr(kyc.above)}` : ''} — add Aadhaar / PAN in step 5, or write why it is missing`);
  let s = buySeries(e) ? takeBuyNo(e) : nextDocNo(e, 'PB', t.date);
  let c = t.goods === 'received';
  let billDate = t.date;
  let l = t.lines.map((t) => {
    let t_item = t.item;
    if (!t_item) {
      let r = findItem(e.items, t, e.settings.brandCodes);
      t_item = r
        ? r.id
        : addItem(e, {
            cat: t.cat,
            brand: t.brand,
            model: t.model,
            sku: t.sku,
          });
    }
    let r = byId(e.items, t_item);
    let i = {
      id: nextDocNo(e, 'U', billDate), // stock number, printed on the label: U/26-27/0001
      item: r.id,
      sku: r.sku,
      cat: r.cat,
      brand: r.brand,
      model: r.model,
      hsn: r.hsn,
      serial: t.noSerial ? nextTempId(e, billDate) : String(t.serial).trim().toUpperCase(),
      ...(t.noSerial ? { noSerial: { reason: String(t.noSerialReason).trim(), by: n || '', at: new Date().toISOString() } } : {}),
      cond: t.cond,
      ...(String(t.color || '').trim() ? { color: String(t.color).trim().slice(0, 30) } : {}),
      price: +t.price,
      status: c ? 'in_stock' : 'incoming',
      pb: s,
      sale: '',
      dealer: '',
      sentOn: '',
    };
    e.units.push(i);
    return i.id;
  });
  // Team price range check: above the maximum needs a reason and an admin's approval.
  let team = teamForStaff(e, t.staff);
  let checks = l
    .map((uid) => {
      let u = byId(e.units, uid);
      let rg = rangeFor(e, { item: u.item, cond: u.cond, team, staffId: t.staff });
      return rg ? { unit: uid, sku: u.sku, serial: u.serial, price: u.price, min: rg.min, max: rg.max, range: rg.id } : null;
    })
    .filter(Boolean);
  let over = checks.filter((x) => x.price > x.max);
  let below = checks.filter((x) => x.price < x.min);
  if (over.length && !t.byAdmin) {
    assert(
      String(t.rangeReason || '').trim().length >= 4,
      `${over.map((x) => `${x.sku} ${inr(x.price)} is more than the purchase price of the list, ${inr(x.max)}`).join('; ')}. Write why`
    );
  }
  e.purchases.push({
    id: s,
    date: t.date,
    contact: r,
    lines: l,
    total: a,
    staff: t.staff,
    team,
    ...(t.fund?.length ? { fund: checkFund(e, t.fund, a) } : {}),
    status: c ? 'received' : 'ordered',
    receivedOn: c ? t.date : '',
    notes: t.notes || '',
    ...remarkOf(t),
    by: n,
    ...(t.sellerAs ? { sellerAs: { name: String(t.sellerAs.name || '').trim(), place: String(t.sellerAs.place || '').trim(), ...(t.sellerAs.idno ? normalizeId(t.sellerAs.idno) : {}) } } : {}), // details that are only for this bill
    ...(kyc.need ? { kycSkip: { reason: kycReason || 'Allowed by an admin', by: n } } : {}),
    ...(checks.length
      ? {
          range: {
            status: over.length ? (t.byAdmin ? 'approved' : 'pending') : 'ok',
            reason: over.length ? String(t.rangeReason || '').trim() || 'Bought by an admin' : '',
            over,
            below,
          },
        }
      : {}),
  });
  stampItems(e, byId(e.purchases, s));
  if (o > 0) {
    e.pay.push({
      id: nextDocNo(e, 'PM', t.date),
      kind: 'out',
      doc: s,
      date: t.date,
      amount: o,
      ...payVia(e, t),
      ref: t.ref || '',
    });
  }
  return s;
}
export function receivePurchase(e, t, n = TODAY) {
  let r = byId(e.purchases, t);
  assert(r && r.status === 'ordered', 'This bill is not waiting for goods');
  r.status = 'received';
  r.receivedOn = n;
  r.lines.forEach((t) => {
    let n = byId(e.units, t);
    if (n.status === 'incoming') {
      n.status = 'in_stock';
    }
  });
}
/** Payments against what was due before the books began carry this instead of a bill number. */
export const openDoc = (contactId) => `OPEN:${contactId}`;
export const isOpenDoc = (doc) => String(doc || '').startsWith('OPEN:');
/** A bill number as people read it. */
export const docName = (doc) => (isOpenDoc(doc) ? 'Old balance' : String(doc || '').startsWith('ADVBACK:') ? 'Advance given back' : doc || '');
/** Pays an old balance we owed a seller when the books began. */
export function payOldBalance(e, t) {
  let k = byId(e.contacts, t.contact);
  assert(k, 'Contact not found');
  let amount = r2(+t.amount);
  assert(amount > 0, 'Enter an amount');
  assert(t.date && t.date <= TODAY, 'Choose the date (not in the future)');
  assert(amount <= createEngine(e).openOwe(k.id) + 0.5, 'More than the old balance');
  let id = nextDocNo(e, 'PM', t.date);
  e.pay.push({ id, kind: 'out', doc: openDoc(k.id), contact: k.id, date: t.date, amount, ...payVia(e, t), ref: String(t.ref || '').trim() });
  return id;
}
/** UTR / UPI transaction id / cheque no without spaces and signs. */
export const refKey = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** The live receipt or payment that already carries this UTR (money in), or null. */
export function findUtr(e, utr, exceptId = '') {
  let k = refKey(utr);
  if (k.length < 6) return null;
  let r = (e.receipts || []).find((x) => x.id !== exceptId && x.status !== 'cancelled' && (refKey(x.utr) === k || (x.payers || []).some((p) => refKey(p.ref) === k)));
  if (r) return r;
  return e.pay.find((p) => p.kind === 'in' && !p.type && p.status !== 'cancelled' && (p.rcpt || p.id) !== exceptId && (refKey(p.utr) === k || refKey(p.ref) === k)) || null;
}
/** Same dealer, same amount, same day: probably the same payment entered twice (a warning only). */
export const twinReceipt = (e, { contact, amount, date }, exceptId = '') =>
  (e.receipts || []).find((x) => x.id !== exceptId && x.status !== 'cancelled' && x.contact === contact && x.date === date && Math.abs(x.amount - amount) < 0.5) || null;
export function assertNewUtr(e, utr, exceptId) {
  let twin = findUtr(e, utr, exceptId);
  assert(!twin, `This payment is already entered on ${twin?.rcpt || twin?.id}`);
}
export function recordPayment(e, { kind, doc, amount, mode, acct, ref, date }) {
  amount = Number(amount);
  assert(amount > 0, 'Enter an amount');
  ({ mode, acct } = payVia(e, { mode, acct }));
  let s = createEngine(e);
  if (kind === 'out') {
    let s = byId(e.purchases, doc);
    assert(s && s.status !== 'cancelled', 'Bill not found');
    assert(amount <= createEngine(e).pbNet(s) - paidOn(e, doc) + 0.5, 'More than the balance on this bill');
    e.pay.push({
      id: nextDocNo(e, 'PM', date || TODAY),
      kind: kind,
      doc: doc,
      date: date || TODAY,
      amount: amount,
      mode: mode,
      acct,
      ref: ref || '',
    });
  } else {
    let c = byId(e.sales, doc);
    assert(c && c.status !== 'cancelled', 'Invoice not found');
    assert(amount <= s.saleDue(c) + 0.5, 'More than the amount due on this invoice');
    if (mode !== 'Cash') assertNewUtr(e, ref);
    let l = nextDocNo(e, 'PR', date || TODAY);
    e.pay.push({
      id: l,
      rcpt: l,
      kind: kind,
      doc: doc,
      contact: c.contact,
      date: date || TODAY,
      amount: amount,
      mode: mode,
      acct,
      ref: ref || '',
      ...(mode !== 'Cash' && refKey(ref).length >= 6 ? { utr: ref } : {}),
    });
    (e.receipts ||= []).push({ id: l, date: date || TODAY, contact: c.contact, amount, mode, acct, alloc: 'invoice', payers: [], utr: mode !== 'Cash' ? ref || '' : '', note: '', status: 'ok' });
  }
  return e.pay.at(-1).id;
}
const r2 = (v) => Math.round(v * 100) / 100;
/** GST on full price: the typed price is without tax, 18% goes on top. `base` keeps the price before tax. */
const saleLines = (t) =>
  t.lines.map((l) => (t.tax === 'full' && t.gstOnTop ? { unit: l.unit, base: +l.price, price: r2(+l.price * 1.18) } : { unit: l.unit, price: +l.price }));

/**
 * Minimum price check: floor = unit cost + minimum profit (Settings), compared with the price before tax.
 * → [{ unit, serial, name, cost, floor, price }] for lines below the floor.
 */
export function belowFloor(e, { lines, tax, gstOnTop }) {
  let min = +e.settings.minProfit || 0;
  if (min <= 0) return [];
  let eng = createEngine(e);
  return saleLines({ lines, tax, gstOnTop })
    .map((l) => {
      let u = byId(e.units, l.unit);
      if (!u || u.price == null || !(+l.price > 0)) return null;
      let cost = eng.unitCost(u);
      let price = tax === 'full' ? (l.base ?? l.price / 1.18) : l.price;
      return { unit: u.id, serial: u.serial, name: `${u.brand} ${u.model}`, cost, floor: cost + min, price };
    })
    .filter((x) => x && x.price < x.floor - 0.5);
}
const checkSaleLines = (e, t, own = '') => {
  t.forEach((t) => {
    let r = byId(e.units, t.unit);
    assert(r && (r.status === 'in_stock' || r.status === 'at_dealer'), `${r?.serial || t.unit} is not available to sell`);
    assert(+t.price > 0, `${r.brand} ${r.model}: enter the sell price`);
  });
  // what is promised on a proforma cannot be sold on another bill
  let held = holdProblem(e, t.map((x) => x.unit), own);
  assert(!held, held);
};
/** A login that is not an admin sells at its own price of the list (retail or wholesale). Another price needs an approval. */
export const checkListPrice = (e, t, lines, by) => {
  if (t.byAdmin || t.quote) return;
  let who = byId(e.users, by);
  let off = offList(e, lines, { team: who?.team, shown: priceShown(who) || 'retail' });
  assert(!off.length, `${off.map((x) => `${x.serial}: the price of the list is ${rangeText(x.low, x.list)}`).join('; ')}. For another price press “Ask for a lower price” (the owner or an admin approves)`);
};
/** What was changed against the price list goes to the audit log, for the owner's sales too. */
function logPrices(e, t, lines, ref, by) {
  let admin = !!t.byAdmin && !t.priceAsk;
  let user = byId(e.users, by)?.name || t.floorApprovedBy || '';
  offList(e, lines, { admin, team: byId(e.users, by)?.team, shown: priceShown(byId(e.users, by)) || 'retail' }, true).forEach((x) =>
    (e.audit ||= []).unshift({
      id: newId('L'),
      at: new Date().toISOString(),
      user,
      action: 'Price changed on a sale',
      ref,
      detail: `${x.name} (${x.serial}): list ${rangeText(x.low, x.list)} → sold for ${inr(x.price)}${t.priceAsk ? ` · asked by ${user}: ${t.priceAsk} · approved by ${t.floorApprovedBy || ''}` : ''}`,
      ...(x.kind === 'wholesale' ? { wholesale: true } : { retail: true }), // shown only to logins that may see this price
    })
  );
}
/** Delivery, packing and commission written on an invoice are paid out of one account. */
function saleExpVia(e, t) {
  let v = payVia(e, { acct: t.expAcct, mode: t.expMode || 'Cash' });
  return { expAcct: v.acct, expMode: v.mode };
}
/** Number series of a Normal bill. The CA decides; BOS/ stays until it is changed in Settings. */
export const NORMAL_SERIES = ['BOS', 'NB', 'CM', 'SB'];
export const normalSeries = (e) => (NORMAL_SERIES.includes(e.settings.normalSeries) ? e.settings.normalSeries : 'BOS');
/** Number of a new sale bill: the one running series (MRC-440) or, without it, INV/ and BOS/. */
const newSaleNo = (e, tax, date) => (saleSeries(e) ? takeSaleNo(e) : nextDocNo(e, tax === 'bos' ? normalSeries(e) : 'INV', date));
export function createSale(e, t, n) {
  assert(t.date, 'Sale date is required');
  assert(t.lines?.length, 'Pick at least one unit from stock');
  assert(['margin', 'full', 'bos'].includes(t.tax), 'Choose GST bill or Normal bill');
  assert(t.tax === 'bos' || e.settings.gstin, NO_GSTIN);
  let r = upsertContact(e, t.buyer, t.buyer.type || 'dealer');
  checkSaleLines(e, t.lines, t.pf);
  checkListPrice(e, t, saleLines(t), n);
  // Below cost + minimum profit: a reason, and an admin's approval (staff send it as a request).
  let low = belowFloor(e, t);
  let floorReason = String(t.floorReason || '').trim();
  if (low.length) {
    let what = low.map((x) => `${x.serial}: ${inr(x.price)} is below the minimum ${inr(x.floor)}`).join('; ');
    assert(floorReason.length >= 4, `${what} — write the reason`);
    assert(t.byAdmin, `${what} — send it for approval (the owner or an admin)`);
  }
  assert(!t.no || !byId(e.sales, t.no), `${t.no} is already in the system`);
  let i = t.no || newSaleNo(e, t.tax, t.date);
  let a = {
    id: i,
    date: t.date,
    contact: r,
    pos: byId(e.contacts, r).state || e.settings.state,
    lines: saleLines(t),
    ...(low.length ? { floor: { reason: floorReason, approvedBy: t.floorApprovedBy || n, lines: low.map((x) => ({ unit: x.unit, floor: x.floor, price: x.price })) } } : {}),
    exp: +t.exp || 0,
    comm: +t.comm || 0,
    ...(+t.exp > 0 || +t.comm > 0 ? saleExpVia(e, t) : {}),
    tax: t.tax,
    status: 'confirmed',
    locked: true,
    shippedOn: '',
    deliveredOn: '',
    by: n,
    ...(t.staff ? { staff: t.staff } : {}),
    notes: t.notes || '',
    ...remarkOf(t),
  };
  let o = a.lines.reduce((e, t) => e + t.price, 0);
  assert((+t.recvNow || 0) <= o + 0.5, 'Received now cannot be more than the invoice total');
  e.sales.push(a);
  logPrices(e, t, a.lines, i, n);
  a.lines.forEach((t) => {
    let n = byId(e.units, t.unit);
    n.status = 'sold';
    n.sale = i;
    n.dealer = n.dealer || '';
  });
  if (+t.recvNow > 0) {
    let via = payVia(e, t);
    t = { ...t, ...via };
    if (t.mode !== 'Cash') assertNewUtr(e, t.ref);
    let n = nextDocNo(e, 'PR', t.date);
    e.pay.push({
      id: n,
      rcpt: n,
      kind: 'in',
      doc: i,
      contact: r,
      date: t.date,
      amount: +t.recvNow,
      ...via,
      ref: t.ref || '',
      ...(t.mode !== 'Cash' && refKey(t.ref).length >= 6 ? { utr: t.ref } : {}),
    });
    (e.receipts ||= []).push({ id: n, date: t.date, contact: r, amount: +t.recvNow, ...via, alloc: 'invoice', payers: [], utr: t.mode !== 'Cash' ? t.ref || '' : '', note: '', status: 'ok' });
  }
  if (t.useAdvance !== false) {
    applyAdvance(e, i, { pf: t.pf });
  }
  // Settings: "bill required before the unit can be sold" above a value — an admin may override.
  let needBill = +e.settings.billRequiredAbove || 0;
  if (needBill > 0) {
    let missing = byId(e.sales, i)
      .lines.map((l) => byId(e.units, l.unit))
      .filter((u) => u && +u.price >= needBill && !(e.docs || []).some((d) => d.status !== 'removed' && d.type === 'bill' && d.pb === u.pb && (!d.unit || d.unit === u.id)));
    assert(!missing.length || (t.billOverride && t.byAdmin), `Original bill not attached for ${missing.map((u) => u.serial).join(', ')} — attach it, or an admin can override`);
  }
  return i;
}
export function shipSale(e, t, n = TODAY, more = {}) {
  let r = byId(e.sales, t);
  assert(r.status === 'confirmed', 'Only confirmed sales can be shipped');
  r.status = 'shipped';
  r.shippedOn = n;
  r.challan = nextDocNo(e, 'DC', n);
  Object.assign(r, remarkOf(more, 'challanRemark'));
}
export function deliverSale(e, t, n = TODAY) {
  let r = byId(e.sales, t);
  assert(r.status === 'shipped' || r.status === 'confirmed', 'Already delivered');
  r.shippedOn ||= n;
  r.status = 'delivered';
  r.deliveredOn = n;
}
export function cancelSale(e, t, n) {
  assert(String(n || '').trim().length >= 4, 'Write a reason (it stays in the audit log)');
  let r = byId(e.sales, t);
  assert(r && r.status !== 'cancelled', 'Already cancelled');
  assert(paidOn(e, t) === 0, 'Money has been received on this invoice. Refund it first, then cancel.');
  assert(
    !(e.notes || []).some((e) => e.invoice === t && e.status !== 'cancelled'),
    'Cancel the credit/debit notes on this invoice first'
  );
  r.status = 'cancelled';
  r.cancelReason = n;
  r.lines.forEach((t) => {
    let n = byId(e.units, t.unit);
    n.status = 'in_stock';
    n.sale = '';
  });
}
export function cancelPurchase(e, t, n) {
  assert(String(n || '').trim().length >= 4, 'Write a reason (it stays in the audit log)');
  let r = byId(e.purchases, t);
  assert(r && r.status !== 'cancelled', 'Already cancelled');
  assert(
    r.lines.every((t) => byId(e.units, t).status !== 'sold'),
    'An item from this bill is already sold'
  );
  assert(paidOn(e, t) === 0, 'Money has been paid on this bill. Take the refund first, then cancel.');
  r.status = 'cancelled';
  r.cancelReason = n;
  r.lines.forEach((t) => (byId(e.units, t).status = 'returned'));
}
export function createNote(e, t) {
  let n = byId(e.sales, t.invoice);
  assert(n && n.status !== 'cancelled', 'Choose a live invoice');
  assert(String(t.reason || '').trim().length >= 4, 'Write the reason (shown on the note)');
  let r = createEngine(e);
  let i = (t.kind === 'credit' && t.units) || [];
  i.forEach((e) => {
    assert(
      n.lines.some((t) => t.unit === e),
      'That unit is not on this invoice'
    );
    assert(
      !r.isReturned(n, {
        unit: e,
      }),
      'Already returned'
    );
  });
  let a = i.length ? n.lines.filter((e) => i.includes(e.unit)).reduce((e, t) => e + t.price, 0) : +t.amount;
  assert(a > 0, 'Enter the amount');
  if (t.kind === 'credit') {
    assert(a <= r.saleNet(n) + 0.5, 'Credit note cannot be more than the invoice value');
    // Crediting the whole value without units back is only allowed when it is really a price reduction.
    if (!i.length && a >= r.saleNet(n) - 0.5) {
      assert(
        t.purpose === 'price',
        'This credits the full invoice value. Choose "Price reduction (item stays sold)" or make a Sales return.'
      );
    }
  }
  let o = nextDocNo(e, t.discount ? 'D' : t.kind === 'credit' ? 'CN' : 'DN', t.date || TODAY);
  (e.notes ||= []).push({
    id: o,
    kind: t.kind,
    invoice: n.id,
    date: t.date || TODAY,
    amount: a,
    reason: t.reason.trim(),
    units: i,
    purpose: t.kind === 'credit' ? (i.length ? 'return' : 'price') : 'charge',
    status: 'ok',
  });
  i.forEach((t) => {
    let r = byId(e.units, t);
    r.status = 'in_stock';
    r.sale = '';
    r.returnedFrom = n.id;
  });
  return o;
}
const later = (a, b) => (b && b > a ? b : a);
/**
 * The dealer pays less and the bill is closed with it: a credit note for the rest. The item stays sold and no money moves;
 * the profit of the bill and its GST are worked out again. `item`: the unit it is given on, its own profit goes down.
 * `rcpt`: the receipt it was given with, `by`: who allowed it.
 */
export function giveDiscount(e, { invoice, item = '', amount, reason, date, rcpt = '', by = '', approvedBy = '' }) {
  let s = byId(e.sales, invoice);
  assert(s && s.status !== 'cancelled', 'Bill not found');
  assert(!rcpt || e.receipts?.some((r) => r.id === rcpt && r.status !== 'cancelled'), `${rcpt}, the payment it was given with, is not in the book any more`);
  let eng = createEngine(e);
  let cut = r2(+amount);
  assert(cut > 0, 'Nothing is left to give as a discount');
  assert(String(reason || '').trim().length >= 4, 'Write why the bill is closed with less');
  assert(cut <= eng.saleDue(s) + 0.5, `Only ${inr(eng.saleDue(s))} is still due on ${eng.billNo(s.id)}`);
  assert(eng.saleNet(s) - cut > 0.5, 'The whole bill cannot be a discount. Did the item come back? Then make a sales return');
  // a bill with one item: the discount is always on that one
  let open = eng.saleItems(s).filter((x) => x.unit !== EXTRA);
  let on = item || (open.length === 1 ? open[0].unit : '');
  let line = open.find((x) => x.unit === on);
  assert(!item || line, 'That item is not on this bill');
  assert(!line || open.length === 1 || cut <= line.due + 0.5, `Only ${inr(line?.due || 0)} is still due on ${line && eng.mx(line.unit)}`);
  let id = createNote(e, { kind: 'credit', discount: true, invoice: s.id, amount: cut, reason, date: later(date || TODAY, s.date), purpose: 'price' });
  Object.assign(byId(e.notes, id), { discount: true, ...(on ? { item: on } : {}), by: approvedBy || by, ...(rcpt ? { rcpt } : {}) });
  return id;
}
/** What a note is called in lists. On the printed paper a discount is a credit note. */
export const noteWord = (n) => (n.units?.length ? 'Sales return' : n.kind !== 'credit' ? 'Debit note' : n.discount ? 'Discount' : 'Credit note');
/** Every price reduction without goods coming back, the newest first. → report "Discounts given" */
export const discountsGiven = (e) => (e.notes || []).filter((n) => n.kind === 'credit' && !n.units?.length && n.status !== 'cancelled').sort((a, b) => b.date.localeCompare(a.date) || byNo(b.id, a.id));
export function setLineHold(e, t, n, r, i = '') {
  let a = byId(e.sales, t)?.lines.find((e) => e.unit === n);
  assert(a, 'Line not found');
  a.hold = !!r;
  a.holdNote = r ? i : '';
}
/** Big amounts read from a screenshot are typed a second time. */
export const needsRetype = (e, amount) => amount >= (+e.settings.retypeAbove || 50000);
/** What the reader saw and what was saved: kept on the receipt and in the audit log, so the reader can be improved. */
export const readingLog = (read, t) => {
  if (!read) return '';
  let show = (v) => (v ? String(v) : 'nothing');
  let was = [['amount', read.amount ? inr(read.amount) : '', inr(+t.amount)], ['UTR', read.utr, t.utr], ['date', read.date, t.date], ['payer', read.payer, t.payer]];
  let fixed = was.filter(([, a, b]) => String(a || '').toUpperCase() !== String(b || '').toUpperCase() && (a || b)).map(([k, a, b]) => `${k}: read ${show(a)}, saved ${show(b)}`);
  return `Screenshot read: ${show(was[0][1])} (${read.conf?.amount || 0}% sure)${fixed.length ? ` · corrected ${fixed.join(' · ')}` : ' · nothing corrected'}`;
};
const RECEIPT_FIELDS = (t) => ({
  ...(t.read ? { read: { amount: +t.read.amount || 0, utr: t.read.utr || '', date: t.read.date || '', payer: t.read.payer || '', conf: t.read.conf || {} }, checkedBy: t.checkedBy || '' } : {}),
  utr: String(t.utr || '').trim(),
  payer: String(t.payer || '').trim(),
  app: String(t.app || '').trim(),
  time: t.time || '',
  ...(t.paidOn ? { paidOn: t.paidOn } : {}),
  note: String(t.note || '').trim(),
  // the remark of a payment is for us; it is printed only when it is ticked
  ...remarkOf({ ...t, remarkPrint: t.remarkPrint === true }),
  ...(t.shot?.id ? { shot: { id: t.shot.id, name: t.shot.name || '', mime: t.shot.mime || '' } } : {}),
});
/**
 * Splits a receipt over what is due: oldest first, chosen bills and items, or chosen units (serials).
 * manual: { "MX-451": 500 } a bill · { "MX-451#<unit>": 500 } one item of it · { "OPEN:<contact>#<line>": 500 } the old balance
 * → rows [{ doc, amount, items: { <unit>: amount } }]: every item of a bill keeps what it got
 */
export function allocateReceipt(e, t) {
  let eng = createEngine(e);
  let due = eng
    .sales()
    .filter((s) => s.contact === t.contact && eng.saleDue(s) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || byNo(a.id, b.id));
  let left = +t.amount || 0;
  let rows = [];
  let old = eng.openDue(t.contact);
  /** Money for a bill goes over its items in order; `got` is what was given to some of them by hand. */
  let over = (s, amount, got = {}, only = null) => {
    let out = { ...got };
    let rest = r2(amount - Object.values(got).reduce((a, v) => a + v, 0));
    for (let x of payOrder(eng.saleItems(s))) {
      if (only && !only.includes(x.unit)) continue;
      let take = r2(Math.min(rest, x.due - (out[x.unit] || 0)));
      if (take <= 0) continue;
      out[x.unit] = r2((out[x.unit] || 0) + take);
      rest = r2(rest - take);
    }
    return Object.keys(out).length ? { items: out } : {};
  };
  if (t.alloc === 'manual') {
    let bills = new Map();
    Object.entries(t.manual || {}).forEach(([key, v]) => {
      let amount = Number(v);
      if (!amount) return;
      let [doc, part = ''] = key.split('#');
      left -= amount;
      if (doc === openDoc(t.contact)) {
        // one line of the old balance ("Sony Bravia, mrc-354") or the old balance as a whole
        let open = part ? eng.openLinesOf(t.contact).find((x) => x.line === part)?.due || 0 : old;
        assert(amount <= open + 0.5, 'Old balance: more than the amount due');
        rows.push({ doc: openDoc(t.contact), ...(part ? { line: part } : {}), amount });
        return;
      }
      let s = due.find((x) => x.id === doc);
      assert(s, `${eng.billNo(doc)} is paid already. Correct the receipt it was paid with first`);
      let b = bills.get(doc);
      if (!b) rows.push((b = { doc, amount: 0, got: {}, s }));
      bills.set(doc, b);
      b.amount = r2(b.amount + amount);
      if (!part) return;
      let item = eng.saleItems(s).find((x) => x.unit === part);
      assert(item, `That item is not on ${eng.billNo(doc)}`);
      assert(amount <= item.due + 0.5, `${item.name}: more than the amount due`);
      b.got[part] = r2((b.got[part] || 0) + amount);
    });
    bills.forEach((b) => {
      assert(b.amount <= eng.saleDue(b.s) + 0.5, `${eng.billNo(b.doc)}: more than the amount due`);
      Object.assign(b, over(b.s, b.amount, b.got));
      delete b.got;
      delete b.s;
    });
    assert(left >= -0.5, 'Allocated more than the amount received');
  } else if (t.alloc === 'units') {
    assert(t.units?.length, 'Tick the items this payment is for');
    due.forEach((s) => {
      let mine = eng.saleItems(s).filter((x) => t.units.includes(x.unit) && x.due > 0.5);
      if (!mine.length || left <= 0.5) return;
      let amount = r2(Math.min(left, mine.reduce((a, x) => a + x.due, 0)));
      rows.push({ doc: s.id, amount, units: mine.map((x) => x.unit), ...over(s, amount, {}, mine.map((x) => x.unit)) });
      left -= amount;
    });
    assert(rows.length, 'Nothing is due on these items');
  } else {
    if (old > 0 && left > 0) {
      rows.push({ doc: openDoc(t.contact), amount: r2(Math.min(left, old)) });
      left -= rows[0].amount;
    }
    due.forEach((s) => {
      if (left <= 0) return;
      let amount = Math.min(left, Math.max(0, eng.saleDue(s) - eng.holdOf(s)));
      if (amount > 0) {
        rows.push({ doc: s.id, amount, ...over(s, amount) });
        left -= amount;
      }
    });
  }
  return { rows, advance: left > 0.5 ? r2(left) : 0, due, old };
}
function postReceipt(e, id, t, payers, round = 0) {
  let { rows, advance } = allocateReceipt(e, t);
  let mark = round ? `-E${round}` : '';
  let base = { rcpt: id, kind: 'in', contact: t.contact, date: t.date, mode: t.mode, acct: t.acct || '', payers };
  let ref = String(t.utr || t.ref || '').trim();
  rows.forEach((n, i) => e.pay.push({ ...base, id: id + mark + (i ? `-${i + 1}` : ''), doc: n.doc, amount: n.amount, ref, ...(t.utr ? { utr: String(t.utr).trim() } : {}), ...(n.units ? { units: n.units } : {}), ...(n.items ? { items: n.items } : {}), ...(n.line ? { line: n.line } : {}) }));
  if (advance) e.pay.push({ ...base, id: `${id}${mark}-ADV`, doc: '', amount: advance, ref: ref ? `${ref} · advance` : 'Advance (not allocated)', ...(t.utr ? { utr: String(t.utr).trim() } : {}) });
}
export function recordDealerReceipt(e, t) {
  assert(t.contact, 'Choose the dealer');
  assert(byId(e.contacts, t.contact), 'Dealer not found');
  let amount = r2(+t.amount);
  assert(amount > 0, 'Enter the amount received');
  // A screenshot is read by a machine: nobody's money is posted before a person has compared the amount.
  assert(!t.shot || t.amountChecked, 'Look at the screenshot and tick “Amount checked”');
  assert(!t.shot || !needsRetype(e, amount) || r2(+t.amountAgain) === amount, `Type the amount again — it is ${inr(+e.settings.retypeAbove || 50000)} or more`);
  let payers = (t.payers || [])
    .filter((p) => String(p.name || '').trim() && +p.amount > 0)
    .map((p) => ({ name: p.name.trim(), amount: +p.amount, ref: p.ref || '' }));
  if (payers.length) {
    assert(Math.abs(payers.reduce((a, p) => a + p.amount, 0) - amount) < 1, 'Payer amounts must add up to the receipt total');
  }
  if (t.utr) assertNewUtr(e, t.utr);
  payers.forEach((p) => p.ref && assertNewUtr(e, p.ref));
  let date = t.date || TODAY;
  assert(date <= TODAY, 'The payment date is in the future');
  t = { ...t, ...payVia(e, t) };
  let id = nextDocNo(e, 'PR', date);
  postReceipt(e, id, { ...t, amount, date }, payers);
  (e.receipts ||= []).push({ id, date, contact: t.contact, amount, mode: t.mode, acct: t.acct, alloc: t.alloc || 'fifo', payers, ...RECEIPT_FIELDS(t), status: 'ok' });
  if (t.close) giveDiscount(e, { ...t.close, date, rcpt: id });
  return id;
}

/** Correct a receipt (needs approval): the old split is cancelled and made again with the new values. */
export function editReceipt(e, t) {
  let r = byId(e.receipts, t.id);
  assert(r && r.status !== 'cancelled', 'Receipt not found');
  reasonOk(t.reason);
  let amount = r2(+t.amount);
  assert(amount > 0, 'Enter the amount received');
  let date = t.date || r.date;
  assert(date <= TODAY, 'The payment date is in the future');
  if (t.utr) assertNewUtr(e, t.utr, r.id);
  let round = (r.history || []).length + 1;
  let money = Math.abs(amount - r.amount) > 0.005 || (t.contact && t.contact !== r.contact) || (t.alloc && t.alloc !== r.alloc) || t.manual || t.units;
  r.history = [...(r.history || []), { at: new Date().toISOString(), amount: r.amount, date: r.date, mode: r.mode, acct: r.acct || '', utr: r.utr || '', contact: r.contact, reason: String(t.reason).trim() }];
  let via = t.acct || t.mode ? payVia(e, { acct: t.acct || (t.mode === r.mode ? r.acct : ''), mode: t.mode || r.mode }) : { acct: r.acct || '', mode: r.mode };
  let live = e.pay.filter((p) => p.rcpt === r.id && p.status !== 'cancelled');
  // Same way of splitting as before; a split by hand cannot be kept when the amount changes, so oldest first.
  let units = t.units || live.flatMap((p) => p.units || []);
  let alloc = t.alloc || r.alloc || 'fifo';
  if (alloc === 'units' && !units.length) alloc = 'fifo';
  if (alloc === 'manual' && !t.manual) alloc = 'fifo';
  // The discount that was given with it: kept when it is still the same, else taken back and given again.
  let cut = (e.notes || []).find((n) => n.rcpt === r.id && n.status !== 'cancelled');
  let sameCut = cut && t.close && t.close.invoice === cut.invoice && (!t.close.item || t.close.item === (cut.item || '')) && Math.abs(+t.close.amount - cut.amount) < 0.01;
  let newCut = t.close && !sameCut;
  if (cut && 'close' in t && !sameCut) Object.assign(cut, { status: 'cancelled', cancelReason: `Receipt corrected: ${String(t.reason).trim()}` });
  if (sameCut) Object.assign(cut, { reason: String(t.close.reason || cut.reason).trim(), date: later(date, byId(e.sales, cut.invoice)?.date) });
  let next = { ...r, ...t, id: r.id, amount, date, units, ...via, contact: t.contact || r.contact, alloc, utr: t.utr ?? r.utr ?? '' };
  if (money) {
    live.forEach((p) => Object.assign(p, { status: 'cancelled', cancelReason: `Receipt corrected: ${String(t.reason).trim()}` }));
    postReceipt(e, r.id, next, r.payers?.length === 1 ? [{ ...r.payers[0], amount }] : [], round);
  } else {
    live.forEach((p) => Object.assign(p, { date, mode: next.mode, acct: next.acct, ref: next.utr || p.ref, ...(next.utr ? { utr: next.utr } : {}) }));
  }
  Object.assign(r, { date, amount, mode: next.mode, acct: next.acct, contact: next.contact, alloc: next.alloc, utr: next.utr, payer: t.payer ?? r.payer ?? '', app: t.app ?? r.app ?? '', note: t.note ?? r.note ?? '', ...remarkOf(t) });
  if (newCut) giveDiscount(e, { ...t.close, date, rcpt: r.id, approvedBy: t.approvedBy });
  return r.id;
}

export function sendToDealer(e, t, n, r = TODAY) {
  let i = byId(e.units, t);
  let held = holdProblem(e, [t]);
  assert(!held, held);
  assert(i.status === 'in_stock', 'Only in-stock items can be sent');
  assert(n, 'Choose a dealer');
  i.status = 'at_dealer';
  i.dealer = n;
  i.sentOn = r;
  i.challan = nextDocNo(e, 'DC', r);
}
export function returnFromDealer(e, t) {
  let n = byId(e.units, t);
  assert(n.status === 'at_dealer', 'Not at a dealer');
  n.status = 'in_stock';
  n.dealer = '';
  n.sentOn = '';
}
export function addExpense(e, t) {
  assert(t.date, 'Date is required');
  assert(t.cat, 'Choose a category');
  let person = t.who && PAID_TO_INVESTOR[t.cat] ? byId(e.investors, t.who) : null;
  assert(!INVESTOR_CATS.includes(t.cat) || person, `${t.cat}: choose the investor`);
  assert(+t.amount > 0, 'Enter the amount');
  let n = newId('E');
  let limit = +e.settings.expenseLimit || 0;
  // Above the limit, an expense by anyone but an admin waits for approval before it counts.
  let pending = limit > 0 && +t.amount > limit && !t.byAdmin;
  // Paying GST first settles the tax collected on GST bills (it was never our income); the rest is a cost.
  let gstPart = t.cat === 'GST payment' ? Math.min(+t.amount, Math.max(0, createEngine(e).gstCollectedDue())) : 0;
  e.expenses.push({
    id: n,
    ...(gstPart ? { gstPart } : {}),
    date: t.date,
    cat: t.cat,
    desc: (t.desc || '').trim() || (person ? `${t.cat} · ${person.name}` : t.cat),
    ...(person ? { who: person.id, ...(t.span?.from ? { span: { from: t.span.from, to: t.span.to } } : {}) } : {}),
    ...payVia(e, t),
    amount: +t.amount,
    exclude: !!t.exclude,
    remarks: (t.remarks || '').trim(),
    ...(person && t.noMail ? { noMail: true } : {}),
    periodOverride: checkPeriodOverride(e, t.periodOverride),
    spentBy: t.spentBy || '',
    bill: t.bill || null,
    status: pending ? 'pending' : 'ok',
  });
  return n;
}
/** Bank interest, cashback …: money in that is not a sale. It goes into an account and into the profit of its period. */
export function addIncome(e, t, user) {
  assert(t.date && t.date <= TODAY, 'Choose the date (not in the future)');
  assert(INCOME_CATS.includes(t.cat), 'Choose what it is');
  assert(+t.amount > 0, 'Enter the amount');
  let note = String(t.desc || '').trim();
  assert(t.cat !== 'Other' || note.length >= 3, 'Write what this money is');
  let period = checkPeriodOverride(e, t.periodOverride) || periodOf(t.date, rulesOf(e));
  assert(!(e.closings || []).some((c) => c.id === period && c.status === 'closed'), `${period} is closed. An admin must open that month again first`);
  let id = newId('IN');
  (e.income ||= []).push({ id, date: t.date, cat: t.cat, desc: note || t.cat, ...payVia(e, { acct: t.acct, mode: t.mode || 'Bank' }), amount: r2(+t.amount), ref: String(t.ref || '').trim(), periodOverride: checkPeriodOverride(e, t.periodOverride), by: user?.name || '', status: 'ok' });
  return id;
}
export function addCredit(e, t) {
  assert(String(t.to || '').trim(), 'Who is the credit given to?');
  assert(+t.amount > 0, 'Enter the amount');
  let n = newId('CR');
  e.credits.push({
    id: n,
    to: t.to.trim(),
    date: t.date || TODAY,
    amount: +t.amount,
    returns: [],
    note: t.note || '',
    ...payVia(e, t),
  });
  return n;
}
export function addCreditReturn(e, t, n, r = TODAY, via = {}) {
  let i = byId(e.credits, t);
  assert(i && i.status !== 'cancelled', 'Credit not found');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(r || '') && r <= TODAY, 'Choose the date (not in the future)');
  assert(r >= i.date, `The money was given on ${i.date.split('-').reverse().join('-')} — it cannot come back before that`);
  let a = i.amount - i.returns.reduce((e, t) => e + t.amount, 0);
  assert(Number(n) > 0 && Number(n) <= a, `Enter up to ${a}`);
  i.returns.push({
    id: newId('CB'),
    date: r,
    amount: Number(n),
    ...payVia(e, via),
    ...(String(via.note || '').trim() ? { note: String(via.note).trim() } : {}),
    ...(via.by ? { enteredBy: via.by, enteredAt: new Date().toISOString() } : {}),
  });
}
/** Correct a saved credit entry (goes through approval). */
export function editCredit(e, t) {
  let x = byId(e.credits, t.id);
  assert(x && x.status !== 'cancelled', 'Credit not found');
  reasonOk(t.reason);
  assert(!x.opening || !e.settings.openingFinal, 'The opening position is final. It is changed in Sheet & opening, with the code from the e-mail');
  let amount = t.amount == null ? x.amount : r2(+t.amount);
  let back = x.returns.reduce((a, y) => a + y.amount, 0);
  assert(amount > 0, 'Enter the amount');
  assert(amount >= back - 0.5, `${inr(back)} came back already`);
  x.history = [...(x.history || []), { at: new Date().toISOString(), to: x.to, date: x.date, amount: x.amount, note: x.note || '', acct: x.acct || '', reason: String(t.reason).trim() }];
  Object.assign(x, { to: String(t.to ?? x.to).trim() || x.to, date: t.date || x.date, amount, note: String(t.note ?? x.note ?? '').trim(), ...(t.acct ? payVia(e, { acct: t.acct, mode: t.mode || x.mode }) : {}) });
  return x.id;
}
export function addAdvance(e, t) {
  assert(t.staff, 'Choose staff');
  assert(+t.amount > 0, 'Enter the amount');
  let n = newId('A');
  e.advances.push({
    id: n,
    staff: t.staff,
    date: t.date || TODAY,
    amount: +t.amount,
    ...payVia(e, t),
    periodOverride: checkPeriodOverride(e, t.periodOverride),
    note: (t.note || '').trim(),
  });
  return n;
}
export function paySalary(e, t) {
  assert(t.staff && PERIOD_RE.test(t.period || ''), 'Choose staff and period');
  let n = createEngine(e);
  let r = byId(e.staff, t.staff);
  let i = n.payrollLine(r, t.period);
  assert(!i.inactive, 'Not on payroll in that period');
  assert(i.state === 'approved', `Approve ${r.name}'s salary first, then pay it`);
  assert(!t.date || t.date <= TODAY, 'The payment date is in the future');
  let a = +t.amount || i.balance;
  assert(a > 0, 'Nothing due for this period');
  assert(a <= i.balance + 0.5, `Balance for ${r.name} is only ${Math.round(i.balance)}`);
  let o = newId('SP');
  (e.salPay ||= []).push({
    id: o,
    staff: t.staff,
    period: t.period,
    date: t.date || TODAY,
    amount: a,
    ...payVia(e, { acct: t.acct, mode: t.mode || 'Bank' }),
  });
  return o;
}
export function saveStaff(e, t) {
  assert(String(t.name || '').trim(), 'Name is required');
  assert(!t.phone || MOBILE_RE.test(t.phone), 'Mobile number must be 10 digits starting 6–9 (or leave it empty and add it later)');
  assert(!t.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t.email).trim()), 'The e-mail address looks wrong');
  let n = {
    basic: +t.basic || 0,
    allow: +t.allow || 0,
    other: +t.other || 0,
    target: +t.target || 0,
    rate: +t.rate || 0,
    profitPct: +t.profitPct || 0,
    bonus: +t.bonus || 0,
  };
  let r = t.effectiveFrom || periodOf(TODAY, rulesOf(e));
  assert(PERIOD_RE.test(r), 'Choose the period the salary starts from');
  let pan = normalizeId(t.idno);
  assert(!t.left || !t.joined || t.left >= t.joined, 'The leaving date is before the joining date');
  let i = {
    name: t.name.trim(),
    phone: t.phone || '',
    designation: (t.designation || '').trim(),
    ...(t.email !== undefined ? { email: String(t.email || '').trim() } : {}),
    joined: t.joined || TODAY,
    salaryType: 'monthly',
    ...(t.team != null ? { team: t.team } : {}),
    ...(t.payTo ? { payTo: { upi: String(t.payTo.upi || '').trim(), bank: String(t.payTo.bank || '').trim(), account: String(t.payTo.account || '').replace(/\s/g, ''), ifsc: String(t.payTo.ifsc || '').trim().toUpperCase() } } : {}),
    // only the last 4 digits of an Aadhaar number are ever stored
    ...(t.idno != null && !/•/.test(t.idno) ? { idno: pan.pan || pan.idno } : {}),
    ...(t.photo !== undefined ? { photo: t.photo?.id ? { id: t.photo.id, mime: t.photo.mime || '' } : null } : {}),
    ...(t.left !== undefined ? { left: t.left || '' } : {}),
    ...(t.openingAdvance != null && t.openingAdvance !== '' ? { openingAdvance: +t.openingAdvance || 0 } : {}),
  };
  if (t.id) {
    let a = byId(e.staff, t.id);
    Object.assign(a, i);
    let o = createEngine(e).salaryAt(a, r);
    if (Object.keys(n).some((e) => +o[e] !== n[e])) {
      a.history = (a.history || []).filter((e) => e.from !== r);
      a.history.push({
        from: r,
        ...n,
      });
      a.history.sort((e, t) => e.from.localeCompare(t.from));
    }
    return a.id;
  }
  let a = newId('S');
  e.staff.push({
    id: a,
    ...i,
    history: [
      {
        from: r,
        ...n,
      },
    ],
  });
  return a;
}
// ---------------------------------------------------------------------------------------------
// Monthly salary sheet: draft → approved (figures fixed) → paid
// ---------------------------------------------------------------------------------------------
const sheetId = (period, staff) => `SS-${period}-${staff}`;
const sheetFor = (e, period, staff) => (e.salarySheets || []).find((x) => x.period === period && x.staff === staff);
const numOrNull = (v) => (v === '' || v == null ? null : r2(+v));

/** Changes one row of the salary sheet. Empty fields go back to the automatic figure. */
export function saveSalarySheet(e, t, user) {
  let st = byId(e.staff, t.staff);
  assert(st, 'Staff not found');
  assert(PERIOD_RE.test(t.period || ''), 'Choose the period');
  let old = sheetFor(e, t.period, t.staff);
  assert(old?.status !== 'approved', `${st.name}'s salary is approved — an admin must open it again before it can be changed`);
  let rec = { id: sheetId(t.period, t.staff), period: t.period, staff: t.staff, status: 'draft' };
  for (let k of ['workDays', 'present', 'leave', 'leaveDed', 'inc', 'advDed', 'plus', 'minus']) rec[k] = numOrNull(t[k]);
  for (let k of ['workDays', 'present', 'leave', 'leaveDed', 'inc', 'advDed', 'plus', 'minus']) assert(rec[k] == null || rec[k] >= 0, 'Amounts and days cannot be below zero');
  Object.assign(rec, { plusNote: String(t.plusNote || '').trim(), minusNote: String(t.minusNote || '').trim(), note: String(t.note || '').trim(), by: user?.name || '', at: new Date().toISOString() });
  assert(!rec.plus || rec.plusNote, 'Write what is added (remark)');
  assert(!rec.minus || rec.minusNote, 'Write what is deducted (remark)');
  assert(rec.advDed == null || rec.advDed <= createEngine(e).payrollLine(st, t.period).advDue + 0.5, `Only ${inr(createEngine(e).payrollLine(st, t.period).advDue)} advance is open for ${st.name}`);
  if (old) Object.assign(old, rec);
  else (e.salarySheets ||= []).push(rec);
  return rec.id;
}

/** Approves salaries: from now on a new purchase, leave or advance no longer changes them. */
export function approveSalaries(e, { period, staff }, user) {
  assert(['owner', 'admin'].includes(user?.role), 'Only the owner or an admin can approve salaries');
  assert(staff?.length, 'Choose the staff');
  for (let id of staff) {
    let st = byId(e.staff, id);
    let l = createEngine(e).payrollLine(st, period);
    assert(!l.inactive, `${st?.name || id} is not on payroll in ${period}`);
    if (l.state === 'approved') continue;
    let old = sheetFor(e, period, id);
    let rec = {
      ...(old || {}),
      id: sheetId(period, id),
      period,
      staff: id,
      status: 'approved',
      basic: l.sal.basic,
      allow: l.sal.allow,
      other: l.sal.other || 0,
      workDays: l.workDays,
      present: l.present,
      leave: l.leaveDays,
      leaveDed: l.leaveDed,
      inc: l.inc,
      advDed: l.deduct,
      plus: l.plus,
      minus: l.minus,
      approvedBy: user.name,
      approvedAt: new Date().toISOString(),
    };
    if (old) Object.assign(old, rec);
    else (e.salarySheets ||= []).push(rec);
  }
  return period;
}
/** Back to draft, to correct something. Only while nothing is paid. */
export function reopenSalary(e, { period, staff, reason }, user) {
  assert(user?.role === 'owner', 'Only the owner can undo an approval');
  reasonOk(reason);
  let s = sheetFor(e, period, staff);
  assert(s?.status === 'approved', 'This salary is not approved');
  assert(!(e.salPay || []).some((p) => p.staff === staff && p.period === period), 'It is already paid. Delete the salary payment first (Payroll → payslip → payments)');
  Object.assign(s, { status: 'draft', approvedBy: '', approvedAt: '', reopenedBy: user.name, reopenReason: String(reason).trim() });
  // back to the automatic figures, but what was typed by hand stays
  for (let k of ['basic', 'allow', 'other', 'workDays', 'present', 'leave', 'leaveDed', 'advDed']) s[k] = null;
  return s.id;
}
/** Pays every approved salary with a balance from one account. Each payment gets its own line in the audit log. */
export function payAllSalaries(e, { period, staff, date, acct, mode }, user) {
  let paid = [];
  for (let id of staff) {
    let st = byId(e.staff, id);
    let l = createEngine(e).payrollLine(st, period);
    if (l.inactive || l.state !== 'approved' || l.balance < 0.5) continue;
    paySalary(e, { staff: id, period, date, amount: l.balance, acct, mode });
    paid.push({ name: st.name, amount: l.balance });
    e.audit.unshift({ id: newId('L'), at: new Date().toISOString(), user: user?.name || '', action: 'Paid salary', ref: st.name, detail: `${period} · ${inr(l.balance)} · ${byId(e.accounts, acct)?.name || mode || ''}` });
  }
  assert(paid.length, 'Nothing to pay: approve the salaries first');
  return paid;
}

/** One tap on the attendance sheet: 0 = present, 0.5 = half day, 1 = leave. */
export function setAttendance(e, { staff, date, days }) {
  let st = byId(e.staff, staff);
  assert(st, 'Choose staff');
  assert(date && [0, 0.5, 1].includes(days), 'Choose the day');
  let s = sheetFor(e, periodOf(date, rulesOf(e)), staff);
  assert(s?.status !== 'approved', `${st.name}'s salary for this month is approved already`);
  let single = (l) => l.staff === staff && l.date === date && +l.days <= 1;
  e.leaves = (e.leaves || []).filter((l) => !single(l));
  if (days) e.leaves.push({ id: newId('LV'), staff, date, type: days === 0.5 ? 'Half day' : 'Casual', days, note: '' });
}

/** Rows of the salary Excel → checked rows with their problems. Nothing is changed. */
export function checkSalaryRows(e, period, rows) {
  let eng = createEngine(e);
  let seen = new Set();
  return rows.map((r, i) => {
    let bad = [];
    let name = String(r.name || '').trim();
    let st = e.staff.find((x) => !x.office && x.name.trim().toLowerCase() === name.toLowerCase());
    if (!name) bad.push('Name is empty');
    if (seen.has(name.toLowerCase())) bad.push('This name is in the file twice');
    seen.add(name.toLowerCase());
    let n = {};
    for (let k of ['basic', 'allow', 'days', 'leave', 'inc', 'advance', 'net']) {
      let v = String(r[k] ?? '').replace(/[₹,\s]/g, '');
      n[k] = v === '' ? 0 : Number(v);
      if (!Number.isFinite(n[k]) || n[k] < 0) (bad.push(`${k}: “${r[k]}” is not a number`), (n[k] = 0));
    }
    let gaveNet = String(r.net ?? '').trim() !== '';
    let unpaid = Math.max(0, n.leave - (e.settings.paidLeave ?? 1));
    let leaveDed = Math.round(unpaid * ((n.basic + n.allow) / 30));
    let calc = n.basic + n.allow + n.inc - leaveDed - n.advance;
    if (!gaveNet) n.net = Math.max(0, calc);
    let diff = r2(n.net - calc); // the file is right: the difference is shown as "other"
    if (n.basic + n.allow <= 0) bad.push('Basic salary is empty');
    let date = r.paidDate || '';
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) bad.push(`Paid date “${date}” is not a date`);
    if (date > TODAY) bad.push('Paid date is in the future');
    let from = String(r.paidFrom || '').trim();
    let acct = from ? matchAccount(e, from) : null;
    if (from && !acct) bad.push(`Paid from “${from}”: write Cash, Bank or UPI`);
    if (date && !from) bad.push('Paid from is empty');
    let line = st ? eng.payrollLine(st, period) : null;
    if (st && (e.salPay || []).some((p) => p.staff === st.id && p.period === period)) bad.push(`${st.name}'s salary for this period is already paid`);
    let open = line ? line.advDue ?? line.carryOut ?? 0 : 0;
    return { row: i + 2, name, staff: st?.id || '', isNew: !!name && !st, ...n, leaveDed, diff, paidDate: date, acct: acct?.id || '', acctName: acct ? acct.name : '', missingAdvance: Math.max(0, r2(n.advance - open)), bad };
  });
}
const HOW_WORDS = { cash: 'Cash', cashinhand: 'Cash', bank: 'Bank', upi: 'UPI', gpay: 'UPI' };
/** "Cash", "Bank", "UPI", "GPay" or an old account name ("Federal Bank", "1234") → what is saved with the entry. */
export function matchAccount(e, text) {
  let q = String(text).toLowerCase().replace(/[^a-z0-9]/g, '');
  let list = (e.accounts || []).filter((a) => !a.closed);
  let key = (a) => `${a.name}${a.last4 || ''}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  return list.find((a) => key(a) === q) || list.find((a) => a.name.toLowerCase().replace(/[^a-z0-9]/g, '') === q) || list.find((a) => a.last4 && q.endsWith(a.last4)) || (HOW_WORDS[q] ? accountForMode(e, HOW_WORDS[q]) : null);
}
/**
 * Saves a whole month of salaries from the Excel sheet: approved rows, the salary cost of that period and the money
 * out of the chosen accounts. `advances`: 'opening' = given before the books began (no money moves now),
 * 'post' = given in this period and not entered yet (the money leaves the same account).
 */
export function importSalaries(e, { period, rows, advances = 'opening' }, user) {
  assert(['owner', 'admin'].includes(user?.role), 'Only the owner or an admin can add salaries from Excel');
  assert(PERIOD_RE.test(period || ''), 'Choose the period');
  let list = checkSalaryRows(e, period, rows);
  assert(list.length, 'The file has no rows');
  let wrong = list.find((r) => r.bad.length);
  assert(!wrong, `Row ${wrong?.row} (${wrong?.name || 'no name'}): ${wrong?.bad[0]}`);
  let rules = rulesOf(e);
  let { start, end } = createEngine(e).pRange(period);
  for (let r of list) {
    let st = byId(e.staff, r.staff);
    if (!st) {
      st = { id: newId('S'), name: r.name, phone: '', designation: '', joined: start, salaryType: 'monthly', history: [] };
      e.staff.push(st);
    }
    if (!st.joined || periodOf(st.joined, rules) > period) st.joined = start;
    if (!(st.history || []).some((h) => h.from <= period)) {
      let next = (st.history || []).slice().sort((a, b) => a.from.localeCompare(b.from))[0] || {};
      st.history = [{ target: 0, rate: 0, profitPct: 0, bonus: 0, other: 0, ...next, from: period, basic: r.basic, allow: r.allow }, ...(st.history || [])];
    }
    if (r.missingAdvance > 0) {
      if (advances === 'post') (e.advances ||= []).push({ id: newId('A'), staff: st.id, date: r.paidDate && r.paidDate < end ? r.paidDate : start, amount: r.missingAdvance, ...payVia(e, { acct: r.acct, mode: r.acct ? '' : 'Cash' }), periodOverride: period, note: 'From the salary Excel' });
      else st.openingAdvance = r2((+st.openingAdvance || 0) + r.missingAdvance);
    }
    let rec = { id: sheetId(period, st.id), period, staff: st.id, status: 'approved', basic: r.basic, allow: r.allow, other: 0, workDays: r.days || null, present: r.days ? Math.max(0, r.days - r.leave) : null, leave: r.leave, leaveDed: r.leaveDed, inc: r.inc, advDed: r.advance, plus: r.diff > 0 ? r.diff : 0, plusNote: r.diff > 0 ? 'As in the Excel sheet' : '', minus: r.diff < 0 ? -r.diff : 0, minusNote: r.diff < 0 ? 'As in the Excel sheet' : '', source: 'excel', approvedBy: user.name, approvedAt: new Date().toISOString() };
    let old = sheetFor(e, period, st.id);
    if (old) Object.assign(old, rec);
    else (e.salarySheets ||= []).push(rec);
    if (r.paidDate && r.net > 0) {
      (e.salPay ||= []).push({ id: newId('SP'), staff: st.id, period, date: r.paidDate, amount: r.net, ...payVia(e, { acct: r.acct }), source: 'excel' });
      e.audit.unshift({ id: newId('L'), at: new Date().toISOString(), user: user.name, action: 'Paid salary', ref: st.name, detail: `${period} · ${inr(r.net)} · ${r.acctName} · from the Excel sheet` });
    }
  }
  return list.length;
}
export function addLeave(e, t) {
  assert(t.staff, 'Choose staff');
  assert(t.date, 'Date is required');
  assert(+t.days > 0 && +t.days <= 31, 'Days: 0.5 to 31');
  let n = newId('LV');
  (e.leaves ||= []).push({
    id: n,
    staff: t.staff,
    date: t.date,
    type: t.type || 'Casual',
    days: +t.days,
    note: (t.note || '').trim(),
  });
  return n;
}
export function addLetter(e, t) {
  assert(t.staff && t.kind, 'Choose staff and letter type');
  let n = nextDocNo(e, 'HR', t.date || TODAY);
  (e.letters ||= []).push({
    id: n,
    staff: t.staff,
    kind: t.kind,
    date: t.date || TODAY,
    body: t.body || '',
    meta: t.meta || {},
  });
  return n;
}
export function saveContact(e, t) {
  return upsertContact(e, t, null);
}
export function saveSettings(e, t) {
  if (t.gstin) {
    assert(GSTIN_RE.test(String(t.gstin).toUpperCase()), 'Company GSTIN format looks wrong (15 characters)');
    let st = stateFromGstin(t.gstin);
    let state = t.state || e.settings.state;
    assert(!st || !state || st === state, `This GSTIN is from ${st}, but the company state is ${state}`);
  }
  // what is printed on every paper
  assert(!('company' in t) || String(t.company).trim(), 'The company name is needed');
  assert(!t.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t.email).trim()), 'The e-mail address of the company looks wrong');
  for (const v of String(t.phone || '').split(',').map((x) => x.trim()).filter(Boolean)) assert(/^\+?[\d\s-]{10,17}$/.test(v), `Phone ${v}: 10 digits, or + and the country code`);
  assert(!t.bankIfsc || /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(String(t.bankIfsc).trim()), 'The IFSC code has 11 characters, like SBIN0001234');
  assert(!t.bankAccount || /^\d{9,18}$/.test(String(t.bankAccount).replace(/\s/g, '')), 'The bank account number has 9 to 18 digits');
  assert(!t.upi || /^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(String(t.upi).trim()), 'The UPI ID looks like name@bank');
  for (const k of ['logo', 'seal']) assert(!t[k] || (/^data:image\/(png|jpeg);base64,/.test(t[k]) && t[k].length < 140_000), 'The picture is too big. Choose a smaller one');
  let n = ['minCash', 'stockDays', 'pendDays', 'recvDays', 'shipDays', 'sellerDays', 'paidLeave', 'retypeAbove', 'expenseLimit', 'billRequiredAbove', 'minProfit', 'kycAbove', 'ewayAbove'];
  if (Array.isArray(t.locations)) {
    t.locations = [...new Set(t.locations.map((x) => String(x).trim()).filter(Boolean))];
    assert(t.locations.length >= 5, 'Keep at least 5 stock locations (the 4th is “with dealer”, the 5th “damaged / repair”)');
  }
  // only what is given changes; every other setting stays as it is in the book
  let r = {
    ...t,
    ...('gstin' in t ? { gstin: String(t.gstin || '').toUpperCase() } : {}),
    ...('bankIfsc' in t ? { bankIfsc: String(t.bankIfsc || '').trim().toUpperCase() } : {}),
    ...('bankAccount' in t ? { bankAccount: String(t.bankAccount || '').replace(/\s/g, '') } : {}),
  };
  delete r.periodRules;
  n.forEach((e) => {
    if (e in r) {
      r[e] = +r[e] || 0;
    }
  });
  Object.assign(e.settings, r);
}
export function addPeriodRule(e, t) {
  let n = validPeriodRules(rulesOf(e));
  let r = validatePeriodRule(
    {
      from: t.from,
      startDay: +t.startDay,
    },
    n,
    TODAY
  );
  assert(!r, r);
  e.settings.periodRules = [
    ...n,
    {
      from: t.from,
      startDay: +t.startDay,
      addedOn: TODAY,
      note: t.note || '',
    },
  ];
}
export function removePeriodRule(e, t) {
  assert(t > TODAY, 'A rule that has already started is history and cannot be removed');
  e.settings.periodRules = rulesOf(e).filter((e) => e.from !== t);
}
export function saveUser(e, t, n, r) {
  let i = String(t.username || '')
    .trim()
    .toLowerCase();
  assert(String(t.name || '').trim(), 'Name is required');
  assert(/^[a-z0-9._-]{3,20}$/.test(i), 'Username: 3–20 letters/numbers, no spaces');
  assert(!t.phone || LOGIN_PHONE_RE.test(t.phone), 'Mobile: 10 digits starting 6–9, or + country code (e.g. +966501234567)');
  assert(!e.users.some((e) => e.username === i && e.id !== t.id && !e.deleted), 'This username is taken');
  assert(
    !t.phone || !e.users.some((e) => e.phone === t.phone && e.id !== t.id && !e.deleted),
    'Another user has this mobile number'
  );
  assert(t.role, 'Choose a role');
  assert(!t.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t.email).trim()), 'E-mail address looks wrong');
  let actor = byId(e.users, r);
  if (actor && actor.role === 'admin') {
    let old = t.id ? byId(e.users, t.id) : null;
    assert(
      (!['owner', 'admin'].includes(t.role) && !['owner', 'admin'].includes(old?.role)) || old?.id === actor.id,
      'Only the super admin can create or change owner / admin logins'
    );
    assert(!(old?.id === actor.id && t.role !== 'admin'), 'You cannot change your own role');
  }
  if (actor && !['owner', 'admin'].includes(actor.role)) {
    assert(t.id === actor.id && (!t.role || t.role === actor.role), 'Only an admin can create or change logins');
  }
  if (t.role === 'staff') {
    assert(t.team, 'Choose the team');
  }
  if (e.settings.twoStep && STRONG_ROLES.includes(t.role)) {
    assert(String(t.email || '').trim(), 'Owner, Admin, Partner and CA need an e-mail. Their sign-in code for a new phone is sent there');
  }
  if (t.role === 'staff') {
    assert(t.staffId, 'Link this login to a staff member (for own purchases & payslip)');
    if (t.staffId === 'new') {
      let sid = newId('S');
      e.staff.push({
        id: sid,
        name: String(t.name).trim(),
        phone: t.phone || '',
        designation: 'Staff',
        joined: TODAY,
        team: t.team || '',
        history: [{ from: periodOf(TODAY, rulesOf(e)), basic: 0, allow: 0, other: 0, target: 0, rate: 0, profitPct: 0, bonus: 0 }],
      });
      t = { ...t, staffId: sid };
    } else {
      let st = byId(e.staff, t.staffId);
      assert(st, 'Staff record not found');
      st.team = t.team || st.team || '';
    }
  }
  if (t.role === 'investor') {
    assert(t.investorId, 'Choose the investor this login belongs to');
  }
  let a = {
    name: t.name.trim(),
    username: i,
    email: (t.email || '').trim(),
    phone: t.phone || '',
    role: t.role,
    // "Bought by" and "Sold by" come from here, also for the office, the CA and the partners
    staffId: ['staff', 'ops', 'accountant', 'billing', 'admin', 'owner'].includes(t.role) ? t.staffId || '' : '',
    ...(Array.isArray(t.adds) && !['owner', 'admin', 'investor'].includes(t.role) ? { adds: t.adds.filter((a) => addAreasFor(t.role).some(([id]) => id === a)) } : {}),
    investorId: t.role === 'investor' ? t.investorId : '',
    team: ['staff', 'ops', 'admin', 'owner'].includes(t.role) ? t.team || '' : '',
    active: t.active !== false,
    // which selling price a login sees is decided by the owner, for each login; admins see both
    ...(['owner', 'admin', 'partner', 'investor'].includes(t.role) ? {} : { priceShown: priceShown(actor?.role === 'owner' || !actor ? { ...t, id: '' } : byId(e.users, t.id) || { role: t.role }) }),
  };
  if (t.id) {
    let i = byId(e.users, t.id);
    if (i.id === r) {
      assert(a.active, 'You cannot switch off your own login');
      assert(
        a.role === i.role ||
          i.role !== 'owner' ||
          e.users.filter((e) => e.role === 'owner' && e.active).length > 1,
        'Keep at least one active owner'
      );
    }
    if (i.role !== a.role && !a.adds) delete i.adds; // the ticks belonged to the old role
    delete i.wholesale; // now priceShown
    Object.assign(i, a);
    if (n) {
      i.pass = n;
      delete i.firstLogin;
    }
    assert(
      e.users.some((e) => e.role === 'owner' && e.active),
      'Keep at least one active owner'
    );
    return i.id;
  }
  // without a password: the person opens a first-login link and chooses it himself (server: POST /users/:id/invite)
  assert(n || t.ownPassword, 'Set a password');
  let o = newId('USR');
  e.users.push({
    id: o,
    ...a,
    pass: n || '',
    ...(n ? {} : { firstLogin: 'waiting' }),
    createdAt: new Date().toISOString(),
    lastLogin: '',
  });
  return o;
}
/** Staff members without a login. The owner in the staff list is left out when his own login (not linked to staff) has the same name. */
export function staffWithoutLogin(e) {
  let same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  let users = (e.users || []).filter((u) => !u.deleted);
  return (e.staff || []).filter((x) => !x.office && !x.left && !users.some((u) => u.staffId === x.id || (!u.staffId && (same(u.name, x.name) || same(u.username, x.name)))));
}
/** Staff members who have no login yet get one: role staff, user name from the first name, password by themselves. → ids */
export function makeStaffLogins(e, staffIds, by) {
  let actor = byId(e.users, by);
  assert(actor && ['owner', 'admin'].includes(actor.role), 'Only an admin can create logins');
  return staffIds.map((id) => {
    let st = byId(e.staff, id);
    assert(st, 'Staff member not found');
    assert(!(e.users || []).some((u) => u.staffId === id && !u.deleted), `${st.name} has a login already`);
    let base = st.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'staff';
    if (base.length < 3) base += 'staff';
    let name = base;
    for (let i = 2; e.users.some((u) => u.username === name && !u.deleted); i++) name = `${base}${i}`;
    let phone = LOGIN_PHONE_RE.test(st.phone || '') && !e.users.some((u) => u.phone === st.phone && !u.deleted) ? st.phone : '';
    return saveUser(e, { name: st.name, username: name, phone, email: '', role: 'staff', staffId: id, team: st.team || teamsIn(e).at(-1).id, ownPassword: true }, '', by);
  });
}
export function toggleUser(e, t, n) {
  let r = byId(e.users, t);
  assert(r.id !== n, 'You cannot switch off your own login');
  let actor = byId(e.users, n);
  assert(actor && ['owner', 'admin'].includes(actor.role), 'Only an admin can switch logins on or off');
  assert(actor.role === 'owner' || !['owner', 'admin'].includes(r.role), 'Only the super admin can switch off an owner / admin login');
  r.active = !r.active;
  assert(
    e.users.some((e) => e.role === 'owner' && e.active),
    'Keep at least one active owner'
  );
}

// ---------------------------------------------------------------------------------------------
// Notes, returns, refunds and advances
// ---------------------------------------------------------------------------------------------
const reasonOk = (r) => assert(String(r || '').trim().length >= 4, 'Write a reason (at least 4 letters) — it stays in the audit log');

/** Edit the amount / reason / date of a credit or debit note (not a sales return). */
export function editNote(e, t) {
  let n = byId(e.notes, t.id);
  assert(n && n.status !== 'cancelled', 'Note not found');
  assert(!n.units?.length, 'A sales return cannot be edited — void it and make a new one');
  let s = byId(e.sales, n.invoice);
  let eng = createEngine(e);
  let amount = +t.amount;
  assert(amount > 0, 'Enter the amount');
  if (n.kind === 'credit') {
    let room = eng.saleNet(s) + n.amount;
    assert(amount <= room + 0.5, 'Credit note cannot be more than the invoice value');
  }
  reasonOk(t.reason);
  n.history = [...(n.history || []), { at: new Date().toISOString(), amount: n.amount, reason: n.reason, date: n.date }];
  n.amount = amount;
  n.reason = String(t.reason).trim();
  if (t.date) n.date = t.date;
  return n.id;
}

/** Void a credit/debit note or sales return. Units of a return go back to "sold" if they are still in stock. */
export function voidNote(e, t) {
  let n = byId(e.notes, t.id);
  assert(n && n.status !== 'cancelled', 'Note not found or already void');
  reasonOk(t.reason);
  (n.units || []).forEach((id) => {
    let u = byId(e.units, id);
    assert(u && (u.status === 'in_stock' || u.status === 'damaged'), `${u?.serial || id} is no longer in stock — cannot undo the return`);
  });
  let refunds = e.pay.filter((p) => p.type === 'refund' && p.note === n.id && p.status !== 'cancelled');
  refunds.forEach((p) => Object.assign(p, { status: 'cancelled', cancelReason: `Return ${n.id} voided` }));
  (n.units || []).forEach((id) => {
    let u = byId(e.units, id);
    Object.assign(u, { status: 'sold', sale: n.invoice, returnedFrom: '' });
  });
  n.status = 'cancelled';
  n.cancelReason = String(t.reason).trim();
  return n.id;
}

/**
 * Sales return: units come back to stock (or Damaged), cost and profit are reversed.
 * refund: { mode: 'Cash' | 'Bank' | 'adjust', amount }
 */
export function createSalesReturn(e, t) {
  let s = byId(e.sales, t.invoice);
  assert(s && s.status !== 'cancelled', 'Choose a live invoice');
  let eng = createEngine(e);
  let lines = (t.units || []).map((x) => (typeof x === 'string' ? { unit: x, cond: 'good' } : x));
  assert(lines.length, 'Tick the unit(s) coming back');
  lines.forEach((x) => {
    let line = s.lines.find((l) => l.unit === x.unit);
    assert(line, 'That unit is not on this invoice');
    assert(!eng.isReturned(s, line), `${byId(e.units, x.unit)?.serial} is already returned`);
  });
  reasonOk(t.reason);
  let date = t.date || TODAY;
  // a discount he got on this item was never paid, so it does not go back to him
  let cut = (e.notes || []).filter((n) => n.invoice === s.id && n.item && n.status !== 'cancelled' && lines.some((x) => x.unit === n.item)).reduce((a, n) => a + n.amount, 0);
  let amount = s.lines.filter((l) => lines.some((x) => x.unit === l.unit)).reduce((a, l) => a + l.price, 0) - cut;
  amount = Math.min(amount, eng.saleNet(s));
  let id = nextDocNo(e, 'SR', date);
  (e.notes ||= []).push({
    id,
    kind: 'credit',
    ret: true,
    purpose: 'return',
    invoice: s.id,
    date,
    amount,
    reason: String(t.reason).trim(),
    units: lines.map((x) => x.unit),
    conds: Object.fromEntries(lines.map((x) => [x.unit, x.cond === 'damaged' ? 'damaged' : 'good'])),
    refundMode: t.refund?.mode || 'adjust',
    status: 'ok',
  });
  lines.forEach((x) => {
    let u = byId(e.units, x.unit);
    Object.assign(u, { status: x.cond === 'damaged' ? 'damaged' : 'in_stock', sale: '', returnedFrom: s.id, dealer: '', sentOn: '' });
  });
  let refund = +t.refund?.amount || 0;
  if (t.refund && t.refund.mode !== 'adjust' && refund > 0) {
    let after = createEngine(e).saleState(s);
    assert(refund <= after.refundDue + 0.5, `Only ${Math.round(after.refundDue)} was received above the new net value — refund up to that`);
    e.pay.push({
      id: nextDocNo(e, 'RF', date),
      kind: 'out',
      type: 'refund',
      doc: s.id,
      note: id,
      contact: s.contact,
      date,
      amount: refund,
      ...payVia(e, t.refund),
      ref: `Refund for ${id}`,
    });
  }
  return id;
}

/** Purchase return: units go back to the seller; refund received or adjusted against what we owe. */
export function createPurchaseReturn(e, t) {
  let pb = byId(e.purchases, t.pb);
  assert(pb && pb.status !== 'cancelled', 'Choose a live purchase bill');
  let ids = t.units || [];
  assert(ids.length, 'Tick the unit(s) going back');
  ids.forEach((id) => {
    assert(pb.lines.includes(id), 'That unit is not on this bill');
    let u = byId(e.units, id);
    assert(['in_stock', 'damaged', 'incoming'].includes(u.status), `${u.serial} is not in stock (it is ${u.status.replace('_', ' ')})`);
  });
  reasonOk(t.reason);
  let date = t.date || TODAY;
  let amount = ids.reduce((a, id) => a + byId(e.units, id).price, 0);
  let id = nextDocNo(e, 'PRN', date);
  (e.purchaseReturns ||= []).push({
    id,
    pb: pb.id,
    contact: pb.contact,
    date,
    units: ids,
    amount,
    reason: String(t.reason).trim(),
    refundMode: t.refund?.mode || 'adjust',
    status: 'ok',
  });
  ids.forEach((u) => Object.assign(byId(e.units, u), { status: 'sent_back', returnedTo: id }));
  let refund = +t.refund?.amount || 0;
  if (t.refund && t.refund.mode !== 'adjust' && refund > 0) {
    let eng = createEngine(e);
    let over = Math.max(0, eng.pbPaid(pb) - eng.pbNet(pb));
    assert(refund <= over + 0.5, `We paid only ${Math.round(over)} more than the new bill value — refund up to that`);
    e.pay.push({
      id: nextDocNo(e, 'RR', date),
      kind: 'in',
      type: 'sellerRefund',
      doc: pb.id,
      note: id,
      contact: pb.contact,
      date,
      amount: refund,
      ...payVia(e, t.refund),
      ref: `Refund for ${id}`,
    });
  }
  return id;
}

export function voidPurchaseReturn(e, t) {
  let r = byId(e.purchaseReturns, t.id);
  assert(r && r.status !== 'cancelled', 'Return not found or already void');
  reasonOk(t.reason);
  e.pay
    .filter((p) => p.type === 'sellerRefund' && p.note === r.id && p.status !== 'cancelled')
    .forEach((p) => Object.assign(p, { status: 'cancelled', cancelReason: `Return ${r.id} voided` }));
  let pb = byId(e.purchases, r.pb);
  r.units.forEach((u) => Object.assign(byId(e.units, u), { status: pb.status === 'received' ? 'in_stock' : 'incoming', returnedTo: '' }));
  r.status = 'cancelled';
  r.cancelReason = String(t.reason).trim();
  return r.id;
}

/** Void (cancel) a payment, receipt, refund or advance record — it stays in the book marked cancelled. */
export function voidPayment(e, t) {
  reasonOk(t.reason);
  let rows = e.pay.filter((p) => (p.id === t.id || (t.rcpt && p.rcpt === t.rcpt)) && p.status !== 'cancelled');
  assert(rows.length, 'Payment not found or already void');
  rows.forEach((p) => Object.assign(p, { status: 'cancelled', cancelReason: String(t.reason).trim() }));
  let r = t.rcpt && byId(e.receipts, t.rcpt);
  if (r) Object.assign(r, { status: 'cancelled', cancelReason: String(t.reason).trim() });
  return t.rcpt || t.id;
}

/**
 * Uses the party's advance (money received earlier and not yet allocated) on an invoice.
 * The cash date stays the original one; only the allocation moves.
 */
/** `pf`: the proforma this bill comes from; its advance is used first. The advance of another open proforma stays where it is. */
export function applyAdvance(e, invoiceId, { pf = '' } = {}) {
  let s = byId(e.sales, invoiceId);
  if (!s || s.status === 'cancelled') return 0;
  let eng = createEngine(e);
  let due = eng.saleDue(s);
  let used = 0;
  let adv = e.pay
    .filter((p) => p.kind === 'in' && !p.doc && p.contact === s.contact && p.status !== 'cancelled' && !p.type)
    .filter((p) => !p.pf || p.pf === pf || ['converted', 'cancelled'].includes(pfState(byId(e.proformas, p.pf) || { status: 'cancelled' })))
    .sort((a, b) => (b.pf === pf) - (a.pf === pf) || a.date.localeCompare(b.date));
  for (let p of adv) {
    if (due <= 0.5) break;
    let take = Math.min(p.amount, due);
    if (take >= p.amount - 0.5) {
      p.doc = s.id;
      p.ref = `${p.ref ? `${p.ref} · ` : ''}advance used on ${s.id}`;
    } else {
      p.amount -= take;
      let n = e.pay.filter((x) => x.splitFrom === p.id).length + 2;
      e.pay.push({ ...p, id: `${p.id}-U${n}`, amount: take, doc: s.id, splitFrom: p.id, ref: `Advance used on ${s.id}` });
    }
    due -= take;
    used += take;
  }
  // Money left over on fully credited / overpaid invoices of the same party.
  for (let other of eng.sales().filter((x) => x.contact === s.contact && x.id !== s.id)) {
    if (due <= 0.5) break;
    let extra = createEngine(e).saleState(other).refundDue;
    let take = Math.min(extra, due);
    if (take <= 0.5) continue;
    let base = { kind: 'in', type: 'realloc', contact: s.contact, date: s.date, mode: '', ref: `Moved from ${other.id} to ${s.id}` };
    e.pay.push({ ...base, id: `${s.id}-RA${e.pay.length}`, doc: other.id, amount: -take });
    e.pay.push({ ...base, id: `${s.id}-RB${e.pay.length}`, doc: s.id, amount: take });
    due -= take;
    used += take;
  }
  return used;
}

// ---------------------------------------------------------------------------------------------
// Edits that go through approval (see approvals.js)
// ---------------------------------------------------------------------------------------------

/** Tax invoice (INV/) ⇄ bill of supply (BOS/): old number cancelled with the reason, new number issued, both linked. */
export function reissueSale(e, t) {
  let s = byId(e.sales, t.id);
  assert(s && s.status !== 'cancelled', 'Invoice not found');
  reasonOk(t.reason);
  let toBos = t.tax === 'bos';
  assert(['bos', 'margin', 'full'].includes(t.tax), 'Choose the correct document type');
  assert(toBos !== (s.tax === 'bos'), toBos ? 'It is already a Normal bill' : 'It is already a GST bill');
  assert(
    !(e.notes || []).some((n) => n.invoice === s.id && n.status !== 'cancelled'),
    'Void the credit/debit notes and returns on this invoice first'
  );
  assert(toBos || e.settings.gstin, NO_GSTIN);
  let nid = newSaleNo(e, t.tax, s.date);
  let copy = structuredClone(s);
  e.sales.push({ ...copy, id: nid, tax: t.tax, replaces: s.id, notes: `${copy.notes ? `${copy.notes} · ` : ''}Re-issued from ${s.id}` });
  s.lines.forEach((l) => {
    let u = byId(e.units, l.unit);
    if (u && u.sale === s.id) u.sale = nid;
  });
  e.pay.filter((p) => p.doc === s.id).forEach((p) => Object.assign(p, { doc: nid, movedFrom: s.id }));
  let pf = s.pf && byId(e.proformas, s.pf);
  if (pf) {
    pf.invoices = (pf.invoices || []).map((x) => (x === s.id ? nid : x));
    if (pf.invoice === s.id) pf.invoice = nid;
    pf.lines.forEach((l) => (l.used || []).forEach((u) => u.sale === s.id && (u.sale = nid)));
  }
  Object.assign(s, { status: 'cancelled', cancelReason: `${String(t.reason).trim()} · re-issued as ${nid}`, replacedBy: nid });
  return nid;
}

/** Correct a purchase bill: agreed prices, date, notes. */
export function editPurchase(e, t) {
  let pb = byId(e.purchases, t.id);
  assert(pb && pb.status !== 'cancelled', 'Bill not found');
  reasonOk(t.reason);
  let before = { date: pb.date, notes: pb.notes, staff: pb.staff, prices: pb.lines.map((u) => byId(e.units, u).price), serials: pb.lines.map((u) => byId(e.units, u).serial) };
  (t.lines || []).forEach((l) => {
    assert(pb.lines.includes(l.unit), 'That unit is not on this bill');
    assert(+l.price > 0, 'Price must be more than zero');
    let u = byId(e.units, l.unit);
    u.price = +l.price;
    if (l.serial != null) {
      let serial = String(l.serial).trim().toUpperCase();
      assert(serial, 'Serial / IMEI is required');
      assert(!e.units.some((x) => x.id !== u.id && x.serial.toUpperCase() === serial && !GONE.includes(x.status)), `Serial / IMEI ${serial} is already in the system`);
      if (u.noSerial && serial !== u.serial) {
        u.tempId = u.serial;
        delete u.noSerial;
      }
      u.serial = serial;
    }
    if (l.cond) u.cond = l.cond;
  });
  if (t.staff) {
    assert(byId(e.staff, t.staff), 'Staff not found');
    pb.staff = t.staff;
    pb.team = teamForStaff(e, t.staff) || pb.team || '';
  }
  pb.total = pb.lines.reduce((a, u) => a + byId(e.units, u).price, 0);
  if (t.date) pb.date = t.date;
  if (t.notes != null) pb.notes = t.notes;
  assert(paidOn(e, pb.id) <= createEngine(e).pbNet(pb) + 0.5, 'More is already paid than the new bill value');
  pb.history = [...(pb.history || []), { at: new Date().toISOString(), ...before, reason: String(t.reason).trim() }];
  return pb.id;
}

export function editExpense(e, t) {
  let x = byId(e.expenses, t.id);
  assert(x && x.status !== 'cancelled', 'Expense not found');
  reasonOk(t.reason);
  // paid to an investor or partner, he has the e-mail: it is taken back and entered again, never changed
  assert(!x.who, 'Money paid to an investor or partner is not edited. Delete the entry with its reason and enter the right one');
  assert(+t.amount > 0, 'Enter the amount');
  x.history = [...(x.history || []), { at: new Date().toISOString(), date: x.date, cat: x.cat, desc: x.desc, amount: x.amount, mode: x.mode, acct: x.acct || '' }];
  Object.assign(x, {
    date: t.date || x.date,
    cat: t.cat || x.cat,
    desc: (t.desc ?? x.desc).trim() || x.cat,
    amount: +t.amount,
    ...(t.acct || (t.mode && t.mode !== x.mode) ? payVia(e, { acct: t.acct, mode: t.mode || x.mode }) : {}),
    remarks: t.remarks != null ? String(t.remarks).trim() : x.remarks || '',
  });
  assert(!INVESTOR_CATS.includes(x.cat) || x.who, `${x.cat} is paid on the page of the investor`);
  if (x.who && !PAID_TO_INVESTOR[x.cat]) for (let k of ['who', 'span']) delete x[k];
  if (x.cat === 'GST payment') {
    x.gstPart = 0;
    x.gstPart = Math.min(x.amount, Math.max(0, createEngine(e).gstCollectedDue()));
  } else delete x.gstPart;
  return x.id;
}

export function voidExpense(e, t) {
  let x = byId(e.expenses, t.id);
  assert(x && x.status !== 'cancelled', 'Expense not found or already void');
  reasonOk(t.reason);
  Object.assign(x, { status: 'cancelled', cancelReason: String(t.reason).trim() });
  return x.id;
}

export function approveExpense(e, t) {
  let x = byId(e.expenses, t.id);
  assert(x && x.status === 'pending', 'This expense is not waiting for approval');
  Object.assign(x, { status: 'ok', approvedBy: t.approvedBy || '' });
  return x.id;
}

/** An admin accepts a purchase bought above the team's price range. */
export function acceptOverRange(e, t) {
  let pb = byId(e.purchases, t.id);
  assert(pb, 'Bill not found');
  pb.range = { ...(pb.range || {}), status: 'approved', approvedBy: t.approvedBy || '' };
  return pb.id;
}

/** Void a partner / investor ledger entry (profit credited by a month close is undone by re-opening the month). */
export function voidCapital(e, t) {
  let x = byId(e.capital, t.id);
  assert(x && x.status !== 'cancelled', 'Entry not found or already void');
  assert(!x.closing, `This was posted when ${x.closing} was closed — re-open that month instead`);
  assert(!x.opening || !e.settings.openingFinal, 'The opening position is final. It is changed in Sheet & opening, with the code from the e-mail');
  assert(!(x.share && ['profit_credit', 'loss_debit'].includes(x.kind)), 'This is the profit share of a closed period. Open that period again instead');
  reasonOk(t.reason);
  let set = { status: 'cancelled', cancelReason: String(t.reason).trim() };
  // both sides of a move between two capital accounts belong together
  if (x.pair) (e.capital || []).filter((y) => y.pair === x.pair).forEach((y) => Object.assign(y, set));
  Object.assign(x, set);
  return x.id;
}

/** Re-open a closed month: its profit postings are reversed (kept, marked cancelled). */
export function reopenMonth(e, t) {
  let c = byId(e.closings, t.period);
  assert(c && c.status === 'closed', 'That month is not closed');
  reasonOk(t.reason);
  (e.capital || [])
    .filter((x) => x.closing === t.period && x.status !== 'cancelled')
    .forEach((x) => Object.assign(x, { status: 'cancelled', cancelReason: `Month ${t.period} re-opened` }));
  (e.shares || []).filter((x) => x.closing === t.period && x.status === 'closed').forEach((x) => Object.assign(x, { status: 'open', amount: null, entry: '', closing: '' }));
  Object.assign(c, { status: 'reopened', reopenedAt: new Date().toISOString(), reopenReason: String(t.reason).trim() });
  return c.id;
}

/** Entries made through Claude (MCP) wait as drafts; confirming runs the real action. */
export const DRAFT_ACTIONS = {
  addDocument: (s, a) => addDocument(s, a.args, { id: a.by, name: a.byName || '' }),
  createPurchase: (s, a) => createPurchase(s, a.args, a.by),
  recordDealerReceipt: (s, a) => recordDealerReceipt(s, a.args),
  createSalesReturn: (s, a) => createSalesReturn(s, a.args),
  createPurchaseReturn: (s, a) => createPurchaseReturn(s, a.args),
};
export function runDraft(e, t) {
  let fn = DRAFT_ACTIONS[t.draft];
  assert(fn, 'Unknown draft');
  return fn(e, t);
}

// ---------------------------------------------------------------------------------------------
// Teams and purchase price ranges
// ---------------------------------------------------------------------------------------------
const teamsIn = (e) => (e.settings.teams?.length ? e.settings.teams : DEFAULT_TEAMS);

export function saveTeams(e, teams) {
  let clean = (teams || [])
    .map((t) => ({ id: String(t.id || t.name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: String(t.name || '').trim(), note: t.note || '' }))
    .filter((t) => t.name);
  assert(clean.length, 'Keep at least one team');
  assert(new Set(clean.map((t) => t.id)).size === clean.length, 'Two teams have the same name');
  e.settings.teams = clean;
}

/** Team whose price list applies to a purchase: the buying staff member's team. */
export function teamForStaff(e, staffId) {
  let st = byId(e.staff, staffId);
  if (st?.team) return st.team;
  let u = (e.users || []).find((x) => x.staffId === staffId && x.team);
  if (u) return u.team;
  return st?.office ? 'wholesale' : '';
}

/** The purchase price of today: the retail price of the list, from – up to. → { id, min, max } or null */
export function rangeFor(e, { item, cond, team }) {
  const p = pricesFor(e, { item, cond, team });
  return p.retail > 0 ? { id: p.rec?.id || '', min: p.retailMin || p.retail, max: p.retail } : null;
}

// ---------------------------------------------------------------------------------------------
// Partners, investors and capital accounts
// ---------------------------------------------------------------------------------------------

export function savePerson(e, t) {
  assert(String(t.name || '').trim(), 'Name is required');
  assert(['partner', 'investor'].includes(t.kind), 'Partner or investor?');
  let email = String(t.email || '').trim();
  assert(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'E-mail address looks wrong');
  assert(!t.of || (t.kind !== 'partner' && byId(e.investors, t.of)?.kind === 'partner'), 'Choose the partner this account belongs to');
  assert(!t.group || GROUPS[t.group], 'Choose the group');
  let rec = { name: t.name.trim(), phone: String(t.phone || '').trim(), kind: t.kind, note: String(t.note || '').trim(), email, ...(t.mailOff || (t.id && byId(e.investors, t.id)?.mailOff) ? { mailOff: !!t.mailOff } : {}), ...(t.kind !== 'partner' && (t.group || t.of) ? { group: t.of ? 'partner' : t.group, of: t.of || '' } : {}) };
  if (t.id) {
    let p = byId(e.investors, t.id);
    assert(p, 'Not found');
    Object.assign(p, rec);
    return p.id;
  }
  let id = newId(t.kind === 'partner' ? 'P' : 'I');
  e.investors.push({ id, ...rec, terms: [] });
  return id;
}

/** Agreed profit share of an outside investor from a period on (older terms stay as history). */
export function setInvestorTerms(e, t, by) {
  let p = byId(e.investors, t.id);
  assert(p && p.kind !== 'partner', 'Choose an investor');
  assert(PERIOD_RE.test(t.from || ''), 'Choose the period it starts from');
  assert(['hand', 'items', 'pct_profit', 'capital_days'].includes(t.method), 'Choose how the share is worked out');
  let pct = t.method === 'hand' ? 0 : +t.pct;
  assert(t.method === 'hand' || (pct > 0 && pct < 100), 'Share must be between 0 and 100 %');
  assert(!(e.shares || []).some((x) => x.who === t.id && x.status === 'closed' && x.period >= t.from), 'A share of this or a later month is closed already. Start from the next month');
  p.terms = [...(p.terms || []).filter((x) => x.from !== t.from), { from: t.from, method: t.method, pct, ...(['items', 'hand'].includes(t.method) ? { every: t.every === 'week' ? 'week' : 'month' } : {}), note: String(t.note || '').trim(), by: by || '', at: new Date().toISOString() }].sort((a, b) =>
    a.from.localeCompare(b.from)
  );
  return p.id;
}

/** Partners' profit split (must add up to 100 %) from a period on. */
export function setProfitSplit(e, t, by) {
  assert(PERIOD_RE.test(t.from || ''), 'Choose the period it starts from');
  let shares = Object.fromEntries(Object.entries(t.shares || {}).map(([k, v]) => [k, +v || 0]));
  let total = Object.values(shares).reduce((a, v) => a + v, 0);
  assert(Math.abs(total - 100) < 0.01, `The split must add up to 100 % (now ${total} %)`);
  assert(!(e.closings || []).some((c) => c.status === 'closed' && c.id >= t.from), 'A closed month uses this split — re-open it first or start from a later period');
  e.settings.profitSplits = [...(e.settings.profitSplits || []).filter((x) => x.from !== t.from), { from: t.from, shares, by: by || '', at: new Date().toISOString(), note: String(t.note || '').trim() }].sort(
    (a, b) => a.from.localeCompare(b.from)
  );
}

/** Capital introduced / withdrawn, drawings, profit paid out. */
export function addCapitalEntry(e, t) {
  let p = byId(e.investors, t.who);
  assert(p, 'Choose the partner or investor');
  assert(CAPITAL_KINDS[t.kind] && CAPITAL_KINDS[t.kind].cash, 'Choose the entry type');
  let amount = +t.amount;
  assert(amount > 0, 'Enter the amount');
  assert(t.date, 'Date is required');
  if (t.kind === 'profit_paid') {
    let eng = createEngine(e);
    assert(amount <= eng.capBalance(p.id) + 0.5, `Only ${Math.round(eng.capBalance(p.id))} is in ${p.name}'s account`);
  }
  // a partner's own accounts ("Momi card") may go below zero, like his drawings
  if (t.kind === 'withdrawn' && createEngine(e).groupOf(p) !== 'partner') {
    let eng = createEngine(e);
    assert(amount <= eng.capBalance(p.id) + 0.5, `${p.name}'s balance is only ${Math.round(eng.capBalance(p.id))}`);
  }
  let id = nextDocNo(e, 'CAP', t.date);
  (e.capital ||= []).push({
    id,
    date: t.date,
    who: p.id,
    kind: t.kind,
    amount,
    ...payVia(e, { acct: t.acct, mode: t.mode || 'Bank' }),
    remark: String(t.remark || '').trim(),
    ...(t.share ? { share: t.share } : {}),
    ...(t.forMonth ? { forMonth: t.forMonth } : {}),
    ...(t.fromExpense ? { fromExpense: t.fromExpense } : {}),
    ...(t.noMail ? { noMail: true } : {}), // "Do not send this time"
    status: 'ok',
  });
  return id;
}

/** Correct the amount, the date, how it was paid or the remark of an entry. The number and the person stay; the old values are in the log. */
export function editCapital(e, t) {
  let x = byId(e.capital, t.id);
  assert(x && x.status !== 'cancelled', 'Entry not found or already void');
  assert(!x.closing && !x.share && !x.forMonth, 'This is the profit of a closed period. Open that period again instead');
  assert(!x.opening, 'This belongs to the opening position. It is changed in Sheet & opening');
  assert(!x.pair, 'This was moved between two accounts. Cancel it and move it again');
  assert(CAPITAL_KINDS[x.kind]?.cash, 'This entry cannot be changed');
  let amount = +t.amount;
  assert(amount > 0, 'Enter the amount');
  assert(t.date && t.date <= TODAY, 'Choose the date (not in the future)');
  reasonOk(t.reason);
  let via = payVia(e, { acct: t.acct, mode: t.mode || x.mode });
  let remark = String(t.remark ?? x.remark ?? '').trim();
  assert(Math.abs(amount - x.amount) > 0.004 || t.date !== x.date || via.acct !== x.acct || via.mode !== x.mode || remark !== (x.remark || ''), 'Nothing is changed');
  let p = byId(e.investors, x.who);
  let eng = createEngine({ ...e, capital: e.capital.filter((y) => y !== x) });
  if (x.kind === 'withdrawn' && eng.groupOf(p) !== 'partner') assert(amount <= eng.capBalance(p.id) + 0.5, `${p.name}'s balance is only ${Math.round(eng.capBalance(p.id))}`);
  if (x.kind === 'introduced' && eng.groupOf(p) !== 'partner') assert(eng.capBalance(p.id) + amount > -0.5, `${p.name} has taken out more than this`);
  Object.assign(x, { amount, date: t.date, ...via, remark, edits: (x.edits || 0) + 1, lastReason: String(t.reason).trim() });
  if (t.noMail) x.noMail = true;
  else delete x.noMail;
  return x.id;
}

/** Money moved between our own accounts: cash put into the bank, cash taken out, bank to bank. */
export function addTransfer(e, t, user) {
  let from = byId(e.accounts, t.from);
  let to = byId(e.accounts, t.to);
  assert(from && !from.closed && from.kind !== 'upi', 'Choose the account the money leaves');
  assert(to && !to.closed && to.kind !== 'upi', 'Choose the account the money goes into');
  assert(from.id !== to.id, 'Choose two different accounts');
  assert(+t.amount > 0, 'Enter the amount');
  assert(t.date && t.date <= TODAY, 'Choose the date (not in the future)');
  let id = nextDocNo(e, 'TR', t.date);
  (e.transfers ||= []).push({ id, date: t.date, from: from.id, to: to.id, amount: r2(+t.amount), ref: String(t.ref || '').trim(), note: String(t.note || '').trim(), by: user?.name || '', status: 'ok' });
  return id;
}

export function voidTransfer(e, t) {
  let x = byId(e.transfers, t.id);
  assert(x && x.status !== 'cancelled', 'Not found or already cancelled');
  reasonOk(t.reason);
  Object.assign(x, { status: 'cancelled', cancelReason: String(t.reason).trim() });
  return x.id;
}

const shareId = (who, key) => `SH-${who}-${key}`;
const shareRec = (e, who, key) => {
  let id = shareId(who, key);
  let rec = byId(e.shares, id);
  if (!rec) (e.shares ||= []).push((rec = { id, who, key, period: key.slice(0, 7), status: 'open' }));
  return rec;
};
/** Before closing: the owner corrects the expenses of the items, or types the share himself, as an amount (`fixed`) or as a % (`pct`) of the profit or, with `pctOf: 'money'`, of the money put in. Empty = worked out again. */
export function setShare(e, { who, key, expenses, fixed, pct, pctOf, note }) {
  let p = byId(e.investors, who);
  assert(p, 'Investor not found');
  assert(/^\d{4}-\d{2}(-W\d)?$/.test(key || ''), 'Choose the period');
  assert(byId(e.shares, shareId(who, key))?.status !== 'closed', 'This period is closed already');
  let num = (v) => (v === '' || v == null ? null : r2(+v));
  assert(num(expenses) == null || num(expenses) >= 0, 'Expenses cannot be below zero');
  assert(num(fixed) == null || num(fixed) >= 0, 'The share cannot be below zero');
  assert(num(pct) == null || (num(pct) >= 0 && num(pct) <= 100), 'The % must be between 0 and 100');
  // Where a fixed % is agreed, a share typed by hand needs a word why.
  let agreed = (p.terms || []).filter((t) => t.from <= key.slice(0, 7)).at(-1);
  let hand = num(fixed) != null || num(pct) != null;
  assert(!hand || !agreed || agreed.method === 'hand' || String(note || '').trim().length >= 3, 'Write a note why the share is entered by hand');
  Object.assign(shareRec(e, who, key), { expenses: num(expenses), fixed: num(fixed), handPct: num(fixed) != null ? null : num(pct), pctOf: pctOf === 'money' ? 'money' : 'profit', note: String(note || '').trim() });
  return shareId(who, key);
}
/** "Pay profit" / "Pay commission" on the page of an investor: an expense with the name. The owner types the amount himself. */
export function payInvestor(e, { who, cat = 'Investor profit', amount, date, acct, mode, remark, noMail }) {
  let p = byId(e.investors, who);
  assert(p, 'Choose the partner or investor');
  assert(INVESTOR_CATS.includes(cat), 'Profit or commission?');
  assert(+amount > 0, 'Type the amount');
  assert(!date || date <= TODAY, 'The payment date is in the future');
  return addExpense(e, { cat, who, amount: +amount, date: date || TODAY, acct, mode, remarks: remark, noMail, byAdmin: true });
}

/** Closes one period of an investor: his share is written to his account and stays as it is. */
export function closeShare(e, { who, key, closing = '' }, by, eng = createEngine(e)) {
  let x = eng.shareOf(who, key);
  assert(!x.closed, 'This period is closed already');
  assert(x.to < TODAY, `This period ends on ${x.to.split('-').reverse().join('-')}. Close it after that day`);
  assert(!x.waiting, `${x.p.name}: type the profit share first, the amount or the % (0 if there is none)`);
  assert(x.pct > 0 || x.method === 'hand', 'No profit share is agreed for this investor yet');
  let rec = shareRec(e, who, key);
  let entry = '';
  if (x.share > 0) {
    entry = nextDocNo(e, 'CAP', x.to);
    (e.capital ||= []).push({ id: entry, date: x.to, who, kind: 'profit_credit', amount: x.share, mode: '', remark: `Profit share ${key} · ${x.how}`, share: rec.id, ...(closing ? { closing } : {}), status: 'ok' });
  }
  Object.assign(rec, { status: 'closed', closing, amount: x.share, pct: x.pct, how: x.how, method: x.method, profit: x.profit ?? null, expenses: x.expenses, items: x.items.map(({ sale, pb, ...i }) => ({ ...i, sale, pb })), from: x.from, to: x.to, entry, closedAt: new Date().toISOString(), by: by || '' });
  return entry;
}
/** Opens a closed period of an investor again, as long as nothing is paid of it. */
export function reopenShare(e, { id, reason }) {
  let rec = byId(e.shares, id);
  assert(rec?.status === 'closed', 'This period is not closed');
  assert(!rec.closing, `This was closed together with the month ${rec.closing} — open that month again instead`);
  reasonOk(reason);
  assert(!(e.capital || []).some((x) => x.share === id && x.kind === 'profit_paid' && x.status !== 'cancelled'), 'A part is paid already. Void that payment first');
  let c = byId(e.capital, rec.entry);
  if (c) Object.assign(c, { status: 'cancelled', cancelReason: `Period opened again: ${String(reason).trim()}` });
  Object.assign(rec, { status: 'open', amount: null, entry: '' });
  return id;
}
/** "Mark paid": the share of a closed period leaves an account and the investor's balance goes down by it. */
export function payShare(e, { id, amount, date, acct, mode, remark, noMail }) {
  let rec = byId(e.shares, id);
  assert(rec?.status === 'closed', 'Close this period first, then pay it');
  let x = createEngine(e).shareOf(rec.who, rec.key);
  let a = +amount || x.toPay;
  assert(x.toPay > 0.5, 'Nothing is open on this share');
  assert(a <= x.toPay + 0.5, `Only ${inr(x.toPay)} is open on this share`);
  return addCapitalEntry(e, { who: rec.who, kind: 'profit_paid', amount: a, date: date || TODAY, acct, mode, share: id, noMail, remark: remark || `Profit share ${rec.key}` });
}
/** "Mark paid" for a partner's share of a closed month. */
export function payPartner(e, { who, period, amount, date, acct, mode, remark, noMail }) {
  assert((e.closings || []).some((c) => c.id === period && c.status === 'closed'), 'Close the month first, then its profit can be paid');
  let r = createEngine(e).monthProfit(period).partners.find((x) => x.p.id === who);
  assert(r && r.toPay > 0.5, 'Nothing is open for this month');
  let a = +amount || r.toPay;
  assert(a <= r.toPay + 0.5, `Only ${inr(r.toPay)} is open for this month`);
  return addCapitalEntry(e, { who, kind: 'profit_paid', amount: a, date: date || TODAY, acct, mode, forMonth: period, noMail, remark: remark || `Profit of ${period}` });
}
/** From one capital account to another ("Momi card" → "Momi"). No cash moves. */
export function moveCapital(e, { from, to, amount, date, remark }) {
  let [a, b] = [byId(e.investors, from), byId(e.investors, to)];
  assert(a && b, 'Choose both accounts');
  assert(a !== b, 'Choose two different accounts');
  let v = r2(+amount);
  assert(v > 0, 'Enter the amount');
  let day = date || TODAY;
  assert(day <= TODAY, 'The date is in the future');
  let pair = newId('MV');
  let base = { date: day, amount: v, mode: '', pair, status: 'ok' };
  let note = String(remark || '').trim();
  let id = nextDocNo(e, 'CAP', day);
  (e.capital ||= []).push({ id, ...base, who: a.id, kind: 'moved_out', remark: `To ${b.name}${note ? ` · ${note}` : ''}` });
  e.capital.push({ id: nextDocNo(e, 'CAP', day), ...base, who: b.id, kind: 'moved_in', remark: `From ${a.name}${note ? ` · ${note}` : ''}` });
  return id;
}
/** Money that went out was for a partner, not for the business: the same amount, date and account, only the type changes. */
export function expenseToDrawing(e, { id, who, reason }) {
  let x = byId(e.expenses, id);
  assert(x && (!x.status || x.status === 'ok'), 'Expense not found');
  assert(byId(e.investors, who)?.kind === 'partner', 'Choose the partner');
  reasonOk(reason);
  let cap = nextDocNo(e, 'CAP', x.date);
  (e.capital ||= []).push({ id: cap, date: x.date, who, kind: 'drawings', amount: x.amount, mode: x.mode, acct: x.acct || '', remark: [x.desc, x.remarks].filter(Boolean).join(' · '), fromExpense: x.id, status: 'ok', ...(x.enteredBy ? { enteredBy: x.enteredBy, enteredAt: x.enteredAt } : {}) });
  Object.assign(x, { status: 'cancelled', movedTo: cap, cancelReason: `Changed to partner drawing ${cap}: ${String(reason).trim()}` });
  return cap;
}
/** Which investors' money paid a purchase bill (also on a saved bill). */
export function setFund(e, { id, fund, reason }) {
  let pb = byId(e.purchases, id);
  assert(pb && pb.status !== 'cancelled', 'Bill not found');
  reasonOk(reason);
  let sold = pb.lines.some((u) => byId(e.units, u)?.status === 'sold');
  let done = (e.shares || []).some((s) => s.status === 'closed' && (s.items || []).some((i) => i.pb === id));
  assert(!(sold && done), 'The profit of an item of this bill is shared already. Open that period again first');
  let next = checkFund(e, fund, pb.total);
  if (next.length) pb.fund = next;
  else delete pb.fund;
  return id;
}
/** The old balance of a dealer or seller, item by item. The total stays what it is, so no money changes. */
export function setOpeningLines(e, { contact, lines }) {
  let k = byId(e.contacts, contact);
  assert(k && +k.opening, 'This person has no old balance');
  let total = Math.abs(+k.opening);
  let used = new Set(e.pay.filter((p) => p.doc === openDoc(k.id) && p.line && p.status !== 'cancelled').map((p) => p.line));
  let out = (lines || [])
    .filter((l) => String(l.what || '').trim() || +l.amount)
    .map((l) => ({ id: l.id || newId('OL'), what: String(l.what || '').trim(), bill: String(l.bill || '').trim(), date: l.date || '', amount: r2(+l.amount) }));
  out.forEach((l) => {
    assert(l.what, 'Write the item of every line');
    assert(l.amount > 0, `${l.what}: enter the amount`);
    assert(!l.date || l.date < e.settings.openingDate, `${l.what}: the sale date is before the books began (${e.settings.openingDate.split('-').reverse().join('-')})`);
  });
  let sum = r2(out.reduce((a, l) => a + l.amount, 0));
  assert(sum <= total + 0.5, `The lines are ${inr(sum)}, but the old balance is ${inr(total)}`);
  for (let id of used) assert(out.some((l) => l.id === id), 'A receipt is written on one of these lines, so that line must stay');
  let paid = {};
  for (let p of e.pay) if (p.doc === openDoc(k.id) && p.line && p.status !== 'cancelled') paid[p.line] = (paid[p.line] || 0) + p.amount;
  out.forEach((l) => assert(l.amount >= (paid[l.id] || 0) - 0.5, `${l.what}: ${inr(paid[l.id] || 0)} is paid on it already`));
  k.openingLines = out;
  return k.id;
}

/** Freezes a month: profit / loss shares are credited to each partner and investor account. */
export function closeMonth(e, t, by) {
  let eng = createEngine(e);
  let period = t.period;
  assert(PERIOD_RE.test(period || ''), 'Choose the month');
  assert(period < eng.curPeriod(), 'A month can be closed only after it ends');
  let old = byId(e.closings, period);
  assert(!old || old.status !== 'closed', 'This month is already closed');
  let earlier = eng.months().filter((m) => m < period && !(e.closings || []).some((c) => c.id === m && c.status === 'closed'));
  assert(!t.allowGaps ? !earlier.length : true, `Close ${earlier[0]} first (months are closed in order)`);
  let mp = eng.monthProfit(period);
  let { end } = eng.pRange(period);
  let post = (who, amount, note) => {
    if (!amount) return null;
    let id = nextDocNo(e, 'CAP', end);
    (e.capital ||= []).push({ id, date: end, who, kind: amount > 0 ? 'profit_credit' : 'loss_debit', amount: Math.abs(amount), mode: '', remark: note, closing: period, status: 'ok' });
    return id;
  };
  let ids = [];
  mp.investors.forEach((r) => {
    // shares worked out by item or by week: the ones not closed yet are closed with the month
    if (r.parts.length) return r.parts.filter((x) => !x.closed && !x.waiting).forEach((x) => ids.push(closeShare(e, { who: r.p.id, key: x.key, closing: period }, by, eng)));
    ids.push(post(r.p.id, r.share, `Profit share ${period} · ${r.how}`));
  });
  mp.partners.forEach((r) => ids.push(post(r.p.id, r.share, `${r.share >= 0 ? 'Profit' : 'Loss'} share ${period} · ${r.pct}%`)));
  let rec = {
    id: period,
    period,
    status: 'closed',
    closedAt: new Date().toISOString(),
    by: by || '',
    entries: ids.filter(Boolean),
    figures: {
      turnover: mp.turnover,
      cogs: mp.cogs,
      saleExp: mp.saleExp,
      office: mp.office,
      salaries: mp.salaries,
      net: mp.net,
      investorTotal: mp.investorTotal,
      partnersProfit: mp.partnersProfit,
      shares: Object.fromEntries([...mp.investors.map((r) => [r.p.id, r.share]), ...mp.partners.map((r) => [r.p.id, r.share])]),
      capDays: Object.fromEntries(Object.entries(mp.capDays).map(([k, v]) => [k, v.total])),
      expensesByCat: mp.expensesByCat,
      otherIncome: mp.otherIncome,
    },
  };
  if (old) Object.assign(old, rec, { history: [...(old.history || []), { reopenedAt: old.reopenedAt, reopenReason: old.reopenReason }] });
  else (e.closings ||= []).push(rec);
  return period;
}

/** A damaged unit (from a sales return) is fixed and can be sold again. */
export function markRepaired(e, id) {
  let u = byId(e.units, id);
  assert(u && u.status === 'damaged', 'This unit is not marked damaged');
  u.status = 'in_stock';
  u.repairedOn = TODAY;
}

// ---------------------------------------------------------------------------------------------
// v3 · L. Seller's original bill & documents on purchases / units
// ---------------------------------------------------------------------------------------------
export const DOC_TYPES = {
  aadhaar_front: 'Seller ID (front), Aadhaar',
  aadhaar_back: 'Seller ID (back), Aadhaar',
  pan: 'Seller ID, PAN card',
  other_id: 'Seller ID, other card',
  bill: 'Original bill / invoice',
  warranty: 'Warranty card',
  photo: 'Product photo',
  box: 'Serial / box sticker',
  payment: 'Payment screenshot',
  other: 'Other',
};
/** Type as shown on screens; "Other" shows the name that was typed for it. */
export const docTypeLabel = (d) => (d?.type === 'other' && d.typeName ? d.typeName : DOC_TYPES[d?.type] || 'File');
/** The name of a file: its own name when it was renamed, else its type. */
export const docLabel = (d) => d?.title || docTypeLabel(d);
/** Only these may ever leave the company (shared with a dealer). Seller ID never. */
export const SHAREABLE_DOCS = ['bill', 'warranty', 'photo'];
export const MAX_DOCS_PER_PURCHASE = 15;
export const BILL_STATUS = { received: 'Bill received', pending: 'Seller’s bill not added', none: 'Seller has no bill' };

/** The deal or person a file belongs to: a purchase, a sale, a dealer receipt, or only a customer. */
export const docHome = (d) => (d.pb ? ['pb', d.pb] : d.sale ? ['sale', d.sale] : d.rcpt ? ['rcpt', d.rcpt] : ['contact', d.contact || '']);
/** Whose file it is. */
export const docParty = (e, d) =>
  d.contact || byId(e.purchases, d.pb)?.contact || byId(e.sales, d.sale)?.contact || byId(e.receipts, d.rcpt)?.contact || '';
const liveDocs = (e, d) => {
  let [k, id] = docHome(d);
  return (e.docs || []).filter((x) => x.status !== 'removed' && docHome(x)[0] === k && docHome(x)[1] === id);
};

/** Adds a file to a purchase (or one unit of it), a sale, a receipt or a customer. No money changes, so no approval. */
export function addDocument(e, t, user) {
  let pb = t.pb ? byId(e.purchases, t.pb) : null;
  let sale = t.sale ? byId(e.sales, t.sale) : null;
  let rcpt = t.rcpt ? byId(e.receipts, t.rcpt) : null;
  assert(!t.pb || pb, 'Purchase not found');
  assert(!t.sale || sale, 'Sale not found');
  assert(!t.rcpt || rcpt, 'Receipt not found');
  assert(DOC_TYPES[t.type], 'Choose “What is this?” for the file');
  assert(t.type !== 'other' || t.old || String(t.typeName || '').trim(), 'Type a name for the file marked “Other”');
  assert(t.file?.id, 'Upload the file first');
  let kyc = isKycType(t.type);
  let contact = byId(e.contacts, t.contact || pb?.contact || sale?.contact || rcpt?.contact);
  assert(!kyc || contact, 'Choose whose ID this is');
  assert(kyc || pb || sale || rcpt || contact, 'Choose the bill or the customer this file belongs to');
  if (AADHAAR_TYPES.includes(t.type)) assert(t.file.masked || t.masked, 'Cover the first 8 digits and the QR code before saving an Aadhaar photo');
  if (t.unit) assert(pb?.lines.includes(t.unit), 'That unit is not on this purchase');
  let home = { pb: pb?.id || '', sale: pb ? '' : sale?.id || '', rcpt: pb || sale ? '' : rcpt?.id || '', contact: contact?.id || '' };
  assert(liveDocs(e, home).length < MAX_DOCS_PER_PURCHASE, `${docHome(home)[1] === home.contact ? 'A customer' : 'A deal'} can keep ${MAX_DOCS_PER_PURCHASE} files — remove one first`);
  let o = t.type === 'bill' ? t.original || {} : {};
  let original =
    t.type === 'bill'
      ? {
          shop: String(o.shop || '').trim(),
          billNo: String(o.billNo || '').trim(),
          billDate: o.billDate || '',
          price: +o.price || 0,
          warrantyTill: o.warrantyTill || '',
        }
      : null;
  let id = newId('D');
  (e.docs ||= []).push({
    id,
    pb: home.pb,
    ...(home.sale ? { sale: home.sale } : {}),
    ...(home.rcpt ? { rcpt: home.rcpt } : {}),
    unit: t.unit || '',
    type: t.type,
    ...(t.type === 'other' && t.typeName ? { typeName: String(t.typeName).trim().slice(0, 40) } : {}),
    ...(kyc ? { contact: contact.id, kyc: true, ...(AADHAAR_TYPES.includes(t.type) ? { masked: true } : {}) } : !home.pb && !home.sale && !home.rcpt ? { contact: home.contact } : {}),
    fileId: t.file.id,
    name: t.file.name || '',
    mime: t.file.mime || '',
    size: +t.file.size || 0,
    note: String(t.note || '').trim(),
    original,
    at: new Date().toISOString(),
    by: user?.id || '',
    byName: user?.name || '',
    status: 'ok',
  });
  if (kyc && pb?.kycSkip) pb.kycSkip = { ...pb.kycSkip, addedLater: TODAY };
  let units = kyc || !pb ? [] : (t.unit ? [t.unit] : pb.lines).map((u) => byId(e.units, u)).filter(Boolean);
  if (t.type === 'bill') units.forEach((u) => (u.billStatus = 'received'));
  let till = original?.warrantyTill || (t.type === 'warranty' ? t.warrantyTill : '');
  if (till) units.forEach((u) => (u.warrantyTill = till));
  return id;
}

/**
 * Another answer to "What is this?". `file` replaces the picture (an open Aadhaar photo becomes the covered one).
 * Runs on the server only (POST /documents/:id/type), which also moves ID files into the private folder.
 */
export function changeDocType(e, t, user) {
  let d = byId(e.docs, t.id);
  assert(d && d.status !== 'removed', 'Document not found');
  assert(DOC_TYPES[t.type], 'Choose “What is this?”');
  assert(t.type !== 'other' || String(t.typeName || '').trim(), 'Type a name for the file marked “Other”');
  let was = d.type;
  let party = docParty(e, d);
  if (AADHAAR_TYPES.includes(t.type)) assert(t.file?.masked || d.masked, 'Cover the first 8 digits and the QR code first');
  assert(!isKycType(t.type) || party, 'Choose whose ID this is');
  d.typeHistory = [...(d.typeHistory || []), { at: new Date().toISOString(), by: user?.name || '', from: docLabel(d), to: t.type === 'other' ? t.typeName : DOC_TYPES[t.type] }];
  if (t.file) Object.assign(d, { fileId: t.file.id, name: t.file.name || d.name, mime: t.file.mime || d.mime, size: +t.file.size || d.size });
  d.type = t.type;
  if (t.type === 'other') d.typeName = String(t.typeName).trim().slice(0, 40);
  else delete d.typeName;
  if (isKycType(t.type)) Object.assign(d, { contact: party, kyc: true, unit: '' }, AADHAAR_TYPES.includes(t.type) ? { masked: true } : {});
  else delete d.kyc;
  if (t.type === 'bill') d.original ||= { shop: '', billNo: '', billDate: '', price: 0, warrantyTill: '' };
  // the unit's "original bill" mark follows the files that are really there
  let pb = byId(e.purchases, d.pb);
  if (pb && (was === 'bill' || t.type === 'bill'))
    (d.unit ? [d.unit] : pb.lines).forEach((uid) => {
      let has = (e.docs || []).some((x) => x.status !== 'removed' && x.type === 'bill' && x.pb === d.pb && (!x.unit || x.unit === uid));
      let u = byId(e.units, uid);
      if (u) u.billStatus = has ? 'received' : u.billStatus === 'received' ? 'pending' : u.billStatus;
    });
  return d.id;
}

/** A file gets its own name; an empty name shows the type again. On the server only (POST /documents/:id/edit). */
export function renameDocument(e, { id, title }) {
  let d = byId(e.docs, id);
  assert(d && d.status !== 'removed', 'Document not found');
  let t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  let was = docLabel(d);
  if (t && t !== docTypeLabel(d)) d.title = t;
  else delete d.title;
  return { was, now: docLabel(d) };
}
/** A better photo takes the place of a file. The older file stays with it ("versions"), except an uncovered Aadhaar photo. */
export function replaceDocument(e, { id, file }, user) {
  let d = byId(e.docs, id);
  assert(d && d.status !== 'removed', 'Document not found');
  assert(file?.id, 'Upload the file first');
  if (AADHAAR_TYPES.includes(d.type)) assert(file.masked, 'Cover the first 8 digits and the QR code before saving an Aadhaar photo');
  let open = AADHAAR_TYPES.includes(d.type) && !d.masked;
  let old = { fileId: d.fileId, name: d.name, mime: d.mime, size: d.size, at: d.at, byName: d.byName };
  if (!open) d.versions = [old, ...(d.versions || [])].slice(0, 10);
  Object.assign(d, { fileId: file.id, name: file.name || d.name, mime: file.mime || d.mime, size: +file.size || 0, at: new Date().toISOString(), by: user?.id || '', byName: user?.name || '' }, AADHAAR_TYPES.includes(d.type) ? { masked: true } : {});
  return { drop: open ? old.fileId : '' };
}

/** Removing a file needs an admin (approval flow). The entry is marked removed; an ID file then goes to the Drive bin, other files stay in their folder. */
export function removeDocument(e, t) {
  let d = byId(e.docs, t.id);
  assert(d && d.status !== 'removed', 'Document not found');
  reasonOk(t.reason);
  Object.assign(d, { status: 'removed', removedReason: String(t.reason).trim(), removedAt: new Date().toISOString() });
  let pb = byId(e.purchases, d.pb);
  if (d.type === 'bill' && pb) {
    (d.unit ? [d.unit] : pb.lines).forEach((uid) => {
      let still = (e.docs || []).some((x) => x.status !== 'removed' && x.type === 'bill' && x.pb === d.pb && (!x.unit || x.unit === uid));
      let u = byId(e.units, uid);
      if (u && !still) u.billStatus = 'pending';
    });
  }
  return d.id;
}

/** Bill received / pending / none (seller does not have one) for units. */
export function setBillStatus(e, { units, status, note }) {
  assert(BILL_STATUS[status], 'Choose a bill status');
  (units || []).forEach((id) => {
    let u = byId(e.units, id);
    assert(u, 'Unit not found');
    if (status === 'received') {
      assert(
        (e.docs || []).some((d) => d.status !== 'removed' && d.type === 'bill' && d.pb === u.pb && (!d.unit || d.unit === u.id)),
        `Attach the bill photo for ${u.serial} first`
      );
    }
    u.billStatus = status;
    if (note != null) u.billNote = String(note).trim();
  });
}

// ---------------------------------------------------------------------------------------------
// v3 · M1. Purchase checklist (quality check)
// ---------------------------------------------------------------------------------------------
export const QC_ITEMS = [
  ['working', 'Working'],
  ['cooling', 'Cooling / picture OK'],
  ['remote', 'Remote'],
  ['stand', 'Stand / bracket'],
  ['box', 'Box'],
];
export function saveChecklist(e, { unit, checks, damage, note }, user) {
  let u = byId(e.units, unit);
  assert(u, 'Unit not found');
  u.qc = {
    ...Object.fromEntries(QC_ITEMS.map(([k]) => [k, checks?.[k] === true ? true : checks?.[k] === false ? false : null])),
    damage: String(damage || '').trim(),
    note: String(note || '').trim(),
    at: new Date().toISOString(),
    by: user?.name || '',
  };
}

// ---------------------------------------------------------------------------------------------
// v3 · M3. Stock locations and transfers
// ---------------------------------------------------------------------------------------------
export const DEFAULT_LOCATIONS = ['Office', 'Godown', 'In transit to Chennai', 'With dealer (on approval)', 'Damaged / Repair'];
export const locationsOf = (s) => (s?.locations?.length ? s.locations : DEFAULT_LOCATIONS);
/** Where a unit is: its own location, or what its status implies. */
export const locationOf = (u, s) =>
  u.status === 'at_dealer' ? locationsOf(s)[3] : u.status === 'damaged' ? locationsOf(s)[4] : u.location || locationsOf(s)[0];

export function moveUnits(e, { units, to, date, note }, user) {
  assert(locationsOf(e.settings).includes(to), 'Choose a location');
  assert(units?.length, 'Choose the unit(s) to move');
  units.forEach((id) => {
    let u = byId(e.units, id);
    assert(u && ['in_stock', 'damaged', 'incoming'].includes(u.status), `${u?.serial || id} is not in our stock`);
    let from = locationOf(u, e.settings);
    assert(from !== to, `${u.serial} is already at ${to}`);
    u.location = to;
    u.moves = [...(u.moves || []), { at: date || TODAY, from, to, by: user?.name || '', note: String(note || '').trim() }];
  });
}
export function saveLocations(e, list) {
  let clean = [...new Set((list || []).map((x) => String(x).trim()).filter(Boolean))];
  assert(clean.length >= 2, 'Keep at least two locations');
  e.settings.locations = clean;
}

// ---------------------------------------------------------------------------------------------
// v3 · M4. Repair / service job card — repair cost adds to the unit's cost
// ---------------------------------------------------------------------------------------------
export const JOB_STATUS = ['Pending', 'At shop', 'Done'];
export function saveJob(e, t, user) {
  let u = byId(e.units, t.unit);
  assert(u, 'Choose the unit');
  assert(String(t.problem || '').trim(), 'Write the problem');
  assert(JOB_STATUS.includes(t.status || 'Pending'), 'Choose the status');
  if (t.id) {
    let j = byId(e.jobs, t.id);
    assert(j, 'Job card not found');
    assert(j.status !== 'Done' && j.status !== 'cancelled', 'A finished job card is locked — void it with approval');
    Object.assign(j, { problem: t.problem.trim(), shop: String(t.shop || '').trim(), estimate: +t.estimate || 0, status: t.status || j.status, note: String(t.note || '').trim() });
    if (j.status === 'Done') finishJob(e, j, t, u);
    return j.id;
  }
  let id = nextDocNo(e, 'JC', t.date || TODAY);
  let j = {
    id,
    unit: u.id,
    date: t.date || TODAY,
    problem: t.problem.trim(),
    shop: String(t.shop || '').trim(),
    estimate: +t.estimate || 0,
    status: t.status || 'Pending',
    cost: 0,
    mode: '',
    note: String(t.note || '').trim(),
    by: user?.name || '',
  };
  (e.jobs ||= []).push(j);
  if (['in_stock', 'damaged'].includes(u.status) && locationOf(u, e.settings) !== locationsOf(e.settings)[4]) {
    u.location = locationsOf(e.settings)[4];
    u.moves = [...(u.moves || []), { at: j.date, from: locationOf({ ...u, location: '' }, e.settings), to: u.location, by: user?.name || '', note: `Job card ${id}` }];
  }
  if (j.status === 'Done') finishJob(e, j, t, u);
  return id;
}
function finishJob(e, j, t, u) {
  let cost = +t.cost || 0;
  assert(cost >= 0, 'Cost cannot be negative');
  if (cost > 0) assert(t.acct || ['Cash', 'Bank', 'UPI'].includes(t.mode), 'How was the repair paid? (Cash / Bank / UPI)');
  Object.assign(j, { status: 'Done', cost, ...(cost > 0 ? payVia(e, t) : { mode: '' }), doneOn: t.doneOn || TODAY });
  if (u.status === 'damaged') u.status = 'in_stock';
  if (locationOf(u, e.settings) === locationsOf(e.settings)[4]) {
    u.location = t.backTo && locationsOf(e.settings).includes(t.backTo) ? t.backTo : locationsOf(e.settings)[0];
    u.moves = [...(u.moves || []), { at: j.doneOn, from: locationsOf(e.settings)[4], to: u.location, by: j.by, note: `Repaired · ${j.id}` }];
  }
}
export function voidJob(e, t) {
  let j = byId(e.jobs, t.id);
  assert(j && j.status !== 'cancelled', 'Job card not found');
  reasonOk(t.reason);
  Object.assign(j, { status: 'cancelled', cancelReason: String(t.reason).trim() });
  return j.id;
}

// ---------------------------------------------------------------------------------------------
// v3 · M5. Follow-ups (call seller for bill, remind dealer for payment …)
// ---------------------------------------------------------------------------------------------
export const FOLLOWUP_KINDS = { bill: 'Collect original bill', payment: 'Payment reminder', other: 'Other' };
export function addFollowup(e, t, user) {
  assert(byId(e.contacts, t.party), 'Choose the party');
  assert(FOLLOWUP_KINDS[t.kind], 'Choose what to follow up');
  assert(t.due, 'Choose the due date');
  let id = newId('F');
  (e.followups ||= []).push({
    id,
    party: t.party,
    kind: t.kind,
    unit: t.unit || '',
    doc: t.doc || '',
    note: String(t.note || '').trim() || FOLLOWUP_KINDS[t.kind],
    due: t.due,
    assignee: t.assignee || user?.id || '',
    by: user?.id || '',
    byName: user?.name || '',
    at: new Date().toISOString(),
    status: 'open',
  });
  return id;
}
export function closeFollowup(e, { id, result }, user) {
  let f = byId(e.followups, id);
  assert(f && f.status === 'open', 'Follow-up not found');
  Object.assign(f, { status: 'done', result: String(result || '').trim(), doneAt: new Date().toISOString(), doneBy: user?.name || '' });
}
export function snoozeFollowup(e, { id, due }) {
  let f = byId(e.followups, id);
  assert(f && f.status === 'open', 'Follow-up not found');
  assert(due, 'Choose the new date');
  f.due = due;
}

// ---------------------------------------------------------------------------------------------
// FINAL · 2. Credit note used by mistake: turn it into a sales return
// ---------------------------------------------------------------------------------------------
/** Full credit notes where the unit is still "sold": either a gift / write-off, or a return entered wrongly. */
export const wrongCreditNotes = (e) => {
  let eng = createEngine(e);
  return (e.notes || []).filter((n) => {
    if (n.kind !== 'credit' || n.units?.length || n.status === 'cancelled' || n.checkedPrice) return false;
    let s = byId(e.sales, n.invoice);
    return s && s.status !== 'cancelled' && eng.saleNet(s) <= 0.5 && s.lines.some((l) => !eng.isReturned(s, l));
  });
};
/** The goods did come back: void the credit note and make the sales return (unit to stock, cost and profit reversed). */
export function convertNoteToReturn(e, t) {
  let n = byId(e.notes, t.id);
  assert(n && n.kind === 'credit' && n.status !== 'cancelled' && !n.units?.length, 'Choose a live credit note without returned units');
  let s = byId(e.sales, n.invoice);
  let eng = createEngine(e);
  let units = t.units?.length ? t.units : s.lines.filter((l) => !eng.isReturned(s, l)).map((l) => ({ unit: l.unit, cond: t.cond || 'good' }));
  voidNote(e, { id: n.id, reason: String(t.reason || '').trim() || 'Goods came back — changed to a sales return' });
  let id = createSalesReturn(e, { invoice: s.id, units, reason: t.reason || n.reason, date: t.date || n.date, refund: t.refund || { mode: 'adjust' } });
  Object.assign(byId(e.notes, id), { fromNote: n.id });
  n.replacedBy = id;
  return id;
}
/** The admin confirms the full credit note really is a price reduction. */
export function confirmPriceNote(e, id) {
  let n = byId(e.notes, id);
  assert(n, 'Note not found');
  n.checkedPrice = true;
}

// ---------------------------------------------------------------------------------------------
// FINAL · delete and restore (nothing is ever wiped: the record is hidden with a reason)
// ---------------------------------------------------------------------------------------------
const IN_USE = {
  contacts: (e, id) => e.purchases.some((p) => p.contact === id && p.status !== 'cancelled') || e.sales.some((s) => s.contact === id && s.status !== 'cancelled') || e.pay.some((p) => p.contact === id && p.status !== 'cancelled'),
  items: (e, id) => e.units.some((u) => u.item === id && ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status)),
  staff: () => false,
};
export function deleteRecord(e, { collection, id, reason }, user) {
  assert(['contacts', 'items', 'users', 'proformas'].includes(collection), 'This record is cancelled from its own screen');
  let r = byId(e[collection], id);
  assert(r && !r.deleted, 'Not found or already deleted');
  reasonOk(reason);
  if (collection === 'proformas') {
    assert(!r.invoices?.length && r.status !== 'converted', 'A bill was made from this proforma. It stays in the list');
    assert(!(e.pay || []).some((p) => p.pf === r.id && p.kind === 'in' && !p.type && !p.doc && p.status !== 'cancelled'), 'An advance was received on it. Give the advance back or use it first');
  }
  if (collection === 'contacts') assert(!IN_USE.contacts(e, id), `${r.name} has bills or payments in the book — it cannot be deleted`);
  if (collection === 'items') assert(!IN_USE.items(e, id), `${r.sku} has units in stock — sell or return them first`);
  if (collection === 'users') {
    assert(user && ['owner', 'admin'].includes(user.role), 'Only an admin can delete a login');
    assert(r.id !== user.id, 'You cannot delete your own login');
    assert(user.role === 'owner' || !['owner', 'admin'].includes(r.role), 'Only the super admin can delete an owner / admin login');
    r.active = false;
    assert(e.users.some((u) => u.role === 'owner' && u.active), 'Keep at least one active owner');
  }
  Object.assign(r, { deleted: true, deletedReason: String(reason).trim(), deletedAt: new Date().toISOString(), deletedBy: user?.name || '' });
  if (collection === 'proformas') r.status = 'cancelled';
  return r.name || r.sku || r.id;
}
export function restoreRecord(e, { collection, id }) {
  let r = byId(e[collection], id);
  assert(r?.deleted, 'Not found');
  if (collection === 'users') {
    assert(!e.users.some((u) => u.id !== r.id && !u.deleted && u.username === r.username), `Another login now uses @${r.username} — rename that one first`);
    r.active = true;
  }
  Object.assign(r, { deleted: false, deletedReason: '', deletedAt: '', deletedBy: '' });
  if (collection === 'proformas') r.status = r.sentAt ? 'sent' : 'draft';
  return r.name || r.sku || r.id;
}
/** Records people can still pick: not deleted. */
export const alive = (list) => (list || []).filter((r) => !r.deleted);

// ---------------------------------------------------------------------------------------------
// FINAL · 3d. E-way bill reminder
// ---------------------------------------------------------------------------------------------
/** Consignment above the limit → the app reminds to make an e-way bill (number can be noted). */
export const needsEway = (e, value) => value > (+e.settings.ewayAbove || 50000);
export function setEway(e, { sale, unit, no }) {
  let r = sale ? byId(e.sales, sale) : byId(e.units, unit);
  assert(r, 'Not found');
  let v = String(no || '').replace(/\s/g, '');
  assert(v === 'NA' || /^\d{12}$/.test(v), 'An e-way bill number has 12 digits');
  r.eway = v;
}
