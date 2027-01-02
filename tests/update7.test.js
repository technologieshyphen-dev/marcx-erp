// Request of 30 December 2026, second file: Excel import with a preview, "Price shown", one SKU format, one Money now, the bottom
// menu. No real names, addresses or amounts here.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { ROLES, priceShown } from '../src/lib/access.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, addDays } from '../src/lib/format.js';
import { DATA_VERSION } from '../src/lib/migrate.js';
import { setPoolOpening } from '../src/lib/money.js';
import { PRICE_COLUMNS, applyImport, checkImport, dayPrice, listPrice, mergeSheet, priceTable, priceTemplate, readPriceTable, setPrice } from '../src/lib/prices.js';
import { createEmptyData } from '../src/lib/setup.js';
import { brandCode, brandList, changeSkus, findBySku, planProblems, skuPlan, skuProblem, suggestSku } from '../src/lib/sku.js';
import { BOTTOM_DEFAULT, bottomLabel, bottomPages } from '../src/nav.js';
import { diffState } from '../src/sync/diff.js';
import { hashPassword } from '../server/auth.js';
import { redactFor } from '../server/policy.js';
import { startDriveMock } from './drive-mock.js';
import { startApi } from './helpers.js';

const PW = 'Strong#Pass1';
let n = 0;
const line = (x = {}) => ({ cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', serial: `ZQ${++n}`, cond: 'Used', price: 20000, ...x });
const buy = (s, lines = [line()], more = {}) => A.createPurchase(s, { date: TODAY, staff: 'S1', goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines, payNow: 0, ...more }, 'USR1');
const book = () => createEmptyData({ company: 'TEST TRADERS', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: addDays(TODAY, -20) }, { name: 'Hawas', username: 'hawas', email: 'owner@example.com', pass: 'x' });
/** An item with a SKU of before, as it is in the book now. */
const oldItem = (s, sku, cat, brand, model) => {
  const id = `OLD-${s.items.length}`;
  s.items.push({ id, sku, cat, brand, model, legacy: true });
  return id;
};

// ---- Part 13 ---------------------------------------------------------------------------------------------------------
test('9: the SKU is short: brand, ton / star or size and model; the category only when it is needed', () => {
  const make = (cat, brand, model, variant) => suggestSku({ cat, brand, model, variant }).sku;
  assert.deepEqual(
    [make('AC', 'Daikin', '1.5 ton 3 star'), make('AC', 'LLOYD', '1 ton', '3 star'), make('TV', 'Sony', 'Bravia S25M2 43 inch'), make('iPhone', 'Apple', 'iPhone 17', '256GB'), make('MacBook', 'Apple', 'MacBook Neo')],
    ['DAI-1.5/3', 'LOYD-1/3', 'SNY-43-S25M2', 'APL-IPH17-256', 'APL-MAC-NEO']
  );
  // LG always names the category; another brand only when it has more than one kind of item
  assert.deepEqual([make('AC', 'LG', '1 ton 3 star'), make('TV', 'LG', '43 inch UR75')], ['LG-AC-1/3', 'LG-TV-43-UR75']);
  assert.equal(suggestSku({ cat: 'Fridge', brand: 'Daikin', model: '260 L double door' }, {}, [{ brand: 'Daikin', cat: 'AC' }]).sku, 'DAI-FRG-260L-DD');
  const tv = suggestSku({ cat: 'TV', brand: 'Sony', model: 'Bravia S25M2' });
  assert.match(tv.need, /size/, 'the size is asked for, not guessed');
  for (const bad of ['dai-1.5/3', 'DAI 1.5/3', 'DAI/1.5', 'DAI-', 'DAI-1.5/3-EXTRA-LONG-NAME-12345', 'XXX-1/3', 'DAIKIN-1/3']) assert.ok(skuProblem(bad, { cat: 'AC', brand: 'Daikin' }), bad);
  assert.equal(skuProblem('DAI-1.5/3', { cat: 'AC', brand: 'Daikin' }), '');
  const s = book();
  assert.throws(() => A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star', sku: 'my ac' }));
  A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' });
  assert.throws(() => A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton', variant: '3 star' }), /already|used/i, 'never two items with one SKU');
  // the owner's own brand code
  A.setBrandCode(s, 'Godrej', 'gdj');
  assert.equal(brandCode('Godrej', s.settings.brandCodes), 'GDJ');
  assert.ok(brandList(s.settings.brandCodes).some((b) => b.code === 'GDJ'));
  assert.throws(() => A.setBrandCode(s, 'Other', 'GDJ'));
  assert.throws(() => A.setBrandCode(s, 'Other', 'TOOLONG'));
});

test('13: old SKUs change only when the owner says so; the old code still finds the item, stock and prices follow', () => {
  const s = book();
  const ac = oldItem(s, 'acdaik1/3', 'AC', 'daikin', '1ton 3 star');
  const tv = oldItem(s, 'tvs25m2', 'TV', 'sony', 'Bravia S25M2');
  const pb = buy(s, [{ item: ac, serial: 'OLD1', cond: 'Used', price: 9000 }]);
  setPrice(s, { item: ac, wholesale: 10000, retail: 12000 }, 'Hawas');
  const plan = skuPlan(s);
  assert.deepEqual(plan.map((p) => [p.old, p.next, !!p.need]).sort(), [['acdaik1/3', 'DAI-1/3', false], ['tvs25m2', 'SNY-??-S25M2', true]]);
  assert.equal(s.items[0].sku, 'acdaik1/3', 'nothing changes by looking');
  const same = JSON.stringify({ pay: s.pay, purchases: s.purchases, expenses: s.expenses });
  const before = createEngine(s);
  assert.throws(() => changeSkus(s, [{ id: tv, sku: 'SNY-??-S25M2' }]));
  assert.ok(planProblems(s, [{ id: ac, sku: 'DAI-1/3' }, { id: tv, sku: 'DAI-1/3' }])[tv], 'two items cannot get one SKU');
  changeSkus(s, [{ id: ac, sku: 'DAI-1/3' }, { id: tv, sku: 'SNY-55-S25M2' }]);
  assert.deepEqual([s.items[0].sku, s.items[0].codes], ['DAI-1/3', ['acdaik1/3']]);
  assert.equal(s.units.find((u) => u.pb === pb).sku, 'DAI-1/3');
  assert.equal(dayPrice(s, ac).sku, 'DAI-1/3');
  assert.equal(findBySku(s.items, 'ACDAIK1/3').id, ac, 'the old code is still found');
  assert.equal(JSON.stringify({ pay: s.pay, purchases: s.purchases, expenses: s.expenses }), same, 'no bill, payment or amount changes');
  const now = createEngine(s);
  assert.deepEqual([now.money().total, now.totalProfit().profit, now.stockUnits().length], [before.money().total, before.totalProfit().profit, before.stockUnits().length]);
  // buying it with the old words takes the same item
  buy(s, [line({ brand: 'Daikin', model: '1 ton 3 star' })]);
  assert.equal(s.items.length, 2);
});

test('13: colour and condition are fields of the piece, not of the SKU', () => {
  const s = book();
  buy(s, [line({ cat: 'iPhone', brand: 'Apple', model: 'iPhone 17 256GB', serial: '356938035643809', color: 'Black' })]);
  assert.deepEqual([s.items.at(-1).sku, s.units.at(-1).color, s.units.at(-1).cond], ['APL-IPH17-256', 'Black', 'Used']);
});

// ---- Part 4 ----------------------------------------------------------------------------------------------------------
test('4.4: the template, the preview with every mistake, and nothing is saved before “Confirm import”', () => {
  const s = book();
  const ac = A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' });
  setPrice(s, { item: ac, retailMin: 30000, retail: 31000, wholesale: 33000, min: 24000, max: 26000 }, 'Hawas');
  assert.deepEqual(PRICE_COLUMNS, ['SKU', 'Category', 'Brand', 'Model / spec', 'Variant', 'Retail min', 'Retail max', 'Wholesale min', 'Wholesale max', 'Active (Yes/No)', 'Notes']);
  const template = priceTemplate(brandList());
  assert.deepEqual([template.map((x) => x.name), template[0].rows[2], template[0].rows.length], [['Prices', 'SKU guide'], PRICE_COLUMNS, 4], 'two lines of explanation, the columns and one example');
  assert.deepEqual(readPriceTable(template[0].rows), [], 'the example is never imported');
  const row = (o) => PRICE_COLUMNS.map((h) => o[h] ?? '');
  const file = [
    ...template[0].rows,
    row({ SKU: 'dai-ac-1.5t-3s', 'Retail min': '30,500', 'Retail max': '32,000' }),
    row({ SKU: 'SNY-65-S25M2', Category: 'Television', Brand: 'Sony', 'Model / spec': '65 inch S25M2', 'Retail max': 90000, 'Wholesale min': 95000, 'Wholesale max': 99000 }),
    row({ Category: 'TV', Brand: 'Sony', 'Model / spec': '55 inch S25M2', 'Retail max': 5 }),
    row({ SKU: 'tv sony', Category: 'TV', Brand: 'Sony', 'Model / spec': '50 inch', 'Retail max': 5 }),
    row({ SKU: 'SNY-65-S25M2', 'Retail max': 1 }),
    row({ SKU: 'VOL-1/3', Category: 'AC', Brand: 'Voltas', 'Model / spec': '1 ton 3 star', 'Retail max': 'ask' }),
    row({ SKU: 'BLU-1/3', Category: 'AC', Brand: 'Blue Star', 'Model / spec': '1 ton 3 star', 'Wholesale min': 20000, 'Wholesale max': 19000 }),
    row({ SKU: 'LOYD-1/3', Category: 'Air conditioner', Brand: 'Lloyd', 'Model / spec': '1 ton 3 star', 'Retail max': 25000, Notes: 'Example row – delete' }),
  ];
  const at = JSON.stringify(s);
  const plan = checkImport(s, readPriceTable(file));
  assert.equal(JSON.stringify(s), at, 'the preview changes nothing');
  assert.deepEqual(plan.added.map((x) => [x.sku, x.prices.retailMin, x.prices.retail, x.prices.wholesale]), [['SNY-65-S25M2', 90000, 90000, 99000]], 'wholesale above retail is no mistake, one price is min and max');
  assert.deepEqual(plan.changed.map((x) => [x.sku, x.changes.map((c) => [c.label, c.was, c.now])]), [['DAI-1.5/3', [['Retail min', 30000, 30500], ['Retail max', 31000, 32000]]]]);
  assert.deepEqual(plan.errors.map((x) => x.row), [7, 8, 9, 10, 11, 12], 'the numbers of the rows in Excel');
  for (const [i, re] of [/missing.*SNY-55-S25M2/, /capital letters/, /twice/, /not a number/, /Wholesale min .* is more than Wholesale max/, /empty the note/].entries()) assert.match(plan.errors[i].text, re);
  const done = applyImport(s, plan, 'Hawas');
  assert.deepEqual([done.updated, done.added, done.errors.length, s.items.length], [1, 1, 6, 2]);
  const p = dayPrice(s, ac);
  assert.deepEqual([p.retailMin, p.retail, p.wholesaleMin, p.wholesale], [30500, 32000, 33000, 33000], 'empty cells do not wipe a price');
  // "Download Excel": the same columns, stock in hand and updated on
  const list = priceTable(s);
  assert.deepEqual(list[0], [...PRICE_COLUMNS, 'Stock in hand', 'Updated on']);
  assert.equal(list.length, 3);
  assert.deepEqual(checkImport(s, readPriceTable(list)), { added: [], changed: [], same: 2, errors: [] }, 'the download can be imported as it is');
});

test('4.4: a file with new SKUs finds the items that still have their old code, and a file of before the ranges still works', () => {
  const s = book();
  const ids = [oldItem(s, 'acdaik1.5/5', 'AC', 'Daikin', '1.5 ton 5 star'), oldItem(s, 'macneo', 'Laptop', 'Apple', 'MacBook Neo'), oldItem(s, 'iph17/256', 'iPhone', 'Apple', 'iPhone 17 256GB')];
  const row = (o) => PRICE_COLUMNS.map((h) => o[h] ?? '');
  const rows = [PRICE_COLUMNS, row({ SKU: 'DAI-1.5/5', 'Retail min': 35500, 'Retail max': 36500 }), row({ SKU: 'APL-MAC-NEO', Category: 'MacBook', Brand: 'Apple', 'Model / spec': 'MacBook Neo', 'Retail max': 60000 }), row({ SKU: 'APL-IPH17-256', 'Wholesale max': 70000 })];
  const plan = checkImport(s, readPriceTable(rows));
  assert.deepEqual([plan.added.length, plan.errors.length, plan.changed.map((x) => x.item)], [0, 0, ids]);
  applyImport(s, plan, 'Hawas');
  assert.deepEqual([s.items.length, dayPrice(s, ids[0]).retailMin, dayPrice(s, ids[1]).retail], [3, 35500, 60000], 'no second item');
  assert.equal(skuPlan(s).length, 3, 'the SKUs themselves wait for the owner');
  changeSkus(s, skuPlan(s).map((x) => ({ id: x.id, sku: x.next })));
  assert.equal(dayPrice(s, ids[1]).sku, 'APL-MAC-NEO', 'the prices go with the item');
  // the columns of this morning: one retail price, one wholesale price
  const old = [['SKU', 'Buy min', 'Buy max', 'Wholesale price', 'Retail price'], ['APL-IPH17-256', '', '', 71000, 68000]];
  assert.deepEqual(applyImport(s, checkImport(s, readPriceTable(old)), 'Hawas').errors, []);
  assert.deepEqual(['retailMin', 'retail', 'wholesaleMin', 'wholesale'].map((k) => dayPrice(s, ids[2])[k]), [68000, 68000, 71000, 71000]);
  // the variant of the template repeats the end of the SKU: it is not written into the name
  const one = checkImport(s, readPriceTable([PRICE_COLUMNS, ['DAI-2/5', 'Air conditioner', 'Daikin', '2 ton 5 star inverter', '2T 5S', 1, 2, 3, 4, 'Yes', '']]));
  applyImport(s, one, 'Hawas');
  assert.deepEqual([one.added[0].name, s.items.at(-1).model, priceTable(s).find((r) => r[0] === 'DAI-2/5').slice(3, 9)], ['Daikin 2 ton 5 star inverter', '2 ton 5 star inverter', ['2 ton 5 star inverter', '2T 5S', 1, 2, 3, 4]]);
});

test('4.4: a Google Sheet with the columns of before is read once more and then gets the new columns', () => {
  const s = book();
  const ac = A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' });
  s.priceList.push({ id: `PL-${ac}`, item: ac, sku: 'DAI-1.5/3', name: 'Daikin', team: '', staff: '', cond: '', min: 20000, max: 21000, wholesale: 28000, retail: 26000, from: TODAY, by: 'Hawas', notes: '' });
  const sheet = [['SKU', 'Category', 'Brand', 'Model / spec', 'Variant', 'Buy min', 'Buy max', 'Wholesale price', 'Retail price', 'Active (Yes/No)', 'Notes'], ['DAI-1.5/3', 'AC', 'Daikin', '1.5 ton', '3 star', 20000, 21000, 28000, 26500, 'Yes', '']];
  const m = mergeSheet(s, readPriceTable(sheet), { 'DAI-1.5/3': [20000, 21000, 28000, 26000, true, ''] });
  assert.deepEqual([m.fromSheet, m.conflicts.length, m.errors], [1, 0, []]);
  const p = dayPrice(s, ac);
  assert.deepEqual([p.retailMin, p.retail, p.wholesaleMin, p.wholesale, p.min, p.max], [26500, 26500, 28000, 28000, 20000, 21000]);
  assert.deepEqual(priceTable(s)[1].slice(5, 9), [26500, 26500, 28000, 28000]);
});

test('4.9: a sale begins with the upper price; staff may go down to the lower one, below it needs an approval', () => {
  const s = book();
  const ac = A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 5 star' });
  setPrice(s, { item: ac, retailMin: 35500, retail: 36500, wholesale: 40000 }, 'Hawas');
  s.staff.push({ id: 'ST1', name: 'Asha', history: [], joined: TODAY });
  s.users.push({ id: 'U1', name: 'Asha', username: 'asha', role: 'staff', staffId: 'ST1', active: true });
  buy(s, ['K1', 'K2', 'K3', 'K4'].map((serial) => ({ item: ac, serial, cond: 'Used', price: 30000 })));
  const unit = (n) => s.units.find((u) => u.serial === `K${n}`);
  assert.deepEqual((({ price, low, kind }) => [price, low, kind])(listPrice(s, unit(1))), [36500, 35500, 'retail']);
  assert.deepEqual((({ price, low, kind }) => [price, low, kind])(listPrice(s, unit(1), { admin: true })), [40000, 40000, 'wholesale'], 'the owner: wholesale, also when it is higher');
  const sale = (n, price, by, more = {}) => A.createSale(s, { date: TODAY, tax: 'bos', buyer: { name: 'Buyer', phone: '9847022222', type: 'customer' }, lines: [{ unit: unit(n).id, price }], useAdvance: false, ...more }, by);
  const log = () => s.audit.filter((l) => l.action === 'Price changed on a sale');
  sale(1, 36500, 'U1');
  assert.equal(log().length, 0);
  sale(2, 36000, 'U1');
  assert.match(log()[0].detail, /list ₹35,500 – ₹36,500 → sold for ₹36,000/, 'inside the range, and written down');
  assert.throws(() => sale(3, 35000, 'U1'), /price of the list is ₹35,500 – ₹36,500/);
  assert.throws(() => sale(3, 37000, 'U1'), /price of the list/);
  sale(4, 38000, 'USR1', { byAdmin: true });
  assert.match(log()[0].detail, /list ₹40,000 → sold for ₹38,000/);
});

test('4.8: each login gets only the price the owner chose, on the server too', () => {
  const s = book();
  const ac = A.addItem(s, { cat: 'AC', brand: 'Daikin', model: '1.5 ton 3 star' });
  setPrice(s, { item: ac, wholesaleMin: 28123, wholesale: 28123, retailMin: 31456, retail: 31456 }, 'Hawas', '2026-12-27T08:00:00Z');
  setPrice(s, { item: ac, wholesaleMin: 28123, wholesale: 28124, retailMin: 31456, retail: 31457 }, 'Hawas', '2026-12-28T08:00:00Z');
  s.staff.push({ id: 'ST1', name: 'Asha', history: [], joined: TODAY });
  const u = (shown, role = 'ops') => ({ id: 'U1', name: 'Asha', role, staffId: 'ST1', active: true, ...(shown ? { priceShown: shown } : {}) });
  assert.deepEqual([priceShown(u()), priceShown(u('wholesale')), priceShown(u('both'))], ['retail', 'wholesale', 'both']);
  const has = (who) => ((t) => [/2812[34]/.test(t), /3145[67]/.test(t)])(JSON.stringify(redactFor(s, who)));
  assert.deepEqual([has(u()), has(u('retail')), has(u('wholesale')), has(u('both'))], [[false, true], [false, true], [true, false], [true, true]]);
  // staff buy at the retail price, so they always have it; the wholesale price never, they do not sell
  assert.deepEqual([has(u('wholesale', 'staff')), has({ ...u('both', 'staff'), adds: ['purchases', 'sales'] })], [[false, true], [false, true]]);
  // the sale of a "wholesale only" login is at the wholesale price, "both" starts from retail
  for (const shown of ['wholesale', 'both']) {
    const x = structuredClone(s);
    x.users.push({ ...u(shown, 'ops'), adds: ['purchases', 'sales'], username: 'asha' });
    buy(x, [{ item: ac, serial: 'W1', cond: 'Used', price: 24000 }]);
    const sale = (price) => A.createSale(x, { date: TODAY, tax: 'bos', buyer: { name: 'Buyer', phone: '9847022222', type: 'dealer' }, lines: [{ unit: x.units[0].id, price }], useAdvance: false }, 'U1');
    assert.throws(() => sale(shown === 'both' ? 28123 : 28000), /price of the list/);
    assert.ok(sale(shown === 'both' ? 31457 : 28124), shown);
  }
});

// ---- Part 14 ---------------------------------------------------------------------------------------------------------
test('14: one Money now; the label only filters, and nothing in the past moves', () => {
  const s = book();
  setPoolOpening(s, { amount: 5000, date: addDays(TODAY, -20) });
  A.addExpense(s, { date: TODAY, cat: 'Office', desc: 'Seal', amount: 1000, acct: 'A-BANK', byAdmin: true });
  const c = createEngine(s);
  assert.deepEqual([c.money().total, c.money().below], [4000, false], 'the bank label alone is −1,000 and nobody is warned');
  assert.ok(!c.alerts().some((a) => /below zero|can't be/.test(a.t)));
  assert.deepEqual(c.accountStatement('Bank').rows.map((r) => [r.acct, r.out, r.bal]), [['Bank', 1000, 4000]], 'the balance beside it is Money now');
  assert.deepEqual([c.accountStatement('Cash').closing, c.accountStatement().closing], [null, 4000]);
  assert.deepEqual(c.moves({ from: TODAY }).map((m) => [m.how, m.bal, 'acct' in m]), [['Bank', 4000, false]]);
  const own = c.totalProfit().has.filter((h) => h.id === 'money');
  assert.deepEqual(own.map((h) => [h.label, h.amount]), [['Money now', 4000]]);
  assert.equal(c.totalProfit().difference, 0);
});

// ---- Part 15 ---------------------------------------------------------------------------------------------------------
test('15: Home · Purchases · Stock · (+) · Sales · Money · More; for every login as many on the left as on the right', () => {
  const labels = (u, settings) => bottomPages(u, settings).map(bottomLabel);
  assert.deepEqual(labels({ role: 'owner' }), ['Home', 'Purchases', 'Stock', 'Sales', 'Money']);
  assert.deepEqual(labels({ role: 'owner' }, { bottomNav: ['/', '/stock', '/sales', '/banking'] }), ['Home', 'Purchases', 'Stock', 'Sales', 'Money'], 'four pages saved before the change');
  assert.deepEqual(labels({ role: 'owner' }, { bottomNav: ['/', '/today', '/stock', '/sales', '/dues'] }), ['Home', 'Today', 'Stock', 'Sales', 'Dues']);
  for (const role of Object.keys(ROLES).filter((r) => r !== 'investor')) assert.equal(bottomPages({ role, staffId: 'ST1' }).length % 2, 1, `${role}: the + is in the centre`);
  assert.deepEqual(labels({ role: 'staff', staffId: 'ST1' }), ['Home', 'Purchases', 'Check in', 'Prices', 'Contacts'], 'no stock, sales or money for the staff');
  assert.ok(!labels({ role: 'staff', staffId: 'ST1', adds: ['purchases', 'sales'] }).includes('Sales'), 'not even with an old tick');
  assert.equal(BOTTOM_DEFAULT.length, 5);
});

// ---- on the server -------------------------------------------------------------------------------------------------------
let drive;
let api;
const tok = {};
const data = async (t = tok.hawas) => (await api.call('GET', '/data', undefined, t)).body.state;
const send = async (t, change, base) => {
  const from = base || (await data(t));
  const next = structuredClone(from);
  change(next);
  const { ops, meta } = diffState(from, next);
  return api.call('POST', '/sync', { v: DATA_VERSION, ops, meta, batch: Math.random().toString(36) }, t);
};
before(async () => {
  drive = await startDriveMock();
  api = await startApi({ ...drive.env, SETUP_KEY: 'k' });
  const own = (await api.call('POST', '/setup', { skipTwoStep: true, company: { company: 'T' }, owner: { name: 'Hawas', username: 'hawas', email: 'h@example.com', password: PW } })).body;
  const s = book();
  s.settings.twoStep = false;
  s.users[0].pass = hashPassword(PW);
  for (const [i, name] of ['Asha', 'Bala'].entries()) {
    s.staff.push({ id: `ST${i}`, name, history: [], joined: addDays(TODAY, -20) });
    s.users.push({ id: `U${i}`, name, username: name.toLowerCase(), role: 'staff', staffId: `ST${i}`, active: true, pass: hashPassword(PW) });
  }
  s.users.push({ id: 'U9', name: 'Partner', username: 'partner', role: 'admin', active: true, pass: hashPassword(PW) });
  oldItem(s, 'acdaik1/3', 'AC', 'daikin', '1ton 3 star');
  setPoolOpening(s, { amount: 5000, date: s.settings.openingDate });
  const r = await api.call('POST', '/admin/import', { format: 'MARCX_ERP_BACKUP', version: 1, data: s }, own.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const u of ['hawas', 'asha', 'bala', 'partner']) tok[u] = (await api.call('POST', '/auth/login', { login: u, password: PW })).body.token;
});
after(async () => {
  await api?.close();
  await drive?.close();
});

test('API 13: a wrong SKU is refused, staff cannot change one, two people adding the same new item get one item', async () => {
  const wrong = await send(tok.asha, (x) => x.items.push({ id: 'IX', sku: 'my tv', cat: 'TV', brand: 'Sony', model: '55 inch' }));
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error, /SKU my tv/);
  const change = await send(tok.asha, (x) => void (x.items[0].sku = 'DAI-1/3'));
  assert.equal(change.status, 403);
  const [a, b] = [await data(tok.asha), await data(tok.bala)];
  const both = (staff, serial) => (x) => A.createPurchase(x, { date: TODAY, staff, goods: 'received', byAdmin: true, seller: { name: 'Raju', phone: '9847000001' }, lines: [line({ cat: 'TV', brand: 'Sony', model: '65 inch S25M2', serial })], payNow: 0 }, 'x');
  assert.equal((await send(tok.asha, both('ST0', 'TWIN1'), a)).status, 200);
  const second = await send(tok.bala, both('ST1', 'TWIN2'), b);
  assert.equal(second.status, 200, JSON.stringify(second.body));
  const s = await data();
  assert.equal(s.items.filter((i) => i.sku === 'SNY-65-S25M2').length, 1);
  assert.equal(new Set(s.units.map((u) => u.item)).size, 1);
  // the owner changes the old one; everybody still finds it
  assert.equal((await send(tok.hawas, (x) => void changeSkus(x, [{ id: x.items[0].id, sku: 'DAI-1/3' }]))).status, 200);
  assert.equal(findBySku((await data(tok.asha)).items, 'acdaik1/3').sku, 'DAI-1/3');
});

test('API 4 and 14: only the owner changes “Price shown” and prices; the money book as PDF for all, cash, bank or UPI', async () => {
  const put = (t, priceShownTo) => api.call('PATCH', '/records/users/U0', { record: { priceShown: priceShownTo } }, t);
  assert.deepEqual([(await put(tok.asha, 'both')).status, (await put(tok.partner, 'both')).status, (await put(tok.hawas, 'both')).status], [403, 403, 403], 'only on the page Users & roles, with the code');
  assert.equal((await send(tok.partner, (x) => setPrice(x, { item: x.items[0].id, retail: 9 }, 'Partner'))).status, 403);
  assert.equal((await send(tok.hawas, (x) => setPrice(x, { item: x.items[0].id, wholesale: 8, retail: 9 }, 'Hawas'))).status, 200);
  for (const id of ['all', 'Cash', 'UPI']) {
    const r = await fetch(`${api.base}/pdf/account/${id}`, { headers: { authorization: `Bearer ${tok.hawas}` } });
    assert.equal(r.status, 200, id);
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  }
  assert.equal((await fetch(`${api.base}/pdf/account/A-BANK`, { headers: { authorization: `Bearer ${tok.hawas}` } })).status, 404);
  assert.equal((await fetch(`${api.base}/pdf/account/all`, { headers: { authorization: `Bearer ${tok.asha}` } })).status, 403);
  const seen = await data(tok.asha);
  assert.ok(seen.accounts.every((a) => !('opening' in a)));
});
