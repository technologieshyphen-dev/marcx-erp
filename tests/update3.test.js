// Change request of 29 December 2026: salary counted when it is paid, known sellers, documents, prices, logins, AI, WhatsApp.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { createEngine } from '../src/lib/engine.js';
import { decemberBook } from './fixtures/book.js';

const OWNER = { id: 'USR1', name: 'Hawas', role: 'owner' };

test('salary: nothing day by day, an advance and the payment count on their dates, both ways agree', () => {
  const { S, staffIds } = decemberBook({ opening: { cash: 300000, credit: 0, dealers: 1000, owe: 1000, invested: 200000 }, staff: [['Asha', 2, 1, 5000], ['Bala', 1, 1, 3000]], stock: 50000, dealersDue: 1000, sellersDue: 1000, invest: 0, expenses: 2000 });
  const [a] = staffIds.map((id) => S.staff.find((x) => x.id === id));
  S.settings.payrollFrom = '2026-12';
  const on = (d) => createEngine({ ...S, asOf: d });
  const before = on('2026-12-28').totalProfit();
  A.saveStaff(S, { ...a, basic: 31000, effectiveFrom: '2026-12' });
  assert.equal(on('2026-12-28').totalProfit().profit, before.profit, 'a salary that is only agreed changes nothing');
  assert.ok(![...before.has, ...before.more].some((x) => /salary/i.test(x.label)));
  A.addAdvance(S, { staff: a.id, amount: 4000, date: '2026-12-20', mode: 'Cash' });
  assert.equal(on('2026-12-28').totalProfit().profit, before.profit - 4000);
  A.approveSalaries(S, { period: '2026-12', staff: [a.id] }, OWNER);
  assert.equal(on('2026-12-28').totalProfit().profit, before.profit - 4000, 'approved is not paid');
  // paid late, in January: it counts in January
  S.salPay.push({ id: 'SP1', staff: a.id, period: '2026-12', date: '2027-01-07', amount: 27000, mode: 'Cash', acct: 'A-CASH' });
  const c = on('2027-01-08');
  assert.equal(c.monthPL('2026-12').sal, 4000);
  assert.equal(c.monthPL('2027-01').sal, 27000);
  assert.equal(c.payrollLine(a, '2026-12').status, 'Paid');
  assert.equal(c.totalProfit().difference, 0);
  assert.equal(c.rangePL('2027-01-07', '2027-01-07').sal, 27000);
  assert.equal(c.rangePL('2027-01-08', '2027-01-08').sal, 0);
});

// ---- one daily price list -----------------------------------------------------------------------------------------------
import { createEmptyData } from '../src/lib/setup.js';
import { importPrices, mergeSheet, priceDays, priceRows, priceTable, pricesFor, readPriceTable, setPrice, addPricedItem, dayPrice } from '../src/lib/prices.js';
import { decideChange, requestChange } from '../src/lib/approvals.js';
import { priceShown } from '../src/lib/access.js';
import { redactFor } from '../server/policy.js';
import { startApi } from './helpers.js';
import { startDriveMock } from './drive-mock.js';
import ExcelJS from 'exceljs';

