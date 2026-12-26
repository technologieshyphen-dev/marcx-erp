import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/actions.js';
import { compare, lastCheck, linesOf, readCsv, readDate, readMoney, readPdfWords, readRows, saveBankCheck, utrsIn } from '../src/lib/bankcheck.js';
import { createEngine } from '../src/lib/engine.js';
import { TODAY, fmtDate } from '../src/lib/format.js';
import { createEmptyData } from '../src/lib/setup.js';

test('dates, amounts and UTR numbers as banks write them', () => {
  assert.deepEqual(['05/12/26', '5-Dec-2026', '05 Dec 2026', '2026-12-05', '05-12-2026 10:22:01', '32/12/2026', 'Total', new Date('2026-12-05T00:00:00Z')].map(readDate), ['2026-12-05', '2026-12-05', '2026-12-05', '2026-12-05', '2026-12-05', '', '', '2026-12-05']);
  assert.deepEqual(['1,23,456.00 Cr', '₹500', '(75.50)', '-12', '', '-', 'abc', 41000].map((x) => readMoney(x)?.value ?? null), [123456, 500, 75.5, 12, null, null, null, 41000]);
  assert.deepEqual(utrsIn('UPI/CR/634512345678/AZHAR/OKAXIS NEFT-FDRLN52026123456789-X'), ['FDRLN52026123456789', '634512345678']);
  assert.ok(utrsIn('NEFT CR FDRL0123456789012 AZHAR').length);
});

const HDFC = `HDFC BANK Ltd.,,,,,,
Statement of account,,,,,,
Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
06/12/26,"UPI-AZHAR STORES-AZHAR@OKAXIS-634512345678-PAYMENT",0000634512345678,06/12/26,,"41,000.00","2,41,000.00"
07/12/26,"IMPS-RAJU, THRISSUR",000012,07/12/26,"20,000.00",,"2,21,000.00"
08/12/26,SMS ALERT CHARGES,,08/12/26,17.70,,"2,20,982.30"
,,,,,,
Statement summary,,,,,,`;
test('CSV: finds the table, both columns, long texts', () => {
  const st = readRows(readCsv(HDFC));
  assert.deepEqual(st.lines.map((l) => [l.date, l.inn, l.out, l.bal]), [['2026-12-06', 41000, 0, 241000], ['2026-12-07', 0, 20000, 221000], ['2026-12-08', 0, 17.7, 220982.3]]);
  assert.deepEqual([st.from, st.to, st.closing, st.broken], ['2026-12-06', '2026-12-08', 220982.3, 0]);
  // newest first, one amount column with Dr / Cr
  const sbi = readRows([['Account', 'x'], ['Txn Date', 'Description', 'Ref No.', 'Amount', 'Dr/Cr', 'Balance'], ['8 Dec 2026', 'BY TRANSFER', '', 500, 'CR', 1500], ['7 Dec 2026', 'TO CASH', '', '1,000.00', 'DR', '1,000.00']]);
  assert.deepEqual(sbi.lines.map((l) => [l.inn, l.out]), [[0, 1000], [500, 0]]);
  assert.throws(() => readRows([['a', 'b'], [1, 2]]), /No statement table/);
});

