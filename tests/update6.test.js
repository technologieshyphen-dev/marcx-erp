// Request of 30 December 2026, Parts 9 to 12: purchase numbers MX-444 …, only the owner deletes (copy first), e-mails with a
// log and switches, investor profit. No real names, addresses or amounts here.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as A from '../src/lib/actions.js';
import { can, canAdd } from '../src/lib/access.js';
import { mayDecide, requestChange } from '../src/lib/approvals.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays } from '../src/lib/format.js';
import { mailOn } from '../src/lib/mails.js';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { refPath } from '../src/lib/refpath.js';
import { removeMany } from '../src/lib/remove.js';
import { billName, buyName, lastBuyNo, nextBuyName, oldBuyNo, renameTemps, setBuySeries, setSaleSeries, startBuySeries, withoutSheetNo } from '../src/lib/series.js';
import { wordsIn } from '../src/lib/stocklist.js';
import { createEmptyData } from '../src/lib/setup.js';
import { diffState } from '../src/sync/diff.js';
import { renameText, shiftsFor } from '../src/sync/renumber.js';
import { hashPassword } from '../server/auth.js';
import { keepCopies, makeDeletedSheet } from '../server/deleted.js';
import { redactFor } from '../server/policy.js';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

const PW = 'Strong#Pass1';
const hawas = { id: 'USR1', name: 'Hawas', role: 'owner', active: true };
const rifan = { id: 'USR2', name: 'Rifan', role: 'admin', active: true };
let n = 0;
const line = (x = {}) => ({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `SX${++n}`, cond: 'Used', price: 20000, ...x });
const buy = (s, more = {}, lines = [line()]) => A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines, payNow: 0, ...more }, 'USR1');
const book = () => createEmptyData({ company: 'TEST TRADERS', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: addDays(TODAY, -20) }, { name: 'Hawas', username: 'hawas', email: 'owner@example.com', pass: 'x' });
const P = (s, id) => s.purchases.find((p) => p.id === id);

