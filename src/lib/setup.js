// A brand-new, empty company book: no demo records. Created once by the first-run setup.
import { TODAY } from './format.js';
import { DEFAULT_PERIOD_RULES, periodOf } from './periods.js';
import { migrate } from './migrate.js';

export const COLLECTIONS = [
  'users', 'contacts', 'investors', 'contracts', 'withdrawals', 'staff', 'items', 'units', 'purchases', 'sales', 'pay',
  'notes', 'proformas', 'receipts', 'expenses', 'credits', 'leaves', 'advances', 'salPay', 'letters', 'audit',
  'capital', 'closings', 'changes', 'priceList', 'purchaseReturns', 'docs', 'jobs', 'followups',
  'accounts', 'transfers', 'bin', 'salarySheets', 'bankChecks', 'income', 'shares', 'attendance', 'mails', 'waLog',
];

/** Example details that came with the first demo page. They are never used on a real bill. */
export const OLD_DEMO = {
  address: 'Mavoor Road, Kozhikode, Kerala 673004',
  terms: 'Goods once sold will not be taken back except under the written warranty. Subject to Kozhikode jurisdiction.',
};
export const DEFAULT_TERMS = 'Goods once sold will not be taken back except under the written warranty. Subject to Kerala jurisdiction.';

export const DEFAULT_COMPANY = {
  company: 'INMARKX DIGI HUB PRIVATE LIMITED',
  brand: 'MARCX',
  tagline: 'Rebuy the Resold.',
  address: '',
  phone: '',
  email: '',
  gstin: '',
  state: 'Kerala',
};

/** Settings for a new company: business rules keep their defaults; company details come from setup. */
export function defaultSettings(company = {}) {
  return {
    ...DEFAULT_COMPANY,
    pan: '',
    cin: '',
    bank: '',
    upi: '',
    terms: DEFAULT_TERMS,
    costBasis: 'agreed',
    minCash: 25000,
    stockDays: 15,
    minProfit: 2000,
    normalSeries: 'BOS',
    gstCycle: 'monthly',
    kycAbove: 0,
    ewayAbove: 50000,
    loginList: false,
    pendDays: 7,
    recvDays: 3,
    shipDays: 5,
    sellerDays: 7,
    openingDate: TODAY,
    twoStep: true,
    periodRules: DEFAULT_PERIOD_RULES.map((r) => ({ ...r })),
    paidLeave: 1,
    brandCodes: {},
    ...company,
  };
}

/**
 * @param {object} company  settings overrides (company, address, phone, email, gstin, state, opening…)
 * @param {object} owner    { name, username, email, phone, pass } – pass is the password hash
 */
export function createEmptyData(company = {}, owner = null) {
  const settings = defaultSettings(company);
  const firstPeriod = periodOf(TODAY, settings.periodRules);
  const now = new Date().toISOString();
  const data = { version: 5, settings, n: {}, ack: false };
  for (const c of COLLECTIONS) data[c] = [];
  // System row used when the office buys from dealers (not a person, never on payroll).
  data.staff.push({
    id: 'S1',
    name: 'OFFICE',
    phone: settings.phone || '',
    designation: 'Office purchases from dealers',
    joined: TODAY,
    office: true,
    history: [{ from: firstPeriod, basic: 0, allow: 0, other: 0, target: 0, rate: 0, profitPct: 0, bonus: 0 }],
  });
  if (owner) {
    data.users.push({
      id: 'USR1',
      name: owner.name,
      username: owner.username,
      email: owner.email || '',
      phone: owner.phone || '',
      role: 'owner',
      pass: owner.pass,
      active: true,
      admin: true,
      createdAt: now,
      lastLogin: '',
    });
  }
  data.audit.push({ id: 'L1', at: now, user: owner?.name || 'System', action: 'Opened books', ref: '', detail: `Company created: ${settings.company}` });
  return migrate(data);
}
