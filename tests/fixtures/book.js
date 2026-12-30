// An invented December book made with the real actions: opening position, purchases by several people, sales, money.
import { createEmptyData } from '../../src/lib/setup.js';
import { applyOpening } from '../../src/lib/opening.js';
import { addCapitalEntry, addCredit, addCreditReturn, addExpense, createPurchase, createSale, deliverSale, payOldBalance, recordDealerReceipt, recordPayment, saveStaff } from '../../src/lib/actions.js';

export const OWNER = { id: 'USR1', name: 'Hawas', role: 'owner' };
const phone = (i) => `98470${String(10000 + i).slice(-5)}`;

/**
 * plan: { opening: { cash, credit, dealers, owe, invested }, staff: [[name, bought, sold, profit]], stock, dealersDue, sellersDue, invest, expenses }
 * The amounts of single items are made up so that the totals come out as asked.
 */
export function decemberBook(plan) {
  const S = createEmptyData({ company: 'TEST TRADERS', openingDate: '2026-12-06' }, { name: 'Hawas', username: 'hawas', email: 'hawas@example.com', pass: 'x' });
  S.settings.minProfit = 0;
  applyOpening(
    S,
    {
      date: '2026-12-06',
      rows: [
        { type: 'cash', name: 'Cash in hand', amount: plan.opening.cash },
        { type: 'credit', name: 'Friend One', amount: plan.opening.credit },
        { type: 'receivable', name: 'Dealer Alpha', phone: phone(1), amount: plan.opening.dealers },
        { type: 'payable', name: 'Old Seller', phone: phone(2), amount: plan.opening.owe },
        { type: 'investor', name: 'Outside Person', amount: plan.opening.invested },
      ],
    },
    OWNER
  );
  const alpha = S.contacts.find((k) => k.name === 'Dealer Alpha');
  const old = S.contacts.find((k) => k.name === 'Old Seller');
  const via = { mode: 'Cash' };
  const staffIds = plan.staff.map(([name]) => (name === 'OFFICE' ? 'S1' : saveStaff(S, { name, joined: '2026-12-01', effectiveFrom: '2026-12' })));
  const unsold = plan.staff.reduce((a, [, b, s]) => a + b - s, 0) + 1; // and one bought on the last day by the office
  const each = Math.floor(plan.stock / unsold);
  let left = plan.stock;
  let i = 0;
  let serial = 0;
  const day = (n) => `2026-12-${String(6 + (n % 21)).padStart(2, '0')}`;
  const buy = (staff, price, date) =>
    createPurchase(S, { date, staff, seller: { name: `Seller ${++i}`, phone: phone(100 + i) }, goods: 'received', byAdmin: true, payNow: price, ...via, lines: [{ cat: 'TV', brand: 'Sony', model: `43 inch B${i}`, serial: `SN${++serial}`, cond: 'Used', price }] }, 'Hawas');
  const stockPrice = (last) => {
    const p = last ? left : each;
    left -= p;
    return p;
  };
  let rest = unsold;
  plan.staff.forEach(([, bought, sold, profit], n) => {
    for (let k = 0; k < bought; k++) {
      const isSold = k < sold;
      const price = isSold ? 20000 + 100 * k : stockPrice(--rest === 0);
      const pb = buy(staffIds[n], price, day(k));
      if (!isSold) continue;
      const share = k === sold - 1 ? profit - Math.floor(profit / sold) * (sold - 1) : Math.floor(profit / sold);
      const unit = S.purchases.find((p) => p.id === pb).lines[0];
      const id = createSale(S, { date: day(k + 1), tax: 'bos', byAdmin: true, buyer: { use: alpha.id, type: 'dealer' }, lines: [{ unit, price: price + share }], recvNow: price + share, ...via, useAdvance: false }, 'Hawas');
      deliverSale(S, id, day(k + 1));
    }
  });
  buy('S1', stockPrice(true), '2026-12-28');
  // what is open at the end: one bill of a seller and of a dealer are paid less
  const lower = (test, amount) => {
    let open = amount;
    for (const p of S.pay.filter(test).reverse()) {
      if (open <= 0) break;
      const cut = Math.min(p.amount - 1, open);
      p.amount -= cut;
      const r = S.receipts.find((x) => x.id === p.rcpt);
      if (r) r.amount -= cut;
      open -= cut;
    }
  };
  const oweOld = Math.min(plan.opening.owe, plan.sellersDue);
  if (plan.opening.owe > oweOld) payOldBalance(S, { contact: old.id, amount: plan.opening.owe - oweOld, date: '2026-12-10', ...via });
  lower((p) => p.kind === 'out' && p.doc.startsWith('PB/'), plan.sellersDue - oweOld);
  const oldDue = Math.min(plan.opening.dealers, plan.dealersDue);
  if (plan.opening.dealers > oldDue) recordDealerReceipt(S, { contact: alpha.id, amount: plan.opening.dealers - oldDue, date: '2026-12-12', ...via, alloc: 'manual', manual: { [`OPEN:${alpha.id}`]: plan.opening.dealers - oldDue } });
  lower((p) => p.kind === 'in' && !p.type && !p.doc.startsWith('OPEN:'), plan.dealersDue - oldDue);
  const person = S.investors.find((p) => p.name === 'Outside Person');
  if (plan.invest) addCapitalEntry(S, { who: person.id, kind: 'introduced', amount: plan.invest, date: '2026-12-20', ...via });
  addExpense(S, { date: '2026-12-15', cat: 'Rent', desc: 'Office rent', amount: Math.round(plan.expenses / 2), byAdmin: true, ...via });
  addExpense(S, { date: '2026-12-22', cat: 'Other', desc: 'Different costs', amount: plan.expenses - Math.round(plan.expenses / 2), byAdmin: true, ...via });
  if (plan.lent) {
    const c = addCredit(S, { to: 'Hawaz', amount: plan.lent, date: '2026-12-24', note: 'Rolling', ...via });
    addCreditReturn(S, c, plan.lent, '2026-12-28', via);
  }
  return { S, alpha, old, person, staffIds, recordPayment };
}
