// Request of 2 January 2027 (15 parts): one MX series, short SKUs, money split over items, staff without sales, a partner who only
// looks, login links and PIN, investor e-mails with "do not send" and corrections. No real names, addresses or amounts here.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { ROLES, addAreasFor, can, canAdd, pinProblem, seesTotals } from '../src/lib/access.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays, byNo } from '../src/lib/format.js';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { itemNo, oldNo, shownIn, startNumbers } from '../src/lib/names.js';
import { setBuySeries } from '../src/lib/series.js';
import { createEmptyData } from '../src/lib/setup.js';
import { codesOf, findBySku, shortenSkus, skuPlan, suggestSku } from '../src/lib/sku.js';
import { NEW_SPLIT, shareOut } from '../src/lib/split.js';
import { diffState } from '../src/sync/diff.js';
import { hashPassword } from '../server/auth.js';
import { authorizeOp, redactFor } from '../server/policy.js';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

const PW = 'Strong#Pass1';
const OWNER = { id: 'USR1', name: 'Owner', role: 'owner', active: true };
let n = 0;
const line = (x = {}) => ({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `SN${++n}`, cond: 'Used', price: 20000, ...x });
const buy = (s, lines = [line()], more = {}) => A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines, payNow: 0, ...more }, 'USR1');
const sell = (s, lines, more = {}) => A.createSale(s, { date: TODAY, tax: 'bos', byAdmin: true, buyer: { name: 'Blue Traders', phone: '9847022201', type: 'dealer', state: 'Kerala' }, lines, ...more }, 'USR1');
const book = () => createEmptyData({ company: 'TEST TRADERS', state: 'Kerala', openingDate: addDays(TODAY, -60), minProfit: 0 }, { name: 'Owner', username: 'owner', email: 'o@example.com' });
/** A book with the numbers of today: one series for purchases and sales. */
const newBook = () => {
  const s = book();
  startNumbers(s);
  setBuySeries(s, 451);
  return s;
};

test('Part 5: purchase and sale take the next number of one series; items keep the number of their purchase', () => {
  const s = newBook();
  const a = buy(s);
  const b = sell(s, [{ unit: s.units[0].id, price: 25000 }]);
  const c = buy(s, [line(), line({ noSerial: true, serial: '', noSerialReason: 'sticker gone' })]);
  assert.deepEqual([a, b, c], ['MX-451', 'MX-452', 'MX-453']);
  const eng = createEngine(s);
  assert.deepEqual(s.units.map((u) => eng.mx(u)), ['MX-451', 'MX-453-1', 'MX-453-2'], 'one item: the bill number, several: -1, -2');
  assert.match(eng.tag(s.units[2]), /No serial yet/);
  assert.ok(!/TMP/.test(eng.tag(s.units[2])));
  // a cancelled bill keeps its number, the next one does not take it
  A.cancelSale(s, b, 'Entered twice');
  assert.equal(s.sales[0].status, 'cancelled');
  assert.equal(buy(s), 'MX-454');
  // receipts, payments and returns are short too and never start again
  const r = A.recordPayment(s, { kind: 'out', doc: 'MX-454', amount: 100, date: TODAY, mode: 'Cash' }) || s.pay.at(-1).id;
  assert.match(s.pay.at(-1).id, /^P-\d+$/, String(r));
});

test('Part 5: an old number is shown short, the old one is still known', () => {
  const s = newBook();
  s.purchases.push({ id: 'PB/26-27/0061', date: TODAY, remark: 'Sheet: mrc-444', lines: ['U/26-27/0069'], contact: 'x', total: 1 });
  s.units.push({ id: 'U/26-27/0069', pb: 'PB/26-27/0061', serial: 'TMP-26-0068', noSerial: true });
  assert.equal(itemNo(s, s.units[0]), 'MX-444');
  const text = shownIn(s, 'PB/26-27/0061 · PR/26-27/0026 · PM/26-27/0118 · CAP/26-27/0108 · PRN/26-27/0002');
  assert.equal(text, 'MX-444 · R-26 · P-118 · INV-108 · RET-2');
  assert.ok(!/26-27|TMP/.test(shownIn(s, 'Item TMP-26-0068 of U/26-27/0069')), shownIn(s, 'Item TMP-26-0068 of U/26-27/0069'));
  assert.match(oldNo('PB/26-27/0061', 'MX-444'), /PB\/26-27\/0061/);
  assert.deepEqual(['R-28', 'R-9', 'R-100', 'R-10'].sort(byNo), ['R-9', 'R-10', 'R-28', 'R-100']);
});

