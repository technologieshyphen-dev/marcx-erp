// Upgrades a stored book to the current data version. Runs once on the server (and on restored backups).
//  v5 → v6: plain Indian partnership terms. Investment "contracts" / "withdrawals" become entries in one
//           capital ledger; partners (Rifan 40 · Momi 30 · Hawaz 30) and two buying teams are added.
import { DEFAULT_TEAMS } from './access.js';
import { DEFAULT_PERIOD_RULES, periodOf } from './periods.js';

export const DATA_VERSION = 8;

export const DEFAULT_PARTNERS = [
  { id: 'P-RIFAN', name: 'Rifan', share: 40 },
  { id: 'P-MOMI', name: 'Momi (Muhammed)', share: 30 },
  { id: 'P-HAWAZ', name: 'Hawaz', share: 30 },
];

const first = (s) => String(s || '').trim().toLowerCase().split(/[\s(]/)[0];

export function migrate(state) {
  if (!state || (state.version || 0) >= DATA_VERSION) return state;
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
  s.version = DATA_VERSION;
  return s;
}
