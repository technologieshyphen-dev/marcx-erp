import { DEFAULT_TEAMS } from './access.js';
import { CAPITAL_KINDS } from './capital.js';
import { CATEGORIES, categoryOf, findBySku, makeSku } from './catalog.js';
import { createEngine } from './engine.js';
import { GSTIN_RE, LOGIN_PHONE_RE, MOBILE_RE, TODAY, nextDocNo } from './format.js';
import { DEFAULT_PERIOD_RULES, periodOf, validPeriodRules, validatePeriodRule } from './periods.js';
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
function upsertContact(e, t, n) {
  let r = String(t.phone || '')
    .replace(/\D/g, '')
    .slice(-10);
  assert(MOBILE_RE.test(r), 'Mobile number must be 10 digits starting 6–9');
  assert(String(t.name || '').trim(), 'Name is required');
  if (t.gstin) {
    assert(
      GSTIN_RE.test(t.gstin.toUpperCase()),
      'GSTIN format looks wrong (15 characters, e.g. 32ABCDE1234F1Z5)'
    );
  }
  let i = e.contacts.find((e) => e.phone === r);
  if (t.id && (!i || i.id === t.id)) {
    i = byId(e.contacts, t.id);
  } else if (t.id && i && i.id !== t.id) {
    throw Error('Another contact already uses this mobile number');
  }
  if (n === 'seller' && !(i?.idno || t.idno)) {
    throw Error('Seller Aadhaar / ID number is required (used-goods KYC)');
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
  Object.assign(i, {
    name: t.name.trim(),
    phone: r,
    place: t.place ?? i.place,
    state: t.state || i.state || e.settings.state,
    gstin: (t.gstin ?? i.gstin ?? '').toUpperCase(),
    idno: t.idno ?? i.idno ?? '',
    days: t.days != null && t.days !== '' ? +t.days : i.days,
  });
  if (t.types) {
    i.types = t.types;
  }
  if (n && !i.types.includes(n)) {
    i.types.push(n);
  }
  assert(i.types.length, 'Choose at least one contact type');
  return i.id;
}
export function addItem(e, t) {
  assert(t.cat, 'Choose a category');
  assert(String(t.brand || '').trim(), 'Brand is required');
  assert(String(t.model || '').trim(), 'Model / spec is required');
  let n = String(
    t.sku ||
      makeSku(t, {
        ...e.settings.brandCodes,
      })
  ).trim();
  assert(n, 'SKU is required');
  let r = findBySku(e.items, n);
  assert(!r || r.id === t.id, `SKU ${n} is already used by ${r?.brand} ${r?.model}`);
  let i = categoryOf(t.cat);
  let a = {
    sku: n,
    cat: i.key,
    brand: t.brand.trim(),
    model: t.model.trim(),
    hsn: t.hsn || i.hsn,
    gst: +t.gst || i.gst,
    buy: +t.buy || 0,
    sell: +t.sell || 0,
    legacy: !!t.legacy,
  };
  if (t.id) {
    Object.assign(byId(e.items, t.id), a);
    return t.id;
  }
  let o = newId('IT');
  e.items.push({
    id: o,
    ...a,
  });
  return o;
}
export function importItems(e, t) {
  let n = 0;
  let r = 0;
  t.forEach((t) => {
    if (!t.sku || findBySku(e.items, t.sku)) {
      r++;
      return;
    }
    let i =
      CATEGORIES.find((e) => e.key.toLowerCase() === String(t.cat || '').toLowerCase()) || CATEGORIES[0];
    e.items.push({
      id: newId('IT'),
      sku: t.sku.trim(),
      cat: i.key,
      brand: (t.brand || '').trim(),
      model: (t.model || '').trim(),
      hsn: t.hsn || i.hsn,
      gst: i.gst,
      buy: 0,
      sell: 0,
      legacy: true,
    });
    n++;
  });
  return {
    added: n,
    skipped: r,
  };
}
export function setBrandCode(e, t, n) {
  assert(String(t || '').trim(), 'Brand is required');
  assert(/^[A-Za-z0-9]{1,5}$/.test(n || ''), 'Brand code: 1–5 letters or numbers');
  e.settings.brandCodes = {
    ...(e.settings.brandCodes || {}),
    [t.trim()]: n.toUpperCase(),
  };
}
export function createPurchase(e, t, n) {
  assert(t.date, 'Date is required');
  assert(t.staff, 'Choose the staff member who bought it (needed for targets & incentive)');
  assert(t.lines?.length, 'Add at least one item');
  let r = upsertContact(e, t.seller, 'seller');
  let i = new Set();
  t.lines.forEach((t, n) => {
    let r = String(t.serial || '')
      .trim()
      .toUpperCase();
    assert(r, `Item ${n + 1}: serial / IMEI is required`);
    assert(!i.has(r), `Item ${n + 1}: serial ${r} is entered twice`);
    assert(
      !e.units.some((e) => e.serial.toUpperCase() === r),
      `Serial / IMEI ${r} is already in the system — duplicate refused`
    );
    assert(t.item || (t.brand && t.model), `Item ${n + 1}: choose an SKU or type brand and model`);
    assert(+t.price > 0, `Item ${n + 1}: enter the agreed price`);
    i.add(r);
  });
  let a = t.lines.reduce((e, t) => e + +t.price, 0);
  let o = +t.payNow || 0;
  assert(o >= 0 && o <= a, 'Paid now cannot be more than the bill total');
  let s = nextDocNo(e, 'PB', t.date);
  let c = t.goods === 'received';
  let l = t.lines.map((t) => {
    let t_item = t.item;
    if (!t_item) {
      let r = findBySku(e.items, t.sku || makeSku(t, e.settings.brandCodes));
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
      id: newId('U'),
      item: r.id,
      sku: r.sku,
      cat: r.cat,
      brand: r.brand,
      model: r.model,
      hsn: r.hsn,
      serial: String(t.serial).trim().toUpperCase(),
      cond: t.cond,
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
  if (over.length) {
    assert(
      String(t.rangeReason || '').trim().length >= 4,
      `${over.map((x) => `${x.sku} ₹${x.price} is above the range max ₹${x.max}`).join('; ')} — write the reason (an admin must approve)`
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
    status: c ? 'received' : 'ordered',
    receivedOn: c ? t.date : '',
    notes: t.notes || '',
    by: n,
    ...(checks.length
      ? {
          range: {
            status: over.length ? (t.byAdmin ? 'approved' : 'pending') : 'ok',
            reason: over.length ? String(t.rangeReason).trim() : '',
            over,
            below,
          },
        }
      : {}),
  });
  if (o > 0) {
    e.pay.push({
      id: nextDocNo(e, 'PM', t.date),
      kind: 'out',
      doc: s,
      date: t.date,
      amount: o,
      mode: t.mode,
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
export function recordPayment(e, { kind, doc, amount, mode, ref, date }) {
  amount = Number(amount);
  assert(amount > 0, 'Enter an amount');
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
      ref: ref || '',
    });
  } else {
    let c = byId(e.sales, doc);
    assert(c && c.status !== 'cancelled', 'Invoice not found');
    assert(amount <= s.saleDue(c) + 0.5, 'More than the amount due on this invoice');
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
      ref: ref || '',
    });
  }
  return e.pay.at(-1).id;
}
const checkSaleLines = (e, t, n = []) =>
  t.forEach((t) => {
    let r = byId(e.units, t.unit);
    assert(
      r && (r.status === 'in_stock' || r.status === 'at_dealer' || n.includes(r.id)),
      `${t.unit} is not available to sell`
    );
    assert(+t.price > 0, `${r.brand} ${r.model}: enter the sell price`);
  });
export function createProforma(e, t) {
  assert(t.date, 'Date is required');
  assert(t.lines?.length, 'Pick at least one unit');
  let n = upsertContact(e, t.buyer, t.buyer.type || 'dealer');
  checkSaleLines(e, t.lines);
  let r = {
    date: t.date,
    contact: n,
    tax: t.tax,
    lines: t.lines.map((e) => ({
      unit: e.unit,
      price: +e.price,
    })),
    note: t.note || '',
  };
  if (t.id) {
    let n = byId(e.proformas, t.id);
    assert(n.status === 'draft', 'Converted proformas cannot be edited');
    Object.assign(n, r);
    return n.id;
  }
  let i = nextDocNo(e, 'PF', t.date);
  (e.proformas ||= []).push({
    id: i,
    status: 'draft',
    ...r,
  });
  return i;
}
export function convertProforma(e, t, n, r = TODAY) {
  let i = byId(e.proformas, t);
  assert(i && i.status === 'draft', 'This proforma is already converted or cancelled');
  let a = createSale(
    e,
    {
      date: r,
      buyer: {
        ...byId(e.contacts, i.contact),
      },
      lines: i.lines,
      tax: i.tax,
      exp: 0,
      comm: 0,
      notes: `From ${i.id}`,
    },
    n
  );
  i.status = 'converted';
  i.invoice = a;
  return a;
}
export function createSale(e, t, n) {
  assert(t.date, 'Sale date is required');
  assert(t.lines?.length, 'Pick at least one unit from stock');
  let r = upsertContact(e, t.buyer, t.buyer.type || 'dealer');
  checkSaleLines(e, t.lines);
  let i = nextDocNo(e, t.tax === 'bos' ? 'BOS' : 'INV', t.date);
  let a = {
    id: i,
    date: t.date,
    contact: r,
    lines: t.lines.map((e) => ({
      unit: e.unit,
      price: +e.price,
    })),
    exp: +t.exp || 0,
    comm: +t.comm || 0,
    tax: t.tax,
    status: 'confirmed',
    locked: true,
    shippedOn: '',
    deliveredOn: '',
    by: n,
    notes: t.notes || '',
  };
  let o = a.lines.reduce((e, t) => e + t.price, 0);
  assert((+t.recvNow || 0) <= o, 'Received now cannot be more than the invoice total');
  e.sales.push(a);
  a.lines.forEach((t) => {
    let n = byId(e.units, t.unit);
    n.status = 'sold';
    n.sale = i;
    n.dealer = n.dealer || '';
  });
  if (+t.recvNow > 0) {
    let n = nextDocNo(e, 'PR', t.date);
    e.pay.push({
      id: n,
      rcpt: n,
      kind: 'in',
      doc: i,
      contact: r,
      date: t.date,
      amount: +t.recvNow,
      mode: t.mode,
      ref: t.ref || '',
    });
  }
  if (t.useAdvance !== false) {
    applyAdvance(e, i);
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
export function shipSale(e, t, n = TODAY) {
  let r = byId(e.sales, t);
  assert(r.status === 'confirmed', 'Only confirmed sales can be shipped');
  r.status = 'shipped';
  r.shippedOn = n;
  r.challan = nextDocNo(e, 'DC', n);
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
  let o = nextDocNo(e, t.kind === 'credit' ? 'CN' : 'DN', t.date || TODAY);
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
export function setLineHold(e, t, n, r, i = '') {
  let a = byId(e.sales, t)?.lines.find((e) => e.unit === n);
  assert(a, 'Line not found');
  a.hold = !!r;
  a.holdNote = r ? i : '';
}
export function recordDealerReceipt(e, t) {
  assert(t.contact, 'Choose the dealer');
  let n = +t.amount;
  assert(n > 0, 'Enter the amount received');
  let r = (t.payers || [])
    .filter((e) => String(e.name || '').trim() && +e.amount > 0)
    .map((e) => ({
      name: e.name.trim(),
      amount: +e.amount,
      ref: e.ref || '',
    }));
  if (r.length) {
    assert(
      Math.abs(r.reduce((e, t) => e + t.amount, 0) - n) < 1,
      'Payer amounts must add up to the receipt total'
    );
  }
  let i = createEngine(e);
  let a = i
    .sales()
    .filter((e) => e.contact === t.contact && i.saleDue(e) > 0)
    .sort((e, t) => e.date.localeCompare(t.date));
  let o = t.date || TODAY;
  let s = nextDocNo(e, 'PR', o);
  let c = n;
  let l = [];
  if (t.alloc === 'manual') {
    Object.entries(t.manual || {}).forEach(([e, t]) => {
      t = Number(t);
      if (!t) {
        return;
      }
      let n = a.find((t) => t.id === e);
      assert(n, `${e} has nothing due`);
      assert(t <= i.saleDue(n) + 0.5, `${e}: more than the amount due`);
      l.push({
        doc: e,
        amount: t,
      });
      c -= t;
    });
    assert(c >= -0.5, 'Allocated more than the amount received');
  } else {
    a.forEach((e) => {
      if (c <= 0) {
        return;
      }
      let t = Math.max(0, i.saleDue(e) - i.holdOf(e));
      let n = Math.min(c, t);
      if (n > 0) {
        l.push({
          doc: e.id,
          amount: n,
        });
        c -= n;
      }
    });
  }
  l.forEach((n, i) =>
    e.pay.push({
      id: s + (i ? `-${i + 1}` : ''),
      rcpt: s,
      kind: 'in',
      doc: n.doc,
      contact: t.contact,
      date: o,
      amount: n.amount,
      mode: t.mode,
      ref: t.ref || '',
      payers: r,
    })
  );
  if (c > 0.5) {
    e.pay.push({
      id: `${s}-ADV`,
      rcpt: s,
      kind: 'in',
      doc: '',
      contact: t.contact,
      date: o,
      amount: c,
      mode: t.mode,
      ref: 'Advance (not allocated)',
      payers: r,
    });
  }
  (e.receipts ||= []).push({
    id: s,
    date: o,
    contact: t.contact,
    amount: n,
    mode: t.mode,
    alloc: t.alloc || 'fifo',
    payers: r,
    note: t.note || '',
  });
  return s;
}
export function sendToDealer(e, t, n, r = TODAY) {
  let i = byId(e.units, t);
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
  assert(+t.amount > 0, 'Enter the amount');
  let n = newId('E');
  let limit = +e.settings.expenseLimit || 0;
  // Above the limit, an expense by anyone but an admin waits for approval before it counts.
  let pending = limit > 0 && +t.amount > limit && !t.byAdmin;
  e.expenses.push({
    id: n,
    date: t.date,
    cat: t.cat,
    desc: (t.desc || '').trim() || t.cat,
    mode: t.mode,
    amount: +t.amount,
    exclude: !!t.exclude,
    remarks: (t.remarks || '').trim(),
    periodOverride: checkPeriodOverride(e, t.periodOverride),
    spentBy: t.spentBy || '',
    bill: t.bill || null,
    status: pending ? 'pending' : 'ok',
  });
  return n;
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
    mode: t.mode || 'Cash',
  });
  return n;
}
export function addCreditReturn(e, t, n, r = TODAY) {
  let i = byId(e.credits, t);
  assert(i, 'Credit not found');
  let a = i.amount - i.returns.reduce((e, t) => e + t.amount, 0);
  assert(Number(n) > 0 && Number(n) <= a, `Enter up to ${a}`);
  i.returns.push({
    date: r,
    amount: Number(n),
    mode: 'Cash',
  });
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
    mode: t.mode || 'Cash',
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
    mode: t.mode || 'Bank',
  });
  return o;
}
export function saveStaff(e, t) {
  assert(String(t.name || '').trim(), 'Name is required');
  assert(MOBILE_RE.test(t.phone || ''), 'Mobile number must be 10 digits starting 6–9');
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
  let i = {
    name: t.name.trim(),
    phone: t.phone,
    designation: (t.designation || '').trim(),
    joined: t.joined || TODAY,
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
export function deleteLeave(e, t) {
  e.leaves = (e.leaves || []).filter((e) => e.id !== t);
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
  }
  let n = ['minCash', 'stockDays', 'pendDays', 'recvDays', 'shipDays', 'sellerDays', 'opening', 'paidLeave', 'expenseLimit', 'billRequiredAbove'];
  if (Array.isArray(t.locations)) {
    t.locations = [...new Set(t.locations.map((x) => String(x).trim()).filter(Boolean))];
    assert(t.locations.length >= 5, 'Keep at least 5 stock locations (the 4th is “with dealer”, the 5th “damaged / repair”)');
  }
  let r = {
    ...t,
    gstin: String(t.gstin || '').toUpperCase(),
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
  assert(!e.users.some((e) => e.username === i && e.id !== t.id), 'This username is taken');
  assert(
    !t.phone || !e.users.some((e) => e.phone === t.phone && e.id !== t.id),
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
    assert(t.team, 'Choose the team (it decides which price list this staff member sees)');
  }
  if (e.settings.twoStep && ['owner', 'admin', 'accountant'].includes(t.role)) {
    assert(String(t.email || '').trim(), 'Owners and accountants need an e-mail — their sign-in code is sent there');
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
    assert(t.investorId, 'Link this login to an investor (for their statement)');
  }
  let a = {
    name: t.name.trim(),
    username: i,
    email: (t.email || '').trim(),
    phone: t.phone || '',
    role: t.role,
    staffId: t.role === 'staff' ? t.staffId : '',
    investorId: t.role === 'investor' ? t.investorId : '',
    team: ['staff', 'ops', 'admin', 'owner'].includes(t.role) ? t.team || '' : '',
    active: t.active !== false,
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
    Object.assign(i, a);
    if (n) {
      i.pass = n;
    }
    assert(
      e.users.some((e) => e.role === 'owner' && e.active),
      'Keep at least one active owner'
    );
    return i.id;
  }
  assert(n, 'Set a password');
  let o = newId('USR');
  e.users.push({
    id: o,
    ...a,
    pass: n,
    createdAt: new Date().toISOString(),
    lastLogin: '',
  });
  return o;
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
  let amount = s.lines.filter((l) => lines.some((x) => x.unit === l.unit)).reduce((a, l) => a + l.price, 0);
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
      mode: t.refund.mode,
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
      mode: t.refund.mode,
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
export function applyAdvance(e, invoiceId) {
  let s = byId(e.sales, invoiceId);
  if (!s || s.status === 'cancelled') return 0;
  let eng = createEngine(e);
  let due = eng.saleDue(s);
  let used = 0;
  let adv = e.pay
    .filter((p) => p.kind === 'in' && !p.doc && p.contact === s.contact && p.status !== 'cancelled' && !p.type)
    .sort((a, b) => a.date.localeCompare(b.date));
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
  assert(toBos !== (s.tax === 'bos'), toBos ? 'It is already a bill of supply' : 'It is already a tax invoice');
  assert(
    !(e.notes || []).some((n) => n.invoice === s.id && n.status !== 'cancelled'),
    'Void the credit/debit notes and returns on this invoice first'
  );
  let nid = nextDocNo(e, toBos ? 'BOS' : 'INV', s.date);
  let copy = structuredClone(s);
  e.sales.push({ ...copy, id: nid, tax: t.tax, replaces: s.id, notes: `${copy.notes ? `${copy.notes} · ` : ''}Re-issued from ${s.id}` });
  s.lines.forEach((l) => {
    let u = byId(e.units, l.unit);
    if (u && u.sale === s.id) u.sale = nid;
  });
  e.pay.filter((p) => p.doc === s.id).forEach((p) => Object.assign(p, { doc: nid, movedFrom: s.id }));
  Object.assign(s, { status: 'cancelled', cancelReason: `${String(t.reason).trim()} · re-issued as ${nid}`, replacedBy: nid });
  return nid;
}

/** Correct a purchase bill: agreed prices, date, notes. */
export function editPurchase(e, t) {
  let pb = byId(e.purchases, t.id);
  assert(pb && pb.status !== 'cancelled', 'Bill not found');
  reasonOk(t.reason);
  let before = { date: pb.date, notes: pb.notes, prices: pb.lines.map((u) => byId(e.units, u).price) };
  (t.lines || []).forEach((l) => {
    assert(pb.lines.includes(l.unit), 'That unit is not on this bill');
    assert(+l.price > 0, 'Price must be more than zero');
    byId(e.units, l.unit).price = +l.price;
  });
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
  assert(+t.amount > 0, 'Enter the amount');
  x.history = [...(x.history || []), { at: new Date().toISOString(), date: x.date, cat: x.cat, desc: x.desc, amount: x.amount, mode: x.mode }];
  Object.assign(x, {
    date: t.date || x.date,
    cat: t.cat || x.cat,
    desc: (t.desc ?? x.desc).trim() || x.cat,
    amount: +t.amount,
    mode: t.mode || x.mode,
  });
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
  reasonOk(t.reason);
  Object.assign(x, { status: 'cancelled', cancelReason: String(t.reason).trim() });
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
  Object.assign(c, { status: 'reopened', reopenedAt: new Date().toISOString(), reopenReason: String(t.reason).trim() });
  return c.id;
}

/** Entries made through Claude (MCP) wait as drafts; confirming runs the real action. */
export const DRAFT_ACTIONS = {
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

/** The range that applies: one assigned to this staff member, else the team's, matching condition first. */
export function rangeFor(e, { item, cond, team, staffId }) {
  let rows = (e.priceList || []).filter((r) => r.item === item && !r.hidden && r.status !== 'cancelled');
  let pick = (list) => list.find((r) => r.cond === cond) || list.find((r) => !r.cond);
  return (staffId && pick(rows.filter((r) => r.staff === staffId))) || (team && pick(rows.filter((r) => !r.staff && r.team === team))) || null;
}

export function savePriceRange(e, t, by) {
  let item = byId(e.items, t.item);
  assert(item, 'Pick the item (SKU) first');
  assert(teamsIn(e).some((x) => x.id === t.team), 'Choose the team');
  let min = +t.min;
  let max = +t.max;
  assert(min > 0 && max > 0, 'Enter both the minimum and maximum buy price');
  assert(min <= max, 'Minimum cannot be more than maximum');
  let dup = (e.priceList ||= []).find(
    (r) => r.id !== t.id && r.item === item.id && r.team === t.team && (r.cond || '') === (t.cond || '') && (r.staff || '') === (t.staff || '') && r.status !== 'cancelled'
  );
  assert(!dup, `This team already has a ${t.cond || 'any condition'} range for ${item.sku} — edit that one`);
  let rec = {
    item: item.id,
    sku: item.sku,
    name: `${item.brand} ${item.model}`,
    team: t.team,
    staff: t.staff || '',
    cond: t.cond || '',
    min,
    max,
    notes: String(t.notes || '').trim(),
    from: t.from || TODAY,
    by: by || '',
    updatedAt: new Date().toISOString(),
    hidden: !!t.hidden,
  };
  if (t.id) {
    let r = byId(e.priceList, t.id);
    assert(r, 'Range not found');
    r.history = [...(r.history || []), { min: r.min, max: r.max, from: r.from, by: r.by, at: r.updatedAt }];
    Object.assign(r, rec);
    return r.id;
  }
  let id = newId('PL');
  e.priceList.push({ id, ...rec });
  return id;
}

export function setRangeHidden(e, id, hidden) {
  let r = byId(e.priceList, id);
  assert(r, 'Range not found');
  r.hidden = !!hidden;
}

/** Copy one team's list to another, adjusting prices by a percentage. Existing rows are updated or skipped. */
export function copyPriceList(e, { from, to, pct = 0, overwrite = false }, by) {
  assert(from && to && from !== to, 'Choose two different teams');
  let f = 1 + (+pct || 0) / 100;
  let round = (v) => Math.round((v * f) / 100) * 100;
  let added = 0;
  let updated = 0;
  let skipped = 0;
  (e.priceList || [])
    .filter((r) => r.team === from && !r.staff && r.status !== 'cancelled')
    .forEach((r) => {
      let ex = e.priceList.find((x) => x.team === to && !x.staff && x.item === r.item && (x.cond || '') === (r.cond || '') && x.status !== 'cancelled');
      if (ex && !overwrite) return skipped++;
      savePriceRange(e, { ...r, id: ex?.id, team: to, min: round(r.min), max: round(r.max), from: TODAY, staff: '' }, by);
      ex ? updated++ : added++;
    });
  return { added, updated, skipped };
}

/** Bulk import rows { sku, condition, min, max, notes, team? } into a team. */
export function importPriceList(e, rows, team, by) {
  let added = 0;
  let errors = [];
  rows.forEach((r, i) => {
    try {
      let item = findBySku(e.items, String(r.sku || '').trim());
      assert(item, `SKU ${r.sku} not in the item master`);
      let t = r.team ? teamsIn(e).find((x) => x.id === r.team || x.name.toLowerCase() === String(r.team).toLowerCase())?.id : team;
      let cond = String(r.condition || r.cond || '').trim();
      let ex = (e.priceList || []).find((x) => x.team === t && !x.staff && x.item === item.id && (x.cond || '') === cond && x.status !== 'cancelled');
      savePriceRange(e, { id: ex?.id, item: item.id, team: t, cond, min: r.min, max: r.max, notes: r.notes || '', from: r.from || TODAY }, by);
      added++;
    } catch (err) {
      errors.push(`Row ${i + 2}: ${err.message}`);
    }
  });
  return { added, errors };
}

// ---------------------------------------------------------------------------------------------
// Partners, investors and capital accounts
// ---------------------------------------------------------------------------------------------

export function savePerson(e, t) {
  assert(String(t.name || '').trim(), 'Name is required');
  assert(['partner', 'investor'].includes(t.kind), 'Partner or investor?');
  let rec = { name: t.name.trim(), phone: String(t.phone || '').trim(), kind: t.kind, note: String(t.note || '').trim() };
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
  assert(['pct_profit', 'capital_days'].includes(t.method), 'Choose how the share is worked out');
  let pct = +t.pct;
  assert(pct > 0 && pct < 100, 'Share must be between 0 and 100 %');
  p.terms = [...(p.terms || []).filter((x) => x.from !== t.from), { from: t.from, method: t.method, pct, note: String(t.note || '').trim(), by: by || '', at: new Date().toISOString() }].sort((a, b) =>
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
  if (t.kind === 'withdrawn' && p.kind !== 'partner') {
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
    mode: t.mode || 'Bank',
    remark: String(t.remark || '').trim(),
    status: 'ok',
  });
  return id;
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
  mp.investors.forEach((r) => ids.push(post(r.p.id, r.share, `Profit share ${period} · ${r.how}`)));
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
  bill: 'Original purchase bill',
  warranty: 'Warranty card',
  seller_id: 'Seller ID (Aadhaar / other)',
  photo: 'Product photo / condition',
  box: 'Box / serial sticker',
  other: 'Other',
};
/** Only these may ever leave the company (shared with a dealer). Seller ID never. */
export const SHAREABLE_DOCS = ['bill', 'warranty', 'photo', 'box'];
export const MAX_DOCS_PER_PURCHASE = 10;
export const BILL_STATUS = { received: 'Bill received', pending: 'Bill pending', none: 'No bill (seller does not have)' };

const liveDocs = (e, pb) => (e.docs || []).filter((d) => d.pb === pb && d.status !== 'removed');

/** Adds a file to a purchase (or one unit of it). Only adds — never changes money, so no approval. */
export function addDocument(e, t, user) {
  let pb = byId(e.purchases, t.pb);
  assert(pb, 'Purchase not found');
  assert(DOC_TYPES[t.type], 'Choose the document type');
  assert(t.file?.id, 'Upload the file first');
  if (t.unit) assert(pb.lines.includes(t.unit), 'That unit is not on this purchase');
  assert(liveDocs(e, pb.id).length < MAX_DOCS_PER_PURCHASE, `A purchase can keep ${MAX_DOCS_PER_PURCHASE} files — remove one first`);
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
    pb: pb.id,
    unit: t.unit || '',
    type: t.type,
    fileId: t.file.id,
    name: t.file.name || '',
    mime: t.file.mime || '',
    note: String(t.note || '').trim(),
    original,
    at: new Date().toISOString(),
    by: user?.id || '',
    byName: user?.name || '',
    status: 'ok',
  });
  let units = (t.unit ? [t.unit] : pb.lines).map((u) => byId(e.units, u)).filter(Boolean);
  if (t.type === 'bill') units.forEach((u) => (u.billStatus = 'received'));
  let till = original?.warrantyTill || (t.type === 'warranty' ? t.warrantyTill : '');
  if (till) units.forEach((u) => (u.warrantyTill = till));
  return id;
}

/** Removing a file needs an admin (approval flow). The file stays in Drive; the entry is marked removed. */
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
  if (cost > 0) assert(['Cash', 'Bank', 'UPI'].includes(t.mode), 'How was the repair paid? (Cash / Bank / UPI)');
  Object.assign(j, { status: 'Done', cost, mode: cost > 0 ? t.mode : '', doneOn: t.doneOn || TODAY });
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
