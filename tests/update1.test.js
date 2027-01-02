// Update 1 (26 December 2026): serial optional, remarks, file types, delete with approval, recycle bin, reset.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { requestChange } from '../src/lib/approvals.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { planRemoval, removeMany, restoreBin } from '../src/lib/remove.js';
import { createEmptyData } from '../src/lib/setup.js';
import { diffState } from '../src/sync/diff.js';
import { renameText, shiftsFor } from '../src/sync/renumber.js';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

const PW = 'Strong#Pass1';
const hawas = { id: 'USR1', name: 'Hawas', role: 'owner', active: true };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let n = 0;
const line = (x = {}) => ({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `SN${++n}`, cond: 'Used', price: 20000, ...x });
const buy = (s, lines = [line()], more = {}) => A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines, payNow: 0, ...more }, 'USR1');
const sell = (s, units, more = {}) => A.createSale(s, { date: TODAY, buyer: { name: 'Hbbb', phone: '7025737172', type: 'dealer' }, tax: 'margin', lines: units.map((unit) => ({ unit, price: 26000 })), byAdmin: true, ...more }, 'USR1');
const book = () => createEmptyData({ company: 'Test', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: TODAY }, { name: 'Hawas', username: 'hawas', pass: 'x' });
const tally = (s) => assert.equal(Math.round(createEngine(s).balanceCheck().difference), 0, 'the books tally');

// ---- 1 · serial number optional -------------------------------------------------------------------
test('1: no serial → temporary ID with a reason, can be sold, the serial is added later', () => {
  const s = book();
  assert.throws(() => buy(s, [line({ serial: '' })]), /tick “No serial number”/);
  assert.throws(() => buy(s, [line({ serial: '', noSerial: true })]), /write why there is no serial/);
  const pb = buy(s, [line({ serial: '', noSerial: true, noSerialReason: 'Sticker removed' }), line({ serial: '', noSerial: true, noSerialReason: 'Sticker removed' }), line({ serial: 'REAL9' })]);
  const [a, b, c] = s.purchases.find((p) => p.id === pb).lines.map((id) => s.units.find((u) => u.id === id));
  const yy = TODAY.slice(2, 4);
  assert.deepEqual([a.serial, b.serial, c.serial], [`TMP-${yy}-0001`, `TMP-${yy}-0002`, 'REAL9']);
  const eng = createEngine(s);
  assert.equal(eng.serialPending().length, 2);
  assert.ok(eng.alerts().some((x) => /2 items without a serial number/.test(x.t) && x.go === '/stock?f=noserial'));
  sell(s, [a.id]);
  assert.equal(a.status, 'sold', 'sold by its temporary ID');
  assert.throws(() => A.addSerial(s, { unit: a.id, serial: 'LATE1' }, { name: 'Anil' }), /admin must approve/);
  assert.throws(() => A.addSerial(s, { unit: b.id, serial: 'real9' }, { name: 'Anil' }), /already in the system/);
  A.addSerial(s, { unit: b.id, serial: 'found2' }, { name: 'Anil' });
  assert.deepEqual([b.serial, b.tempId, b.noSerial, b.serialAdded.by], ['FOUND2', `TMP-${yy}-0002`, undefined, 'Anil']);
  assert.equal(createEngine(s).serialPending().length, 0);
  assert.throws(() => buy(s, [line({ serial: 'found2' })]), /duplicate refused/);
});

test('1: two people save temporary IDs in the same second — both keep their own', () => {
  const shifts = shiftsFor({ 'MX-26': 3 }, { 'MX-26': 4 }, { 'MX-26': 5 });
  assert.equal(renameText('Unit MX-26-0004 (was MX-26-0002)', shifts), 'Unit MX-26-0006 (was MX-26-0002)');
  assert.equal(renameText('PB/26-27/0004', shifts), 'PB/26-27/0004');
});