// ---- Part 9 ----------------------------------------------------------------------------------------------------------
test('9.1–9.3: purchases go on after the last number of the sheet, without year or slash; the owner can set the next one', () => {
  const s = book();
  const a = buy(s, { remark: 'Sheet: mrc-386' });
  const b = buy(s, { remark: 'Sheet bill mrc-442' });
  const c = buy(s, { notes: 'mrc 443, paid by UPI' });
  const d = buy(s, { remark: 'No remote' });
  assert.match(a, /^PB\/\d\d-\d\d\/0001$/, 'the old series until the server starts the new one');
  assert.deepEqual([a, b, c, d].map((id) => buyName(P(s, id))), ['MX-386', 'MX-442', 'MX-443', d]);
  assert.deepEqual([oldBuyNo(P(s, b)), oldBuyNo(P(s, d))], [b, '']);
  assert.deepEqual(withoutSheetNo(s).map((p) => p.id), [d], 'the list for the owner');
  assert.equal(startBuySeries(s), 'MX-444');
  assert.equal(startBuySeries(s), '', 'once');
  assert.equal(nextBuyName(s), 'MX-444');
  assert.deepEqual([buy(s), buy(s, { remark: 'sheet mrc-999' })], ['MX-444', 'MX-445']);
  assert.equal(buyName(P(s, 'MX-445')), 'MX-445', 'its own number stays, whatever is in the remark');
  assert.throws(() => setBuySeries(s, 445), /MX-445 is used already/);
  setBuySeries(s, 500);
  assert.equal(buy(s), 'MX-500');
  assert.equal(lastBuyNo(s), 500);
  // vouchers and sales keep their own numbers
  assert.match(A.recordPayment(s, { kind: 'out', doc: 'MX-500', amount: 100, date: TODAY, mode: 'Cash' }) || s.pay.at(-1).id, /^PM\//);
  setSaleSeries(s, { prefix: 'MRC', next: 1200 });
  const sale = A.createSale(s, { date: TODAY, buyer: { name: 'Dealer', phone: '9847000011', type: 'dealer' }, tax: 'margin', lines: [{ unit: P(s, 'MX-500').lines[0], price: 26000 }], byAdmin: true }, 'USR1');
  assert.equal(sale, 'MRC-1200');
  assert.throws(() => setSaleSeries(s, { prefix: 'MX', next: 1950 }), /another kind/);
});

test('9.2: the sheet number shows everywhere, the old number is found too; staff get it without the remark', () => {
  const s = book();
  const b = buy(s, { remark: 'Sheet bill mrc-442, paid 20000' });
  startBuySeries(s);
  const c = createEngine(s);
  assert.equal(c.billNo(b), 'MX-442');
  assert.equal(c.moves().find((m) => m.type === 'purchase').no, 'MX-442');
  assert.equal(c.weOwe()[0].lines[0].bill, 'MX-442');
  for (const q of ['MX-442', 'mx-442', b]) assert.equal(refPath(s, hawas, q), `/purchases?open=${encodeURIComponent(b)}`, q);
  s.users.push({ id: 'U9', name: 'Asha', username: 'asha', role: 'staff', staffId: P(s, b).staff, active: true });
  Object.assign(P(s, b), { enteredBy: 'USR1', enteredAt: '2026-12-01T06:00:00.000Z' });
  const seen = redactFor(s, s.users.at(-1)).purchases[0];
  assert.equal(buyName(seen), 'MX-442');
  assert.equal(seen.total, P(s, b).total, 'an own bill comes whole');
  assert.equal(redactFor(s, { id: 'U8', role: 'staff', staffId: 'S8', active: true }).purchases.length, 0);
  const office = redactFor(s, { id: 'U7', role: 'ops', active: true }).purchases[0];
  assert.equal(buyName(office), 'MX-442');
  assert.ok(!JSON.stringify(office).includes('20000'), 'the office gets the number without the remark it stands in');
});

test('9.4: temporary serials are TMP-26-…, the old ones are renamed once and found by the old name', () => {
  const s = book();
  s.n['MX-26'] = 63;
  const pb = buy(s, {}, [line(), line()]);
  const [u, v] = P(s, pb).lines.map((id) => s.units.find((x) => x.id === id));
  Object.assign(u, { serial: 'MX-26-0063', noSerial: { reason: 'Sticker removed' } });
  Object.assign(v, { serial: 'REAL1', tempId: 'MX-26-0012' });
  assert.equal(renameTemps(s), 2);
  assert.deepEqual([u.serial, v.tempId, s.n['TMP-26']], ['TMP-26-0063', 'TMP-26-0012', 63]);
  assert.equal(renameTemps(s), 0);
  assert.ok(wordsIn('mx-26-0063', u.serial), 'the old sticker still finds it');
  const next = buy(s, { date: '2026-12-29' }, [line({ serial: '', noSerial: true, noSerialReason: 'Sticker removed' })]);
  assert.match(s.units.find((x) => x.id === P(s, next).lines[0]).serial, /^TMP-26-0064$/);
  // two people at the same moment
  const shifts = shiftsFor({ MX: 443, 'TMP-26': 3 }, { MX: 444, 'TMP-26': 4 }, { MX: 445, 'TMP-26': 5 });
  assert.equal(renameText('MX-444 (was MX-443) TMP-26-0004 PM/26-27/0004', shifts), 'MX-446 (was MX-443) TMP-26-0006 PM/26-27/0004');
});

// ---- Part 12 ---------------------------------------------------------------------------------------------------------
test('12: “Pay profit” and “Pay commission” are typed by the owner: an expense with the name, the capital stays', () => {
  const s = book();
  const id = A.savePerson(s, { name: 'Test Investor', kind: 'investor', group: 'investor', email: 'inv@example.com' });
  A.addCapitalEntry(s, { who: id, kind: 'introduced', amount: 100000, date: addDays(TODAY, -10), mode: 'Cash' });
  A.addCapitalEntry(s, { who: id, kind: 'withdrawn', amount: 40000, date: addDays(TODAY, -5), mode: 'Cash' });
  let c = createEngine(s);
  assert.equal(c.balanceDays, undefined, 'nothing is worked out in percent');
  const before = { cash: c.money().total, profit: c.totalProfit().profit, put: c.putIn(), bal: c.capBalance(id) };
  assert.throws(() => A.payInvestor(s, { who: id, amount: 0 }), /Type the amount/);
  assert.throws(() => A.addExpense(s, { date: TODAY, cat: 'Investor profit', amount: 5, mode: 'Cash' }), /choose the investor/);
  assert.throws(() => A.payInvestor(s, { who: id, cat: 'Office', amount: 5 }), /Profit or commission/);
  A.payInvestor(s, { who: id, amount: 500, mode: 'Cash', remark: 'December' });
  A.payInvestor(s, { who: id, cat: 'Investor commission', amount: 70, mode: 'Cash' });
  c = createEngine(s);
  const x = s.expenses[0];
  assert.deepEqual([x.cat, x.desc, x.who, x.status], ['Investor profit', 'Investor profit · Test Investor', id, 'ok']);
  assert.equal(c.money().total, before.cash - 570, 'Money now goes down');
  assert.equal(c.totalProfit().profit, before.profit - 570, 'a cost of the business');
  assert.deepEqual([c.putIn(), c.capBalance(id)], [before.put, before.bal], 'his money stays as it is');
  assert.equal(c.totalProfit().difference, 0, 'both ways the same');
  assert.deepEqual(c.paidTo(id).map((y) => y.amount), [500, 70]);
});

test('12.5: only the owner sees partners and investors; the sums of an admin and the CA stay right', () => {
  const s = book();
  const id = A.savePerson(s, { name: 'Quiet Investor', kind: 'investor', group: 'investor', email: 'quiet@example.com', phone: '9847000077' });
  A.addCapitalEntry(s, { who: id, kind: 'introduced', amount: 76543, date: TODAY, mode: 'Cash', remark: 'from Quiet' });
  const pb = buy(s, { fund: [{ who: id, amount: 20000 }] });
  A.payInvestor(s, { who: id, amount: 321, mode: 'Cash', remark: 'for Quiet' });
  s.mails = [{ id: 'M1', to: 'quiet@example.com', kind: 'invest', subject: 'We received your money' }];
  s.audit.unshift({ id: 'L1', at: '', user: 'Hawas', action: 'Paid investor profit', ref: 'Quiet Investor', detail: '' });
  const full = createEngine(s);
  for (const role of ['admin', 'accountant', 'ops', 'staff', 'billing']) {
    const u = { id: `U-${role}`, name: role, role, active: true };
    const got = redactFor(s, u);
    assert.ok(!/quiet/i.test(JSON.stringify(got)), role);
    assert.equal(can(u, 'investors'), false, role);
    assert.equal(canAdd(u, 'investors'), false, role);
    if (!['admin', 'accountant'].includes(role)) continue;
    const c = createEngine(got);
    assert.deepEqual([c.totalProfit().profit, c.totalProfit().difference, c.putIn(), c.money().total], [full.totalProfit().profit, 0, full.putIn(), full.money().total], role);
    assert.equal(P(got, pb).fund, undefined);
  }
  assert.ok(can(hawas, 'investors') && canAdd(hawas, 'investors'));
  assert.equal(mayDecide(rifan, { action: 'deleteMany' }), false);
  assert.equal(mayDecide(rifan, { action: 'editPurchase' }), true);
});

test('10.2: without the row in the sheet there is no copy, and the caller gets an error', async () => {
  const s = book();
  const pb = buy(s);
  const docs = {};
  const storage = { read: async (k) => structuredClone(docs[k] ?? null), write: async (k, v) => void (docs[k] = v), makeSheet: async () => { throw new Error('Drive is away'); }, sheetInfo: async () => null };
  await assert.rejects(keepCopies({ storage }, s, hawas, [{ items: [{ collection: 'purchases', id: pb }], reason: 'Twice' }]), /Nothing was deleted: .*Drive is away/);
  assert.deepEqual(docs.deletedlog.rows, []);
});

test('10.2: the sheet can be made before the first delete, with what waits in the recycle bin', async () => {
  const make = async (s) => {
    const docs = {};
    let file;
    const storage = {
      read: async (k) => structuredClone(docs[k] ?? null), write: async (k, v) => void (docs[k] = v),
      makeSheet: async (name, b) => { file = b; return { id: 'S1', link: 'https://sheet' }; }, sheetInfo: async () => (file ? { trashed: false } : null), readSheet: async () => file, writeSheet: async (id, b) => void (file = b),
    };
    const out = await makeDeletedSheet({ storage }, s);
    const again = await makeDeletedSheet({ storage }, s);
    assert.deepEqual(again, out);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file);
    return [out, wb.worksheets.map((w) => [w.name, w.rowCount - 1])];
  };
  const s = book();
  assert.deepEqual(await make(s), [{ name: 'MARCX deleted records', link: 'https://sheet', rows: 0 }, [['Purchases', 0]]]);
  const e = A.addExpense(s, { date: TODAY, cat: 'Office', desc: 'Pens', amount: 50, mode: 'Cash', byAdmin: true });
  removeMany(s, { items: [{ collection: 'expenses', id: e }], reason: 'Twice' }, hawas);
  assert.deepEqual(await make(s), [{ name: 'MARCX deleted records', link: 'https://sheet', rows: 1 }, [['Expenses', 1]]]);
});

