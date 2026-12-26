export const ROLES = {
  owner: {
    label: 'Super admin (Owner)',
    short: 'Super admin',
    tone: 'brand',
    desc: 'Everything: users, settings, approvals, partners',
  },
  admin: {
    label: 'Partner / Admin',
    short: 'Admin',
    tone: 'brand',
    desc: 'Same as super admin, but cannot change owner or admin logins',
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
    desc: 'Own team price list & purchases, views stock, own payslip — no profit or investor data',
  },
  billing: {
    label: 'Billing – GST bills only',
    short: 'Billing',
    tone: 'accent',
    desc: 'Creates and sees only GST bills (and their notes / returns); no purchase prices, profit or partners',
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
    approvals: ACCESS_FULL,
    prices: ACCESS_FULL,
    partners: ACCESS_FULL,
    returns: ACCESS_FULL,
    exports: ACCESS_FULL,
    bills: ACCESS_FULL,
    followups: ACCESS_FULL,
    custdocs: ACCESS_FULL,
    bin: ACCESS_FULL,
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
    approvals: ACCESS_OWN,
    prices: ACCESS_VIEW,
    partners: ACCESS_VIEW,
    returns: ACCESS_FULL,
    exports: ACCESS_FULL,
    bills: ACCESS_VIEW,
    followups: ACCESS_FULL,
    custdocs: ACCESS_FULL,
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
    approvals: ACCESS_OWN,
    prices: ACCESS_VIEW,
    returns: ACCESS_FULL,
    exports: ACCESS_FULL,
    bills: ACCESS_FULL,
    followups: ACCESS_FULL,
    custdocs: ACCESS_FULL,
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
    approvals: ACCESS_OWN,
    prices: ACCESS_OWN,
    bills: ACCESS_OWN,
    followups: ACCESS_OWN,
    custdocs: ACCESS_VIEW,
  },
  billing: {
    home: ACCESS_OWN,
    stock: ACCESS_VIEW,
    items: ACCESS_VIEW,
    sales: ACCESS_FULL,
    contacts: ACCESS_FULL,
    docs: ACCESS_VIEW,
    returns: ACCESS_FULL,
    approvals: ACCESS_OWN,
    followups: ACCESS_OWN,
    custdocs: ACCESS_VIEW,
  },
  investor: {
    home: ACCESS_OWN,
    investors: ACCESS_OWN,
  },
};
// Admin (Rifan) has the same powers as the super admin; saveUser stops admins changing owner/admin logins.
PERMISSIONS.admin = { ...PERMISSIONS.owner };
/** Roles that may approve change requests and see everything. */
export const ADMIN_ROLES = ['owner', 'admin'];
export const isAdmin = (u) => !!u && ADMIN_ROLES.includes(u.role);
/** Purchase cost, profit and partner figures are hidden from these roles (also removed by the server). */
/** Staff logins do not carry the receipts, so what a dealer paid or still owes is not shown to them (it would be wrong). */
export const seesDues = (u) => !!u && !['staff', 'investor'].includes(u.role);
export const seesCost = (u) => !!u && !['staff', 'billing', 'investor'].includes(u.role);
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
  ['approvals', 'Approvals'],
  ['prices', 'Purchase price ranges'],
  ['partners', 'Partners & profit'],
  ['returns', 'Returns'],
  ['exports', 'Bulk export'],
  ['bills', 'Seller bills & documents'],
  ['followups', 'Follow-ups'],
  ['custdocs', 'Customer documents'],
  ['bin', 'Recycle bin'],
];
export const DEFAULT_TEAMS = [
  { id: 'wholesale', name: 'Wholesale team', note: 'Buys from dealers' },
  { id: 'retail', name: 'Retail team', note: 'Buys from direct customers' },
];
export const teamsOf = (settings) => (settings?.teams?.length ? settings.teams : DEFAULT_TEAMS);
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

/** May correct or void money records here: directly (admins) or as a request that Hawas or Rifan approves. */
export const canAsk = (user, area) => can(user, area, 'full') || (user?.role === 'ops' && can(user, area));