// ---- 2 · remarks ----------------------------------------------------------------------------------
test('2: remarks print only when “Print on bill” is on; 300 letters at most', async () => {
  const { voucherPdf, invoicePdf, challanPdf, receiptPdf } = await import('../server/pdf.js');
  const s = book();
  const pb = buy(s, [line()], { remark: 'Without remote' });
  const u = s.purchases[0].lines[0];
  const inv = sell(s, [u], { remark: 'Installation not included', remarkPrint: false });
  A.shipSale(s, inv, TODAY, { challanRemark: 'വാറന്റി ഇല്ല · Handle with care' });
  const k = s.sales[0].contact;
  const pr = A.recordDealerReceipt(s, { contact: k, amount: 1000, date: TODAY, remark: 'By hand' });
  const size = async (make, rec, field = 'remark') => {
    const on = (await make(s, { ...rec, [`${field}Print`]: true })).length;
    const off = (await make(s, { ...rec, [`${field}Print`]: false })).length;
    const none = (await make(s, { ...rec, [field]: '' })).length;
    assert.ok(on > none + 100, 'printed');
    assert.ok(Math.abs(off - none) < 60, 'not printed');
  };
  await size(voucherPdf, s.purchases.find((x) => x.id === pb));
  await size(invoicePdf, s.sales[0]);
  await size(challanPdf, s.sales[0], 'challanRemark');
  await size(receiptPdf, s.receipts.find((x) => x.id === pr));
  assert.equal(s.sales[0].remarkPrint, false);
  assert.equal(s.purchases[0].remarkPrint, true);
  assert.throws(() => A.setRemark(s, { collection: 'sales', id: inv, remark: 'x'.repeat(301) }), /300 letters/);
});

// ---- 5 · the amount must be checked by a person ----------------------------------------------------
test('5: a screenshot receipt needs the tick; ₹50,000 or more is typed again; the reading is logged', () => {
  const s = book();
  buy(s, [line({ price: 60000 })]);
  sell(s, s.purchases[0].lines, { lines: [{ unit: s.purchases[0].lines[0], price: 90000 }] });
  const contact = s.sales[0].contact;
  const shot = { id: 'F1', mime: 'image/jpeg' };
  const read = { amount: 23000, utr: '634812907755', date: TODAY, payer: 'HBBB', conf: { amount: 60, utr: 97 } };
  assert.throws(() => A.recordDealerReceipt(s, { contact, amount: 3000, shot, read }), /tick “Amount checked”/);
  A.recordDealerReceipt(s, { contact, amount: 3000, shot, read, amountChecked: true, checkedBy: 'Anil' });
  assert.deepEqual([s.receipts[0].amount, s.receipts[0].read.amount, s.receipts[0].checkedBy], [3000, 23000, 'Anil']);
  assert.match(A.readingLog(read, { amount: 3000, utr: read.utr, date: TODAY, payer: 'HBBB' }), /Screenshot read: ₹23,000 \(60% sure\) · corrected amount: read ₹23,000, saved ₹3,000/);
  assert.throws(() => A.recordDealerReceipt(s, { contact, amount: 75000, shot, amountChecked: true }), /Type the amount again/);
  assert.throws(() => A.recordDealerReceipt(s, { contact, amount: 75000, shot, amountChecked: true, amountAgain: 7500 }), /Type the amount again/);
  A.recordDealerReceipt(s, { contact, amount: 75000, shot, amountChecked: true, amountAgain: 75000 });
});