// ---- on the server -------------------------------------------------------------------------------------------------------
let drive;
let api;
const tok = {};
const data = async (t = tok.hawas) => (await api.call('GET', '/data', undefined, t)).body.state;
const save = async (t, change) => {
  const base = await data(t);
  const next = structuredClone(base);
  const out = change(next);
  const { ops, meta } = diffState(base, next);
  const res = await api.call('POST', '/sync', { v: DATA_VERSION, ops, meta, batch: Math.random().toString(36) }, t);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return out;
};
const waitFor = async (fn) => {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 60));
  }
  return fn();
};
const subject = (m) => m.subject.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
const sheetFile = () => [...drive.files.values()].find((f) => f.name === 'MARCX deleted records' && !f.trashed);
const rowsOf = async (tab) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(sheetFile().content);
  const ws = wb.getWorksheet(tab);
  const [head, ...rows] = ws ? ws.getSheetValues().slice(1).map((r) => r.slice(1)) : [[]];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};
const remove = async (items, reason = 'Entered twice', t = tok.hawas) => {
  const c = await api.call('POST', '/codes', { purpose: 'remove' }, t);
  if (c.status !== 200) return c;
  return api.call('POST', '/remove', { items, reason, challenge: c.body.challenge, code: drive.mails.at(-1).code }, t);
};

