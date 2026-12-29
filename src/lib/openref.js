// Any number or id that is shown in a list → the screen that opens that record.
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { can } from './access.js';
import { billName } from './series.js';
import { useStore } from '../store.jsx';

export function refPath(S, user, ref) {
  const id = String(ref || '').trim();
  if (!id) return '';
  const q = encodeURIComponent(id);
  const has = (list) => (list || []).some((x) => x.id === id);
  const go = (area, path) => (can(user, area) ? path : '');
  if (has(S.sales)) return go('sales', `/sales?open=${q}`);
  if (has(S.purchases)) return go('purchases', `/purchases?open=${q}`);
  if (has(S.receipts)) return go('receipts', `/receipts?open=${q}`);
  if (has(S.notes)) return go('docs', `/docs?open=${encodeURIComponent(`CN:${id}`)}`);
  if (has(S.purchaseReturns)) return go('docs', `/docs?open=${encodeURIComponent(`PRN:${id}`)}`);
  if (has(S.proformas)) return go('docs', `/docs?open=${encodeURIComponent(`PF:${id}`)}`);
  if (has(S.expenses)) return go('expenses', `/expenses?open=${q}`);
  if (has(S.income)) return go('expenses', `/expenses?f=income&open=${q}`);
  if (has(S.credits)) return go('credit', `/credit?open=${q}`);
  if (has(S.contacts)) return go('contacts', `/party/${q}`);
  if (has(S.transfers)) return go('banking', '/banking');
  if (has(S.changes)) return go('approvals', '/approvals');
  if (has(S.jobs)) return go('stock', '/stock?f=repair');
  // the sheet's number of a December bill, e.g. MRC-386
  const bill = /^[A-Z]{2,5}-\d+$/i.test(id) && (S.sales || []).find((s) => billName(s) === id.toUpperCase());
  if (bill) return go('sales', `/sales?open=${encodeURIComponent(bill.id)}`);
  const unit = (S.units || []).find((u) => u.id === id || (u.serial && u.serial === id));
  if (unit) return go('stock', `/stock?unit=${encodeURIComponent(unit.id)}`);
  const pay = (S.pay || []).find((p) => p.id === id);
  if (pay) return refPath(S, user, pay.rcpt || pay.doc);
  const adv = [...(S.advances || []), ...(S.salPay || [])].find((x) => x.id === id);
  if (adv) return go('payroll', `/payroll?staff=${encodeURIComponent(adv.staff)}`);
  const cap = (S.capital || []).find((x) => x.id === id);
  if (cap?.who) return go('investors', `/investors?open=${encodeURIComponent(cap.who)}`);
  const kind = [['salPay', 'payroll', '/payroll'], ['advances', 'payroll', '/payroll'], ['capital', 'investors', '/investors'], ['leaves', 'hr', '/hr']].find(([c]) => has(S[c]));
  if (kind) return go(kind[1], kind[2]);
  const who = (S.contacts || []).find((k) => k.name === id);
  if (who) return go('contacts', `/party/${encodeURIComponent(who.id)}`);
  const st = (S.staff || []).find((k) => k.name === id);
  return st ? go('payroll', `/payroll?staff=${encodeURIComponent(st.id)}`) : '';
}

/** → open(ref, …other refs): opens the first one that has a screen. */
export function useOpenRef() {
  const { S, user, toast } = useStore();
  const nav = useNavigate();
  return useCallback(
    (...refs) => {
      const to = refs.map((r) => refPath(S, user, r)).find(Boolean);
      if (to) nav(to);
      else toast('This entry has no screen of its own', 'neg');
    },
    [S, user, nav, toast]
  );
}
