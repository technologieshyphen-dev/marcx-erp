export const ROLES = {
  owner: {
    label: 'Super admin (Owner)',
    short: 'Super admin',
    tone: 'brand',
    desc: 'Everything: users, settings, approvals, partners and investors, and only this login can delete',
  },
  admin: {
    label: 'Partner / Admin',
    short: 'Admin',
    tone: 'brand',
    desc: 'Same as super admin, but cannot delete, sees no partner or investor account, and cannot change owner or admin logins',
  },
  accountant: {
    label: 'Accountant / CA',
    short: 'CA',
    tone: 'ok',
    desc: 'All books with every price, buyer and profit, GST workspace, reports; no settings or users. Only Hawas can make this login',
  },
  ops: {
    label: 'Office manager',
    short: 'Office',
    tone: 'accent',
    desc: 'Buying, stock, sales, documents, HR & leave. No old prices, buyers, dues, profit or bank',
  },
  staff: {
    label: 'Staff',
    short: 'Staff',
    tone: 'muted',
    desc: 'Attendance, leave and pay of their own; adds purchases and sales; sees the retail price. No old prices, no buyers, no cost, profit or cash',
  },
  billing: {
    label: 'Billing – GST bills only',
    short: 'Billing',
    tone: 'accent',
    desc: 'Makes GST bills only, and sees the ones of today. No old prices, buyers, profit or partners',
  },
  investor: {
    label: 'Partner / investor (own account only)',
    short: 'Investor',
    tone: 'warn',
    desc: 'Reads only their own account: money put in, profit share, payments. Nothing else',
  },
};
const ACCESS_FULL = 'full';
const ACCESS_VIEW = 'view';
const ACCESS_OWN = 'own';
export const PERMISSIONS = {
  owner: {
    items: ACCESS_FULL,
    receipts: ACCESS_FULL,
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
    attendance: ACCESS_FULL,
    staffprofit: ACCESS_FULL,
    today: ACCESS_FULL,
    dues: ACCESS_FULL,
  },
  accountant: {
    items: ACCESS_VIEW,
    attendance: ACCESS_VIEW,
    today: ACCESS_VIEW,
    dues: ACCESS_VIEW,
    receipts: ACCESS_FULL,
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
  // No page with old prices, buyers, dues or bank lines: those are for Hawas and Rifan only.
  ops: {
    items: ACCESS_FULL,
    attendance: ACCESS_FULL,
    hr: ACCESS_FULL,
    home: ACCESS_FULL,
    alerts: ACCESS_FULL,
    stock: ACCESS_FULL,
    purchases: ACCESS_FULL,
    sales: ACCESS_FULL,
    contacts: ACCESS_FULL,
    expenses: ACCESS_VIEW,
    docs: ACCESS_FULL,
    approvals: ACCESS_OWN,
    prices: ACCESS_VIEW,
    bills: ACCESS_FULL,
    followups: ACCESS_FULL,
    custdocs: ACCESS_FULL,
  },
  staff: {
    items: ACCESS_VIEW,
    attendance: ACCESS_OWN,
    staffprofit: ACCESS_OWN,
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
    approvals: ACCESS_OWN,
    prices: ACCESS_OWN,
    followups: ACCESS_OWN,
    custdocs: ACCESS_VIEW,
  },
  investor: {
    home: ACCESS_OWN,
    investors: ACCESS_OWN,
  },
};
// Admin (Rifan) has the same powers as the super admin; saveUser stops admins changing owner/admin logins.
// The accounts of partners and investors are for the owner alone.
PERMISSIONS.admin = Object.fromEntries(Object.entries(PERMISSIONS.owner).filter(([area]) => area !== 'investors'));
/** Roles that may approve change requests and see everything. */
export const ADMIN_ROLES = ['owner', 'admin'];
export const isAdmin = (u) => !!u && ADMIN_ROLES.includes(u.role);
export const isOwner = (u) => u?.role === 'owner';
/** Who put money in, what they get, their history: only Hawas. Everybody else gets the sums without names (server/policy.js). */
export const seesInvestors = isOwner;
/**
 * Old prices: what we paid before, what an item was sold for, who bought it, the profit on an item, dues.
 * Only Hawas and Rifan (and an accountant, whose login only Hawas can make: he works with the whole book).
 * Every other login gets them neither on the screen nor from the server (server/policy.js). What somebody
 * entered today stays readable for him until midnight, so that he can finish the bill and send it.
 */
export const seesPast = (u) => isAdmin(u) || u?.role === 'accountant';
export const seesDues = seesPast;
export const seesCost = seesPast;
/** Today's buying rate from the Prices page: Hawas can hide it from everybody who does not see the old prices (Settings). */
export const seesRange = (u, settings) => seesPast(u) || (!!u && ['staff', 'ops'].includes(u.role) && settings?.staffSeesRange !== false);
/** May this login open the page a link leads to? Used for alerts, which are worked out from what the login has. */
const LINK_AREA = { profit: 'partners', dues: 'dues', party: 'dues', banking: 'banking', payments: 'payments', receipts: 'receipts', expenses: 'expenses', credit: 'credit', reports: 'reports', gst: 'gst', investors: 'investors', payroll: 'payroll', returns: 'returns', settings: 'settings', users: 'users', audit: 'audit', sheet: 'settings' };
export const mayOpen = (u, path) => {
  const page = String(path || '').split(/[/?#]/)[1] || '';
  return !LINK_AREA[page] || !!PERMISSIONS[u?.role]?.[LINK_AREA[page]];
};
/** Which selling price a login sees, everywhere: Hawas chooses it in Users & roles. */
export const PRICE_SHOWN = [['retail', 'Retail only'], ['wholesale', 'Wholesale only'], ['both', 'Both']];
/** 'retail' | 'wholesale' | 'both', '' for an investor. The owner and the admins see both. (`wholesale`: the tick of older logins) */
export const priceShown = (u) => (isAdmin(u) ? 'both' : !u || u.role === 'investor' ? '' : PRICE_SHOWN.some(([k]) => k === u.priceShown) ? u.priceShown : u.wholesale === true ? 'both' : 'retail');
export const seesWholesale = (u) => ['wholesale', 'both'].includes(priceShown(u));
export const seesRetail = (u) => ['retail', 'both'].includes(priceShown(u));
/** Pages whose "New / Add" button the owner can switch on or off for each login. */
export const ADD_AREAS = [
  ['purchases', 'Purchases'],
  ['sales', 'Sales'],
  ['receipts', 'Receipts (money from dealers)'],
  ['payments', 'Payments (money to sellers)'],
  ['expenses', 'Expenses'],
  ['credit', 'Credit (Kadam)'],
  ['payroll', 'Payroll'],
];
/** Where this role can add when nothing is chosen for the login. */
export const roleAdds = (role) => ADD_AREAS.map(([a]) => a).filter((a) => PERMISSIONS[role]?.[a] === 'full' || (role === 'staff' && ['purchases', 'sales'].includes(a)));
/** May this login enter something new there? */
export const canAdd = (u, area) => {
  if (!u || u.role === 'investor') return false;
  if (area === 'investors') return isOwner(u);
  if (isAdmin(u)) return true;
  if (!PERMISSIONS[u.role]?.[area]) return false; // a page the role cannot open
  return (Array.isArray(u.adds) ? u.adds : roleAdds(u.role)).includes(area);
};
export const can = (e, t, n = 'view') => {
  if (!e) {
    return false;
  }
  let r = PERMISSIONS[e.role]?.[t];
  if (n !== 'view' && Array.isArray(e.adds) && !isAdmin(e) && ADD_AREAS.some(([a]) => a === t) && !e.adds.includes(t)) return false;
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
  ['docs', 'Documents'],
  ['gst', 'GST workspace'],
  ['settings', 'Settings'],
  ['users', 'Users & roles'],
  ['audit', 'Audit log'],
  ['approvals', 'Approvals'],
  ['prices', 'Prices'],
  ['partners', 'Profit'],
  ['attendance', 'Attendance'],
  ['staffprofit', 'Staff profit report'],
  ['today', 'Today & all transactions'],
  ['dues', 'Who owes whom'],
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
