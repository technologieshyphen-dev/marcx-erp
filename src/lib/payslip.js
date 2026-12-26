// The lines of a payslip, in English and Malayalam. The screen and the PDF use the same list.
import { fmtDate } from './format.js';

export const PAYSLIP_WORDS = {
  title: ['Payslip', 'ശമ്പള സ്ലിപ്പ്'],
  name: ['Name', 'പേര്'],
  month: ['Salary month', 'ശമ്പള മാസം'],
  work: ['Working days', 'പ്രവൃത്തി ദിവസങ്ങൾ'],
  present: ['Present', 'ഹാജർ'],
  leave: ['Leave', 'അവധി'],
  basic: ['Basic salary', 'അടിസ്ഥാന ശമ്പളം'],
  allow: ['Allowance', 'അലവൻസ്'],
  other: ['Other fixed pay', 'മറ്റ് സ്ഥിര വേതനം'],
  inc: ['Incentive', 'ഇൻസെന്റീവ്'],
  plus: ['Added', 'അധികമായി നൽകിയത്'],
  gross: ['Total', 'ആകെ'],
  leaveDed: ['Leave deduction', 'അവധി കുറവ്'],
  advance: ['Advance deduction', 'അഡ്വാൻസ് കുറവ്'],
  minus: ['Other deduction', 'മറ്റ് കുറവുകൾ'],
  net: ['Net pay', 'കൈയിൽ കിട്ടുന്ന തുക'],
  paid: ['Paid', 'നൽകിയത്'],
  balance: ['Balance', 'ബാക്കി'],
  carry: ['Advance for next month', 'അടുത്ത മാസത്തേക്ക് അഡ്വാൻസ്'],
};

/** → { days: [[key, value]], rows: [{ key, amount, sign, note, strong }], payments: [text] } */
export function payslipLines(l, c, S) {
  const row = (key, amount, x = {}) => ({ key, amount, ...x });
  const pay = (S.salPay || []).filter((p) => p.staff === l.st.id && p.period === l.p);
  return {
    days: [
      ['work', l.workDays],
      ['present', l.present],
      ['leave', l.leaveDays],
    ],
    rows: [
      row('basic', l.sal.basic),
      row('allow', l.sal.allow),
      ...(l.sal.other ? [row('other', l.sal.other)] : []),
      row('inc', l.inc, { note: l.sheet?.source === 'excel' ? '' : l.sal.target || l.items ? `${l.items} bought, target ${l.sal.target}` : '' }),
      ...(l.plus ? [row('plus', l.plus, { note: l.plusNote })] : []),
      row('gross', l.gross, { strong: true }),
      ...(l.leaveDed ? [row('leaveDed', l.leaveDed, { sign: '−', note: `${l.unpaidLeave} day(s) above the free leave` })] : []),
      ...(l.deduct ? [row('advance', l.deduct, { sign: '−' })] : []),
      ...(l.minus ? [row('minus', l.minus, { sign: '−', note: l.minusNote })] : []),
      row('net', l.net, { strong: true }),
      ...(l.carryOut ? [row('carry', l.carryOut)] : []),
    ],
    payments: pay.map((p) => ({ id: p.id, amount: p.amount, text: `${fmtDate(p.date)} · ${c.acctOf(p)}` })),
  };
}
