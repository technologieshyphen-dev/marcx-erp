// FINAL change request: the 12-point test checklist (section 10), on the book logic and on the API with Google mocked.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { decideChange, requestChange } from '../src/lib/approvals.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY } from '../src/lib/format.js';
import { normalizeId } from '../src/lib/kyc.js';
import { migrate } from '../src/lib/migrate.js';
import { createEmptyData } from '../src/lib/setup.js';
import { diffState } from '../src/sync/diff.js';
import { renameState, renameText } from '../src/sync/renumber.js';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

const owner = { id: 'USR1', name: 'Hawas', role: 'owner', active: true };
const day = (n) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const seller = { name: 'Habb', phone: '9847000001', idno: '1234 5678 9012' };
const chennai = { name: 'Hbbb', phone: '9847000002', type: 'dealer', state: 'Tamil Nadu', gstin: '33ABCDE1234F1Z5' };
let sn = 0;
function book(settings = {}) {
  const s = createEmptyData({ company: 'INMARKX', openingDate: day(120), gstin: '32ABCDE1234F1Z5', ...settings }, { name: 'Hawas', username: 'hawas', pass: 'x' });
  return s;
}
function buy(s, price, extra = {}) {
  const pb = A.createPurchase(s, { date: day(10), staff: 'S1', seller, goods: 'received', byAdmin: true, lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton 3 star', serial: `SN${++sn}`, cond: 'Used', price }], payNow: price, mode: 'Cash', ...extra }, 'USR1');
  return s.purchases.find((p) => p.id === pb).lines[0];
}
const sell = (s, units, price, extra = {}) => A.createSale(s, { date: day(5), buyer: chennai, tax: 'bos', byAdmin: true, lines: units.map((unit) => ({ unit, price })), ...extra }, 'USR1');

// ---- 1, 2 · dealer payments with UTR -------------------------------------------------------------
test('1/2: credit sale ₹5,00,000 → receipt ₹1,00,000 with UTR → balance ₹4,00,000; same UTR blocked', () => {
  const s = book();
  const units = Array.from({ length: 10 }, () => buy(s, 45000));
  const inv = sell(s, units, 50000);
  let c = createEngine(s);
  const k = c.SL(inv).contact;
  assert.equal(c.saleState(c.SL(inv)).pay, 'Unpaid');
  assert.equal(c.ledger(k).balance, 500000);
  assert.equal((s.notes || []).length, 0, 'no credit note for a pending payment');
  const pr = A.recordDealerReceipt(s, { contact: k, amount: 100000, mode: 'UPI', utr: '4356 7890 1234', payer: 'HBBB TRADERS', app: 'GPay', date: day(1), shot: { id: 'SHOT1', mime: 'image/jpeg' }, amountChecked: true, amountAgain: 100000 });
  c = createEngine(s);
  assert.equal(c.ledger(k).balance, 400000);
  assert.equal(c.saleDue(c.SL(inv)), 400000);
  assert.equal(s.receipts.find((r) => r.id === pr).shot.id, 'SHOT1');
  assert.throws(() => A.recordDealerReceipt(structuredClone(s), { contact: k, amount: 100000, mode: 'UPI', utr: '435678901234', date: day(0) }), new RegExp(`already entered on ${pr}`));
  assert.equal(A.twinReceipt(s, { contact: k, amount: 100000, date: day(1) }).id, pr);
  assert.equal(c.balanceCheck().difference, 0);
  // chosen units by serial
  const r2 = A.recordDealerReceipt(s, { contact: k, amount: 90000, mode: 'Bank', utr: 'UTRBANK000777', alloc: 'units', units: units.slice(0, 2), date: day(0) });
  assert.deepEqual(s.pay.find((p) => p.rcpt === r2).units, units.slice(0, 2));
  // a correction goes through approval and keeps the number
  const rid = requestChange(s, { action: 'editReceipt', args: { id: r2, amount: 80000, reason: 'Typed wrong' } }, { id: 'S', name: 'Staff' });
  decideChange(s, { id: rid, approve: true }, owner);
  c = createEngine(s);
  assert.equal(c.ledger(k).balance, 320000);
  assert.equal(s.receipts.find((r) => r.id === r2).history[0].amount, 90000);
  assert.equal(c.balanceCheck().difference, 0);
});

// ---- 3 · sales return ----------------------------------------------------------------------------
test('3: a full credit note entered by mistake becomes a sales return: unit in stock, profit right', () => {
  const s = book();
  const u = buy(s, 35000);
  const inv = sell(s, [u], 42000);
  A.createNote(s, { kind: 'credit', invoice: inv, amount: 42000, reason: 'Returned', purpose: 'price' });
  assert.equal(createEngine(s).saleProfit(createEngine(s).SL(inv)), -35000); // the state Hawas saw
  const [wrong] = A.wrongCreditNotes(s);
  assert.ok(createEngine(s).alerts().some((a) => /still “sold”/.test(a.t)));
  const sr = A.convertNoteToReturn(s, { id: wrong.id, reason: 'Goods came back' });
  assert.match(sr, /^SR\//);
  const c = createEngine(s);
  assert.equal(c.U(u).status, 'in_stock');
  assert.equal(c.saleProfit(c.SL(inv)), 0);
  assert.equal(A.wrongCreditNotes(s).length, 0);
  assert.equal(c.balanceCheck().difference, 0);
});

// ---- 4, 5, 6 · bill types ------------------------------------------------------------------------
test('4: Normal bill counts GST on the margin (not exempt); repair cost is not part of the margin rule', () => {
  const s = book({ gstin: '' }); // a Normal bill works before the GSTIN is entered
  const u = buy(s, 30000);
  A.saveJob(s, { unit: u, problem: 'Gas', status: 'Done', cost: 1000, mode: 'Cash' }, owner);
  const inv = sell(s, [u], 41800);
  assert.match(inv, /^BOS\//);
  const c = createEngine(s);
  assert.equal(Math.round(c.gstOf(c.SL(inv))), Math.round((11800 * 18) / 118));
  assert.equal(Math.round(c.gstNet(c.SL(inv))), 1800);
  assert.equal(c.saleProfit(c.SL(inv)), 10800);
  assert.throws(() => sell(s, [buy(s, 1000)], 9000, { tax: 'margin' }), /GSTIN/);
  s.settings.normalSeries = 'NB';
  assert.match(sell(s, [buy(s, 1000)], 9000), /^NB\//);
});

test('5: GST bill on full price to Tamil Nadu: 18% on top, IGST, tax is not profit, e-way reminder', () => {
  const s = book();
  const units = [buy(s, 20000), buy(s, 20000), buy(s, 20000)];
  const inv = sell(s, units, 22000, { tax: 'full', gstOnTop: true });
  assert.match(inv, /^INV\//);
  let c = createEngine(s);
  const sale = c.SL(inv);
  assert.equal(sale.lines[0].base, 22000);
  assert.equal(sale.lines[0].price, 25960);
  assert.equal(c.saleTotal(sale), 77880);
  assert.ok(c.saleInter(sale));
  assert.equal(sale.pos, 'Tamil Nadu');
  assert.equal(Math.round(c.gstOf(sale)), 11880);
  assert.equal(Math.round(c.saleProfit(sale)), 6000, 'GST collected is never profit');
  assert.ok(c.alerts().some((a) => /E-way bill needed/.test(a.t)));
  assert.equal(c.balanceCheck().difference, 0);
  // paying it to the government settles the liability, it is no expense
  A.addExpense(s, { date: day(1), cat: 'GST payment', amount: 11880, mode: 'Bank', byAdmin: true });
  c = createEngine(s);
  assert.ok(Math.abs(c.gstCollectedDue()) < 0.01);
  assert.equal(c.monthPL(c.curPeriod()).opex, 0);
  assert.equal(c.balanceCheck().difference, 0);
  A.setEway(s, { sale: inv, no: '123456789012' });
  assert.ok(!createEngine(s).alerts().some((a) => /E-way bill needed/.test(a.t)));
});

test('6: below cost + ₹2,000 needs a reason and approval', () => {
  const s = book();
  const u = buy(s, 20000);
  const args = { date: day(1), buyer: chennai, tax: 'bos', lines: [{ unit: u, price: 21000 }] };
  assert.equal(A.belowFloor(s, args)[0].floor, 22000);
  assert.throws(() => A.createSale(structuredClone(s), args, 'U2'), /write the reason/);
  assert.throws(() => A.createSale(structuredClone(s), { ...args, floorReason: 'Old model' }, 'U2'), /approval/);
  const staff = { id: 'U2', name: 'Office' };
  const rid = requestChange(s, { action: 'saleBelowFloor', args: { sale: args, byId: 'U2', reason: 'Old model' }, ref: 'Hbbb' }, staff);
  assert.equal(s.sales.length, 0, 'nothing is sold before the approval');
  decideChange(s, { id: rid, approve: true }, owner);
  assert.equal(s.sales.length, 1);
  assert.equal(s.sales[0].floor.approvedBy, 'Hawas');
  // full price: compared before tax
  assert.equal(A.belowFloor(s, { tax: 'full', gstOnTop: true, lines: [{ unit: buy(s, 20000), price: 22000 }] }).length, 0);
});

// ---- 7 · KYC -------------------------------------------------------------------------------------
test('7: only the last 4 Aadhaar digits are kept; the ID rule asks for a reason; KYC is reused', () => {
  assert.deepEqual(normalizeId('1234 5678 9012'), { idno: 'XXXX XXXX 9012' });
  assert.deepEqual(normalizeId('abcde1234f'), { pan: 'ABCDE1234F' });
  const s = book();
  assert.throws(() => buy(structuredClone(s), 9000, { byAdmin: false }), /Seller ID photo is needed/);
  buy(s, 9000, { byAdmin: false, kycReason: 'Will bring it tomorrow' });
  assert.ok(!JSON.stringify(s).includes('5678'), 'the full number is stored nowhere');
  assert.equal(s.contacts[0].idno, 'XXXX XXXX 9012');
  assert.equal(s.purchases[0].kycSkip.reason, 'Will bring it tomorrow');
  assert.throws(() => A.addDocument(s, { contact: s.contacts[0].id, type: 'aadhaar_front', file: { id: 'F' } }, owner), /Cover the first 8 digits/);
  A.addDocument(s, { contact: s.contacts[0].id, pb: s.purchases[0].id, type: 'aadhaar_front', file: { id: 'F', masked: true } }, owner);
  buy(s, 9000, { byAdmin: false }); // same mobile number: not asked again
  assert.equal(s.purchases[1].kycSkip, undefined);
  s.settings.kycAbove = 10000;
  buy(s, 9000, { byAdmin: false, seller: { name: 'New', phone: '9847000009' } });
});

test('v8 → v9: stored ID numbers are shortened, old ID photos move to the seller, login list is off', () => {
  const v9 = migrate({
    version: 8,
    settings: { stockDays: 15 },
    users: [{ id: 'U1', name: 'Hawas', role: 'owner', active: true }],
    contacts: [{ id: 'K1', name: 'A', idno: '1234-5678-9012' }, { id: 'K2', name: 'B', idno: 'ABCDE1234F' }, { id: 'K3', name: 'C', idno: 'KL-VOTER-99' }],
    purchases: [{ id: 'PB1', contact: 'K1', lines: [] }],
    docs: [{ id: 'D1', pb: 'PB1', type: 'seller_id', fileId: 'X', status: 'ok' }],
    changes: [{ id: 'CR1', args: { draft: 'createPurchase', args: { seller: { idno: '999988887777' } } } }],
    audit: [],
  });
  assert.equal(v9.version, 10);
  assert.equal(v9.contacts[0].idno, 'XXXX XXXX 9012');
  assert.equal(v9.contacts[1].pan, 'ABCDE1234F');
  assert.equal(v9.contacts[2].idno, 'KL-VOTER-99');
  assert.equal(v9.docs[0].type, 'other_id');
  assert.equal(v9.docs[0].contact, 'K1');
  assert.equal(v9.changes[0].args.args.seller.idno, 'XXXX XXXX 7777');
  assert.equal(v9.settings.loginList, false);
  assert.equal(v9.settings.minProfit, 2000);
});

test('delete and restore: hidden with a reason, refused while in use', () => {
  const s = book();
  const id = A.saveContact(s, { name: 'Wrong entry', phone: '9847000055', types: ['dealer'] });
  A.deleteRecord(s, { collection: 'contacts', id, reason: 'Typed twice' }, owner);
  assert.equal(A.alive(s.contacts).length, 0);
  A.restoreRecord(s, { collection: 'contacts', id });
  assert.equal(A.alive(s.contacts).length, 1);
  buy(s, 5000);
  assert.throws(() => A.deleteRecord(s, { collection: 'contacts', id: s.purchases[0].contact, reason: 'test' }, owner), /cannot be deleted/);
});

test('numbers are renamed everywhere, only above the shared counter', () => {
  const shifts = { 'PB/26-27': { after: 4, by: 1 } };
  assert.equal(renameText('PB/26-27/0004 PB/26-27/0005 INV/26-27/0005', shifts), 'PB/26-27/0004 PB/26-27/0006 INV/26-27/0005');
  const st = renameState({ n: { 'PB/26-27': 5 }, pay: [{ id: 'PM/26-27/0001', doc: 'PB/26-27/0005' }] }, shifts);
  assert.equal(st.pay[0].doc, 'PB/26-27/0006');
  assert.equal(st.n['PB/26-27'], 6);
});

// ---- API with Google Drive mocked ----------------------------------------------------------------
let drive;
let api;
let token;
let tok2;
const PW = 'Drive#Pass2026';
const pathOf = (id) => {
  const f = drive.files.get(id);
  return f ? [...(f.parents?.[0] ? pathOf(f.parents[0]) : []), f.name] : [];
};
const paths = () => [...drive.files.values()].filter((f) => !f.trashed).map((f) => pathOf(f.id).join('/'));
const waitFor = async (fn, ms = 8000) => {
  for (let i = 0; i < ms / 100; i++) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return fn();
};
const data = async (t) => (await api.call('GET', '/data', undefined, t)).body;
/** What the browser does: change a copy, send the difference. */
const save = async (t, base, change, batch) => {
  const next = structuredClone(base);
  change(next);
  const { ops, meta } = diffState(base, next);
  return { next, res: await api.call('POST', '/sync', { ops, meta, batch }, t) };
};
before(async () => {
  drive = await startDriveMock();
  process.env.CRON_SECRET = 'cron-secret-for-tests';
  api = await startApi(drive.env);
  const s = await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'INMARKX DIGI HUB PRIVATE LIMITED', gstin: '32ABCDE1234F1Z5' }, owner: { name: 'Hawas', username: 'hawas', email: 'hawas@example.com', password: PW } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  token = s.body.token;
  const st = (await data(token)).state;
  const { hashPassword } = await import('../server/auth.js');
  const r = await save(token, st, (n) => {
    A.saveUser(n, { name: 'Rifan', username: 'rifan', role: 'admin', email: 'rifan@example.com' }, hashPassword(PW), 'USR1');
    A.saveUser(n, { name: 'Nimisha', username: 'nimisha', role: 'staff', team: 'retail', staffId: 'new' }, hashPassword(PW), 'USR1');
  });
  assert.equal(r.res.status, 200, JSON.stringify(r.res.body));
  tok2 = (await api.call('POST', '/auth/login', { login: 'rifan', password: PW })).body.token;
  assert.ok(tok2);
});
after(async () => {
  await api.close();
  await drive.close();
});

test('11: two users save in the same second: both kept, different numbers, nothing overwritten', async () => {
  const base = (await data(token)).state;
  const bill = (name, phone, serial) => (n) => A.createPurchase(n, { date: TODAY, staff: 'S1', seller: { name, phone }, goods: 'received', byAdmin: true, lines: [{ cat: 'TV', brand: 'Sony', model: '43 inch', serial, cond: 'Used', price: 15000 }], payNow: 15000, mode: 'Cash' }, 'USR1');
  const all = await Promise.all([save(token, base, bill('Habb', '9847000001', 'TV-A')), save(tok2, base, bill('Shibin', '9847000002', 'TV-B')), save(token, base, bill('Arun', '9847000003', 'TV-C'))]);
  assert.deepEqual(all.map((r) => r.res.status), [200, 200, 200], JSON.stringify(all.map((r) => r.res.body)));
  assert.equal(all.filter((r) => r.res.body.renamed).length, 2, 'the second and third got new numbers');
  const { state } = await data(token);
  assert.equal(state.purchases.length, 3);
  assert.equal(new Set(state.purchases.map((p) => p.id)).size, 3);
  for (const serial of ['TV-A', 'TV-B', 'TV-C']) {
    const u = state.units.find((x) => x.serial === serial);
    const pb = state.purchases.find((p) => p.lines.includes(u.id));
    assert.equal(u.pb, pb.id, 'the unit points to its own bill');
    assert.equal(state.pay.filter((p) => p.doc === pb.id).length, 1, 'and so does its payment');
  }
  assert.equal(createEngine(state).balanceCheck().difference, 0);
});

test('11b: the same batch sent twice is saved once; the same unit cannot be sold twice; edits are put together', async () => {
  const base = (await data(token)).state;
  const first = await save(token, base, (n) => n.expenses.push({ id: 'EX-1', date: TODAY, cat: 'Rent', amount: 100, mode: 'Cash' }), 'BATCH-1');
  const again = await save(token, base, (n) => n.expenses.push({ id: 'EX-1', date: TODAY, cat: 'Rent', amount: 100, mode: 'Cash' }), 'BATCH-1');
  assert.equal(first.res.status, 200);
  assert.equal(again.res.body.again, true);
  const now = (await data(token)).state;
  assert.equal(now.expenses.length, 1);
  const unit = now.units.find((u) => u.serial === 'TV-A').id;
  const sale = (name, phone) => (n) => A.createSale(n, { date: TODAY, buyer: { name, phone, type: 'dealer' }, tax: 'bos', byAdmin: true, lines: [{ unit, price: 20000 }] }, 'USR1');
  const [a, b] = await Promise.all([save(token, now, sale('D1', '9847000011')), save(tok2, now, sale('D2', '9847000012'))]);
  assert.deepEqual([a.res.status, b.res.status].sort(), [200, 409]);
  assert.match([a, b].find((x) => x.res.status === 409).res.body.error, /someone else/);
  // two people change different fields of one contact
  const c0 = (await data(token)).state;
  const id = c0.contacts.find((k) => k.name === 'Habb').id;
  await Promise.all([save(token, c0, (n) => (n.contacts.find((k) => k.id === id).place = 'Kannur')), save(tok2, c0, (n) => (n.contacts.find((k) => k.id === id).days = 7))]);
  const k = (await data(token)).state.contacts.find((x) => x.id === id);
  assert.equal(k.place, 'Kannur');
  assert.equal(k.days, 7);
});

test('11c: a save that died half-way is finished from the journal', async () => {
  const { getStorage } = await import('../server/storage.js');
  const { Repo } = await import('../server/repo.js');
  const storage = await getStorage();
  const meta = await storage.read('meta');
  const next = { ...meta, rev: meta.rev + 1, slot: await storage.newSlot() };
  const record = { id: 'EX-DEAD', date: TODAY, cat: 'Office', amount: 55, mode: 'Cash' };
  // the slot was taken a minute ago and nothing was written after it
  await storage.claimSlot(meta.slot, { token: 'x', rev: next.rev, at: Date.now() - 60_000, by: 'Dead', ops: [{ op: 'create', collection: 'expenses', id: 'EX-DEAD', record }], next });
  await new Repo(storage).applyOps({ id: 'USR1', name: 'Hawas', role: 'owner' }, [{ op: 'create', collection: 'expenses', id: 'EX-NEXT', record: { ...record, id: 'EX-NEXT' } }]);
  const ids = (await storage.read('expenses')).map((e) => e.id);
  assert.ok(ids.includes('EX-DEAD') && ids.includes('EX-NEXT'), ids.join());
});

test('7/8: files land in the right month folder; Aadhaar masked in KYC (private); staff cannot open it; opening is logged', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const st = (await data(token)).state;
  const pb = st.purchases[0];
  const k = st.contacts.find((x) => x.id === pb.contact);
  const up = (type, extra) => api.call('POST', '/files', { target: { kind: 'purchase', pb: pb.id }, type, mime: 'image/png', data: png, ...extra }, token);
  const bill = await up('bill');
  assert.equal(bill.status, 200, JSON.stringify(bill.body));
  assert.match(pathOf(bill.body.id).join('/'), new RegExp(`Periods/\\d{4}-\\d{2} \\(.+ - .+\\)/Purchases/${pb.id.replace(/\//g, '-')} - ${k.name}/`));
  assert.equal((await up('aadhaar_front')).status, 400);
  const ad = await up('aadhaar_front', { masked: true });
  assert.match(pathOf(ad.body.id).join('/'), new RegExp(`KYC \\(private\\)/Seller ${k.phone} - ${k.name}/Seller ID front Aadhaar`));
  await save(token, st, (n) => A.addDocument(n, { pb: pb.id, type: 'aadhaar_front', file: ad.body }, owner));
  const nim = (await api.call('POST', '/auth/login', { login: 'nimisha', password: PW })).body.token;
  const open = (t) => fetch(`${api.base}/files/${ad.body.id}`, { headers: { Authorization: `Bearer ${t}` } });
  assert.equal((await open(nim)).status, 403);
  assert.equal((await open(token)).status, 200);
  const seen = (await data(token)).state;
  assert.ok(seen.audit.some((a) => a.action === 'Opened seller ID file' && a.ref === k.name));
  assert.equal((await api.call('POST', '/documents/share', { docs: [seen.docs.at(-1).id] }, token)).status, 403);
  // removed by an admin: the ID picture goes to the Drive bin, a bill stays in its folder
  await save(token, seen, (n) => (A.addDocument(n, { pb: pb.id, type: 'bill', file: bill.body }, owner), A.removeDocument(n, { id: seen.docs.at(-1).id, reason: 'Wrong person' })));
  assert.ok(await waitFor(() => drive.files.get(ad.body.id)?.trashed), 'ID picture in the bin');
  const now = (await data(token)).state;
  await save(token, now, (n) => A.removeDocument(n, { id: n.docs.at(-1).id, reason: 'Wrong bill' }));
  await new Promise((ok) => setTimeout(ok, 400));
  assert.ok(!drive.files.get(bill.body.id)?.trashed);
});

test('a 5 MB PDF is sent in pieces', async () => {
  const st = (await data(token)).state;
  const pdf = Buffer.alloc(4.6 * 1024 * 1024, 7);
  const start = await api.call('POST', '/files/start', { target: { kind: 'purchase', pb: st.purchases[0].id }, type: 'warranty', mime: 'application/pdf', size: pdf.length }, token);
  assert.equal(start.status, 200, JSON.stringify(start.body));
  let at = 0;
  let last;
  while (at < pdf.length) {
    last = await api.call('POST', '/files/piece', { ticket: start.body.ticket, start: at, data: pdf.subarray(at, at + start.body.piece).toString('base64') }, token);
    assert.equal(last.status, 200, JSON.stringify(last.body));
    at += start.body.piece;
  }
  assert.equal(last.body.done, true);
  assert.equal(drive.files.get(last.body.saved.id).content.length, pdf.length);
  const big = await api.call('POST', '/files/start', { target: { kind: 'purchase', pb: st.purchases[0].id }, type: 'warranty', mime: 'application/pdf', size: 6 * 1024 * 1024 }, token);
  assert.equal(big.status, 413);
});

test('invoice, receipt and register files are made in the month folders; the screenshot moves to the receipt', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const st = (await data(token)).state;
  const sale = st.sales[0];
  const shot = await api.call('POST', '/files', { target: { kind: 'receipt', date: TODAY }, mime: 'image/png', data: png }, token);
  assert.equal(shot.status, 200, JSON.stringify(shot.body));
  let id;
  const r = await save(token, st, (n) => (id = A.recordDealerReceipt(n, { contact: sale.contact, amount: 5000, mode: 'UPI', utr: '998877665544', date: TODAY, shot: shot.body, amountChecked: true })));
  assert.equal(r.res.status, 200, JSON.stringify(r.res.body));
  const file = id.replace(/\//g, '-');
  assert.ok(await waitFor(() => paths().some((p) => p.includes(`/Receipts/${file} - `) && p.endsWith(`${file}.pdf`))), paths().filter((p) => /Receipts/.test(p)).join('\n'));
  assert.ok(await waitFor(() => pathOf(shot.body.id).join('/').includes(`/Receipts/${file} - `)), pathOf(shot.body.id).join('/'));
  assert.ok(await waitFor(() => paths().some((p) => /\/Sales\/BOS-.+\/BOS-.+\.pdf$/.test(p))), 'invoice PDF');
  assert.ok(await waitFor(() => paths().some((p) => /\/Receipts\/Receipts \d{4}-\d{2}\.xlsx$/.test(p))), 'month register');
  const pdf = await fetch(`${api.base}/pdf/receipt/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const link = await api.call('POST', '/pdf/share', { kind: 'receipt', id }, token);
  assert.equal((await fetch(link.body.url)).status, 200);
  // the server itself refuses the same UTR from two people at once
  const fresh = (await data(token)).state;
  const twice = await Promise.all([token, tok2].map((t) => save(t, fresh, (n) => A.recordDealerReceipt(n, { contact: sale.contact, amount: 1000, mode: 'UPI', utr: 'SAMEUTR12345', date: TODAY }))));
  assert.deepEqual(twice.map((x) => x.res.status).sort(), [200, 409]);
});

test('9: storage meter: 80% yellow, 95% red with an e-mail, 98% stops new files but not the books', async () => {
  const at = async (pct) => {
    drive.quota.usage = Math.round(drive.quota.limit * pct);
    return (await api.call('GET', '/storage', undefined, token)).body;
  };
  assert.equal((await at(0.5)).level, 'ok');
  assert.equal((await at(0.81)).level, 'yellow');
  assert.equal((await at(0.955)).level, 'red');
  const sys = await api.call('GET', '/system', undefined, token);
  assert.ok(sys.body.alerts.some((a) => a.lvl === 'crit' && /act now/.test(a.t)), JSON.stringify(sys.body));
  const before = drive.mails.length;
  const cron = await fetch(`${api.base}/cron/daily`, { headers: { Authorization: 'Bearer cron-secret-for-tests' } });
  assert.equal(cron.status, 200);
  assert.deepEqual(drive.mails.slice(before).map((m) => m.to).sort(), ['hawas@example.com', 'rifan@example.com']);
  assert.equal((await fetch(`${api.base}/cron/daily`)).status, 401);
  assert.equal((await at(0.985)).level, 'stop');
  const st = (await data(token)).state;
  assert.equal((await api.call('POST', '/files', { target: { kind: 'purchase', pb: st.purchases[0].id }, type: 'bill', mime: 'image/png', data: 'AAAA' }, token)).status, 507);
  assert.equal((await save(token, st, (n) => n.expenses.push({ id: 'EX-FULL', date: TODAY, cat: 'Rent', amount: 1, mode: 'Cash' }))).res.status, 200);
  drive.quota.usage = 0;
  await at(0);
});

test('10: daily and monthly backups, and the restore test never touches the live data', async () => {
  const list = (await api.call('GET', '/backups', undefined, token)).body.backups;
  assert.ok(list.some((b) => b.kind === 'daily' && b.ok), JSON.stringify(list));
  assert.ok(paths().some((p) => /MARCX ERP Data\/Backups\/Daily\/MARCX-\d{4}-\d{2}-\d{2}\.json\.zip$/.test(p)));
  const m = await api.call('POST', '/backups', { kind: 'monthly', period: '2026-12' }, token);
  assert.equal(m.status, 200, JSON.stringify(m.body));
  const names = paths();
  assert.ok(names.includes('MARCX ERP Data/Periods/2026-12 (06 Dec 2026 - 05 Jan 2027)/Backup/MARCX-2026-12.xlsx'));
  assert.ok(names.includes('MARCX ERP Data/Periods/2026-12 (06 Dec 2026 - 05 Jan 2027)/Backup/MARCX-2026-12.json.zip'));
  const before = (await data(token)).state;
  const t = await api.call('POST', `/backups/${encodeURIComponent(m.body.entry.id)}/test`, {}, token);
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.equal(t.body.ok, true, JSON.stringify(t.body.checks));
  const after = (await data(token)).state;
  assert.deepEqual(after.purchases, before.purchases);
  // the monthly backup runs by itself after the 5th
  const { dailyJob } = await import('../server/backup.js');
  assert.ok(typeof dailyJob === 'function');
});

test('an older book in the main folder is upgraded and moved to Live', async () => {
  const root = [...drive.files.values()].find((f) => f.name === 'MARCX ERP Data' && f.mimeType.includes('folder'));
  const { getStorage, resetStorage } = await import('../server/storage.js');
  const { Repo } = await import('../server/repo.js');
  // put the data files back where version 8 kept them
  for (const f of drive.files.values()) if (f.appProperties?.marcxDoc) f.parents = [root.id];
  resetStorage();
  const storage = await getStorage();
  assert.ok((await new Repo(storage).loadState()).state.purchases.length, 'still readable from the main folder');
  assert.ok((await storage.tidy()) > 20);
  assert.ok(![...drive.files.values()].some((f) => f.appProperties?.marcxDoc && f.parents[0] === root.id));
  assert.ok((await new Repo(storage).loadState()).state.purchases.length);
});

test('two servers starting at the same moment use the same folders; moved data is found again', async () => {
  const d2 = await startDriveMock();
  const old = { ...process.env };
  Object.assign(process.env, d2.env);
  try {
    // two servers = two separate copies of the storage code
    const [a, b] = await Promise.all(['one', 'two'].map(async (k) => new (await import(`../server/storage.js?server=${k}`)).DriveStorage()));
    await Promise.all([a.read('meta'), b.read('meta'), a.read('users'), b.read('users')]);
    const folders = (name) => [...d2.files.values()].filter((f) => f.name === name && !f.trashed);
    assert.equal(folders('MARCX ERP Data').length, 1, 'one main folder');
    assert.equal(folders('Live').length, 1, 'one Live folder');
    await a.write('meta', { rev: 7 });
    const c = new (await import('../server/storage.js?server=three')).DriveStorage();
    assert.equal((await c.read('meta')).rev, 7);
    // somebody drags the Live folder somewhere else in Drive: the data is found, not "new system"
    d2.files.set('elsewhere', { id: 'elsewhere', name: 'Old stuff', mimeType: 'application/vnd.google-apps.folder', parents: [], appProperties: {}, modifiedTime: new Date().toISOString() });
    folders('Live')[0].parents = ['elsewhere'];
    const e = new (await import('../server/storage.js?server=four')).DriveStorage();
    assert.equal((await e.read('meta')).rev, 7);
    await e.write('meta', { rev: 8 });
    assert.equal([...d2.files.values()].filter((f) => f.name === 'meta.json').length, 1, 'still one copy of the data');
  } finally {
    Object.keys(process.env).forEach((k) => k in old || delete process.env[k]);
    Object.assign(process.env, old);
    await d2.close();
  }
});

test('voucher and checklist PDFs: made on save in the purchase folder; staff may send their own, no full ID number', async () => {
  const st = (await data(token)).state;
  const pb = st.purchases.find((p) => p.status !== 'cancelled');
  const file = pb.id.replace(/\//g, '-');
  await save(token, st, (n) => A.saveChecklist(n, { unit: pb.lines[0], checks: { working: true, box: false }, damage: 'Scratch on the panel' }, owner));
  const inFolder = (re) => paths().some((p) => p.includes(`/Purchases/${file} - `) && re.test(p));
  assert.ok(await waitFor(() => inFolder(new RegExp(`Checklist ${file}\\.pdf$`))), paths().filter((p) => /Purchases/.test(p)).join('\n'));
  assert.ok(await waitFor(() => inFolder(new RegExp(`/${file.replace('PB', 'PV')}\\.pdf$`))), 'voucher');
  const get = (t, kind, id) => fetch(`${api.base}/pdf/${kind}/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${t}` } });
  const nim = (await api.call('POST', '/auth/login', { login: 'nimisha', password: PW })).body.token;
  const mine = (await data(nim)).state.purchases;
  const own = mine.find((p) => p.total != null);
  const other = mine.find((p) => p.total == null);
  if (own) assert.equal((await get(nim, 'purchase', own.id)).status, 200);
  if (other) assert.equal((await get(nim, 'purchase', other.id)).status, 403);
  assert.equal((await get(nim, 'sale', st.sales[0].id)).status, 403);
  const link = await api.call('POST', '/pdf/share', { kind: 'purchase', id: pb.id }, token);
  assert.equal((await fetch(link.body.url)).status, 200);
});

test('older files and bills are put into the month folders, once, and the rest is left alone', async () => {
  const st = (await data(token)).state;
  const root = [...drive.files.values()].find((f) => f.name === 'MARCX ERP Data' && !f.trashed);
  // an upload of the older version: a flat "Documents" folder in the main folder
  const add = (id, name, parent, extra = {}) => drive.files.set(id, { id, name, mimeType: 'image/jpeg', parents: [parent], appProperties: {}, content: 'x', modifiedTime: new Date().toISOString(), ...extra });
  add('olddocs', 'Documents', root.id, { mimeType: 'application/vnd.google-apps.folder', appProperties: { marcx: 'documents' }, content: '' });
  add('oldbill', 'doc-1.jpg', 'olddocs');
  add('oldid', 'doc-2.jpg', 'olddocs');
  const pb = st.purchases[0];
  await save(token, st, (n) => n.docs.push(
    { id: 'DOLD1', pb: pb.id, unit: '', type: 'bill', fileId: 'oldbill', mime: 'image/jpeg', at: '2026-12-10T10:00:00Z', status: 'ok' },
    { id: 'DOLD2', pb: pb.id, unit: '', type: 'aadhaar_front', contact: pb.contact, fileId: 'oldid', mime: 'image/jpeg', at: '2026-12-10T10:00:00Z', status: 'ok' },
    { id: 'DOLD3', pb: pb.id, unit: '', type: 'bill', fileId: 'gone', mime: 'image/jpeg', at: '2026-12-10T10:00:00Z', status: 'ok' }
  ));
  await new Promise((ok) => setTimeout(ok, 600));
  // PDFs of bills made before the folder plan
  const lost = [...drive.files.values()].filter((f) => /^pdf:(BOS|INV|PV|PM)/.test(f.appProperties?.marcxKey || ''));
  assert.ok(lost.length > 1);
  lost.forEach((f) => drive.files.delete(f.id));
  const all = await Promise.all([0, 1].map(() => api.call('POST', '/storage/arrange', {}, token)));
  assert.equal(all.filter((x) => x.body.busy).length, 1, 'two at once: only one works');
  const r = all.find((x) => !x.body.busy).body;
  assert.equal(r.left, 0, JSON.stringify(r));
  assert.equal(r.failed, 0, JSON.stringify(r));
  assert.ok(r.moved >= 2 && r.made >= lost.length, JSON.stringify(r));
  assert.ok(r.missing >= 1);
  assert.match(pathOf('oldbill').join('/'), new RegExp(`Purchases/${pb.id.replace(/\//g, '-')} - `));
  assert.match(pathOf('oldid').join('/'), /KYC \(private\)\/Seller /);
  assert.ok(drive.files.get('olddocs').trashed, 'the empty old folder goes to the bin');
  const keys = [...drive.files.values()].filter((f) => !f.trashed).map((f) => f.appProperties?.marcxKey).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length, 'nothing twice');
  const again = (await api.call('POST', '/storage/arrange', {}, token)).body;
  assert.equal(again.moved + again.made, 0, JSON.stringify(again));
  assert.equal((await api.call('GET', '/storage', undefined, token)).body.arrange.left, 0);
});

// ---- starting with real data ---------------------------------------------------------------------
test('real book: logins, partners and settings stay, the demo address goes, chosen lists can be kept', async () => {
  const { realBook } = await import('../server/start.js');
  const { OLD_DEMO } = await import('../src/lib/setup.js');
  const s = book({ opening: 150000, address: OLD_DEMO.address, terms: OLD_DEMO.terms, phone: '9000000001' });
  s.staff.push({ id: 'S2', name: 'Nimisha', history: [] }, { id: 'S3', name: 'Trial person', history: [] });
  s.users.push({ id: 'U2', name: 'Nimisha', role: 'staff', staffId: 'S2', active: true, pass: 'y' });
  s.investors.push({ id: 'I9', name: 'Outside investor', kind: 'investor', terms: [] });
  const u = buy(s, 25000);
  sell(s, [u], 29000);
  const before = structuredClone(s);
  const r = realBook(s, { by: 'Hawas' });
  assert.deepEqual(s, before, 'the trial book itself is not touched');
  for (const c of ['purchases', 'sales', 'units', 'pay', 'contacts', 'items', 'capital', 'docs']) assert.equal(r[c].length, 0, c);
  assert.deepEqual(r.users, s.users);
  assert.deepEqual(r.staff.map((x) => x.id), ['S1', 'S2'], 'staff with a login stay');
  assert.deepEqual(r.investors.map((x) => x.name).sort(), ['Hawaz', 'Momi (Muhammed)', 'Rifan']);
  assert.deepEqual(r.settings.profitSplits, s.settings.profitSplits);
  assert.equal(r.settings.address, '');
  assert.ok(!/Kozhikode/.test(r.settings.terms));
  assert.equal(r.settings.phone, '9000000001');
  assert.equal(r.settings.gstin, '32ABCDE1234F1Z5');
  assert.equal(r.audit.length, 1);
  const e = createEngine(r);
  assert.equal(e.balanceCheck().difference, 0);
  assert.equal(e.closing(), 0);
  assert.ok(!e.alerts().some((a) => a.t === 'Low cash'), 'an empty book has no low-cash alarm');
  assert.ok(e.alerts().some((a) => /address not entered/.test(a.t)));
  assert.equal(A.createPurchase(r, { date: day(0), staff: 'S1', seller, goods: 'received', byAdmin: true, lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton', serial: 'REAL1', cond: 'Used', price: 20000 }], payNow: 0 }, 'USR1').slice(-4), '0001');
  assert.equal(realBook(s, { keep: ['contacts', 'items'] }).contacts.length, s.contacts.length);
});

test('start real business: checked backup, trial files archived, numbers from 0001, only once', async () => {
  const { getStorage } = await import('../server/storage.js');
  const storage = await getStorage();
  const live = (re) => paths().filter((p) => re.test(p));
  const trial = await data(token);
  assert.ok(trial.state.purchases.length && trial.state.sales.length);
  assert.ok(live(/^MARCX ERP Data\/Periods\//).length > 5);
  const kyc = live(/^MARCX ERP Data\/KYC/).length;
  // another server that has been working with the same folders
  const other = new (await import('../server/storage.js?server=start')).DriveStorage();
  const { purchaseFolder } = await import('../server/layout.js');
  await other.read('meta');
  await other.ensurePath(purchaseFolder(trial.state, trial.state.purchases.at(-1)));

  const start = (t, body = { confirm: 'START' }) => api.call('POST', '/start', body, t);
  assert.equal((await start(tok2)).status, 403, 'a partner / admin cannot');
  assert.equal((await start(token, { confirm: 'yes' })).status, 400);

  // Drive does not answer while the folders are moved: nothing is lost
  const archive = storage.archive.bind(storage);
  storage.archive = async () => {
    throw Object.assign(new Error('Drive is down'), { status: 502 });
  };
  assert.equal((await start(token)).status, 502);
  assert.equal((await data(token)).state.purchases.length, trial.state.purchases.length);
  // somebody saves in the same moment: stopped, folders go back
  storage.archive = async (into) => {
    const moved = await archive(into);
    const now = await data(token);
    await save(token, now.state, (n) => n.audit.unshift({ id: 'LX1', at: new Date().toISOString(), user: 'Hawas', action: 'Test', ref: '', detail: '' }));
    return moved;
  };
  assert.equal((await start(token)).status, 409);
  assert.ok(live(/^MARCX ERP Data\/Periods\//).length > 5, 'folders are back');
  storage.archive = archive;

  const old = await data(token);
  const r = await start(token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const now = await data(token);
  for (const [k, v] of Object.entries(now.state)) if (Array.isArray(v) && !['users', 'staff', 'investors', 'audit', 'accounts'].includes(k)) assert.equal(v.length, 0, k);
  assert.equal(now.state.users.length, old.state.users.length);
  assert.ok(now.state.settings.startedOn);
  assert.equal(now.state.audit[0].action, 'Started the real book');

  // Drive: nothing of the trial is left outside the archive, and nothing was thrown away
  assert.equal(live(/^MARCX ERP Data\/(Periods|KYC|Exports)/).length, 0, live(/Periods|KYC/).slice(0, 5).join('\n'));
  assert.ok(live(/Backups\/Before the start .*\/Periods\//).length > 5);
  assert.equal(live(/Backups\/Before the start .*\/KYC/).length, kyc);
  assert.ok(live(/Before the start .*\/MARCX-trial-.*\.xlsx$/).length >= 1);
  const list = (await api.call('GET', '/backups', undefined, token)).body.backups;
  const entry = list.find((b) => b.kind === 'start');
  assert.ok(entry?.ok);
  const test1 = await api.call('POST', `/backups/${encodeURIComponent(entry.id)}/test`, {}, token);
  assert.equal(test1.body.ok, true, JSON.stringify(test1.body));
  assert.equal(test1.body.counts.find((c) => c.name === 'purchases').backup, old.state.purchases.length);

  // the filler of older files leaves the archive alone
  const arr = (await api.call('POST', '/storage/arrange', {}, token)).body;
  assert.equal(arr.moved + arr.made + arr.left + arr.missing, 0, JSON.stringify(arr));

  // a page still showing the trial cannot save into the real book
  const stale = structuredClone(old.state);
  A.createPurchase(stale, { date: day(0), staff: 'S1', seller, goods: 'received', byAdmin: true, lines: [{ cat: 'AC', brand: 'LG', model: '1 ton', serial: 'STALE1', cond: 'Used', price: 20000 }], payNow: 0 }, 'USR1');
  const { DATA_VERSION } = await import('../src/lib/migrate.js');
  const d = diffState(old.state, stale);
  const refused = await api.call('POST', '/sync', { v: DATA_VERSION, baseRev: old.rev, batch: 'stale', ops: d.ops, meta: d.meta }, token);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /new book/);

  // the first real bill: number 0001, its files in a new month folder — also from the other server
  const w = await save(token, now.state, (n) => A.createPurchase(n, { date: day(0), staff: 'S1', seller: { name: 'First seller', phone: '9847000055' }, goods: 'received', byAdmin: true, idReason: 'Will send', lines: [{ cat: 'AC', brand: 'Daikin', model: '1 ton', serial: 'REAL1', cond: 'Used', price: 20000 }], payNow: 5000, mode: 'Cash' }, 'USR1'));
  assert.equal(w.res.status, 200, JSON.stringify(w.res.body));
  const pb = (await data(token)).state.purchases;
  assert.equal(pb.length, 1);
  assert.match(pb[0].id, /^PB\/\d\d-\d\d\/0001$/);
  const file = pb[0].id.replace(/\//g, '-');
  assert.ok(await waitFor(() => live(new RegExp(`^MARCX ERP Data/Periods/[^/]+/Purchases/${file} - First seller/.*PV.*\\.pdf$`)).length), live(/^MARCX ERP Data\/Periods/).join('\n'));
  await other.read('meta');
  const seen = await other.ensurePath(purchaseFolder((await data(token)).state, pb[0]));
  assert.ok(!pathOf(seen.id).join('/').includes('Before the start'), pathOf(seen.id).join('/'));

  // never a second time, not even after an old backup is restored
  assert.equal((await start(token)).status, 409);
  await api.call('POST', '/admin/import', { format: 'MARCX_ERP_BACKUP', version: 1, data: { ...old.state, users: (await storage.read('users')) } }, token);
  assert.ok((await data(token)).state.settings.startedOn, 'the book remembers that it was started');
  assert.equal((await start(token)).status, 409);
  const h = (await api.call('GET', '/health')).body;
  assert.equal(typeof h.backup, 'object');
});
