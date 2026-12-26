// Upgrades a stored book to the current data version. Runs once on the server (and on restored backups).
//  v5 → v6: plain Indian partnership terms. Investment "contracts" / "withdrawals" become entries in one
//           capital ledger; partners (Rifan 40 · Momi 30 · Hawaz 30) and two buying teams are added.
import { DEFAULT_TEAMS } from './access.js';
import { normalizeId } from './kyc.js';
import { accountForMode } from './money.js';
import { DEFAULT_PERIOD_RULES, periodOf } from './periods.js';

export const DATA_VERSION = 10;

export const DEFAULT_PARTNERS = [
  { id: 'P-RIFAN', name: 'Rifan', share: 40 },
  { id: 'P-MOMI', name: 'Momi (Muhammed)', share: 30 },
  { id: 'P-HAWAZ', name: 'Hawaz', share: 30 },
];

const first = (s) => String(s || '').trim().toLowerCase().split(/[\s(]/)[0];

export function migrate(state) {
  if (!state || (state.version || 0) >= DATA_VERSION) return state;
  if ((state.version || 0) >= 9) return migrateV10(state);
  if ((state.version || 0) >= 8) return migrateV9(state);
  if ((state.version || 0) >= 7) return migrateV8(state);
  if ((state.version || 0) >= 6) return migrateV7(state);
  const s = state;
  const rules = s.settings?.periodRules || DEFAULT_PERIOD_RULES;
  const startPeriod = periodOf(s.settings?.openingDate || new Date().toISOString().slice(0, 10), rules);
  for (const c of ['investors', 'capital', 'closings', 'changes', 'priceList', 'purchaseReturns', 'contracts', 'withdrawals', 'expenses', 'pay']) {
    s[c] = Array.isArray(s[c]) ? s[c] : [];
  }
  s.settings = { ...s.settings };
  if (!s.settings.teams?.length) s.settings.teams = DEFAULT_TEAMS.map((t) => ({ ...t }));

  // Investors: partner flag → kind; the three main partners always exist.
  s.investors = s.investors.map((i) => ({ ...i, kind: i.kind || (i.partner ? 'partner' : 'investor') }));
  for (const p of DEFAULT_PARTNERS) {
    const found = s.investors.find((i) => first(i.name) === first(p.name));
    if (found) found.kind = 'partner';
    else s.investors.push({ id: p.id, name: p.name, phone: '', kind: 'partner', terms: [] });
  }
  if (!s.settings.profitSplits?.length) {
    const shares = {};
    for (const p of DEFAULT_PARTNERS) shares[s.investors.find((i) => first(i.name) === first(p.name)).id] = p.share;
    s.settings.profitSplits = [{ from: startPeriod, shares, by: 'System', at: new Date().toISOString(), note: 'Rifan 40 · Momi 30 · Hawaz 30' }];
  }

  // Old investment contracts / withdrawals → capital ledger entries.
  for (const c of s.contracts) {
    s.capital.push({
      id: `CAP-${c.id}`,
      date: c.date,
      who: c.inv,
      kind: 'introduced',
      amount: +c.amount || 0,
      mode: c.mode || 'Bank',
      remark: c.remark || 'Capital introduced',
      from: c.id,
      status: 'ok',
    });
    const inv = s.investors.find((i) => i.id === c.inv);
    if (inv && inv.kind === 'investor' && !inv.terms?.length && +c.share > 0) {
      inv.terms = [{ from: periodOf(c.date, rules), method: 'capital_days', pct: +c.share, note: 'Carried over from the old investment record' }];
    }
  }
  for (const w of s.withdrawals) {
    const c = s.contracts.find((x) => x.id === w.contract);
    s.capital.push({
      id: `CAP-${w.id}`,
      date: w.date,
      who: c?.inv || '',
      kind: w.kind === 'profit' ? 'profit_paid' : 'withdrawn',
      amount: +w.amount || 0,
      mode: w.mode || 'Bank',
      remark: w.remark || '',
      from: w.id,
      status: 'ok',
    });
  }
  s.contracts = [];
  s.withdrawals = [];
  s.investors.forEach((i) => {
    i.terms ||= [];
    delete i.partner;
  });
  s.purchases = (s.purchases || []).map(({ fund, ...p }) => p);
  // Staff logins need a team for the price list: default retail, the office buys wholesale.
  (s.users || []).forEach((u) => {
    if (u.role === 'staff' && !u.team) u.team = 'retail';
  });
  (s.staff || []).forEach((st) => {
    if (!st.team) st.team = st.office ? 'wholesale' : (s.users || []).find((u) => u.staffId === st.id)?.team || '';
  });
  s.version = 6;
  return migrateV7(s);
}

//  v6 → v7: documents on purchases, repair job cards, follow-ups, stock locations, 15-day ageing alert.
function migrateV7(s) {
  for (const c of ['docs', 'jobs', 'followups']) s[c] = Array.isArray(s[c]) ? s[c] : [];
  s.settings = { ...s.settings };
  if (!s.settings.locations?.length) s.settings.locations = ['Office', 'Godown', 'In transit to Chennai', 'With dealer (on approval)', 'Damaged / Repair'];
  if (!s.settings.stockDays || s.settings.stockDays > 15) s.settings.stockDays = 15;
  if (s.settings.billRequiredAbove == null) s.settings.billRequiredAbove = 0;
  s.version = 7;
  return migrateV8(s);
}

//  v7 → v8: roles as agreed — Hawas super admin (owner), Rifan partner / admin. Only when another active
//           owner remains, so nobody is ever left without a super admin. Staff logins get a team.
function migrateV8(s) {
  const first = (x) => String(x || '').trim().toLowerCase().split(/[\s(]/)[0];
  const isRifan = (u) => first(u.name) === 'rifan' || first(u.username) === 'rifan';
  const owners = (s.users || []).filter((u) => u.role === 'owner' && u.active !== false);
  const rifan = owners.filter(isRifan);
  if (rifan.length && owners.length > rifan.length) {
    rifan.forEach((u) => (u.role = 'admin'));
    (s.audit ||= []).unshift({
      id: `L-v8-${Date.now().toString(36)}`,
      at: new Date().toISOString(),
      user: 'System (upgrade)',
      action: 'Changed role',
      ref: rifan.map((u) => u.name).join(', '),
      detail: 'Owner → Partner / Admin (as agreed: Hawas super admin, Rifan partner / admin)',
    });
  }
  (s.users || []).forEach((u) => {
    if (u.role === 'staff' && !u.team) u.team = 'retail';
  });
  s.version = 8;
  return migrateV9(s);
}

//  v8 → v9: seller ID kept as last 4 digits only, ID photos belong to the seller, new sale / KYC settings.
function migrateV9(s) {
  const today = new Date().toISOString();
  s.settings = { ...s.settings };
  const defaults = { minProfit: 2000, normalSeries: 'BOS', gstCycle: 'monthly', kycAbove: 0, ewayAbove: 50000 };
  for (const [k, v] of Object.entries(defaults)) if (s.settings[k] == null) s.settings[k] = v;
  s.settings.loginList = false; // the sign-in page no longer lists the logins unless an admin turns it on
  let masked = 0;
  (s.contacts || []).forEach((k) => {
    if (!k.idno) return;
    const n = normalizeId(k.idno);
    if (n.pan) Object.assign(k, { pan: k.pan || n.pan, idno: '' });
    else if (n.idno !== k.idno) (k.idno = n.idno), masked++;
  });
  // Drafts and requests keep a copy of what was typed: shorten the number there too.
  (s.changes || []).forEach((c) => {
    for (const seller of [c.args?.seller, c.args?.args?.seller]) if (seller?.idno) Object.assign(seller, { idno: '', ...normalizeId(seller.idno) });
  });
  (s.docs || []).forEach((d) => {
    if (d.type !== 'seller_id') return;
    d.type = 'other_id';
    d.contact = d.contact || (s.purchases || []).find((p) => p.id === d.pb)?.contact || '';
    d.masked = false; // saved before masking existed — an admin should replace it with a masked photo
  });
  (s.items || []).forEach((i) => {
    if (i.cat === 'AC' && +i.gst === 28) i.gst = 18;
  });
  for (const c of ['receipts', 'notes', 'proformas', 'salPay', 'letters', 'leaves']) s[c] = Array.isArray(s[c]) ? s[c] : [];
  (s.audit ||= []).unshift({
    id: `L-v9-${Date.now().toString(36)}`,
    at: today,
    user: 'System (upgrade)',
    action: 'Upgraded the book',
    ref: 'version 9',
    detail: `Seller ID numbers shortened to the last 4 digits: ${masked}. Drive folders by month and category.`,
  });
  s.version = 9;
  return migrateV10(s);
}

/** "Federal Bank, A/c 12345678901234, IFSC …" (printed on bills) → { name, last4 }. */
function bankFrom(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const digits = t.match(/\d[\d ]{7,20}\d/)?.[0].replace(/ /g, '') || '';
  const name = (t.split(/[,\n·|:;]|\ba\/?c\b|account|\d/i).map((x) => x.replace(/[-–\s]+$/, '').trim()).find((x) => /bank|[a-z]{3}/i.test(x)) || '').slice(0, 40);
  return { name: name || 'Bank account', last4: digits.slice(-4) };
}

//  v9 → v10 (update of 26 December): money accounts with opening balances, an account on every money entry,
//           moves between accounts, recycle bin, salary sheets, bank statement checks.
function migrateV10(s) {
  const now = new Date().toISOString();
  s.settings = { ...s.settings };
  const S = s.settings;
  for (const c of ['accounts', 'transfers', 'bin', 'salarySheets', 'bankChecks', 'pay', 'expenses', 'credits', 'advances', 'salPay', 'capital', 'jobs', 'sales', 'receipts', 'purchases']) s[c] = Array.isArray(s[c]) ? s[c] : [];
  const openingDate = S.openingDate || now.slice(0, 10);
  if (!s.accounts.length) {
    const opening = +S.opening || 0;
    const inCash = S.openingMode === 'Cash';
    const bank = bankFrom(S.bank);
    s.accounts.push(
      { id: 'A-CASH', kind: 'cash', name: 'Cash in hand', opening: inCash ? opening : 0, openingDate, counted: inCash && opening > 0, closed: false },
      { id: 'A-BANK', kind: 'bank', ...bank, opening: inCash ? 0 : opening, openingDate, counted: !inCash && opening > 0, closed: false },
      { id: 'A-UPI', kind: 'upi', name: 'UPI', bank: 'A-BANK', handle: S.upi || '', closed: false }
    );
  }
  delete S.opening; // it is on the money accounts now
  delete S.openingMode;
  const at = (mode) => accountForMode(s, mode || 'Cash')?.id || '';
  let stamped = 0;
  const put = (r, mode = r.mode, field = 'acct') => {
    if (r[field]) return;
    r[field] = at(mode);
    stamped++;
  };
  s.pay.forEach((r) => r.type !== 'realloc' && put(r));
  s.receipts.forEach((r) => put(r));
  s.expenses.forEach((r) => put(r));
  s.credits.forEach((r) => (put(r), (r.returns || []).forEach((x) => put(x))));
  s.advances.forEach((r) => put(r));
  s.salPay.forEach((r) => put(r));
  s.capital.forEach((r) => !['profit_credit', 'loss_debit'].includes(r.kind) && put(r, r.mode || 'Bank'));
  s.jobs.forEach((r) => r.status === 'Done' && +r.cost > 0 && put(r));
  s.sales.forEach((r) => (+r.exp > 0 || +r.comm > 0) && put(r, r.expMode || 'Cash', 'expAcct'));
  const rules = S.periodRules || DEFAULT_PERIOD_RULES;
  // Live payroll begins with January 2027; December is added from the Excel sheet. Books that already paid salaries go on as before.
  if (!S.payrollFrom) {
    const first = periodOf(openingDate, rules);
    S.payrollFrom = s.salPay.length || first > '2027-01' ? first : '2027-01';
  }
  if (S.retypeAbove == null) S.retypeAbove = 50000;
  if (S.weeklyOff == null) S.weeklyOff = 'Sunday';
  (s.audit ||= []).unshift({
    id: `L-v10-${Date.now().toString(36)}`,
    at: now,
    user: 'System (upgrade)',
    action: 'Upgraded the book',
    ref: 'version 10',
    detail: `Money accounts: ${s.accounts.map((a) => a.name).join(', ')}. ${stamped} money entries now name their account.`,
  });
  s.version = DATA_VERSION;
  return s;
}
