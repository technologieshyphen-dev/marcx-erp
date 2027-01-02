// Pieces of the Profit page that other pages use too: which list stands behind each line, paying a profit share.
import { discountsGiven } from '../lib/actions.js';
import { useRef, useState } from 'react';
import { CAPITAL_KINDS } from '../lib/capital.js';
import { TODAY, fmtDate, inr } from '../lib/format.js';
import { periodName, periodSpan } from '../lib/periods.js';
import { useStore } from '../store.jsx';
import { EntryDate } from './entry.jsx';
import { MailLine } from './mails.jsx';
import { AccountField, startVia } from './money.jsx';
import { Button, Field, Input, Sheet } from './ui.jsx';

const enc = encodeURIComponent;
const WHERE = { in_stock: 'In stock', at_dealer: 'At dealer', damaged: 'Damaged', incoming: 'On the way' };

/** The list behind one line of "Total profit till today". c: the engine of the chosen day. */
export function behindTotal(c, S, id) {
  const date = `As on ${fmtDate(c.today())}`;
  const units = (test) => (S.units || []).filter(test);
  if (id === 'money') {
    const st = c.accountStatement();
    return { title: 'Money now', sub: `${date}. One balance for the business, cash and bank together.`, rows: [{ key: 'o', label: 'What there was on the first day', amount: st.opening, go: '/sheet?t=opening' }, { key: 'i', label: 'Money that came in since', amount: st.inn, go: '/today?v=all&type=in' }, { key: 'u', label: 'Money that went out since', amount: -st.out, go: '/today?v=all&type=out' }], page: ['/banking', 'Every entry'] };
  }
  if (id === 'credit')
    return {
      title: 'Credit given, still to come back',
      sub: `${date}. It is counted, because it is the company’s money.`,
      rows: (S.credits || []).filter((x) => x.status !== 'cancelled').map((x) => ({ x, open: x.amount - x.returns.reduce((a, r) => a + r.amount, 0) })).filter((r) => Math.abs(r.open) > 0.5).map(({ x, open }) => ({ key: x.id, label: x.to, sub: [x.note, `given ${fmtDate(x.date)}`, x.returns.length && `${inr(x.amount - open)} came back`].filter(Boolean).join(' · '), amount: open, go: `/credit?open=${enc(x.id)}` })),
      page: ['/credit', 'Credit page'],
    };
  if (id === 'dealers' || id === 'sellers') {
    const list = id === 'dealers' ? c.dealersOwe() : c.weOwe();
    return { title: id === 'dealers' ? 'Dealers owe us' : 'Still to pay sellers', sub: date, rows: list.map((x) => ({ key: x.k.id, label: x.k.name, sub: x.lines.map((l) => [l.bill, l.what].filter(Boolean).join(' · ')).slice(0, 3).join(', ') + (x.lines.length > 3 ? ' …' : ''), amount: x.due, go: `/dues?f=${id}&who=${enc(x.k.id)}` })), page: [`/dues?f=${id}`, 'Every line'] };
  }
  if (id === 'stock') return { title: 'Stock at purchase price', sub: date, rows: units((u) => ['in_stock', 'at_dealer', 'damaged'].includes(u.status)).map((u) => ({ key: u.id, label: c.uname(u), sub: `${c.tag(u)} · ${WHERE[u.status]} · bought ${fmtDate(c.P(u.pb)?.date)}`, amount: c.unitCost(u), go: `/stock?unit=${enc(u.id)}` })), page: ['/stock', 'Stock room'] };
  if (id === 'ordered') return { title: 'Paid to sellers, goods not received yet', sub: date, rows: c.purchases().filter((p) => p.status === 'ordered' && c.pbPaid(p) > 0).map((p) => ({ key: p.id, label: c.C(p.contact).name, sub: c.billNo(p.id), amount: c.pbPaid(p), go: `/purchases?open=${enc(p.id)}` })) };
  if (id === 'sellerRefund') return { title: 'Sellers must pay us back', sub: date, rows: c.purchases().filter((p) => p.status !== 'ordered' && c.pbPaid(p) - c.pbNet(p) > 0.5).map((p) => ({ key: p.id, label: c.C(p.contact).name, sub: c.billNo(p.id), amount: c.pbPaid(p) - c.pbNet(p), go: `/purchases?open=${enc(p.id)}` })) };
  if (id === 'kuri') return { title: 'Payments that are not a business expense', sub: date, rows: S.expenses.filter((x) => x.exclude && (!x.status || x.status === 'ok')).map((x) => ({ key: x.id, label: x.desc, sub: fmtDate(x.date), amount: x.amount, go: `/expenses?open=${enc(x.id)}` })) };
  if (id === 'advances') return { title: 'Advance received from dealers', sub: date, rows: S.pay.filter((p) => p.kind === 'in' && !p.doc && !p.type && p.status !== 'cancelled').map((p) => ({ key: p.id, label: c.C(p.contact).name, sub: `${p.rcpt || p.id} · ${fmtDate(p.date)}`, amount: p.amount, go: `/party/${enc(p.contact)}` })) };
  if (id === 'gstCollected' || id === 'gst') return { title: 'GST on the profit of each month', sub: 'GST is 18 ÷ 118 of sale price − purchase price. It is still inside the profit until it is paid.', rows: c.bookMonths().map((m) => ({ key: m, label: periodName(m), sub: periodSpan(m, c.RULES), amount: c.monthPL(m).marginGst, go: '/gst' })), page: ['/gst', 'GST page'] };
  const KIND = { drawings: 'drawings', withdrawn: 'withdrawn', profitPaid: 'profit_paid' }[id];
  if (KIND) return { title: CAPITAL_KINDS[KIND].label, sub: 'The money put in and the cash go down by the same amount, so the total profit stays the same.', rows: c.capitalEntries().filter((x) => x.kind === KIND).map((x) => ({ key: x.id, label: c.person(x.who).name, sub: `${x.id} · ${fmtDate(x.date)}${x.remark ? ` · ${x.remark}` : ''}`, amount: x.amount, go: `/investors?open=${enc(x.who)}` })) };
  return null;
}

