import assert from 'node:assert/strict';
import test from 'node:test';
import { matchDealer, matchSerials, mergeReads, parsePayment, wordsToNumber } from '../src/lib/payread.js';

const US = { company: 'INMARKX DIGI HUB PRIVATE LIMITED' };

test('GPay screenshot: amount, UPI transaction ID, date, payer, app', () => {
  const r = parsePayment('From SRI MOBILES CHENNAI\n+91 98400 12345\n₹1,00,000\n* Completed\n12 Dec 2026, 4:32 pm\nHDFC Bank 4521\nUPI transaction ID\n634812907755\nTo: INMARKX DIGI HUB\nGoogle Pay - sri@okhdfcbank\nGoogle transaction ID\nCICAgLDa9pX2Kw', US);
  assert.equal(r.amount, 100000);
  assert.equal(r.utr, '634812907755');
  assert.equal(r.date, '2026-12-12');
  assert.equal(r.time, '16:32');
  assert.match(r.payer, /SRI MOBILES CHENNAI/);
  assert.equal(r.app, 'GPay');
  assert.equal(r.mode, 'UPI');
});

test('the rupee sign read as a digit: the shorter number is offered, never taken silently', () => {
  const r = parsePayment('21,00,000\nCompleted\n12 Dec 2026\nUPI transaction ID 634812907755', US);
  assert.equal(r.amountSure, false, 'must be marked for checking');
  assert.ok(r.amountOptions.includes(100000));
});

test('amount in words wins over a misread number', () => {
  assert.equal(wordsToNumber('One Lakh Five Thousand'), 105000);
  const r = parsePayment('21,05,000\nRupees One Lakh Five Thousand Only\nUTR: 634812907755', US);
  assert.equal(r.amount, 105000);
  assert.equal(r.amountSure, true);
});

test('bank SMS: the balance is not taken as the payment', () => {
  const r = parsePayment('Rs.50,000.00 credited to a/c XX4521 on 10-12-26 by UPI/634511223344/RAJ TRADERS. Avl bal Rs.8,45,210.55 -HDFC Bank', US);
  assert.equal(r.amount, 50000);
  assert.equal(r.utr, '634511223344');
  assert.equal(r.date, '2026-12-10');
});

test('NEFT advice: bank UTR with letters, mode Bank', () => {
  const r = parsePayment('NEFT transfer\nUTR No: HDFCN52026121500123\nAmount: Rs 2,50,000.00\nDate: 15/12/2026', US);
  assert.equal(r.amount, 250000);
  assert.equal(r.utr, 'HDFCN52026121500123');
  assert.equal(r.mode, 'Bank');
  assert.equal(r.date, '2026-12-15');
});

test('two readings of one picture are joined', () => {
  const m = mergeReads(parsePayment('₹1,00,000\nUPI transaction ID 634812907755', US), parsePayment('From SRI MOBILES\n12 Dec 2026', US));
  assert.equal(m.amount, 100000);
  assert.equal(m.date, '2026-12-12');
  assert.match(m.payer, /SRI MOBILES/);
  assert.deepEqual(m.missing, []);
});

test('serials in a dealer list are matched, also with O/0 and I/1 mixed up', () => {
  const units = [{ id: 'a', serial: 'OFL1234X' }, { id: 'b', serial: 'SN998877' }, { id: 'c', serial: '356789012345678' }];
  const got = matchSerials('1) 0FLI234X  Voltas\n2) 356789012345678 iPhone', units).map((u) => u.id);
  assert.deepEqual(got, ['a', 'c']);
});

test('the dealer is only taken as sure for the same name or a payer seen before', () => {
  const people = [
    { id: 'a', name: 'CHENNAI DEALERS' },
    { id: 'b', name: 'HBBB TRADERS' },
    { id: 'c', name: 'Niyas' },
  ];
  assert.deepEqual(matchDealer('CHENNAI AC WORLD', people), { id: '', sure: false }, 'a shared city name is not a match');
  assert.deepEqual(matchDealer('Hbbb Traders', people), { id: 'b', sure: true });
  assert.deepEqual(matchDealer('NIYAS MOHAMMED', people), { id: 'c', sure: false }, 'a suggestion only');
  assert.deepEqual(matchDealer('SHIBIN KANNUR', people, [{ contact: 'a', payer: 'Shibin Kannur' }]), { id: 'a', sure: true }, 'paid for this dealer before');
  assert.deepEqual(matchDealer('SHIBIN KANNUR', people, [{ contact: 'a', payer: 'Shibin Kannur' }, { contact: 'b', payer: 'Shibin Kannur' }]), { id: '', sure: false }, 'paid for two dealers: ask');
});