// ---- 6 · delete and cancel ------------------------------------------------------------------------
test('6: a purchase goes with its units, payments and files, and comes back complete', () => {
  const s = book();
  Object.assign(s.accounts[0], { opening: 100000, counted: true });
  const pb = buy(s, [line(), line()], { payNow: 15000, acct: 'A-CASH' });
  A.addDocument(s, { pb, type: 'bill', file: { id: 'D1' } }, hawas);
  A.addDocument(s, { pb, type: 'pan', file: { id: 'D2' } }, hawas);
  const beforeState = structuredClone(s);
  const plan = planRemoval(s, [{ collection: 'purchases', id: pb }, { collection: 'pay', id: s.pay[0].id }]);
  assert.deepEqual(s, beforeState, 'the preview changes nothing');
  assert.deepEqual(plan.rows.map((r) => [r.how, r.ref, r.amount]), [['delete', pb, 40000]], 'its own payment is not counted twice');
  assert.deepEqual(plan.rows[0].links, ['2 stock units', '1 payment ₹15,000', '1 file']);
  removeMany(s, { items: [{ collection: 'purchases', id: pb }], reason: 'Test entry' }, hawas);
  assert.deepEqual([s.purchases.length, s.units.length, s.pay.length, s.docs.length], [0, 0, 0, 1], 'the seller keeps the ID on file');
  assert.equal(createEngine(s).closing(), 100000);
  tally(s);
  assert.equal(s.bin.length, 1);
  assert.deepEqual([s.bin[0].byName, s.bin[0].reason, s.bin[0].ref], ['Hawas', 'Test entry', pb]);
  assert.equal(Math.round((Date.parse(s.bin[0].until) - Date.parse(s.bin[0].at)) / 864e5), 30);
  const next = buy(s, [line()]);
  assert.match(next, /0002$/, 'a deleted number is not used again');
  removeMany(s, { items: [{ collection: 'purchases', id: next }], reason: 'Test entry' }, hawas);
  restoreBin(s, s.bin.find((b) => b.ref === pb).id);
  assert.equal(createEngine(s).closing(), 85000);
  assert.equal(s.units.length, 2);
  assert.equal(createEngine(s).billStatusOf(s.units[0]), 'received');
  tally(s);
});

test('6: a sold unit blocks the deletion, an issued invoice is only cancelled, linked money is respected', () => {
  const s = book();
  const pb = buy(s, [line(), line()]);
  const [u1, u2] = s.purchases[0].lines;
  const inv = sell(s, [u1]);
  let plan = planRemoval(s, [{ collection: 'purchases', id: pb }, { collection: 'sales', id: inv }, { collection: 'units', id: u2 }]);
  assert.equal(plan.blocked[0].why.includes('already sold on INV'), true);
  assert.deepEqual([plan.cancel.length, plan.del.length], [1, 1]);
  assert.throws(() => removeMany(s, { items: [{ collection: 'purchases', id: pb }], reason: 'Test entry' }, hawas), /already sold/);
  removeMany(s, { items: [{ collection: 'sales', id: inv }], reason: 'Made for testing' }, hawas);
  assert.deepEqual([s.sales.length, s.sales[0].status, s.sales[0].id, s.bin.length], [1, 'cancelled', inv, 0], 'the number stays, marked cancelled');
  assert.equal(s.units.find((u) => u.id === u1).status, 'in_stock');
  assert.throws(() => removeMany(s, { items: [{ collection: 'purchases', id: pb }], reason: 'Test entry' }, hawas), /written on INV.*cancelled/);
  // one unit off a bill with two
  removeMany(s, { items: [{ collection: 'units', id: u2 }], reason: 'Counted twice' }, hawas);
  assert.deepEqual([s.purchases[0].lines.length, s.purchases[0].total], [1, 20000]);
  restoreBin(s, s.bin[0].id);
  assert.deepEqual([s.purchases[0].lines.length, s.purchases[0].total], [2, 40000]);
  // a receipt with its split; the contact only after its bills
  const s2 = book();
  buy(s2, [line()]);
  sell(s2, s2.purchases[0].lines);
  const k = s2.sales[0].contact;
  const pr = A.recordDealerReceipt(s2, { contact: k, amount: 30000, date: TODAY });
  assert.equal(s2.pay.filter((p) => p.rcpt === pr).length, 2);
  assert.throws(() => removeMany(s2, { items: [{ collection: 'contacts', id: k }], reason: 'Test entry' }, hawas), /Hbbb is on INV/);
  removeMany(s2, { items: [{ collection: 'receipts', id: pr }], reason: 'Wrong dealer' }, hawas);
  assert.equal(createEngine(s2).ledger(k).balance, 26000);
  tally(s2);
  A.recordDealerReceipt(s2, { contact: k, amount: 26000, date: TODAY });
  assert.throws(() => restoreBin(s2, s2.bin[0].id), /paid twice/);
  // nothing is deleted in a closed month
  const s3 = book();
  const e1 = A.addExpense(s3, { date: TODAY, cat: 'Rent', amount: 500, byAdmin: true });
  s3.closings.push({ id: createEngine(s3).curPeriod(), status: 'closed' });
  assert.throws(() => removeMany(s3, { items: [{ collection: 'expenses', id: e1 }], reason: 'Test entry' }, hawas), /is closed/);
});