/** The list behind one line of a month. */
export function behindMonth(c, S, period, id) {
  const inM = (x) => c.pOf(x) === period;
  const sub = `${periodName(period)} · ${periodSpan(period, c.RULES)}`;
  if (id === 'gross')
    return { title: 'Profit from sales', sub: `${sub}. Sale price − purchase price of each sold item.`, rows: c.profitRows(period).map((r, i) => ({ key: i, label: c.uname(r.u) || r.sale.id, sub: `${c.billNo(r.sale.id)} · ${fmtDate(r.date)} · sold ${inr(r.price)} − bought ${inr(r.cost)}${r.type === 'return' ? ' · came back' : r.type === 'note' ? (S.notes.find((n) => n.id === r.note)?.discount ? ' · discount' : ' · price changed') : ''}`, amount: r.profit, go: `/sales?open=${enc(r.sale.id)}` })), page: [`/staff-profit?m=${period}`, 'By staff'] };
  if (id === 'discounts') return { title: 'Discounts given', sub: `${sub}. The dealer paid less, the item stayed sold. They are already taken off the profit from sales.`, rows: discountsGiven(S).filter(inM).map((n) => ({ key: n.id, label: `${c.C(c.SL(n.invoice)?.contact).name} · ${c.billNo(n.invoice)}`, sub: `${n.id} · ${fmtDate(n.date)} · ${n.reason}${n.by ? ` · approved by ${n.by}` : ''}`, amount: n.amount, go: `/sales?open=${enc(n.invoice)}` })), page: ['/reports?f=discounts', 'Report'] };
  if (id === 'sexp') return { title: 'Delivery and commission on the bills', sub, rows: c.sales().filter((s) => inM(s) && s.exp + s.comm > 0).map((s) => ({ key: s.id, label: c.billNo(s.id), sub: `${c.C(s.contact).name} · ${fmtDate(s.date)}`, amount: s.exp + s.comm, go: `/sales?open=${enc(s.id)}` })) };
  if (id === 'sal') {
    const pays = [
      ...(S.salPay || []).filter((x) => c.pDate(x.date) === period).map((x) => ({ key: x.id, date: x.date, label: c.staffName(x.staff), sub: `Salary of ${periodName(x.period)} · ${fmtDate(x.date)} · ${c.acctOf(x)}`, amount: x.amount, go: `/payroll?staff=${enc(x.staff)}` })),
      ...(S.advances || []).filter(inM).map((x) => ({ key: x.id, date: x.date, label: c.staffName(x.staff), sub: `Advance · ${fmtDate(x.date)} · ${c.acctOf(x)}`, amount: x.amount, go: `/payroll?staff=${enc(x.staff)}` })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    return { title: 'Salaries and advances paid', sub: `${sub}. Counted on the day the money was paid.`, rows: pays, page: ['/payroll', 'Payroll'] };
  }
  if (id === 'oinc') return { title: 'Other income', sub, rows: (S.income || []).filter((x) => x.status !== 'cancelled' && inM(x)).map((x) => ({ key: x.id, label: x.desc, sub: fmtDate(x.date), amount: x.amount, go: `/expenses?f=income&open=${enc(x.id)}` })) };
  const cat = id.startsWith('cat:') ? id.slice(4) : '';
  return { title: cat || 'Expenses', sub, rows: S.expenses.filter((x) => (!x.status || x.status === 'ok') && !x.exclude && inM(x) && (!cat || x.cat === cat)).sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ key: x.id, label: x.desc, sub: `${cat ? '' : `${x.cat} · `}${fmtDate(x.date)} · ${c.acctOf(x)}`, amount: x.amount - (+x.gstPart || 0), go: `/expenses?open=${enc(x.id)}` })), page: ['/expenses', 'Expenses page'] };
}

/** "Mark paid": pays the profit of a partner or investor out of an account. Saves with `run(state, form)`. */
export function PayProfitSheet({ name, who, kind = 'profit', what, open, run, onClose }) {
  const skip = useRef(false);
  const { S, c, act, user } = useStore();
  const [f, setF] = useState({ amount: String(open), date: TODAY, remark: '', ...startVia(S, user, 'capital') });
  const save = async () => await act((s) => run(s, { ...f, noMail: skip.current }), { action: 'Paid profit', ref: name, detail: `${what} · ${inr(+f.amount)}` }, 'Paid', { ask: { title: `Pay ${what} to ${name}?`, amount: +f.amount, lines: [['To', name], ['Amount', inr(+f.amount || 0), true], ['Paid by', c.acctOf(f)], ['Date', fmtDate(f.date)]], text: 'It cannot be edited later, only taken back with a new entry.', extra: who && <MailLine who={who} kind={kind} skip={skip} /> } }) && onClose();
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pay ${name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!(+f.amount > 0)} onClick={save}>
            Mark paid
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[13px] text-muted">
          {what}: <b className="text-ink">{inr(open)}</b> is open.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount" required>
            <Input type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <EntryDate value={f.date} onChange={(date) => setF({ ...f, date })} />
        </div>
        <AccountField label="Paid by" use="capital" acct={f.acct} mode={f.mode} onChange={(v) => setF({ ...f, ...v })} />
        <Field label="Remark">
          <Input value={f.remark} onChange={(e) => setF({ ...f, remark: e.target.value })} />
        </Field>
      </div>
    </Sheet>
  );
}