const shop = () => {
  const S = createEmptyData({ company: 'TEST TRADERS', openingDate: '2026-12-06', gstin: '32ABCDE1234F1Z5' }, { name: 'Hawas', username: 'hawas', email: 'hawas@example.com', pass: 'x' });
  S.settings.minProfit = 0;
  const ac = A.addItem(S, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' });
  const tv = A.addItem(S, { cat: 'TV', brand: 'Sony', model: '43 X74' });
  S.staff.push({ id: 'ST1', name: 'Asha', history: [], joined: '2026-12-01' });
  S.users.push({ id: 'U2', name: 'Asha', username: 'asha', role: 'staff', staffId: 'ST1', active: true, team: 'retail' });
  return { S, ac, tv, asha: S.users.at(-1) };
};
const buy = (S, item, price, serial, more = {}) => A.createPurchase(S, { date: '2026-12-20', staff: 'ST1', seller: { name: 'Seller One', phone: '9847011111' }, goods: 'received', lines: [{ item, serial, cond: 'Used', price }], mode: 'Cash', byAdmin: true, ...more }, 'USR1');
const unitOf = (S, ...a) => {
  const id = buy(S, ...a);
  return S.purchases.find((p) => p.id === id).lines[0];
};

test('prices: every item is in the list, one line for each item, old prices day by day', () => {
  const { S, ac, tv } = shop();
  assert.deepEqual(priceRows(S).map((r) => [r.item.brand, r.retail]), [['Daikin', 0], ['Sony', 0]], 'also without a price and without stock');
  setPrice(S, { item: ac, wholesale: '20,500', retail: 22000 }, 'Hawas', '2026-12-27T08:00:00Z');
  setPrice(S, { item: ac, retail: 22500 }, 'Hawas', '2026-12-28T08:00:00Z');
  setPrice(S, { item: ac, retail: 23000 }, 'Hawas', '2026-12-28T12:00:00Z');
  assert.equal(S.priceList.length, 1);
  assert.deepEqual(priceDays(dayPrice(S, ac)).map((d) => [d.from, d.retail, d.wholesale]), [['2026-12-28', 23000, 20500], ['2026-12-27', 22000, 20500]], 'one line for each day');
  assert.equal(setPrice(S, { item: ac, retail: 23000 }, 'Hawas').changed, false);
  assert.throws(() => setPrice(S, { item: ac, retailMin: 29000 }, 'Hawas'), /is more than/);
  const id = addPricedItem(S, { cat: 'Fridge', brand: 'LG', model: '260 L', retail: 14000 }, 'Hawas');
  assert.ok(S.items.some((i) => i.id === id), 'the new item is in Items too');
  assert.equal(pricesFor(S, { item: id }).retail, 14000);
  assert.equal(A.rangeFor(S, { item: tv }), null);
  assert.deepEqual([A.rangeFor(S, { item: ac }).min, A.rangeFor(S, { item: ac }).max], [22000, 23000], 'the retail price is the purchase price');
});

test('prices from Excel: found by the SKU, updated and never doubled; a new SKU becomes an item', () => {
  const { S, ac } = shop();
  setPrice(S, { item: ac, wholesale: 20000, retail: 22000 }, 'Hawas');
  const table = priceTable(S);
  const at = (h) => table[0].indexOf(h);
  const sku = S.items.find((i) => i.id === ac).sku;
  assert.equal(sku, 'DAI-1.5/3');
  const row = table.find((r) => r[0] === sku);
  row[at('Retail min')] = 21500;
  row[at('Retail max')] = '';
  row[at('Wholesale max')] = 20500;
  const more = (o) => table[0].map((h) => o[h] ?? '');
  table.push(more({ SKU: 'LG-TV-55-UR75', Category: 'TV', Brand: 'LG', 'Model / spec': '55 inch UR75', 'Retail max': 27000 }), more({ SKU: 'NOPE1', 'Retail max': 4 }));
  const out = importPrices(S, readPriceTable(table), 'Hawas');
  assert.deepEqual([out.updated, out.added, out.errors.length], [1, 1, 1], JSON.stringify(out));
  assert.match(out.errors[0], /NOPE1/);
  assert.equal(S.items.length, 3);
  assert.deepEqual(['retailMin', 'retail', 'wholesaleMin', 'wholesale'].map((k) => dayPrice(S, ac)[k]), [21500, 22000, 20000, 20500], 'an empty cell does not wipe a price');
  const again = importPrices(S, readPriceTable(table), 'Hawas');
  assert.deepEqual([again.updated, again.added, S.items.length, S.priceList.length], [0, 0, 3, 2]);
});

test('Google Sheet: each side sends its changes to the other; both changed → the owner chooses', () => {
  const { S, ac, tv } = shop();
  setPrice(S, { item: ac, wholesale: 20000, retail: 22000 }, 'Hawas');
  setPrice(S, { item: tv, wholesale: 9000, retail: 11000 }, 'Hawas');
  const table = priceTable(S);
  const base = mergeSheet(structuredClone(S), readPriceTable(table)).base;
  const row = (sku) => table.find((r) => r[0] === sku);
  const [a, t] = [ac, tv].map((id) => S.items.find((i) => i.id === id).sku);
  const at = (h) => table[0].indexOf(h);
  const both = (r, kind, v) => ['min', 'max'].forEach((k) => (r[at(`${kind} ${k}`)] = v));
  both(row(a), 'Retail', 21000); // changed in the sheet
  setPrice(S, { item: tv, retail: 12000 }, 'Hawas'); // changed here
  let m = mergeSheet(S, readPriceTable(table), base);
  assert.deepEqual([m.fromSheet, m.toSheet, m.conflicts.length, m.writeSheet], [1, 1, 0, true]);
  assert.equal(dayPrice(S, ac).retail, 21000);
  row(t)[at('Retail max')] = 12000;
  both(row(a), 'Wholesale', 19000);
  setPrice(S, { item: ac, wholesaleMin: 19500, wholesale: 19500 }, 'Hawas');
  m = mergeSheet(S, readPriceTable(table), m.base);
  assert.deepEqual(m.conflicts.map((c) => [c.field, c.sheet, c.erp]), [['wholesaleMin', 19000, 19500], ['wholesale', 19000, 19500]]);
  assert.equal(dayPrice(S, ac).wholesale, 19500, 'nothing changes until he chooses');
  m = mergeSheet(S, readPriceTable(table), m.base, { [`${a.toUpperCase()}|wholesale`]: 'sheet', [`${a.toUpperCase()}|wholesaleMin`]: 'sheet' });
  assert.equal(m.conflicts.length, 0);
  assert.equal(dayPrice(S, ac).wholesale, 19000);
});

test('a sheet that was emptied by mistake changes nothing', () => {
  const { S } = shop();
  for (let i = 0; i < 8; i++) addPricedItem(S, { cat: 'TV', brand: 'LG', model: `${40 + i} inch LM5`, retail: 20000 + i }, 'Hawas');
  const table = priceTable(S);
  const { base } = mergeSheet(structuredClone(S), readPriceTable(table));
  table.slice(1).forEach((r) => ['Retail min', 'Retail max'].forEach((h) => (r[table[0].indexOf(h)] = '')));
  assert.throws(() => mergeSheet(S, readPriceTable(table), base), /Nothing was changed/);
});

test('sale: staff sell at the retail price, a lower one waits for approval; the owner starts from wholesale; changes are logged', () => {
  const { S, ac, asha } = shop();
  setPrice(S, { item: ac, wholesale: 20000, retail: 22000 }, 'Hawas');
  const [u1, u2, u3] = ['SN1', 'SN2', 'SN3'].map((sn) => unitOf(S, ac, 17000, sn));
  const sale = (unit, price, more = {}) => ({ date: '2026-12-22', tax: 'bos', buyer: { name: 'Buyer', phone: '9847022222', type: 'customer' }, lines: [{ unit, price }], useAdvance: false, ...more });
  assert.throws(() => A.createSale(S, sale(u1, 21000), asha.id), /price of the list is ₹22,000/);
  A.createSale(S, sale(u1, 22000), asha.id);
  assert.ok(!S.audit.some((l) => l.action === 'Price changed on a sale'));
  requestChange(S, { action: 'saleBelowList', args: { sale: sale(u2, 21000), byId: asha.id, reason: 'Old model' }, ref: 'Buyer', summary: '' }, asha);
  assert.equal(S.sales.length, 1, 'it waits');
  decideChange(S, { id: S.changes[0].id, approve: true }, { ...OWNER });
  assert.equal(S.sales.length, 2);
  let log = S.audit.find((l) => l.action === 'Price changed on a sale');
  assert.match(log.detail, /list ₹22,000 → sold for ₹21,000.*Asha.*Hawas/);
  assert.equal(log.wholesale, undefined);
  A.createSale(S, sale(u3, 19500, { byAdmin: true }), 'USR1');
  log = S.audit.find((l) => l.action === 'Price changed on a sale');
  assert.match(log.detail, /list ₹20,000 → sold for ₹19,500/);
  assert.equal(log.wholesale, true);
});

test('the wholesale price does not leave the server for a login without the tick', () => {
  const { S, ac, asha } = shop();
  setPrice(S, { item: ac, wholesale: 20123, retail: 22000 }, 'Hawas', '2026-12-27T08:00:00Z');
  setPrice(S, { item: ac, wholesale: 20124 }, 'Hawas', '2026-12-28T08:00:00Z');
  S.audit.unshift({ id: 'L1', at: '', user: 'Hawas', action: 'Changed a price', detail: 'Wholesale price ₹20,123 → ₹20,124', wholesale: true });
  const people = [asha, ...['ops', 'accountant', 'billing'].map((role) => ({ id: role, name: role, role, active: true }))];
  for (const u of people) {
    const text = JSON.stringify(redactFor(S, u));
    assert.ok(!/2012[34]|20,12[34]/.test(text), u.role);
    assert.match(text, /22000/, `${u.role} sees the retail price`);
    if (u.role === 'staff') assert.ok(!/2012[34]/.test(JSON.stringify(redactFor(S, { ...u, wholesale: true, adds: ['purchases', 'sales'] }))), 'staff buy at the retail price and never sell');
    else assert.match(JSON.stringify(redactFor(S, { ...u, wholesale: true })), /20124/, `${u.role} with the tick`);
  }
  assert.match(JSON.stringify(redactFor(S, { ...OWNER })), /20124/);
  assert.equal(S.priceList[0].wholesale, 20124, 'the book itself is not touched');
});

test('server: only the owner writes prices, nobody ticks his own wholesale switch, staff cannot send another price', async () => {
  const mock = await startDriveMock();
  const api = await startApi({ ...mock.env, SETUP_KEY: 'k' });
  try {
    const own = (await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'T' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: 'Strong#Pass1' } })).body;
    const { S, ac, asha } = shop();
    const { hashPassword } = await import('../server/auth.js');
    S.users[0].pass = hashPassword('Strong#Pass1');
    asha.pass = hashPassword('Staff#Pass1');
    S.users.push({ id: 'U3', name: 'Partner', username: 'partner', role: 'admin', active: true, pass: hashPassword('Admin#Pass1') });
    S.settings.twoStep = false;
    setPrice(S, { item: ac, wholesale: 20000, retail: 22000 }, 'Hawas');
    const unit = unitOf(S, ac, 17000, 'SN9');
    assert.equal((await api.call('POST', '/admin/import', { format: 'MARCX_ERP_BACKUP', version: 1, data: S }, own.token)).status, 200);
    const login = async (u, p) => (await api.call('POST', '/auth/login', { login: u, password: p })).body;
    const [h, st, ad] = [await login('hawas', 'Strong#Pass1'), await login('asha', 'Staff#Pass1'), await login('partner', 'Admin#Pass1')];
    const price = S.priceList[0];
    const put = (tok, rec) => api.call('PUT', `/records/priceList/${price.id}`, { record: rec }, tok);
    assert.equal((await put(st.token, { ...price, retail: 1 })).status, 403);
    assert.equal((await put(ad.token, { ...price, retail: 1 })).status, 403, 'only the owner, not the other admin');
    assert.equal((await put(h.token, { ...price, retail: 22100, retailMin: 21900 })).status, 200);
    assert.equal((await api.call('PATCH', '/records/users/U2', { record: { priceShown: 'both' } }, st.token)).status, 403);
    assert.equal((await api.call('PATCH', '/records/users/U2', { record: { priceShown: 'both' } }, ad.token)).status, 403);
    assert.equal((await api.call('GET', '/records/priceList', undefined, st.token)).body.records[0].wholesale, undefined);
    assert.equal((await api.call('PATCH', '/records/users/U2', { record: { priceShown: 'both' } }, h.token)).status, 403, 'logins have their own page, with the code');
    const u2 = (await api.call('GET', '/data', undefined, h.token)).body.state.users.find((u) => u.id === 'U2');
    const saveLogin = async (change) => {
      const ask = await api.call('POST', '/codes', { purpose: 'users' }, h.token);
      return api.call('POST', '/users/save', { user: { ...u2, ...change }, challenge: ask.body.challenge, code: mock.mails.filter((m) => m.code).at(-1)?.code }, h.token);
    };
    const saved = await saveLogin({ priceShown: 'both', adds: ['purchases', 'sales'] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await api.call('GET', '/records/priceList', undefined, st.token)).body.records[0].wholesale, undefined, 'staff never get the wholesale price');
    const rec = (price) => ({ id: `MRC-${price}`, date: S.purchases[0].date, contact: S.contacts[0].id, lines: [{ unit, price }], tax: 'bos', status: 'confirmed', exp: 0, comm: 0 });
    const send = (tok, r) => api.call('POST', '/sync', { v: 10, ops: [{ op: 'create', collection: 'sales', id: r.id, record: r }] }, tok);
    const no = await send(st.token, rec(22000));
    assert.equal(no.status, 403);
    assert.match(no.body.error, /cannot add sales/, 'staff make no sale, whatever is ticked');
    await saveLogin({ role: 'ops', priceShown: 'retail', adds: ['purchases', 'sales'] });
    const office = (await api.call('POST', '/auth/login', { login: 'asha', password: 'Staff#Pass1' })).body.token;
    const low = await send(office, rec(21000));
    assert.equal(low.status, 403);
    assert.match(low.body.error, /price of the list is ₹21,900 – ₹22,100/);
    assert.equal((await send(office, rec(22000))).status, 200, 'between min and max');

    // the Google Sheet, made, changed by the owner in Google, and read back
    assert.equal((await api.call('POST', '/prices/sheet', { do: 'create' }, ad.token)).status, 403);
    const made = await api.call('POST', '/prices/sheet', { do: 'create' }, h.token);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const file = [...mock.files.values()].find((f) => f.mimeType === 'application/vnd.google-apps.spreadsheet');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.content);
    const ws = wb.worksheets[0];
    assert.equal(ws.getRow(1).getCell(1).value, 'SKU');
    const line = [2, 3].find((n) => ws.getRow(n).getCell(1).value === price.sku);
    const col = (h) => ws.getRow(1).values.indexOf(h);
    ws.getRow(line).getCell(col('Retail max')).value = 23000;
    ws.addRow(['APL-IPH16-128', 'iPhone', 'Apple', 'iPhone 16', '128GB', 50000, 52000, 58000, 58000]);
    file.content = Buffer.from(await wb.xlsx.writeBuffer());
    const sync = await api.call('POST', '/prices/sheet', { do: 'sync' }, h.token);
    assert.deepEqual([sync.body.done.fromSheet, sync.body.done.added, sync.body.conflicts.length], [2, 1, 0], JSON.stringify(sync.body));
    const now = (await api.call('GET', '/data', undefined, h.token)).body.state;
    assert.equal(now.priceList.find((r) => r.id === price.id).retail, 23000);
    assert.ok(now.items.some((i) => i.sku === 'APL-IPH16-128'));
    assert.equal((await api.call('POST', '/prices/sheet', { do: 'unlink' }, h.token)).body.link, '');
  } finally {
    await api.close();
    await mock.close();
  }
});