before(async () => {
  drive = await startDriveMock();
  api = await startApi(drive.env);
  const s = await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'TEST TRADERS' }, owner: { name: 'Hawas', username: 'hawas', email: 'owner@example.com', password: PW } });
  tok.hawas = s.body.token;
  await save(tok.hawas, (x) => {
    Object.assign(x.settings, { openingDate: addDays(TODAY, -20), payrollFrom: '' });
    x.staff.push({ id: 'ST1', name: 'Asha', phone: '9847000009', email: 'asha@example.com', joined: addDays(TODAY, -90), team: 'retail', history: [{ from: '2026-01', basic: 15000, allow: 0, other: 0, target: 0, rate: 0, profitPct: 0, bonus: 0 }] });
    x.users.push({ id: 'USR2', name: 'Rifan', username: 'rifan', email: 'rifan@example.com', role: 'admin', active: true, pass: hashPassword(PW) }, { id: 'USR3', name: 'Asha', username: 'asha', email: '', role: 'staff', staffId: 'ST1', team: 'retail', active: true, pass: hashPassword(PW) });
  });
  for (const u of ['rifan', 'asha']) tok[u] = (await api.call('POST', '/auth/login', { login: u, password: PW })).body.token;
});
after(async () => {
  await api.close();
  await drive.close();
});