const word = (t, x, y, w = t.length * 5) => ({ t, x, x2: x + w, y });
test('PDF: the balance tells money in from money out; the text on the next line belongs to the entry', () => {
  const st = readPdfWords([
    [
      word('Date', 20, 10), word('Particulars', 80, 10), word('Withdrawals', 300, 10), word('Deposits', 400, 10), word('Balance', 500, 10),
      word('06/12/2026', 20, 30), word('UPI', 80, 30), word('IN/634512345678', 100, 30), word('41,000.00', 400, 30), word('2,41,000.00', 500, 30), word('Cr', 560, 30),
      word('AZHAR STORES', 80, 42),
      word('07-Dec-2026', 20, 60), word('RAJU', 80, 60), word('20,000.00', 310, 60), word('2,21,000.00', 500, 60), word('Cr', 560, 60),
      word('08/12/2026', 20, 80), word('INT', 80, 80), word('12.00', 420, 80), word('2,21,012.00', 500, 80), word('Cr', 560, 80),
      word('Page 1 of 1', 200, 120),
    ],
  ]);
  assert.deepEqual(st.lines.map((l) => [l.date, l.inn, l.out]), [['2026-12-06', 41000, 0], ['2026-12-07', 0, 20000], ['2026-12-08', 12, 0]]);
  assert.match(st.lines[0].text, /634512345678 AZHAR STORES/);
  assert.equal(st.broken, 0);
  assert.throws(() => readPdfWords([[word('scan', 1, 1)]]), /photo or scan/);
});

test('matching: UTR, amount and date, wrong account, only in the bank, only in the book', () => {
  const s = createEmptyData({ company: 'T', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: '2026-12-06' }, { name: 'Hawas', username: 'h', pass: 'x' });
  Object.assign(s.accounts[1], { opening: 200000, openingDate: '2026-12-06', counted: true });
  Object.assign(s.accounts[0], { opening: 50000, openingDate: '2026-12-06', counted: true });
  const d = (n) => new Date(Date.parse(TODAY) - n * 86400000).toISOString().slice(0, 10);
  const dealer = A.saveContact ? A.saveContact(s, { name: 'Azhar Stores', phone: '9847000001', types: ['dealer'], place: 'Kochi' }) : '';
  s.pay.push(...[30000, 11000].map((amount, i) => ({ id: `P${i}`, kind: 'in', type: 'receipt', contact: dealer, date: d(5), amount, mode: 'Bank', acct: 'A-BANK', rcpt: 'RC1', utr: '634512345678', status: 'ok' })));
  A.addExpense(s, { date: d(4), cat: 'Rent', amount: 20000, acct: 'A-BANK' });
  A.addExpense(s, { date: d(3), cat: 'Office', desc: 'Printer', amount: 4500, acct: 'A-CASH' });
  A.addExpense(s, { date: d(2), cat: 'Other', desc: 'Cheque', amount: 999, acct: 'A-BANK' });
  const st = readRows([
    ['Date', 'Narration', 'Withdrawal', 'Deposit', 'Balance'],
    [fmtDate(d(5)), 'UPI AZHAR 634512345678', '', '41,000.00', '2,41,000.00'],
    [fmtDate(d(3)), 'IMPS RENT', '20,000.00', '', '2,21,000.00'],
    [fmtDate(d(3)), 'POS PRINTER', '4,500.00', '', '2,16,500.00'],
    [fmtDate(d(2)), 'SMS CHARGES', '17.70', '', '2,16,482.30'],
  ]);
  const eng = createEngine(s);
  const r = compare(s, eng, { acct: 'A-BANK', ...st });
  assert.deepEqual(r.pairs.map((p) => p.by), ['UTR', 'amount and date']);
  assert.deepEqual(r.bankOnly.map((b) => [b.kind, b.elsewhere?.desc || '']), [['out', 'Office · Printer'], ['charge', '']]);
  assert.deepEqual(r.erpOnly.map((x) => x.out), [999]);
  assert.deepEqual(r.closing, { bank: 216482.3, erp: 200000 + 41000 - 20000 - 999 });
  const id = saveBankCheck(s, { acct: 'A-BANK', file: 'dec.csv', ...st, result: r }, { name: 'CA' });
  assert.equal(lastCheck(s, 'A-BANK').id, id);
  // the saved lines give the same result later
  assert.deepEqual(compare(s, eng, { acct: 'A-BANK', lines: linesOf(lastCheck(s)), from: st.from, to: st.to }).bankOnly.length, 2);
  assert.throws(() => saveBankCheck(s, { acct: 'A-CASH', ...st, result: r }), /Choose the bank account/);
});

