// Everything that happened on a day, in the order of time: money in and out, and the bills written.
import { indiaTime } from './format.js';
import { billName, buyName } from './series.js';

export const MOVE_TYPES = {
  sale: 'Sale bill', receipt: 'Money from dealer', purchase: 'Purchase bill', payment: 'Payment to seller', expense: 'Expense', saleExp: 'Expense of a sale', repair: 'Repair', income: 'Other income', credit: 'Credit given', creditBack: 'Credit came back',
  advance: 'Salary advance', salary: 'Salary paid', invest: 'Investment', withdraw: 'Withdrawal', drawing: 'Partner drawing', profitPaid: 'Profit paid', refundOut: 'Refund to dealer', refundIn: 'Refund from seller', transfer: 'Between our accounts', opening: 'Opening balance',
};
const HOW = { Cash: 'Cash', UPI: 'UPI', Bank: 'Bank', Cheque: 'Bank' };
const LIST = { pay: 'pay', expense: 'expenses', income: 'income', credit: 'credits', creditBack: 'credits', advance: 'advances', salary: 'salPay', capital: 'capital', job: 'jobs', saleExp: 'sales', transfer: 'transfers' };
const CAP = { introduced: 'invest', withdrawn: 'withdraw', drawings: 'drawing', profit_paid: 'profitPaid' };
const enc = encodeURIComponent;

export function attachMoves(e, api) {
  const find = (list, id) => (e[list] || []).find((x) => x.id === id);
  /** Who entered a record: from the login, or the name older records carry. */
  const enteredBy = (r) => {
    if (!r) return '';
    if (r.enteredBy) return api.userName(r.enteredBy);
    const u = (e.users || []).find((x) => x.id === r.by);
    return u ? u.name : r.by || '';
  };
  let all = null;
  function build() {
    if (all) return all;
    const rows = [];
    const add = (r, rec) => rows.push({ inn: 0, out: 0, bill: 0, how: '', acct: '', acctId: '', person: '', phone: '', staff: '', ...r, at: rec?.enteredAt || '', time: rec?.enteredAt ? indiaTime(new Date(rec.enteredAt)) : '', by: enteredBy(rec), byId: rec?.enteredBy || '', key: `${r.type}:${r.no}:${rows.length}` });
    // bills: they move no money themselves
    api.sales().forEach((s) => {
      const k = api.C(s.contact);
      add({ date: s.date, type: 'sale', person: k.name, phone: k.phone, bill: api.saleTotal(s), no: billName(s), ref: s.id, desc: s.lines.map((l) => api.uname(api.U(l.unit))).join(', '), staff: s.staff || '', go: `/sales?open=${enc(s.id)}` }, s);
    });
    api.purchases().forEach((p) => {
      const k = api.C(p.contact);
      add({ date: p.date, type: 'purchase', person: k.name, phone: k.phone, bill: p.total, no: buyName(p), ref: p.id, desc: p.lines.map((u) => api.uname(api.U(u))).join(', '), staff: p.staff || '', go: `/purchases?open=${enc(p.id)}` }, p);
    });
    api.cashEntries().forEach((x) => {
      const [kind, id] = x.k || [];
      const rec = kind ? find(LIST[kind], id) : null;
      const base = { date: x.date, inn: x.inn, out: x.out, acct: x.acct, acctId: x.acctId, how: HOW[x.mode] || x.mode || '', bal: x.acctBal, desc: x.desc, ref: x.ref, no: x.ref || '', p: x.p };
      if (!rec) return add({ ...base, type: 'opening', person: '', no: '', go: '/sheet?t=opening' }, null);
      if (kind === 'pay') {
        const k = api.C(rec.contact || api.SL(rec.doc)?.contact || api.P(rec.doc)?.contact);
        const type = rec.type === 'refund' ? 'refundOut' : rec.type === 'sellerRefund' ? 'refundIn' : rec.kind === 'out' ? 'payment' : 'receipt';
        const open = String(rec.doc).startsWith('OPEN:');
        const go = type === 'receipt' && rec.rcpt ? `/receipts?open=${enc(rec.rcpt)}` : open ? `/party/${enc(k.id)}` : api.P(rec.doc) ? `/purchases?open=${enc(rec.doc)}` : api.SL(rec.doc) ? `/sales?open=${enc(rec.doc)}` : `/party/${enc(k.id)}`;
        const src = rec.rcpt ? find('receipts', rec.rcpt) || rec : rec;
        return add({ ...base, type, person: k.name, phone: k.phone, no: rec.rcpt || rec.id, on: open ? 'Old balance' : rec.doc ? api.billNo(rec.doc) : 'Advance', staff: api.P(rec.doc)?.staff || api.SL(rec.doc)?.staff || '', go }, src.enteredBy ? src : rec);
      }
      if (kind === 'expense') return add({ ...base, type: 'expense', person: rec.spentBy ? api.staffName(rec.spentBy) : '', no: rec.cat, staff: rec.spentBy || '', desc: rec.desc, go: `/expenses?open=${enc(id)}` }, rec);
      if (kind === 'income') return add({ ...base, type: 'income', no: rec.cat, go: `/expenses?f=income&open=${enc(id)}` }, rec);
      if (kind === 'credit') return add({ ...base, type: 'credit', person: rec.to, no: 'Credit', desc: rec.note || x.desc, go: `/credit?open=${enc(id)}` }, rec);
      if (kind === 'creditBack') return add({ ...base, type: 'creditBack', person: rec.to, no: 'Credit', desc: rec.note || x.desc, go: `/credit?open=${enc(id)}` }, x.line || null);
      if (kind === 'advance') return add({ ...base, type: 'advance', person: api.staffName(rec.staff), staff: rec.staff, no: 'Advance', desc: rec.note || x.desc, go: `/payroll?staff=${enc(rec.staff)}` }, rec);
      if (kind === 'salary') return add({ ...base, type: 'salary', person: api.staffName(rec.staff), staff: rec.staff, no: 'Salary', go: `/payroll?staff=${enc(rec.staff)}` }, rec);
      if (kind === 'capital') return add({ ...base, type: CAP[rec.kind] || 'invest', person: rec.who ? api.personName(rec.who) : 'Partner / investor', no: rec.id, desc: rec.remark || x.desc, go: rec.who ? `/investors?open=${enc(rec.who)}` : '' }, rec);
      if (kind === 'transfer') return add({ ...base, type: 'transfer', no: rec.id, go: `/banking?acct=${enc(x.acctId)}` }, rec);
      if (kind === 'saleExp') return add({ ...base, type: 'saleExp', person: api.C(rec.contact).name, no: billName(rec), go: `/sales?open=${enc(id)}` }, rec);
      return add({ ...base, type: 'repair', person: rec.shop || '', no: rec.id, go: `/stock?unit=${enc(rec.unit)}` }, rec);
    });
    all = rows;
    return rows;
  }
  /** Newest day first inside a range; inside a day in the order of time. */
  const moves = ({ from = '', to = '9999-12-31' } = {}) => build().filter((r) => r.date >= from && r.date <= to);
  return { moves, enteredBy };
}