test('API 9: the series starts by itself, purchases are MX-1, MX-2 in a new book', async () => {
  const id = await save(tok.hawas, (s) => buy(s, { staff: 'ST1', payNow: 5000, mode: 'Cash', remark: 'With remote' }));
  assert.equal(id, 'MX-1');
  const s = await data();
  assert.equal(P(s, 'MX-1').enteredBy, 'USR1');
  assert.ok(await waitFor(() => [...drive.files.values()].some((f) => f.name === 'Voucher MX-1.pdf')), 'the voucher is in the folder');
  const c = await api.call('POST', '/sync', { v: DATA_VERSION, ops: [], meta: { settings: { ...s.settings, purchaseNo: { prefix: 'MX', next: 9 } }, settingsWas: s.settings } }, tok.rifan);
  assert.equal(c.status, 403, 'only the owner sets the number');
});

test('API 10.1: nobody but the owner deletes or cancels, by no way', async () => {
  const s = await data();
  const pb = s.purchases[0];
  for (const t of [tok.rifan, tok.asha]) {
    assert.equal((await api.call('POST', '/codes', { purpose: 'remove' }, t)).status, 403);
    assert.equal((await api.call('POST', '/remove', { items: [{ collection: 'purchases', id: pb.id }], reason: 'Wrong entry' }, t)).status, 403);
    assert.equal((await api.call('PATCH', `/records/purchases/${pb.id}`, { status: 'cancelled' }, t)).status, 403);
    assert.equal((await api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'delete', collection: 'contacts', id: pb.contact }] }, t)).status, 403);
  }
  assert.equal((await api.call('PATCH', `/records/contacts/${pb.contact}`, { deleted: true }, tok.rifan)).status, 403);
  assert.equal((await api.call('PATCH', `/records/purchases/${pb.id}`, { status: 'cancelled' }, tok.hawas)).status, 403, 'the owner too goes the way with the copy');
  // an admin cannot approve a delete, the owner can
  await save(tok.asha, (x) => requestChange(x, { action: 'deleteMany', args: { items: [{ collection: 'purchases', id: pb.id }], reason: 'Wrong entry' }, ref: pb.id, summary: '1 bill' }, { id: 'USR3', name: 'Asha' }));
  const id = (await data()).changes[0].id;
  const no = await api.call('POST', '/changes/decide', { ids: [id], approve: true }, tok.rifan);
  assert.match(no.body.results[0].error, /Only the owner can approve a delete/);
  assert.equal((await data()).purchases.length, 1);
  const yes = await api.call('POST', '/changes/decide', { ids: [id], approve: true }, tok.hawas);
  assert.deepEqual(yes.body.results, [{ id, ok: true }]);
  assert.equal((await data()).purchases.length, 0);
  const [row] = await rowsOf('Purchases');
  assert.deepEqual([row.What, row.Who, row['Asked by'], row.Reason, row.Number, row.Name, row.Amount, row['Entered by']], ['Deleted', 'Hawas', 'Asha', 'Wrong entry', 'MX-1', 'Raju', 20000, 'Hawas']);
  assert.match(row.Items, /Daikin 1.5 ton 3 star · SX\d+ · Used/);
  assert.match(row.Payments, /^P-1 .*5,000/);
  assert.match(row['All details'], /remark: With remote/);
  assert.ok(JSON.parse(row['Full copy']).some((r) => r.collection === 'pay' && r.record.amount === 5000), 'everything needed to put it back');
  assert.ok(row['Entered on']);
});