// ---- known seller, documents ---------------------------------------------------------------------------------------------
import { companyPhone, isDemoPhone, indiaDate } from '../src/lib/format.js';
import { cleanReading, readByRules } from '../server/ai.js';
import { waCompile, waNumber, waProblem } from '../src/lib/whatsapp.js';
import { messagesFor, remindersFor } from '../server/whatsapp.js';
import http from 'node:http';

test('known seller: other details are printed on this bill only, or change the saved seller when the owner says yes', () => {
  const { S, ac } = shop();
  buy(S, ac, 17000, 'K1', { seller: { name: 'Anil', phone: '9847033333', place: 'Thrissur', idno: '1234 5678 9012' } });
  const k = S.contacts.find((x) => x.phone === '9847033333');
  const one = buy(S, ac, 17000, 'K2', { seller: { use: k.id }, sellerAs: { name: 'Anil Kumar', place: 'Kochi' } });
  assert.deepEqual([k.name, k.place], ['Anil', 'Thrissur'], 'the saved seller stays');
  const pb = S.purchases.find((p) => p.id === one);
  assert.deepEqual([pb.contact, pb.sellerAs.name, pb.sellerAs.place], [k.id, 'Anil Kumar', 'Kochi']);
  const two = buy(S, ac, 17000, 'K3', { seller: { name: 'Anil Kumar', phone: '9847033333', place: 'Kochi' } });
  assert.equal(S.purchases.find((p) => p.id === two).contact, k.id, 'still one seller');
  assert.deepEqual([k.name, k.place, k.last4 || k.idno?.slice(-4)], ['Anil Kumar', 'Kochi', '9012']);
  assert.equal(S.contacts.filter((x) => x.phone === '9847033333').length, 1);
});