test('Part 2: the example of the owner: four items, money in the order of the bill, or all on one item', () => {
  const s = newBook();
  for (const p of [25500, 27700, 29500, 45000]) buy(s, [line({ price: p - 1000 })]);
  const sale = sell(s, s.units.map((u, i) => ({ unit: u.id, price: [25500, 27700, 29500, 45000][i] })), { recvNow: 50000, mode: 'Cash' });
  const dealer = s.sales[0].contact;
  const dues = () => createEngine(s).saleItems(createEngine(s).SL(sale)).map((x) => x.due);
  assert.deepEqual(dues(), [0, 3200, 29500, 45000], 'money from before is split by itself in the same order');
  const lines = createEngine(s).payLines(dealer);
  const auto = shareOut(lines, 24250, NEW_SPLIT);
  assert.deepEqual(auto.parts.filter((p) => p.amount > 0).map((p) => [p.line.name, p.amount, p.after]), [['MX-452', 3200, 0], ['MX-453', 21050, 8450]]);
  const key = lines.find((l) => l.name === 'MX-453').key;
  const one = shareOut(lines, 24250, { ...NEW_SPLIT, how: 'item', one: key });
  assert.deepEqual(one.parts.map((p) => [p.line.name, p.amount, p.after]), [['MX-453', 24250, 5250]]);
  assert.equal(shareOut(lines, 80000, NEW_SPLIT).advance, 2300, 'more than the bills: his advance');
});