test('API 10.2: a delete with the code writes the row first; when Google refuses the row, nothing is deleted', async () => {
  const [a, b] = await save(tok.hawas, (s) => [A.addExpense(s, { date: TODAY, cat: 'Office', desc: 'Pens', amount: 50, mode: 'Cash', byAdmin: true }), A.addExpense(s, { date: TODAY, cat: 'Rent', desc: 'Rent', amount: 900, mode: 'Cash', byAdmin: true })]);
  drive.broken.add(sheetFile().id);
  const bad = await remove([{ collection: 'expenses', id: a }]);
  assert.equal(bad.status, 502);
  assert.match(bad.body.error, /Nothing was deleted: the copy could not be written into the Google Sheet/);
  assert.equal((await data()).expenses.length, 2, 'both are still there');
  drive.broken.clear();
  const ok = await remove([{ collection: 'expenses', id: a }]);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await data()).expenses.length, 1);
  assert.equal((await data()).bin[0].kind, 'expenses', 'and it is in the Deleted list');
  let rows = await rowsOf('Expenses');
  assert.deepEqual(rows.map((r) => [r.What, r.Number, r.Amount]), [['Deleted', 'Pens', 50]]);
  // somebody throws the sheet away: a new one with everything
  sheetFile().trashed = true;
  assert.equal((await remove([{ collection: 'expenses', id: b }])).status, 200);
  rows = await rowsOf('Expenses');
  assert.deepEqual(rows.map((r) => r.Number), ['Pens', 'Rent']);
  assert.equal((await rowsOf('Purchases')).length, 1, 'the older rows are in the new sheet');
  assert.equal((await api.call('GET', '/deleted-sheet', undefined, tok.hawas)).body.rows, 3);
  assert.equal((await api.call('GET', '/deleted-sheet', undefined, tok.rifan)).status, 403);
  // the button on the Deleted page: only for the owner, and never a second sheet
  assert.equal((await api.call('POST', '/deleted-sheet', {}, tok.rifan)).status, 403);
  const was = sheetFile().id;
  assert.equal((await api.call('POST', '/deleted-sheet', {}, tok.hawas)).body.rows, 3);
  assert.equal(sheetFile().id, was);
  assert.equal((await rowsOf('Expenses')).length, 2, 'no row twice');
});

test('API 10: items and logins are hidden with a copy; a person without entries can be deleted', async () => {
  const who = await save(tok.hawas, (s) => A.savePerson(s, { name: 'Typing Mistake', kind: 'investor', group: 'investor' }));
  const item = (await data()).items[0];
  const r = await remove([{ collection: 'investors', id: who }, { collection: 'items', id: item.id }, { collection: 'users', id: 'USR3' }], 'Not needed');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = await data();
  assert.ok(!s.investors.some((p) => p.id === who));
  assert.ok(s.items.find((x) => x.id === item.id).deleted && s.users.find((u) => u.id === 'USR3').deleted);
  assert.equal((await rowsOf('Investors'))[0].Name, 'Typing Mistake');
  const login = (await rowsOf('Logins'))[0];
  assert.ok(!/pass|scrypt|\$/.test(JSON.stringify(login)), 'no password in the sheet');
});