test('known seller for a staff login: the own bills with him, and nothing of the others', () => {
  const { S, ac, tv, asha } = shop();
  S.staff.push({ id: 'ST2', name: 'Bala', history: [] });
  const seller = { name: 'Anil', phone: '9847033333' };
  buy(S, tv, 9100, 'O1', { seller, date: '2026-12-10' });
  const other = buy(S, ac, 17321, 'O2', { seller, staff: 'ST2', date: '2026-12-22' });
  S.purchases.find((p) => p.id === other).enteredBy = 'U7';
  const seen = redactFor(S, asha);
  const k = S.contacts.find((x) => x.name === 'Anil').id;
  assert.deepEqual([seen.sellerBills[k].bills, seen.sellerBills[k].date, seen.sellerBills[k].last.model], [1, '2026-12-10', '43 X74'], 'only the own bills with this seller');
  assert.ok(!/17321/.test(JSON.stringify(seen)), 'the price is not sent');
  assert.equal(redactFor(S, { ...OWNER }).sellerBills, undefined);
});

test('documents: named, replaced with the older file kept, an uncovered Aadhaar photo never kept', () => {
  const { S, ac } = shop();
  const pb = buy(S, ac, 17000, 'D1');
  A.addDocument(S, { pb, type: 'bill', file: { id: 'F1', name: 'a.jpg', mime: 'image/jpeg', size: 10 } }, OWNER);
  const d = S.docs.at(-1);
  assert.equal(A.docLabel(d), 'Original bill / invoice');
  A.renameDocument(S, { id: d.id, title: '  Daikin   bill 2024 ' });
  assert.equal(A.docLabel(d), 'Daikin bill 2024');
  assert.equal(A.replaceDocument(S, { id: d.id, file: { id: 'F2', name: 'b.jpg', mime: 'image/jpeg', size: 20 } }, OWNER).drop, '');
  assert.deepEqual([d.fileId, d.versions.map((v) => v.fileId)], ['F2', ['F1']]);
  A.addDocument(S, { pb, type: 'aadhaar_front', file: { id: 'F3', masked: true, name: 'id.jpg', mime: 'image/jpeg' } }, OWNER);
  const id = S.docs.at(-1);
  assert.throws(() => A.replaceDocument(S, { id: id.id, file: { id: 'F4' } }, OWNER), /Cover the first 8 digits/);
  id.masked = false; // an old photo from before the rule
  assert.equal(A.replaceDocument(S, { id: id.id, file: { id: 'F5', masked: true } }, OWNER).drop, 'F3');
  assert.ok(!id.versions?.length, 'the open photo is not kept');
});

