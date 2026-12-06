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
const paidOn = (e, t) => e.pay.filter((e) => e.doc === t).reduce((e, t) => e + t.amount, 0);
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
  e.purchases.push({
    id: s,
    date: t.date,
    contact: r,
    lines: l,
    total: a,
    staff: t.staff,
    fund: t.fund || '',
    status: c ? 'received' : 'ordered',
    receivedOn: c ? t.date : '',
    notes: t.notes || '',
    by: n,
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
    assert(amount <= s.total - paidOn(e, doc) + 0.5, 'More than the balance on this bill');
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
export function addInvestment(e, t) {
  assert(t.inv || t.newName, 'Choose or add an investor');
  assert(+t.amount > 0, 'Enter the amount');
  assert(
    t.returnType !== 'fixed',
    'Refused (R1): a fixed amount or fixed %/month on capital is riba. Only a share of actual profit is allowed.'
  );
  assert(+t.share > 0 && +t.share < 100, 'Profit share must be between 1 and 99 %');
  let t_inv = t.inv;
  if (!t_inv) {
    t_inv = newId('I');
    e.investors.push({
      id: t_inv,
      name: t.newName.trim(),
      phone: t.phone || '',
      partner: !!t.partner,
    });
  }
  let r = newId('C');
  e.contracts.push({
    id: r,
    inv: t_inv,
    date: t.date || TODAY,
    amount: +t.amount,
    type: t.type,
    share: +t.share,
    due: t.due,
    version: 1,
    remark: (t.remark || '').trim(),
    mode: t.mode || 'Bank',
  });
  return r;
}
export function addWithdrawal(e, t) {
  assert(t.contract, 'Choose the investment');
  assert(+t.amount > 0, 'Enter the amount');
  e.withdrawals.push({
    id: newId('W'),
    contract: t.contract,
    date: t.date || TODAY,
    amount: +t.amount,
    kind: t.kind,
    mode: t.mode || 'Bank',
    remark: (t.remark || '').trim(),
  });
}
export function addExpense(e, t) {
  assert(t.date, 'Date is required');
  assert(t.cat, 'Choose a category');
  assert(+t.amount > 0, 'Enter the amount');
  let n = newId('E');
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
  let n = ['minCash', 'stockDays', 'pendDays', 'recvDays', 'shipDays', 'sellerDays', 'opening', 'paidLeave'];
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
  if (e.settings.twoStep && ['owner', 'accountant'].includes(t.role)) {
    assert(String(t.email || '').trim(), 'Owners and accountants need an e-mail — their sign-in code is sent there');
  }
  if (t.role === 'staff') {
    assert(t.staffId, 'Link this login to a staff member (for own purchases & payslip)');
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
  r.active = !r.active;
  assert(
    e.users.some((e) => e.role === 'owner' && e.active),
    'Keep at least one active owner'
  );
}