test('old Excel type (.xls): real dates, long lists of texts, Malayalam, Excel 95, small and locked files', async () => {
  const { readFileSync } = await import('node:fs');
  const { readXls } = await import('../src/lib/xls.js');
  const open = (name) => readXls(new Uint8Array(readFileSync(new URL(`./fixtures/${name}.xls`, import.meta.url))));
  const st = readRows(open('statement-97')[0]);
  assert.deepEqual([st.lines.length, st.broken, st.from, st.to], [150, 0, '2026-12-06', '2026-12-20']);
  assert.deepEqual([st.lines[0].inn, st.lines[1].out, st.lines[3].text.startsWith('UPI/634500000003/ഫാത്തിമ/')], [1000.5, 1001, true]);
  assert.ok(st.lines.every((l, i) => l.text.includes(String(634500000000 + i))));
  assert.deepEqual(readRows(open('statement-small')[0]).lines.map((l) => [l.date, l.inn, l.out, l.bal]), [['2026-12-06', 0, 100, 900], ['2026-12-07', 50, 0, 950]]);
  assert.deepEqual(readRows(open('statement-excel95')[0]).lines.map((l) => [l.date, l.text, l.inn, l.out, l.bal]), [['2026-12-06', 'CHQ é 000123', 0, 1250.5, 8749.5], ['2026-12-08', 'BY CASH', 1000, 0, 9749.5]]);
  assert.throws(() => open('statement-locked'), /has a password/);
  assert.throws(() => readXls(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])), /cannot be opened/);
});

test('bank interest: known by its text, entered as other income, matched, part of the profit', async () => {
  const { lineKind } = await import('../src/lib/bankcheck.js');
  assert.deepEqual(['INT.PD:01-10-2026 TO 31-12-2026', 'Interest credited', 'SB INT PD', 'CREDIT INTEREST', 'GPAY CASHBACK'].map((text) => lineKind({ text, inn: 10, out: 0 })), Array(5).fill('interest'));
  assert.deepEqual(['UPI/PRINTERS INDIA', 'NEFT INTEX MOBILES', 'POINT SALES'].map((text) => lineKind({ text, inn: 10, out: 0 })), ['in', 'in', 'in']);
  const s = createEmptyData({ company: 'T', gstin: '32ABCDE1234F1Z5', state: 'Kerala', openingDate: '2026-12-06' }, { name: 'Hawas', username: 'h', pass: 'x' });
  Object.assign(s.accounts[1], { opening: 1000, openingDate: '2026-12-06', counted: true });
  assert.throws(() => A.addIncome(s, { cat: 'Scrap', amount: 5, date: TODAY }), /what it is/);
  assert.throws(() => A.addIncome(s, { cat: 'Other', amount: 5, date: TODAY }), /what this money is/);
  A.addIncome(s, { cat: 'Bank interest', amount: 312.45, date: TODAY, acct: 'A-BANK' }, { name: 'CA' });
  const eng = createEngine(s);
  const p = eng.curPeriod();
  assert.deepEqual([eng.money().total, eng.monthPL(p).oinc, eng.monthPL(p).final, eng.monthPL(p).turnover, eng.monthProfit(p).net], [1312.45, 312.45, 312.45, 0, 312]);
  assert.equal(eng.balanceCheck().difference, 0, 'the books tally');
  const r = compare(s, eng, { acct: 'A-BANK', ...readRows([['Date', 'Narration', 'Debit', 'Credit', 'Balance'], [fmtDate(TODAY), 'INT.PD', '', '312.45', '1,312.45']]) });
  assert.deepEqual([r.pairs.length, r.bankOnly.length, r.erpOnly.length, r.closing.bank - r.closing.erp], [1, 0, 0, 0]);
  s.closings.push({ id: p, status: 'closed' });
  assert.throws(() => A.addIncome(s, { cat: 'Bank interest', amount: 1, date: TODAY }), /is closed/);
});