test('API 10.4 and 16: every code but the one of the sign-in goes only to the company mailbox', async () => {
  await api.call('POST', '/codes', { purpose: 'remove' }, tok.hawas);
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com');
  await api.call('POST', '/codes', { purpose: 'live' }, tok.hawas);
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com', 'switching Live on too');
  assert.equal((await api.call('POST', '/security', { patch: { twoStep: true } }, tok.hawas)).status, 400, 'not without the code');
  const ask = await api.call('POST', '/codes', { purpose: 'security' }, tok.hawas);
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com');
  const set = await api.call('POST', '/security', { patch: { twoStep: true, codeMails: 'second@example.com' }, challenge: ask.body.challenge, code: drive.mails.at(-1).code }, tok.hawas);
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const login = await api.call('POST', '/auth/login', { login: 'hawas', password: PW });
  assert.equal(login.body.twoStep, true);
  assert.equal(drive.mails.at(-1).to, 'marcxerp@gmail.com, second@example.com');
  const other = await api.call('POST', '/auth/login', { login: 'rifan', password: PW });
  assert.equal(other.body.twoStep, true);
  assert.equal(drive.mails.at(-1).to, 'rifan@example.com', 'else he could not sign in');
  const info = (await api.call('GET', '/mail-info', undefined, tok.hawas)).body;
  assert.deepEqual([info.from, info.deletes], ['marcxerp@gmail.com', ['marcxerp@gmail.com']]);
  // the log says that a code was sent, never which one
  const code = drive.mails.at(-1).code;
  const log = await waitFor(async () => ((l) => l.filter((m) => m.kind === 'login').length >= 2 && l)((await data()).mails));
  assert.ok(log.some((m) => m.kind === 'code' && m.to === 'marcxerp@gmail.com' && m.ok));
  assert.ok(!JSON.stringify(log).includes(code));
  assert.equal((await data(tok.rifan)).mails.length, 0, 'the log is for the owner');
  const back = await api.call('POST', '/codes', { purpose: 'security' }, tok.hawas);
  assert.equal((await api.call('POST', '/security', { patch: { twoStep: false, codeMails: '' }, challenge: back.body.challenge, code: drive.mails.at(-1).code }, tok.hawas)).status, 200);
});

test('API 11 and 12: the investor gets an e-mail for money in, money out, profit and commission; each kind has a switch', async () => {
  const who = await save(tok.hawas, (s) => A.savePerson(s, { name: 'Test Investor', kind: 'investor', group: 'investor', email: 'inv@example.com' }));
  const partner = await save(tok.hawas, (s) => A.savePerson(s, { name: 'Test Partner', kind: 'partner', email: 'par@example.com' }));
  const at = drive.mails.length;
  await save(tok.hawas, (s) => A.addCapitalEntry(s, { who, kind: 'introduced', amount: 50000, date: TODAY, mode: 'Cash' }));
  await save(tok.hawas, (s) => A.addCapitalEntry(s, { who, kind: 'withdrawn', amount: 10000, date: TODAY, mode: 'Cash' }));
  await save(tok.hawas, (s) => A.payInvestor(s, { who, amount: 640, mode: 'Cash' }));
  await save(tok.hawas, (s) => A.payInvestor(s, { who, cat: 'Investor commission', amount: 75, mode: 'Cash' }));
  await save(tok.hawas, (s) => (A.addCapitalEntry(s, { who: partner, kind: 'introduced', amount: 9000, date: TODAY, mode: 'Cash' }), A.addCapitalEntry(s, { who: partner, kind: 'profit_paid', amount: 800, date: TODAY, mode: 'Cash' })));
  await waitFor(() => drive.mails.length >= at + 6);
  const got = drive.mails.slice(at);
  const find = (re) => got.find((m) => re.test(subject(m)));
  const money = find(/You invested: ₹50,000/);
  assert.equal(money.to, 'inv@example.com');
  assert.match(money.text, /You invested ₹50,000 on \d\d-\w{3}-\d\d \(Cash\)\./);
  assert.match(money.text, /Your total in MARCX is now ₹50,000\./);
  assert.match(money.text, /നിങ്ങൾ ₹50,000 നിക്ഷേപിച്ചു \(Cash\)/, 'and in Malayalam');
  assert.match(find(/You took out: ₹10,000/).text, /Your total in MARCX is now ₹40,000\./);
  assert.match(find(/profit was paid: ₹640/).text, /Your total in MARCX is now ₹40,000\./);
  assert.ok(find(/commission was paid: ₹75/));
  const share = got.filter((m) => m.to === 'par@example.com');
  assert.equal(share.length, 2);
  const log = await waitFor(async () => ((l) => ['invest', 'withdraw', 'profit', 'commission', 'share'].every((k) => l.some((m) => m.kind === k)) && l)((await data()).mails));
  assert.ok(log, 'every kind is in the log');
  // switched off: nothing goes out
  await save(tok.hawas, (s) => void (s.settings.mails = { profit: false }));
  assert.equal(mailOn((await data()).settings, 'profit'), false);
  const now = drive.mails.length;
  const x = await save(tok.hawas, (s) => A.payInvestor(s, { who, amount: 11, mode: 'Cash' }));
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(drive.mails.length, now);
  // an admin can neither pay nor write there
  assert.equal((await api.call('POST', '/records/expenses', { id: 'EX', date: TODAY, cat: 'Investor profit', who, amount: 5, mode: 'Cash' }, tok.rifan)).status, 403);
  assert.equal((await api.call('POST', '/records/capital', { id: 'CX', date: TODAY, kind: 'introduced', who, amount: 5, mode: 'Cash' }, tok.rifan)).status, 403);
  // the owner deletes a payment that was mailed: the person hears about it
  const paid = (await data()).expenses.find((e) => e.amount === 640);
  assert.equal((await remove([{ collection: 'expenses', id: paid.id }, { collection: 'expenses', id: x }])).status, 200);
  await save(tok.hawas, (s) => void (s.settings.mails = {}));
});