// ---- the same through the server -------------------------------------------------------------------
let drive;
let api;
let token;
let nim;
const data = async (t = token) => (await api.call('GET', '/data', undefined, t)).body;
const save = async (t, base, change) => {
  const next = structuredClone(base);
  change(next);
  const { ops, meta } = diffState(base, next);
  const res = await api.call('POST', '/sync', { v: DATA_VERSION, ops, meta, batch: Math.random().toString(36) }, t);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return (await data(t)).state;
};
const code = () => drive.mails.filter((m) => m.code).at(-1).code;
const waitFor = async (fn) => {
  for (let i = 0; i < 80; i++) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return fn();
};
before(async () => {
  drive = await startDriveMock();
  process.env.CRON_SECRET = 'cron-secret-for-tests';
  api = await startApi(drive.env);
  const s = await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED', gstin: '32ABCDE1234F1Z5' }, owner: { name: 'Hawas', username: 'hawas', email: 'hawas@example.com', password: PW } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  token = s.body.token;
  const { hashPassword } = await import('../server/auth.js');
  await save(token, (await data()).state, (x) => {
    x.staff.push({ id: 'ST1', name: 'Nimisha', phone: '9847000009', joined: TODAY, team: 'retail', history: [] });
    x.users.push({ id: 'USR2', name: 'Rifan', username: 'rifan', email: 'rifan@example.com', role: 'admin', active: true, pass: hashPassword(PW) }, { id: 'USR3', name: 'Nimisha', username: 'nimisha', email: '', role: 'staff', staffId: 'ST1', team: 'retail', active: true, pass: hashPassword(PW) });
  });
  nim = (await api.call('POST', '/auth/login', { login: 'nimisha', password: PW })).body.token;
});
after(async () => {
  await api.close();
  await drive.close();
});

test('API: staff ask to delete five purchases, the company mailbox gets a mail, one approval, recycle bin, restore', async () => {
  let st = await save(nim, (await data(nim)).state, (x) => {
    for (let i = 0; i < 5; i++) A.createPurchase(x, { date: TODAY, staff: 'ST1', goods: 'received', seller: { name: `Seller ${i}`, phone: `984700010${i}` }, kycReason: 'Will send', lines: [line()], payNow: 1000, mode: 'Cash' }, 'USR3');
  });
  const items = st.purchases.map((p) => ({ collection: 'purchases', id: p.id }));
  assert.equal(items.length, 5);
  // neither the browser of the staff nor a direct call can delete
  assert.equal((await api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'delete', collection: 'purchases', id: items[0].id }] }, nim)).status, 403);
  assert.equal((await api.call('POST', '/remove', { items, reason: 'Test entries' }, nim)).status, 403);
  assert.equal((await api.call('POST', '/codes', { purpose: 'remove' }, nim)).status, 403);
  assert.equal((await api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'create', collection: 'bin', id: 'B1', record: { id: 'B1' } }] }, token)).status, 403, 'nobody fills the bin by hand');
  const mails = drive.mails.length;
  st = await save(nim, st, (x) => requestChange(x, { action: 'deleteMany', args: { items, reason: 'Entered for training' }, ref: '5 records', summary: '5 purchase bills' }, { id: 'USR3', name: 'Nimisha' }));
  assert.ok(await waitFor(() => drive.mails.length >= mails + 1), 'a mail');
  assert.deepEqual(drive.mails.slice(mails).map((m) => m.to), ['marcxerp@gmail.com'], 'a delete goes to the company mailbox only');
  const subject = Buffer.from(drive.mails.at(-1).subject.replace(/^=\?UTF-8\?B\?|\?=$/g, ''), 'base64').toString('utf8');
  assert.match(subject, /Approve\? Delete .* 5 records .* Nimisha/);
  assert.match(drive.mails.at(-1).text, /\/api\/decide\/[^?]+\?a=approve/);
  const id = st.changes[0].id;
  assert.equal((await api.call('POST', '/changes/decide', { ids: [id], approve: true }, nim)).status, 403);
  const ok = await api.call('POST', '/changes/decide', { ids: [id], approve: true }, token);
  assert.deepEqual(ok.body.results, [{ id, ok: true }]);
  const asked = (await api.call('GET', '/data', undefined, token)).body.state.changes.find((c) => c.id === id);
  assert.deepEqual([asked.status, asked.decidedBy], ['approved', 'Hawas'], 'the request is not waiting any more');
  st = (await data()).state;
  assert.deepEqual([st.purchases.length, st.units.length, st.pay.length, st.bin.length], [0, 0, 0, 5]);
  assert.deepEqual([st.bin[0].byName, st.bin[0].askedBy], ['Hawas', 'Nimisha']);
  assert.ok(st.audit.some((a) => /Approved/.test(a.action) && /Entered for training/.test(a.detail)));
  assert.equal((await data(nim)).state.bin.length, 0, 'staff do not see the bin');
  assert.equal((await api.call('POST', `/bin/${st.bin[0].id}/restore`, {}, nim)).status, 403);
  assert.equal((await api.call('POST', `/bin/${st.bin[0].id}/restore`, {}, token)).status, 200);
  st = (await data()).state;
  assert.deepEqual([st.purchases.length, st.units.length, st.pay.length, st.bin.length], [1, 1, 1, 4]);
});