// ---- phone of the demo -----------------------------------------------------------------------------------------------------
test('the phone number of the demo is never printed and is asked for', () => {
  for (const p of ['9847012345', '+91 98470 12345', '98470-12345']) assert.ok(isDemoPhone(p), p);
  assert.equal(companyPhone({ phone: '9847012345' }), '');
  assert.equal(companyPhone({ phone: '9847055555' }), '9847055555');
  const { S } = shop();
  Object.assign(S.settings, { address: 'Kochi', phone: '9847012345' });
  assert.ok(createEngine(S).alerts().some((a) => /phone not entered/.test(a.t)));
  S.settings.phone = '9847055555';
  assert.ok(!createEngine(S).alerts().some((a) => /phone not entered/.test(a.t)));
});

// ---- logins ----------------------------------------------------------------------------------------------------------------
test('staff logins: made in one step, no password in the book, the owner alone decides on the wholesale price', () => {
  const { S } = shop();
  S.staff.push({ id: 'ST2', name: 'Nimi', phone: '9847044444' }, { id: 'ST3', name: 'Asha' }, { id: 'ST4', name: 'Al' });
  S.users.push({ id: 'U9', name: 'Partner', username: 'partner', role: 'admin', active: true });
  S.staff.push({ id: 'ST5', name: 'HAWAS' }, { id: 'ST6', name: 'OFFICE', office: true });
  assert.deepEqual(A.staffWithoutLogin(S).map((x) => x.id), ['ST2', 'ST3', 'ST4'], 'not the owner himself, not OFFICE');
  A.makeStaffLogins(S, ['ST2', 'ST3', 'ST4'], 'USR1');
  const [n, a, l] = S.users.slice(-3);
  assert.deepEqual([n.username, n.phone, n.role, n.staffId, n.pass, n.firstLogin, priceShown(n)], ['nimi', '9847044444', 'staff', 'ST2', '', 'waiting', 'retail']);
  assert.deepEqual([a.username, l.username], ['asha2', 'alstaff']);
  assert.throws(() => A.makeStaffLogins(S, ['ST2'], 'USR1'), /has a login already/);
  assert.throws(() => A.makeStaffLogins(S, ['ST2'], n.id), /Only an admin/);
  const shownTo = () => priceShown(S.users.find((u) => u.id === n.id));
  A.saveUser(S, { ...n, priceShown: 'both' }, '', 'U9');
  assert.equal(shownTo(), 'retail', 'another admin cannot switch it on');
  A.saveUser(S, { ...n, priceShown: 'wholesale' }, '', 'USR1');
  assert.equal(shownTo(), 'wholesale');
  A.saveUser(S, { ...S.users.find((u) => u.id === n.id), name: 'Nimi K', priceShown: 'retail' }, '', 'U9');
  assert.equal(shownTo(), 'wholesale', 'and does not take it away by accident');
});

