export const ROLES = {
  owner: {
    label: 'Owner / Partner',
    short: 'Owner',
    tone: 'brand',
    desc: 'Full access, settings, users',
  },
  accountant: {
    label: 'Accountant / CA',
    short: 'CA',
    tone: 'ok',
    desc: 'All books, GST workspace, reports; no settings or users',
  },
  ops: {
    label: 'Office manager',
    short: 'Office',
    tone: 'accent',
    desc: 'Buying, stock, sales, HR & leave; views money',
  },
  staff: {
    label: 'Staff',
    short: 'Staff',
    tone: 'muted',
    desc: 'Own purchases, views stock, own payslip',
  },
  investor: {
    label: 'Investor',
    short: 'Investor',
    tone: 'warn',
    desc: 'Own statement only',
  },
};
const ACCESS_FULL = 'full';
const ACCESS_VIEW = 'view';
const ACCESS_OWN = 'own';
export const PERMISSIONS = {
  owner: {
    items: ACCESS_FULL,
    receipts: ACCESS_FULL,
    performance: ACCESS_FULL,
    hr: ACCESS_FULL,
    gst: ACCESS_FULL,
    home: ACCESS_FULL,
    alerts: ACCESS_FULL,
    stock: ACCESS_FULL,
    purchases: ACCESS_FULL,
    sales: ACCESS_FULL,
    contacts: ACCESS_FULL,
    payments: ACCESS_FULL,
    banking: ACCESS_FULL,
    expenses: ACCESS_FULL,
    credit: ACCESS_FULL,
    reports: ACCESS_FULL,
    investors: ACCESS_FULL,
    payroll: ACCESS_FULL,
    docs: ACCESS_FULL,
    settings: ACCESS_FULL,
    users: ACCESS_FULL,
    audit: ACCESS_VIEW,
  },
  accountant: {
    items: ACCESS_VIEW,
    receipts: ACCESS_FULL,
    performance: ACCESS_VIEW,
    hr: ACCESS_VIEW,
    gst: ACCESS_FULL,
    home: ACCESS_FULL,
    alerts: ACCESS_FULL,
    stock: ACCESS_FULL,
    purchases: ACCESS_FULL,
    sales: ACCESS_FULL,
    contacts: ACCESS_FULL,
    payments: ACCESS_FULL,
    banking: ACCESS_FULL,
    expenses: ACCESS_FULL,
    credit: ACCESS_FULL,
    reports: ACCESS_FULL,
    investors: ACCESS_FULL,
    payroll: ACCESS_FULL,
    docs: ACCESS_FULL,
    audit: ACCESS_VIEW,
  },
  ops: {
    items: ACCESS_FULL,
    receipts: ACCESS_VIEW,
    performance: ACCESS_VIEW,
    hr: ACCESS_FULL,
    gst: ACCESS_VIEW,
    home: ACCESS_FULL,
    alerts: ACCESS_FULL,
    stock: ACCESS_FULL,
    purchases: ACCESS_FULL,
    sales: ACCESS_FULL,
    contacts: ACCESS_FULL,
    payments: ACCESS_VIEW,
    banking: ACCESS_VIEW,
    expenses: ACCESS_VIEW,
    reports: ACCESS_VIEW,
    docs: ACCESS_FULL,
  },
  staff: {
    items: ACCESS_VIEW,
    performance: ACCESS_OWN,
    hr: ACCESS_OWN,
    home: ACCESS_OWN,
    stock: ACCESS_VIEW,
    purchases: ACCESS_OWN,
    sales: ACCESS_VIEW,
    contacts: ACCESS_VIEW,
    payroll: ACCESS_OWN,
  },
  investor: {
    home: ACCESS_OWN,
    investors: ACCESS_OWN,
  },
};
export const can = (e, t, n = 'view') => {
  if (!e) {
    return false;
  }
  let r = PERMISSIONS[e.role]?.[t];
  return r ? n === 'view' || (n === 'own' && r === 'own') || r === 'full' : false;
};
export const isOwnOnly = (e, t) => PERMISSIONS[e?.role]?.[t] === 'own';
export const AREAS = [
  ['home', 'Home'],
  ['alerts', 'Alerts'],
  ['stock', 'Stock room'],
  ['items', 'Items & SKU'],
  ['purchases', 'Purchases'],
  ['sales', 'Sales'],
  ['receipts', 'Dealer receipts'],
  ['contacts', 'Contacts'],
  ['payments', 'Payments'],
  ['banking', 'Cash & Bank'],
  ['expenses', 'Expenses'],
  ['credit', 'Credit'],
  ['reports', 'Reports'],
  ['investors', 'Investors'],
  ['payroll', 'Payroll'],
  ['hr', 'HR, leave & letters'],
  ['performance', 'Staff performance'],
  ['docs', 'Documents'],
  ['gst', 'GST workspace'],
  ['settings', 'Settings'],
  ['users', 'Users & roles'],
  ['audit', 'Audit log'],
];
export async function hashPassword(e) {
  let t = `marcx::${e}`;
  try {
    let e = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
    return [...new Uint8Array(e)].map((e) => e.toString(16).padStart(2, '0')).join('');
  } catch {
    let e = 5381;
    for (let n of t) {
      e = ((e << 5) + e + n.charCodeAt(0)) | 0;
    }
    return `f${(e >>> 0).toString(16)}`;
  }
}
export const passwordProblem = (e) =>
  !e || e.length < 8
    ? 'At least 8 characters'
    : !/[A-Za-z]/.test(e) || !/\d/.test(e)
      ? 'Use letters and numbers'
      : '';