test('API: the owner deletes with the e-mailed code only; an invoice is cancelled, its number stays', async () => {
  let st = await save(token, (await data()).state, (x) => sell(x, [x.units[0].id]));
  const items = [{ collection: 'sales', id: st.sales[0].id }];
  assert.equal((await api.call('POST', '/remove', { items, reason: 'Wrong buyer' }, token)).status, 400, 'no code');
  const c = await api.call('POST', '/codes', { purpose: 'remove' }, token);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.sentTo, 'ma••••••@gmail.com', 'the code goes to the company mailbox only');
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com');
  assert.equal((await api.call('POST', '/remove', { items, reason: 'Wrong buyer', challenge: c.body.challenge, code: '000000' }, token)).status, 401);
  assert.equal((await api.call('POST', '/remove', { items: [{ collection: 'purchases', id: st.purchases[0].id }], reason: 'Wrong', challenge: c.body.challenge, code: code() }, token)).status, 400, 'a sold unit blocks it and the code is not used up');
  const done = await api.call('POST', '/remove', { items, reason: 'Wrong buyer', challenge: c.body.challenge, code: code() }, token);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.done[0].how, 'cancel');
  st = (await data()).state;
  assert.deepEqual([st.sales.length, st.sales[0].status], [1, 'cancelled']);
  assert.equal((await api.call('POST', '/remove', { items, reason: 'Again', challenge: c.body.challenge, code: code() }, token)).status, 400, 'a code works once');
});