test('Part 9: the SKUs of the book become short once, bills and prices stay with the item, old codes work for 90 days', () => {
  const list = [['DAI-AC-1T-3S', 'AC', 'Daikin'], ['DAI-AC-1.8T-3S', 'AC', 'Daikin'], ['BLU-AC-2T-3S', 'AC', 'Blue Star'], ['VOL-AC-1.5T-3S', 'AC', 'Voltas'], ['LLY-AC-1T-3S', 'AC', 'Lloyd'], ['LGE-AC-1T-3S', 'AC', 'LG'], ['SNY-TV-65-S25M2', 'TV', 'Sony'], ['APL-IPH-17-256', 'iPhone', 'Apple'], ['APL-MAC-NEO', 'MacBook', 'Apple'], ['tvS25m2', 'TV', 'Sony']];
  const s = book();
  s.items = list.map(([sku, cat, brand], i) => ({ id: `I${i}`, sku, cat, brand, model: `m${i}`, codes: [] }));
  s.units = [{ id: 'U1', item: 'I0', sku: 'DAI-AC-1T-3S', status: 'in_stock' }];
  s.priceList = [{ id: 'R1', item: 'I0', sku: 'DAI-AC-1T-3S' }];
  shortenSkus(s);
  assert.deepEqual(s.items.map((i) => i.sku), ['DAI-1/3', 'DAI-1.8/3', 'BLU-2/3', 'VOL-1.5/3', 'LOYD-1/3', 'LG-AC-1/3', 'SNY-65-S25M2', 'APL-IPH17-256', 'APL-MAC-NEO', 'tvS25m2']);
  assert.deepEqual([s.units[0].item, s.priceList[0].item], ['I0', 'I0']);
  assert.equal(findBySku(s.items, 'dai-ac-1t-3s').sku, 'DAI-1/3');
  assert.equal(findBySku(s.items, 'DAI-1/3').id, 'I0');
  assert.equal(s.items[0].codesTill, addDays(TODAY, 90));
  assert.deepEqual(codesOf({ ...s.items[0], codesTill: addDays(TODAY, -1) }), ['DAI-1/3'], 'after 90 days only the new one');
  assert.equal(shortenSkus(s).length, 0, 'once');
  assert.ok(JSON.stringify(skuPlan(s)).includes('tvS25m2'), 'in the list “SKUs to fix”');
  // made by itself for a new item
  assert.equal(suggestSku({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' }, {}, s.items).sku, 'DAI-1.5/3');
  assert.equal(suggestSku({ cat: 'TV', brand: 'LG', model: '43 inch UR75' }, {}, s.items).sku, 'LG-TV-43-UR75');
  assert.equal(suggestSku({ cat: 'TV', brand: 'Sony', model: '43 inch S25M2' }, {}, s.items).sku, 'SNY-43-S25M2');
});

test('Parts 8 and 10: staff never sell and see no totals; a partner only looks, a ticked action is the only way in', () => {
  const staff = { id: 'U3', role: 'staff', staffId: 'S1', active: true, adds: ['purchases', 'sales'] };
  assert.equal(canAdd(staff, 'sales'), false, 'an old tick does nothing');
  assert.equal(can(staff, 'sales'), false);
  assert.ok(!addAreasFor('staff').some(([a]) => a === 'sales'));
  for (const role of ['staff', 'ops', 'billing', 'investor']) assert.equal(!!seesTotals({ role }), false, role);
  assert.match(ROLES.admin.label, /^Admin$/);
  assert.match(ROLES.partner.label, /view only/i);
  assert.match(ROLES.investor.label, /^Investor$/);
  const partner = { id: 'U4', role: 'partner', active: true };
  for (const a of ['sales', 'purchases', 'stock', 'partners', 'investors', 'banking', 'dues', 'reports']) assert.ok(can(partner, a), `sees ${a}`);
  for (const a of ['users', 'settings', 'payroll', 'hr', 'docs', 'custdocs']) assert.equal(can(partner, a), false, `does not open ${a}`);
  const s = newBook();
  const op = (collection, record, kind = 'create') => ({ op: kind, collection, id: record.id, record });
  const meta = { settings: s.settings, batch: [] };
  const expense = op('expenses', { id: 'EX1', amount: 10, date: TODAY, cat: 'Office', mode: 'Cash' });
  assert.throws(() => authorizeOp(partner, expense, null, meta), /view only/);
  assert.doesNotThrow(() => authorizeOp({ ...partner, adds: ['expenses'] }, expense, null, meta));
  for (const other of [op('sales', { id: 'MX-9' }), op('capital', { id: 'INV-9', amount: 5 }), op('expenses', { id: 'EX1', amount: 11 }, 'update')]) assert.throws(() => authorizeOp({ ...partner, adds: ['expenses'] }, other, other.op === 'update' ? { id: 'EX1', amount: 10 } : null, meta), /view only/);
  // the salary of the staff is not in the book he gets
  s.staff.push({ id: 'S1', name: 'Asha', basic: 15000, history: [{ from: '2026-01', basic: 15000 }] });
  s.advances.push({ id: 'A1', staff: 'S1', amount: 500, date: TODAY });
  const sees = JSON.stringify(redactFor(s, partner));
  assert.ok(!/15000/.test(sees), 'no salary');
});

test('Part 11: a PIN that everybody tries first is refused', () => {
  for (const bad of ['', '12', '12345', 'abcd', '1111', '0000', '1234', '4321']) assert.ok(pinProblem(bad), bad);
  for (const ok of ['2580', '7391', '1122']) assert.equal(pinProblem(ok) || '', '', ok);
});

test('Part 13: a GST bill is refused until the GST number of the company is there', () => {
  const s = newBook();
  buy(s);
  assert.throws(() => sell(s, [{ unit: s.units[0].id, price: 25000 }], { tax: 'margin' }), /GST number \(GSTIN\)/);
  assert.equal(s.sales.length, 0);
  s.settings.gstin = '32ABCDE1234F1Z5';
  assert.equal(sell(s, [{ unit: s.units[0].id, price: 25000 }], { tax: 'margin' }), 'MX-452');
});

// ---- on the server -------------------------------------------------------------------------------------------------------
let drive;
let api;
const tok = {};
const data = async (t = tok.owner) => (await api.call('GET', '/data', undefined, t)).body.state;
const save = async (t, change, status = 200) => {
  const base = await data(t);
  const next = structuredClone(base);
  const out = change(next);
  const { ops, meta } = diffState(base, next);
  const res = await api.call('POST', '/sync', { v: DATA_VERSION, ops, meta, batch: Math.random().toString(36) }, t);
  assert.equal(res.status, status, JSON.stringify(res.body));
  return status === 200 ? out : res.body;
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
const login = (u, more = {}) => api.call('POST', '/auth/login', { login: u, password: PW, ...more });

before(async () => {
  drive = await startDriveMock();
  api = await startApi(drive.env);
  const s = await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'TEST TRADERS' }, owner: { name: 'Owner', username: 'owner', email: 'owner@example.com', password: PW } });
  tok.owner = s.body.token;
  await save(tok.owner, (x) => {
    Object.assign(x.settings, { openingDate: addDays(TODAY, -20), payrollFrom: '', phone: '+919847000077, +919847000078' });
    x.staff.push({ id: 'ST1', name: 'Asha', phone: '9847000009', joined: addDays(TODAY, -90), team: 'retail', history: [{ from: '2026-01', basic: 15000, allow: 0, other: 0, target: 0, rate: 0, profitPct: 0, bonus: 0 }] });
    x.users.push({ id: 'USR2', name: 'Admin', username: 'admin1', email: 'admin@example.com', role: 'admin', active: true, pass: hashPassword(PW) }, { id: 'USR3', name: 'Asha', username: 'asha', email: '', phone: '9847000009', role: 'staff', staffId: 'ST1', team: 'retail', active: true, pass: hashPassword(PW) }, { id: 'USR4', name: 'Partner', username: 'partner1', email: 'partner@example.com', role: 'partner', active: true, pass: hashPassword(PW) });
  });
  for (const [k, u] of [['admin', 'admin1'], ['asha', 'asha'], ['partner', 'partner1']]) tok[k] = (await login(u)).body.token;
});
after(async () => {
  await api.close();
  await drive.close();
});

test('API 6: a link for WhatsApp is noted as sent, works once, and the old one says so', async () => {
  const first = await api.call('POST', '/users/USR3/invite', { how: 'whatsapp' }, tok.owner);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.phone, '9847000009');
  const u = (await data()).users.find((x) => x.id === 'USR3');
  assert.equal(u.linkSent.how, 'WhatsApp');
  assert.ok(Date.now() - Date.parse(u.linkSent.at) < 60_000);
  const key = (r) => r.body.url.split('#welcome=')[1];
  const second = await api.call('POST', '/users/USR3/invite', {}, tok.owner);
  const old = await api.call('POST', '/auth/invite', { token: key(first) });
  assert.deepEqual([old.status, old.body.error], [410, 'This link is old. Ask the owner for a new one']);
  assert.equal((await api.call('GET', '/auth/help')).body.phone, '919847000077', 'the button on that page opens this chat');
  const ok = await api.call('POST', '/auth/invite', { token: key(second), password: 'Asha#2027x', device: 'phone-asha-1', remember: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(ok.body.token, 'a staff member is in at once');
  assert.equal((await api.call('POST', '/auth/invite', { token: key(second), password: 'Other#2027x' })).status, 410, 'works once');
  assert.ok(!(await data()).users.find((x) => x.id === 'USR3').linkSent, 'active now');
  assert.equal((await api.call('POST', '/users/USR3/invite', {}, tok.admin)).status, 403, 'only the owner makes links');
  tok.asha = ok.body.token;
});

test('API 11: PIN on a phone: opens with the PIN, 5 wrong ones need the password, one phone can be signed out', async () => {
  const phone = { device: 'phone-asha-1' };
  assert.equal((await api.call('POST', '/auth/pin', { pin: '1234', ...phone }, tok.asha)).status, 400);
  const set = await api.call('POST', '/auth/pin', { pin: '2580', ...phone }, tok.asha);
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const open = (pin, key = set.body.unlock) => api.call('POST', '/auth/unlock', { key, pin, ...phone });
  assert.match((await open('9999')).body.error, /4 tries left/);
  const ok = await open('2580');
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token && ok.body.unlock);
  assert.ok(!JSON.stringify(ok.body).includes('"pin":"'), 'the PIN is not in the answer');
  // the phone with the PIN is one of the devices of the login; the owner ends just that one
  const list = (await api.call('GET', '/users/USR3/sessions', undefined, tok.owner)).body.sessions;
  assert.ok(list.length >= 1 && list.every((x) => x.name && x.last), JSON.stringify(list));
  const here = list[0].id;
  const other = (await login('asha', { password: 'Asha#2027x', device: 'phone-asha-2' })).body.token;
  assert.equal((await api.call('POST', '/users/USR3/signout', { session: here }, tok.partner)).status, 403);
  assert.equal((await api.call('POST', '/users/USR3/signout', { session: here }, tok.owner)).status, 200);
  assert.equal((await api.call('GET', '/data', undefined, ok.body.token)).status, 401, 'signed out at once');
  assert.equal((await open('2580', ok.body.unlock)).status, 410, 'and the PIN opens nothing');
  assert.equal((await api.call('GET', '/data', undefined, other)).status, 200, 'the other phone stays');
  // 5 wrong PINs
  const two = await api.call('POST', '/auth/pin', { pin: '7391', device: 'phone-asha-2' }, other);
  let r;
  for (let i = 0; i < 5; i++) r = await api.call('POST', '/auth/unlock', { key: two.body.unlock, pin: '0001', device: 'phone-asha-2' });
  assert.equal(r.status, 410);
  assert.match(r.body.error, /5 wrong PINs/);
  assert.equal((await api.call('POST', '/auth/unlock', { key: two.body.unlock, pin: '7391', device: 'phone-asha-2' })).status, 410, 'the right one does not help any more');
  assert.equal((await login('asha', { password: 'Asha#2027x', device: 'phone-asha-2' })).status, 200);
});

test('API 11: forgotten password with the code from the e-mail; the answer never tells whether a login exists', async () => {
  const none = await api.call('POST', '/auth/forgot', { login: 'nobody' });
  const staff = await api.call('POST', '/auth/forgot', { login: 'asha' });
  assert.ok(none.body.challenge && staff.body.challenge);
  const at = drive.mails.length;
  const ask = await api.call('POST', '/auth/forgot', { login: 'admin1' });
  await waitFor(() => drive.mails.length > at);
  const mail = drive.mails.at(-1);
  assert.equal(mail.to, 'admin@example.com');
  assert.equal((await api.call('POST', '/auth/reset', { challenge: ask.body.challenge, code: '000000', password: 'Fresh#2027x' })).status >= 400, true);
  const ok = await api.call('POST', '/auth/reset', { challenge: ask.body.challenge, code: mail.code, password: 'Fresh#2027x', device: 'pc-admin' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await api.call('GET', '/data', undefined, tok.admin)).status, 401, 'signed out on every other phone');
  assert.equal((await login('admin1')).status, 401);
  tok.admin = ok.body.token;
});

test('API 10: the server refuses every change of a partner; the owner ticks one action and only that works', async () => {
  const before10 = await data();
  const add = (s) => A.addExpense(s, { date: TODAY, cat: 'Office', desc: 'Pens', amount: 50, mode: 'Cash' });
  assert.match((await save(tok.partner, add, 403)).error, /view only/);
  assert.equal((await api.call('PATCH', '/records/settings/x', { company: 'X' }, tok.partner)).status >= 400, true);
  await api.seedUsers([{ id: 'USR4', record: { ...before10.users.find((u) => u.id === 'USR4'), adds: ['expenses'] } }]);
  await save(tok.partner, add);
  assert.equal((await data()).expenses.length, before10.expenses.length + 1);
  assert.match((await save(tok.partner, (s) => A.addCredit?.(s, { to: 'Test', amount: 5, date: TODAY, mode: 'Cash' }) ?? s.credits.push({ id: 'C1', amount: 5 }), 403)).error, /view only/);
  assert.match((await save(tok.partner, (s) => void (s.expenses[0].amount = 60), 403)).error, /view only/, 'nor the change of his own entry');
  assert.equal((await api.call('POST', '/users/USR3/invite', {}, tok.partner)).status, 403);
});

test('API 8: a staff login cannot save a sale, whatever the browser sends', async () => {
  const unit = await save(tok.owner, (s) => (buy(s, [line({ price: 9000 })], { staff: 'ST1' }), s.units.at(-1).id));
  const asha = (await login('asha', { password: 'Asha#2027x', device: 'phone-asha-3' })).body.token;
  const r = await api.call('POST', '/sync', { v: DATA_VERSION, ops: [{ op: 'create', collection: 'sales', id: 'MX-900', record: { id: 'MX-900', date: TODAY, tax: 'bos', contact: 'x', lines: [{ unit, price: 10 }] } }] }, asha);
  assert.equal(r.status, 403);
  const sees = await data(asha);
  assert.equal(sees.sales.length, 0);
  assert.equal(sees.expenses.length, 0);
  assert.equal(sees.capital.length, 0);
});

test('API 14: investor e-mail on money in and out, left out by the owner, corrected, cancelled', async () => {
  const who = await save(tok.owner, (s) => A.savePerson(s, { name: 'Test Investor', kind: 'investor', group: 'investor', email: 'inv@example.com' }));
  const none = await save(tok.owner, (s) => A.savePerson(s, { name: 'No Mail', kind: 'investor', group: 'investor' }));
  const mine = () => drive.mails.filter((m) => m.to === 'inv@example.com');
  const id = await save(tok.owner, (s) => A.addCapitalEntry(s, { who, kind: 'introduced', amount: 1000, date: TODAY, mode: 'Cash' }));
  await waitFor(() => mine().length === 1);
  assert.match(mine()[0].text, /You invested ₹1,000 on \d\d-\w{3}-\d\d \(Cash\)\./);
  assert.match(mine()[0].text, /Your total in MARCX is now ₹1,000\./);
  // "Do not send this time" and a person without an address
  const quiet = await save(tok.owner, (s) => A.addCapitalEntry(s, { who, kind: 'introduced', amount: 200, date: TODAY, mode: 'Cash', noMail: true }));
  await save(tok.owner, (s) => A.addCapitalEntry(s, { who: none, kind: 'introduced', amount: 300, date: TODAY, mode: 'Cash' }));
  const skipped = await waitFor(async () => (await data()).mails.find((m) => m.ref === quiet));
  assert.deepEqual([skipped.ok, skipped.skip || skipped.why || skipped.error], [false, 'Not sent (owner choice)']);
  assert.equal(mine().length, 1);
  // a correction goes out with the new amount, a changed remark does not
  await save(tok.owner, (s) => A.editCapital(s, { id, amount: 1500, date: TODAY, mode: 'Cash', reason: 'Typed wrong' }));
  await waitFor(() => mine().length === 2);
  assert.match(subject(mine()[1]), /^Correction: the entry of \d\d-\w{3}-\d\d is now ₹1,500$/);
  assert.match(mine()[1].text, /Your total in MARCX is now ₹1,700\./);
  await save(tok.owner, (s) => A.editCapital(s, { id, amount: 1500, date: TODAY, mode: 'Cash', remark: 'by hand', reason: 'Remark added' }));
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(mine().length, 2);
  // cancelled: a correction again, but not for the entry he was never told about
  const gone = async (x) => {
    const c = await api.call('POST', '/codes', { purpose: 'remove' }, tok.owner);
    const r = await api.call('POST', '/remove', { items: [{ collection: 'capital', id: x }], reason: 'Entered twice', challenge: c.body.challenge, code: drive.mails.at(-1).code }, tok.owner);
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  await gone(quiet);
  await gone(id);
  await waitFor(() => mine().length === 3);
  assert.equal(mine().length, 3);
  assert.match(subject(mine()[2]), /^Correction: .*\(₹1,500\) was cancelled$/);
  // "Send it now" from the log
  const entry = (await data()).mails.find((m) => m.ref === quiet);
  assert.equal((await api.call('POST', '/mail/again', { id: entry.id }, tok.partner)).status, 403);
});

test('API 13: only the owner changes what is printed on the papers', async () => {
  const s = await data(tok.admin);
  const set = (t, patch) => api.call('POST', '/sync', { v: DATA_VERSION, ops: [], meta: { settings: { ...s.settings, ...patch }, settingsWas: s.settings } }, t);
  assert.equal((await set(tok.admin, { address: 'Somewhere else' })).status, 403);
  assert.equal((await set(tok.owner, { address: 'Test Street 5, Kozhikode' })).status, 200);
  assert.equal((await data()).settings.address, 'Test Street 5, Kozhikode');
});

test('API 15: before the numbers and SKUs of a book change once, a full copy goes to Google Drive', async () => {
  const { Repo } = await import('../server/repo.js');
  const { getStorage } = await import('../server/storage.js');
  const r = new Repo(await getStorage());
  await r.mutate('Test', (s) => {
    delete s.settings.numbers;
    delete s.settings.shortSkus;
    s.items.push({ id: 'ITOLD', cat: 'AC', brand: 'Voltas', model: '1 ton 3 star', sku: 'VOL-AC-1T-3S', hsn: '8415' });
  });
  const copies = () => [...drive.files.values()].filter((f) => /^MARCX before new numbers and short SKUs .*\.json\.zip$/.test(f.name) && !f.trashed);
  const at = copies().length;
  const first = await data();
  assert.equal(copies().length, at + 1);
  assert.ok(first.settings.numbers && first.settings.shortSkus);
  assert.equal(first.items.find((i) => i.id === 'ITOLD').sku, 'VOL-1/3');
  await data();
  assert.equal(copies().length, at + 1, 'once');
});
