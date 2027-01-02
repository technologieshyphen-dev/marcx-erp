// "Export all": one Excel workbook with a sheet per module, for a chosen period and filters.
import { noteWord } from './actions.js';
import { CAPITAL_KINDS } from './capital.js';
import { teamsOf } from './access.js';
import { oldNo } from './names.js';

const r2 = (n) => Math.round((+n || 0) * 100) / 100;

/**
 * @param c engine, S state
 * @param f { from, to, staff, team, party, status }
 */
export function buildSheets(c, S, f) {
  const inRange = (d) => !!d && d >= f.from && d <= f.to;
  const teamName = (id) => teamsOf(S.settings).find((t) => t.id === id)?.name || '';
  const party = (id) => c.C(id);
  const pbOk = (p) => (!f.staff || p.staff === f.staff) && (!f.team || p.team === f.team) && (!f.party || p.contact === f.party) && (!f.status || p.status === f.status);
  const saleOk = (s) => (!f.party || s.contact === f.party) && (!f.status || s.status === f.status) && (!f.staff || s.lines.some((l) => c.P(c.U(l.unit)?.pb)?.staff === f.staff));
  const purchases = S.purchases.filter((p) => inRange(p.date) && pbOk(p));
  const sales = S.sales.filter((s) => inRange(s.date) && saleOk(s));
  const notes = (S.notes || []).filter((n) => inRange(n.date) && (!f.party || c.SL(n.invoice)?.contact === f.party));
  const pret = (S.purchaseReturns || []).filter((n) => inRange(n.date) && (!f.party || n.contact === f.party));
  const pay = S.pay.filter((p) => inRange(p.date) && (!f.party || p.contact === f.party || c.SL(p.doc)?.contact === f.party || c.P(p.doc)?.contact === f.party));
  const cash = c.cashEntries().filter((x) => inRange(x.date));
  const exp = S.expenses.filter((x) => inRange(x.date) && (!f.staff || x.spentBy === f.staff));
  const periods = c.months().filter((p) => {
    const r = c.pRange(p);
    return r.end >= f.from && r.start <= f.to;
  });
  const sheets = [
    {
      name: 'Purchases',
      rows: [
        ['Bill', 'Date', 'Seller', 'Phone', 'Bought by', 'Team', 'Items', 'Bill value', 'Returns', 'Net', 'Paid', 'Due', 'Status', 'Price range', 'Remarks', 'Old number'],
        ...purchases.map((p) => [
          c.billNo(p.id),
          p.date,
          party(p.contact).name,
          party(p.contact).phone,
          c.staffName(p.staff),
          teamName(p.team),
          p.lines.map((u) => `${c.uname(c.U(u))} (${c.tag(u)})`).join(' | '),
          p.total,
          r2(p.total - c.pbNet(p)),
          c.pbNet(p),
          c.pbPaid(p),
          c.pbDue(p),
          p.status,
          p.range?.over?.length ? `Above max · ${p.range.status}` : p.range?.below?.length ? 'Below min' : '',
          p.remark || '',
          oldNo(p.id, c.billNo(p.id)),
        ]),
      ],
    },
    {
      name: 'Sales',
      rows: [
        ['Bill', 'Date', 'Type', 'Buyer', 'GST number', 'Items', 'Invoice value', 'Credit/debit notes', 'Net value', 'Cost', 'Profit', 'GST', 'Received', 'Due', 'Stage', 'Payment', 'Remarks', 'Old number'],
        ...sales.map((s) => {
          const st = c.saleState(s);
          return [
            c.billNo(s.id),
            s.date,
            s.tax === 'bos' ? 'Normal bill' : s.tax === 'full' ? 'GST bill (full price)' : 'GST bill (margin)',
            party(s.contact).name,
            party(s.contact).gstin || '',
            s.lines.map((l) => `${c.uname(c.U(l.unit))} (${c.tag(l.unit)})`).join(' | '),
            c.saleTotal(s),
            r2(c.saleNet(s) - c.saleTotal(s)),
            c.saleNet(s),
            r2(c.saleCost(s)),
            r2(c.saleProfit(s)),
            r2(c.gstNet(s)),
            st.received,
            st.due,
            st.stage,
            st.pay,
            s.remark || '',
            oldNo(s.id, c.billNo(s.id)),
          ];
        }),
      ],
    },
    {
      name: 'Credit & debit notes',
      rows: [
        ['Note', 'Date', 'Kind', 'Bill', 'Item', 'Party', 'Amount', 'GST effect', 'Reason', 'Status'],
        ...notes.map((n) => [n.id, n.date, noteWord(n), c.billNo(n.invoice), n.item ? c.mx(n.item) : (n.units || []).map((u) => c.mx(u)).join(', '), party(c.SL(n.invoice)?.contact).name, n.kind === 'credit' ? -n.amount : n.amount, r2(c.noteGst(n).tax), n.reason, n.status === 'cancelled' ? 'Void' : 'OK']),
      ],
    },
    {
      name: 'Returns',
      rows: [
        ['Return', 'Date', 'Kind', 'Against', 'Party', 'Units', 'Value', 'Money', 'Reason', 'Status'],
        ...notes.filter((n) => n.units?.length).map((n) => [n.id, n.date, 'Sales return', c.billNo(n.invoice), party(c.SL(n.invoice)?.contact).name, n.units.map((u) => c.tag(u)).join(', '), n.amount, n.refundMode || 'adjust', n.reason, n.status === 'cancelled' ? 'Void' : 'OK']),
        ...pret.map((n) => [n.id, n.date, 'Purchase return', c.billNo(n.pb), party(n.contact).name, n.units.map((u) => c.tag(u)).join(', '), n.amount, n.refundMode || 'adjust', n.reason, n.status === 'cancelled' ? 'Void' : 'OK']),
      ],
    },
    {
      name: 'Stock',
      rows: [
        ['Item number', 'SKU', 'Item', 'Serial / IMEI', 'Condition', 'Status', 'Cost', 'Bought on', 'Days in stock', 'At dealer'],
        ...S.units
          .filter((u) => ['in_stock', 'at_dealer', 'incoming', 'damaged'].includes(u.status))
          .map((u) => [c.mx(u), u.sku, c.uname(u), c.sn(u), u.cond, u.status.replace('_', ' '), u.price, c.P(u.pb)?.date, c.P(u.pb) ? c.unitAge(u) : '', u.dealer ? party(u.dealer).name : '']),
      ],
    },
    {
      name: 'Contacts',
      rows: [
        ['Name', 'Phone', 'Types', 'Place', 'State', 'GSTIN', 'Bought from us', 'Sold to us', 'They owe', 'We owe'],
        ...S.contacts
          .filter((k) => !f.party || k.id === f.party)
          .map((k) => {
            const ss = c.sales().filter((s) => s.contact === k.id);
            const pp = c.purchases().filter((p) => p.contact === k.id);
            return [k.name, k.phone, (k.types || []).join(', '), k.place || '', k.state || '', k.gstin || '', r2(ss.reduce((a, s) => a + c.saleNet(s), 0)), r2(pp.reduce((a, p) => a + c.pbNet(p), 0)), r2(ss.reduce((a, s) => a + c.saleDue(s), 0) + c.openDue(k.id)), r2(pp.reduce((a, p) => a + c.pbDue(p), 0) + c.openOwe(k.id))];
          }),
      ],
    },
    {
      name: 'Dealer ledger',
      rows: [
        ['Dealer', 'Date', 'Type', 'Ref', 'Debit', 'Credit', 'Balance'],
        ...S.contacts
          .filter((k) => (k.types || []).includes('dealer') && (!f.party || k.id === f.party))
          .flatMap((k) => c.ledger(k.id).rows.filter((r) => inRange(r.date)).map((r) => [k.name, r.date, r.type, r.ref, r.debit, r.credit, r2(r.bal)])),
      ],
    },
    {
      name: 'Receipts',
      rows: [
        ['Receipt', 'Date', 'Dealer', 'Phone', 'Amount', 'How', 'Received in', 'App / bank', 'UTR / transaction ID', 'Paid by', 'Set against', 'Screenshot', 'Amount checked by', 'Status', 'Remarks', 'Old number'],
        ...(S.receipts || [])
          .filter((r) => inRange(r.date) && (!f.party || r.contact === f.party))
          .map((r) => [r.id, r.date, party(r.contact).name, party(r.contact).phone, r.amount, r.mode, c.acctOf(r), r.app || '', r.utr || '', r.payer || (r.payers || []).map((p) => p.name).join(', '), S.pay.filter((p) => p.rcpt === r.id && p.status !== 'cancelled').map((p) => c.paidFor(p)).join(' + '), r.shot?.id ? 'yes' : '', r.checkedBy || '', r.status === 'cancelled' ? 'Void' : 'OK', r.remark || '', oldNo(r.id)]),
      ],
    },
    {
      name: 'No seller ID',
      rows: [
        ['Bill', 'Date', 'Seller', 'Phone', 'Bought by', 'Value', 'Reason'],
        ...purchases.filter((p) => p.status !== 'cancelled' && p.contact && !c.kycOf(p.contact).length).map((p) => [c.billNo(p.id), p.date, party(p.contact).name, party(p.contact).phone, c.staffName(p.staff), p.total, p.kycSkip?.reason || '']),
      ],
    },
    {
      name: 'Payments',
      rows: [
        ['No', 'Date', 'Direction', 'Type', 'Against', 'Party', 'Mode', 'Cash / bank / UPI', 'Ref', 'Amount', 'Status', 'Old number'],
        ...pay.map((p) => [p.id, p.date, p.kind === 'in' ? 'Received' : 'Paid', p.type || (p.doc ? '' : 'advance'), p.doc ? c.paidFor(p) : '', party(p.contact || c.SL(p.doc)?.contact || c.P(p.doc)?.contact).name, p.mode, c.acctOf(p), p.utr || p.ref || '', p.amount, p.status === 'cancelled' ? 'Void' : 'OK', oldNo(p.id)]),
      ],
    },
    {
      name: 'Cash & Bank',
      rows: [['Date', 'Description', 'Source', 'Ref', 'Cash / bank / UPI', 'Mode', 'In', 'Out', 'Money now after it'], ...cash.map((x) => [x.date, x.desc, x.src, x.ref, x.acct, x.mode, x.inn, x.out, r2(x.bal)])],
    },
    {
      name: 'Expenses',
      rows: [
        ['Date', 'Category', 'Description', 'Mode', 'Paid from', 'Amount', 'Spent by', 'Out of profit', 'Status', 'Bill photo'],
        ...exp.map((x) => [x.date, x.cat, x.desc, x.mode, c.acctOf(x), x.amount, x.spentBy ? c.staffName(x.spentBy) : '', x.exclude ? 'yes' : '', x.status || 'ok', x.bill?.link || '']),
      ],
    },
    {
      name: 'Other income',
      rows: [['Date', 'Kind', 'Details', 'Received in', 'Mode', 'UTR / reference', 'Amount'], ...(S.income || []).filter((x) => inRange(x.date)).map((x) => [x.date, x.cat, x.desc, c.acctOf(x), x.mode, x.ref || '', x.amount])],
    },
    {
      name: 'Investors',
      rows: [
        ['Name', 'Kind', 'Profit share now', 'Capital now', 'Profit credited', 'Paid out', 'Balance'],
        ...[...c.partners(), ...c.investors()].map((p) => {
          const L = c.capLedger(p.id);
          const t = p.kind === 'partner' ? `${c.splitAt(c.curPeriod())[p.id] ?? 0}% of partners' profit` : c.termsAt(p, c.curPeriod())?.method === 'hand' ? 'By hand' : c.termsAt(p, c.curPeriod()) ? `${c.termsAt(p, c.curPeriod()).pct}% · ${c.termsAt(p, c.curPeriod()).method}` : '';
          return [p.name, p.kind, t, c.capitalOn(p.id, '9999-12-31'), L.credited - L.debited, L.paid, L.closing];
        }),
      ],
    },
    {
      name: 'Capital ledger',
      rows: [
        ['No', 'Date', 'Name', 'Entry', 'Amount', 'Mode', 'Remark', 'Status', 'Old number'],
        ...(S.capital || []).filter((x) => inRange(x.date)).map((x) => [x.id, x.date, c.person(x.who).name, CAPITAL_KINDS[x.kind]?.label || x.kind, x.amount, x.mode, x.remark || '', x.status === 'cancelled' ? 'Void' : 'OK', oldNo(x.id)]),
      ],
    },
    {
      name: 'Partner profit',
      rows: [
        ['Period', 'Turnover', 'Cost of goods', 'Sale exp & commission', 'Office expenses', 'Salaries', 'Other income', 'Net profit', 'Investors', "Partners' profit", ...c.partners().map((p) => p.name), 'Status'],
        ...periods.map((p) => {
          const m = c.monthProfit(p);
          return [p, r2(m.turnover), r2(m.cogs), r2(m.saleExp), r2(m.office), r2(m.salaries), r2(m.otherIncome), m.net, m.investorTotal, m.partnersProfit, ...m.partners.map((x) => x.share), m.closed ? 'Closed' : 'Open'];
        }),
      ],
    },
    {
      name: 'Payroll',
      rows: [
        ['Period', 'Staff', 'Working days', 'Present', 'Leave', 'Basic + allowance', 'Incentive', 'Added', 'Leave deduction', 'Advance deduction', 'Deducted', 'Net', 'Paid', 'Paid from', 'Balance', 'Sheet', 'Status', 'Remarks'],
        ...periods.flatMap((p) =>
          c
            .payroll(p)
            .filter((l) => !f.staff || l.st.id === f.staff)
            .map((l) => [p, l.st.name, l.workDays, l.present, l.leaveDays, l.sal.basic + l.sal.allow + (l.sal.other || 0), l.inc, l.plus, l.leaveDed, l.deduct, l.minus, l.net, l.paid, [...new Set((S.salPay || []).filter((x) => x.staff === l.st.id && x.period === p).map((x) => c.acctOf(x)))].join(', '), l.balance, l.state, l.status, [l.plusNote, l.minusNote, l.sheet?.note].filter(Boolean).join(' · ')])
        ),
      ],
    },
    {
      name: 'Audit log',
      rows: [['When', 'User', 'Action', 'Ref', 'Detail'], ...(S.audit || []).filter((a) => inRange(String(a.at).slice(0, 10))).map((a) => [a.at, a.user, a.action, a.ref, a.detail])],
    },
  ];
  return sheets.map((s) => ({ ...s, rows: s.rows }));
}