// ---- Read with AI ----------------------------------------------------------------------------------------------------------
test('Read with AI: only sensible values come through, never more than 4 digits of an Aadhaar number', () => {
  const id = cleanReading('id', { name: 'ANIL  KUMAR', kind: 'aadhaar', last4: '1234 5678 9012', pan: 'x', place: 'Kochi' });
  assert.deepEqual(id, { name: 'ANIL KUMAR', last4: '9012', pan: '', place: 'Kochi' });
  const b = cleanReading('bill', { shop: 'Nandi', billNo: 'N-12', date: '2099-01-01', amount: '₹42,500.00', warrantyTill: 'soon', items: [{ category: 'Boat', brand: 'Daikin', model: '1.5 ton', serial: 'ab 123', price: '-5' }, {}] });
  assert.deepEqual([b.date, b.amount, b.warrantyTill, b.items], ['', 42500, '', [{ cat: '', brand: 'Daikin', model: '1.5 ton', serial: 'AB123', price: 0 }]]);
  assert.deepEqual([cleanReading('sale', { buyerPhone: '+91 98470 22222', gstin: 'wrong' })].map((s) => [s.buyerPhone, s.gstin])[0], ['9847022222', '']);
  const words = readByRules('bill', 'Nandilath G Mart\nTax Invoice No: NG/1234\nDate: 12/03/2025\nDAIKIN 1.5 ton 3 star\nSerial No: E012345678\nGrand Total 42,500.00', [{ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' }]);
  assert.deepEqual([words.shop, words.date, words.amount, words.items[0].brand, words.items[0].model, words.items[0].serial], ['Nandilath G Mart', '2025-03-12', '42500', 'Daikin', '1.5 ton 3 star', 'E012345678']);
  const card = readByRules('id', 'GOVERNMENT OF INDIA\nAnil Kumar\nDOB: 01/01/1980\nMALE\nXXXX XXXX 9012');
  assert.deepEqual([card.name, card.last4], ['Anil Kumar', '9012']);
});

// ---- WhatsApp --------------------------------------------------------------------------------------------------------------
test('WhatsApp texts: the rules of WhatsApp are checked before it is asked', () => {
  assert.equal(waProblem('bill', 'Dear {name}, your bill {bill} of {amount} is attached. Thank you.'), '');
  assert.match(waProblem('bill', '{name}, your bill is attached. Thank you.'), /first word/);
  assert.match(waProblem('bill', 'Dear customer, here is your bill {bill}.'), /last word/);
  assert.match(waProblem('bill', 'Dear {who}, your bill is attached. Thank you.'), /not known/);
  assert.deepEqual(waCompile('Dear {name}, total {amount} now'), { body: 'Dear {{1}}, total {{2}} now', vars: ['name', 'amount'] });
  assert.deepEqual([waNumber('9847022222'), waNumber('+966501234567'), waNumber('12')], ['919847022222', '966501234567', '']);
});

/** Stands in for Meta (WhatsApp) and for Vercel AI Gateway. */
async function startCloud() {
  const seen = { templates: [], messages: [], media: 0, ai: [], reply: null, status: 'APPROVED' };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const json = (body, status = 200) => (res.writeHead(status, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(body)));
    if (p === '/ai/chat/completions') {
      seen.ai.push(JSON.parse(raw));
      return seen.reply ? json({ choices: [{ message: { content: JSON.stringify(seen.reply) } }] }) : json({ error: { message: 'To use free AI Gateway credit, add a credit card' } }, 403);
    }
    if (!/Bearer token-/.test(req.headers.authorization || '') && !/OAuth token-/.test(req.headers.authorization || '')) return json({ error: { code: 190, message: 'bad token' } }, 401);
    if (p === '/g/app') return json({ id: '777777' });
    if (p === '/g/1111111') return json({ display_phone_number: '+91 98470 66666', verified_name: 'MARCX' });
    if (p === '/g/2222222/phone_numbers') return json({ data: [{ id: '1111111' }] });
    if (p === '/g/2222222/subscribed_apps') return json({ success: true });
    if (p === '/g/777777/uploads') return json({ id: 'upload:1' });
    if (decodeURIComponent(p) === '/g/upload:1') return json({ h: 'handle' });
    if (p === '/g/2222222/message_templates' && req.method === 'POST') return seen.templates.push(JSON.parse(raw)), json({ id: '9', status: 'PENDING' });
    if (p === '/g/2222222/message_templates') return json({ data: seen.templates.map((t) => ({ name: t.name, status: seen.status })) });
    if (p === '/g/1111111/media') return seen.media++, json({ id: 'media1' });
    if (p === '/g/1111111/messages') return seen.messages.push(JSON.parse(raw)), json({ messages: [{ id: `wamid.${seen.messages.length}` }] });
    json({ error: { message: `no route ${p}` } }, 404);
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { seen, env: { WHATSAPP_GRAPH_API: `${base}/g`, AI_GATEWAY_URL: `${base}/ai`, AI_GATEWAY_API_KEY: 'k', CRON_SECRET: 'cron' }, close: () => new Promise((r) => server.close(r)) };
}
const until = async (ok) => {
  for (let i = 0; i < 60; i++) {
    const v = await ok();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
};
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('server: first-login link, AI reading, file changes, automatic WhatsApp from connect to “read”', async () => {
  const mock = await startDriveMock();
  const cloud = await startCloud();
  const api = await startApi({ ...mock.env, ...cloud.env, SETUP_KEY: 'k', VAULT: 'file' });
  const T = indiaDate();
  try {
    const own = (await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'T' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: 'Strong#Pass1' } })).body;
    const { S, ac, asha } = shop();
    const { hashPassword } = await import('../server/auth.js');
    S.users[0].pass = hashPassword('Strong#Pass1');
    S.settings.twoStep = false;
    delete asha.pass;
    asha.firstLogin = 'waiting';
    const first = buy(S, ac, 17000, 'W1', { date: T, seller: { name: 'Anil', phone: '9847033333' } });
    A.addDocument(S, { pb: first, type: 'bill', file: { id: 'OLD', name: 'a.jpg', mime: 'image/jpeg', size: 1 } }, OWNER);
    assert.equal((await api.call('POST', '/admin/import', { format: 'MARCX_ERP_BACKUP', version: 1, data: S }, own.token)).status, 200);
    const h = (await api.call('POST', '/auth/login', { login: 'hawas', password: 'Strong#Pass1' })).body.token;
    const data = async (t = h) => (await api.call('GET', '/data', undefined, t)).body.state;

    // first login
    const early = await api.call('POST', '/auth/login', { login: 'asha', password: '' });
    assert.ok(early.status >= 400);
    const none = await api.call('POST', '/auth/login', { login: 'asha', password: 'anything1' });
    assert.ok(none.status >= 400, 'no way in before the own password is chosen');
    const made = await api.call('POST', '/users/U2/invite', {}, h);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const key = made.body.url.split('#welcome=')[1];
    assert.ok(!JSON.stringify(await data()).includes('"invite"'), 'the link is not in the book that a browser gets');
    assert.equal((await api.call('POST', '/auth/invite', { token: 'U2.wrong' })).status, 410);
    assert.deepEqual((await api.call('POST', '/auth/invite', { token: key })).body, { name: 'Asha', username: 'asha', email: '' });
    assert.equal((await api.call('POST', '/auth/invite', { token: key, password: 'short' })).status, 400);
    assert.equal((await api.call('POST', '/auth/invite', { token: key, password: 'My-own-pass-7' })).status, 200);
    assert.equal((await api.call('POST', '/auth/invite', { token: key, password: 'Other-pass-8' })).status, 410, 'once only');
    const st = (await api.call('POST', '/auth/login', { login: 'asha', password: 'My-own-pass-7' })).body.token;
    assert.ok(st);
    assert.equal((await api.call('POST', '/users/USR1/invite', {}, st)).status, 403);
    assert.equal((await data()).users.find((u) => u.id === 'U2').firstLogin, undefined);

    // AI: no credit → the free reader; with credit → the model; the switch
    mock.ocr.text = 'Nandilath\nInvoice No: N-9\nDate 12/03/2025\nDaikin\nTotal 42,500';
    const read = (body, t = st) => api.call('POST', '/ai/read', { data: PNG, mime: 'image/png', ...body }, t);
    let ai = (await read({ kind: 'bill' })).body;
    assert.deepEqual([ai.by, ai.needsCard, ai.fields.amount, ai.fields.items[0].brand], ['reader', true, 42500, 'Daikin'], JSON.stringify(ai));
    cloud.seen.reply = { name: 'Anil', kind: 'aadhaar', last4: '123456789012', pan: '', place: '' };
    assert.equal((await read({ kind: 'id', aadhaar: true })).status, 400, 'an open Aadhaar photo is not read');
    ai = (await read({ kind: 'id', aadhaar: true, masked: true })).body;
    assert.deepEqual([ai.by, ai.fields.name, ai.fields.last4], ['ai', 'Anil', '9012']);
    assert.ok(!JSON.stringify(ai).includes('12345678'));
    assert.equal((await api.call('GET', '/ai/status', undefined, h)).body.ok, true);
    assert.equal((await api.call('GET', '/ai/status', undefined, st)).status, 403);

    // files: rename and replace on the server
    const doc = (await data()).docs.at(-1);
    const up = (await api.call('POST', '/files', { target: { kind: 'purchase', pb: first }, type: 'bill', mime: 'image/png', data: PNG, replace: doc.id }, h)).body;
    assert.equal((await api.call('POST', `/documents/${doc.id}/edit`, { title: 'Nandilath bill', file: up }, h)).status, 200);
    const changed = (await data()).docs.find((d) => d.id === doc.id);
    assert.deepEqual([changed.title, changed.fileId, changed.versions[0].fileId], ['Nandilath bill', up.id, 'OLD']);
    const cover = await fetch(`${api.base}/pdf/cover/${encodeURIComponent(first)}`, { headers: { Authorization: `Bearer ${h}` } });
    assert.equal(cover.status, 200);
    assert.equal(Buffer.from(await cover.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

    // WhatsApp
    const wa = (body, t = h) => api.call('POST', '/whatsapp', body, t);
    const token = `token-${'x'.repeat(50)}`;
    assert.equal((await wa({ do: 'connect', phoneId: '1111111', wabaId: '2222222', token }, st)).status, 403);
    assert.equal((await wa({ do: 'connect', phoneId: '1111111', wabaId: '2222222', token: 'y'.repeat(60) })).status, 400);
    const c = await wa({ do: 'connect', phoneId: '1111111', wabaId: '2222222', token });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.connected.name, 'MARCX');
    for (const what of [c.body, await data()]) assert.ok(!JSON.stringify(what).includes(token), 'the token never leaves the server');
    for (const k of ['voucher', 'bill', 'payment', 'reminder']) {
      const r = await wa({ do: 'submit', key: k });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal((await wa({ do: 'save', key: k, on: true })).status, 200);
    }
    assert.equal(cloud.seen.templates.length, 4);
    assert.equal(cloud.seen.templates[0].components[0].format, 'DOCUMENT');
    assert.equal((await wa({ do: 'refresh' })).body.texts.bill.status, 'APPROVED');

    const { diffState } = await import('../src/sync/diff.js');
    const save = async (t, fn) => {
      const was = await data(t);
      const now = structuredClone(was);
      fn(now);
      return api.call('POST', '/sync', { v: 10, ...diffState(was, now) }, t);
    };
    const unit = (await data()).units[0].id;
    const r1 = await save(h, (n) => {
      buy(n, ac, 17000, 'W2', { date: T, seller: { name: 'Anil', phone: '9847033333' } });
      A.createSale(n, { date: T, tax: 'bos', buyer: { name: 'Buyer', phone: '9847022222', type: 'customer' }, lines: [{ unit, price: 22000 }], useAdvance: false, payNow: 5000, mode: 'Cash', byAdmin: true }, 'USR1');
    });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.ok(await until(() => cloud.seen.messages.length >= 2), 'voucher and bill go out by themselves');
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(cloud.seen.messages.map((m) => m.to).sort(), ['919847022222', '919847033333'], 'the money of the bill is not a second message');
    assert.ok(cloud.seen.messages.every((m) => m.template.components[0].parameters[0].type === 'document'));
    const log = await until(async () => ((await data()).waLog || []).length >= 2 && (await data()).waLog);
    assert.deepEqual(log.map((x) => x.status), ['sent', 'sent']);
    assert.ok(!JSON.stringify(await data(st)).includes('waLog":[{'), 'staff do not get the log');

    // a bill that is made by an approval goes out as well, and it is entered by the person who asked
    setPrice(S, { item: ac, retail: 22000 }, 'Hawas');
    const u3 = (await data()).units.find((x) => x.serial === 'W2').id;
    const asked = await save(st, (n) => requestChange(n, { action: 'saleBelowList', args: { sale: { date: T, tax: 'bos', buyer: { name: 'Buyer Two', phone: '9847022223', type: 'customer' }, lines: [{ unit: u3, price: 21000 }], useAdvance: false }, byId: 'U2', reason: 'Old model' }, ref: 'Buyer Two', summary: '' }, { ...asha, name: 'Asha' }));
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    const cr = (await data()).changes.at(-1) || (await data()).changes[0];
    const yes = await api.call('POST', '/changes/decide', { ids: [cr.id], approve: true }, h);
    assert.deepEqual(yes.body.results.map((x) => x.ok), [true], JSON.stringify(yes.body));
    assert.equal((await data()).sales.at(-1).enteredBy, 'U2');
    assert.ok(await until(() => cloud.seen.messages.some((m) => m.to === '919847022223')), 'the approved bill goes out');
    assert.ok(await until(async () => (await data()).waLog.length === 3));

    // WhatsApp tells us that it was read
    const hook = new URL(c.body.webhook).pathname.replace('/api', '');
    const check = await fetch(`${api.base}${hook}?hub.mode=subscribe&hub.verify_token=${c.body.verify}&hub.challenge=4711`);
    assert.equal(await check.text(), '4711');
    assert.equal((await fetch(`${api.base}/whatsapp/hook/wrong?hub.mode=subscribe&hub.verify_token=${c.body.verify}&hub.challenge=1`)).status, 403);
    const news = (status) => api.call('POST', hook, { entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: log[0].wamid, status, timestamp: '1798500000' }] } }] }] });
    assert.equal((await news('read')).status, 200);
    await news('delivered');
    assert.equal((await data()).waLog.find((x) => x.id === log[0].id).status, 'read', 'an older answer does not take it back');

    // a text that was changed has to be approved again; until then nothing goes out
    await wa({ do: 'save', key: 'bill', text: 'Dear {name}, your new bill {bill} is attached here. Thank you.' });
    assert.equal((await data()).settings.whatsapp.texts.bill.status, '');
    assert.equal((await fetch(`${api.base}/cron/morning`)).status, 401);
    const morning = await (await fetch(`${api.base}/cron/morning`, { headers: { Authorization: 'Bearer cron' } })).json();
    assert.equal(morning.reminders, 0);
    await wa({ do: 'disconnect' });
    assert.equal((await api.call('GET', '/whatsapp', undefined, h)).body.connected, null);
  } finally {
    for (const k of Object.keys(cloud.env)) delete process.env[k];
    await api.close();
    await mock.close();
    await cloud.close();
  }
});