test('API 11: salary slip and advance slip go to the staff member with the PDF', async () => {
  const at = drive.mails.length;
  const s0 = await data();
  const period = createEngine(s0).curPeriod();
  await save(tok.hawas, (s) => (A.addAdvance(s, { staff: 'ST1', amount: 1000, date: TODAY, mode: 'Cash' }), A.addAdvance(s, { staff: 'ST1', amount: 500, date: TODAY, mode: 'Cash', note: 'Bus' })));
  await waitFor(() => drive.mails.length >= at + 2);
  const adv = drive.mails.slice(at).find((m) => /Advance slip: ₹500/.test(subject(m)));
  assert.equal(adv.to, 'asha@example.com');
  assert.match(adv.text, /All advances in .*: ₹1,500/);
  assert.match(adv.text, /Content-Disposition: attachment; filename="Advance slip Asha/);
  const pdf = Buffer.from(adv.text.split(/filename\*=[^\r\n]+\r\n\r\n/)[1].split('\r\n--')[0].replace(/\s/g, ''), 'base64');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const { salaryPaid } = await import('../src/lib/salary.js');
  const due = await save(tok.hawas, (s) => salaryPaid(s, { staff: 'ST1', period, date: TODAY, mode: 'Cash' }, hawas));
  assert.ok(due.paid > 0);
  const slip = await waitFor(() => drive.mails.slice(at).find((m) => /^Salary slip, /.test(subject(m))));
  assert.equal(slip.to, 'asha@example.com');
  for (const re of [/Working days: /, /Salary: ₹15,000/, /Incentive: ₹0/, /Less advances taken: − ₹1,500/, /Paid now: ₹/, /Payment method: Cash/, /Date: /, /filename="Salary slip Asha/]) assert.match(slip.text, re);
  // once more by hand; staff cannot send slips
  const again = await api.call('POST', '/mail/slip', { staff: 'ST1', period }, tok.hawas);
  assert.equal(again.body.sentTo, 'as••@example.com');
  assert.equal((await api.call('POST', '/mail/slip', { staff: 'ST1', period }, tok.asha)).status, 401, 'the deleted login of an earlier test');
  // an old payment that is entered later sends nothing by itself
  const now = drive.mails.length;
  await save(tok.hawas, (s) => A.addAdvance(s, { staff: 'ST1', amount: 200, date: addDays(TODAY, -15), mode: 'Cash' }));
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(drive.mails.length, now);
});

test('a bill that carries its number: the sale side is untouched', () => {
  assert.equal(billName({ id: 'MRC-440' }), 'MRC-440');
  assert.equal(billName({ id: 'BOS/26-27/0001', remark: 'Sheet: mrc-386' }), 'MRC-386');
});