test('API: files get a type each, also on a sale; the type is changed later; staff never open an ID', async () => {
  let st = (await data()).state;
  const pb = st.purchases[0].id;
  const up = (target, type, more = {}, t = token) => api.call('POST', '/files', { target, type, mime: 'image/png', data: png, ...more }, t);
  assert.equal((await up({ kind: 'purchase', pb }, '')).status, 400, 'no type, no saving');
  const a = (await up({ kind: 'purchase', pb }, 'photo')).body;
  const inv = (await up({ kind: 'sale', sale: st.sales[0].id }, 'other', { typeName: 'Courier slip' })).body;
  const free = (await up({ kind: 'contact', contact: st.contacts[0].id }, 'warranty')).body;
  const name = (id) => drive.files.get(id).name;
  const folder = (id) => drive.files.get(drive.files.get(id).parents[0]).name;
  assert.match(name(inv.id), /^Courier slip/);
  assert.match(folder(inv.id), /^MX-\d+ - /);
  st = await save(token, st, (x) => {
    A.addDocument(x, { pb, type: 'photo', file: a }, hawas);
    A.addDocument(x, { sale: x.sales[0].id, type: 'other', typeName: 'Courier slip', file: inv }, hawas);
    A.addDocument(x, { contact: x.contacts[0].id, type: 'warranty', file: free }, hawas);
    assert.throws(() => A.addDocument(x, { pb, type: 'other', file: a }, hawas), /Type a name/);
  });
  const d = st.docs.find((x) => x.fileId === a.id);
  // the photo was really the seller's PAN: it moves into the private folder
  assert.equal((await api.call('POST', `/documents/${d.id}/type`, { type: 'aadhaar_front' }, token)).status, 400, 'an open Aadhaar is refused');
  const r = await api.call('POST', `/documents/${d.id}/type`, { type: 'pan' }, nim);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(folder(a.id), /^Seller 9847/);
  const mine = (await data(nim)).state;
  const seen = mine.docs.find((x) => x.id === d.id);
  assert.equal(seen.fileId, undefined, 'staff only see that a PAN is there');
  assert.equal((await fetch(`${api.base}/files/${a.id}`, { headers: { Authorization: `Bearer ${nim}` } })).status, 403);
  const open = async (f) => (await fetch(`${api.base}/files/${f.id}`, { headers: { Authorization: `Bearer ${nim}` } })).status;
  assert.equal(await open(inv), 404, 'the bill of somebody else is not for staff');
  const live = (await data()).state;
  await save(token, live, (x) => (x.sales[0].staff = x.users.find((u) => u.id === mine.users.find((k) => k.staffId)?.id)?.staffId));
  assert.equal(await open(inv), 404, 'also not when the office wrote her name on it: it says who bought and for how much');
  assert.equal((await api.call('POST', `/documents/${d.id}/type`, { type: 'photo' }, nim)).status, 404, 'staff cannot open it by calling it a photo');
  // covered later: the open photo leaves Drive
  const m = (await up({ kind: 'kyc', pb }, 'aadhaar_front', { masked: true })).body;
  const d3 = st.docs.find((x) => x.type === 'warranty');
  assert.equal((await api.call('POST', `/documents/${d3.id}/type`, { type: 'aadhaar_front', file: m }, token)).status, 200);
  assert.equal(drive.files.get(free.id).trashed, true);
  assert.ok((await data()).state.audit.some((x) => x.action === 'Changed the type of a file'));
});

test('API: the second reader (Google Drive) answers, and leaves no file behind', async () => {
  drive.ocr.text = '\uFEFF₹3,000\nCompleted';
  const files = drive.files.size;
  const r = await api.call('POST', '/ocr', { data: png }, token);
  assert.equal(r.body.text, '₹3,000\nCompleted');
  assert.equal(drive.files.size, files);
  assert.equal((await api.call('POST', '/ocr', { data: png }, nim)).status, 403);
});

test('API: payroll — only an admin approves; staff open their own payslip and nobody else’s', async () => {
  const { hashPassword } = await import('../server/auth.js');
  const { periodOf } = await import('../src/lib/periods.js');
  const P = periodOf(TODAY);
  await save(token, (await data()).state, (x) => {
    x.settings.payrollFrom = P;
    x.staff.find((s) => s.id === 'ST1').history = [{ from: P, basic: 15000, allow: 0, target: 0, rate: 0 }];
    x.staff.push({ id: 'ST2', name: 'Anwar', phone: '9847000010', joined: TODAY, history: [{ from: P, basic: 12000, allow: 0, target: 0, rate: 0 }] });
    x.users.push({ id: 'USR4', name: 'CA', username: 'canew', email: 'ca@example.com', role: 'accountant', active: true, pass: hashPassword(PW) });
  });
  const ca = (await api.call('POST', '/auth/login', { login: 'canew', password: PW })).body.token;
  const row = (status) => ({ id: `SS-${P}-ST1`, period: P, staff: 'ST1', status, leave: 2 });
  const send = (t, op, record) => api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op, collection: 'salarySheets', id: record.id, record }], batch: Math.random().toString(36) }, t);
  assert.ok(ca);
  assert.equal((await send(ca, 'create', row('approved'))).status, 403, 'the CA prepares, an admin approves');
  assert.equal((await send(ca, 'create', row('draft'))).status, 200);
  const st = (await data()).state;
  await save(token, st, (x) => A.approveSalaries(x, { period: P, staff: ['ST1', 'ST2'] }, hawas));
  assert.equal((await send(ca, 'update', row('draft'))).status, 403, 'an approved salary cannot be changed by the CA');
  const pdf = async (id, t) => {
    const r = await fetch(`${api.base}/pdf/payslip/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${t}` } });
    return [r.status, r.headers.get('content-type')];
  };
  assert.deepEqual(await pdf(`${P}|ST1`, nim), [200, 'application/pdf']);
  assert.equal((await pdf(`${P}|ST2`, nim))[0], 403);
  assert.equal((await pdf(`${P}|ST2`, token))[0], 200);
  const mine = (await data(nim)).state;
  assert.ok(mine.salarySheets.every((x) => x.staff === 'ST1'));
});