test('reminders: only what is late, not again before the days set, never without the switch', () => {
  const { S, ac } = shop();
  const u = unitOf(S, ac, 17000, 'R1');
  A.createSale(S, { date: '2026-12-20', tax: 'bos', buyer: { name: 'Dealer D', phone: '9847022222', type: 'dealer' }, lines: [{ unit: u, price: 22000 }], useAdvance: false, byAdmin: true }, 'USR1');
  const k = S.contacts.find((x) => x.name === 'Dealer D');
  k.days = 5;
  const on = { connected: { phone: '1' }, texts: { reminder: { on: true, status: 'APPROVED' }, bill: { on: true, status: 'APPROVED' } }, reminder: { every: 7, after: 0 } };
  assert.equal(remindersFor(S, '2027-01-10').length, 0);
  S.settings.whatsapp = on;
  const [m] = remindersFor(S, '2027-01-10');
  assert.deepEqual([m.phone, m.values.amount], ['9847022222', '₹22,000']);
  S.waLog = [{ id: 'x', key: 'reminder', who: k.id, status: 'read', at: '2027-01-06T05:00:00Z' }];
  assert.equal(remindersFor(S, '2027-01-10').length, 0);
  assert.equal(remindersFor(S, '2027-01-13').length, 1);
  // an old bill that is imported does not send a message
  assert.equal(messagesFor(S, [{ op: 'create', collection: 'sales', id: S.sales[0].id }]).length, S.sales[0].date === indiaDate() ? 1 : 0);
});