test('API: other income — the CA enters it, only an admin takes it out again, staff never see it', async () => {
  const ca = (await api.call('POST', '/auth/login', { login: 'canew', password: PW })).body.token;
  const st = await save(ca, (await data(ca)).state, (x) => A.addIncome(x, { cat: 'Bank interest', amount: 120.5, date: TODAY }, { name: 'CA' }));
  const rec = st.income[0];
  const send = (t, op) => api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ collection: 'income', id: rec.id, ...op }], batch: Math.random().toString(36) }, t);
  assert.equal((await send(ca, { op: 'update', record: { ...rec, amount: 1 } })).status, 403);
  assert.equal((await send(ca, { op: 'delete' })).status, 403);
  assert.equal((await send(nim, { op: 'create', id: 'IN9', record: { ...rec, id: 'IN9' } })).status, 403);
  assert.equal((await data(nim)).state.income.length, 0);
  const c = (await api.call('POST', '/codes', { purpose: 'remove' }, token)).body;
  const r = await api.call('POST', '/remove', { items: [{ collection: 'income', id: rec.id }], reason: 'Entered twice', challenge: c.challenge, code: code() }, token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const now = (await data()).state;
  assert.deepEqual([now.income.length, now.bin.some((b) => b.kind === 'income')], [0, true]);
});

test('API: after 30 days the bin is emptied by the night job', async () => {
  const { getStorage } = await import('../server/storage.js');
  const storage = await getStorage();
  const bin = await storage.read('bin');
  assert.ok(bin.length);
  await storage.write('bin', bin.map((b) => ({ ...b, until: '2020-01-01T00:00:00.000Z' })));
  const r = await fetch(`${api.base}/cron/daily`, { headers: { Authorization: 'Bearer cron-secret-for-tests' } });
  assert.equal(r.status, 200);
  assert.equal((await data()).state.bin.length, 0);
});

test('API: reset all demo data — owner, code and RESET; backup first; users, settings, items stay; numbers from 0001', async () => {
  const st = (await data()).state;
  const rif = (await api.call('POST', '/auth/login', { login: 'rifan', password: PW })).body.token;
  assert.equal((await api.call('POST', '/codes', { purpose: 'reset' }, rif)).status, 403, 'not even another admin');
  const c = (await api.call('POST', '/codes', { purpose: 'reset' }, token)).body;
  assert.equal((await api.call('POST', '/reset', { confirm: 'reset', challenge: c.challenge, code: code() }, token)).status, 400);
  assert.equal((await api.call('POST', '/reset', { confirm: 'RESET', challenge: c.challenge, code: '111111' }, token)).status, 401);
  const r = await api.call('POST', '/reset', { confirm: 'RESET', challenge: c.challenge, code: code() }, token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const now = (await data()).state;
  for (const k of ['purchases', 'sales', 'units', 'pay', 'receipts', 'contacts', 'expenses', 'bin', 'changes', 'docs']) assert.equal(now[k].length, 0, k);
  assert.equal(now.users.length, st.users.length);
  assert.equal(now.items.length, st.items.length);
  assert.ok(now.items.length);
  assert.equal(now.accounts.length, 3);
  assert.equal(now.settings.company, st.settings.company);
  const { body } = await api.call('GET', '/backups', undefined, token);
  const b = body.backups.find((x) => x.kind === 'start');
  assert.equal(b.ok && b.records.purchases, st.purchases.length);
  const next = await save(token, now, (x) => buy(x, [line({ serial: 'AFTER1' })]));
  assert.equal(next.purchases[0].id, 'MX-1');
});
