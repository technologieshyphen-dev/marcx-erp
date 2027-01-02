export const ROLES = {
  owner: {
    label: 'Super admin (Owner)',
    short: 'Super admin',
    tone: 'brand',
    desc: 'Everything: users, settings, approvals, partners and investors, and only this login can delete',
  },
  admin: {
    label: 'Admin',
    short: 'Admin',
    tone: 'brand',
    desc: 'Adds and corrects entries, sees all prices and the profit. Cannot delete, and has no logins, security, “Live”, bill numbers, month rule or partner accounts',
  },
  partner: {
    label: 'Partner (view only)',
    short: 'Partner',
    tone: 'warn',
    desc: 'Sees sales, purchases, stock, profit, investments, Cash & Bank, dues and reports. Changes nothing, except what you tick. No staff salaries, no ID photos, no logins, no settings',
  },
  accountant: {
    label: 'Accountant / CA',
    short: 'CA',
    tone: 'ok',
    desc: 'All books with every price, buyer and profit, GST workspace, reports; no settings or users. Only the owner can make this login',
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
    desc: 'Only their own work: their purchases, sellers and files, the purchase price list, their attendance, leave and salary. No stock, no sales, nothing of the company or of others',
  },
  billing: {
    label: 'Billing – GST bills only',
    short: 'Billing',
    tone: 'accent',
    desc: 'Makes GST bills only, and sees the ones of today. No old prices, buyers, profit or partners',
  },
  investor: {
    label: 'Investor',
    short: 'Investor',
    tone: 'warn',
    desc: 'Sees only their own account: money put in and taken out, profit share, payments. View only',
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
  // No page with old prices, buyers, dues or bank lines: those are for the owner and the admins only.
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
    home: ACCESS_OWN,
    purchases: ACCESS_OWN,
    bills: ACCESS_OWN,
    prices: ACCESS_OWN,
    contacts: ACCESS_OWN, // the sellers they added or bought from
    custdocs: ACCESS_OWN,
    mymoney: ACCESS_OWN,
    attendance: ACCESS_OWN,
    hr: ACCESS_OWN,
    payroll: ACCESS_OWN,
    approvals: ACCESS_OWN,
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
  // Sees how the business is doing and changes nothing. The owner may tick a few actions for one login (PARTNER_ACTIONS).
  partner: {
    home: ACCESS_VIEW,
    today: ACCESS_VIEW,
    stock: ACCESS_VIEW,
    items: ACCESS_VIEW,
    purchases: ACCESS_VIEW,
    sales: ACCESS_VIEW,
    returns: ACCESS_VIEW,
    dues: ACCESS_VIEW,
    contacts: ACCESS_VIEW, // the account of a dealer or seller; no ID numbers, no ID photos
    receipts: ACCESS_VIEW,
    payments: ACCESS_VIEW,
    banking: ACCESS_VIEW,
    expenses: ACCESS_VIEW,
    credit: ACCESS_VIEW,
    reports: ACCESS_VIEW,
    partners: ACCESS_VIEW,
    investors: ACCESS_VIEW,
  },
  investor: {
    home: ACCESS_OWN,
    investors: ACCESS_OWN,
  },
};
// An admin adds and corrects entries and sees the prices and the profit. Deleting, logins, security, "Live", bill numbers, the
// month rule and the accounts of partners and investors are for the owner alone.
PERMISSIONS.admin = Object.fromEntries(Object.entries(PERMISSIONS.owner).filter(([area]) => !['investors', 'users'].includes(area)));
/** They see the whole book, so they sign in with a code as well, and are signed out after 30 minutes without use. */
export const STRONG_ROLES = ['owner', 'admin', 'partner', 'accountant'];
/** Roles that may approve change requests and see everything. */
export const ADMIN_ROLES = ['owner', 'admin'];
export const isAdmin = (u) => !!u && ADMIN_ROLES.includes(u.role);
export const isOwner = (u) => u?.role === 'owner';
/** Partner (view only): reads the whole business, and changes nothing but what the owner ticked. */
export const isPartner = (u) => u?.role === 'partner';
/** Who put money in, what they get, their history: the owner, and a partner to read. Everybody else gets the sums without names (server/policy.js). */
export const seesInvestors = (u) => isOwner(u) || isPartner(u);
/**
 * Old prices: what we paid before, what an item was sold for, who bought it, the profit on an item, dues.
 * Only the owner and the admins (and an accountant, whose login only the owner can make: he works with the whole book).
 * Every other login gets them neither on the screen nor from the server (server/policy.js). What somebody
 * entered today stays readable for him until midnight, so that he can finish the bill and send it.
 */
export const seesPast = (u) => isAdmin(u) || isPartner(u) || u?.role === 'accountant';
export const seesDues = seesPast;
export const seesCost = seesPast;
/** A figure about the whole company (how much stock, how many bills, what was bought or sold in all): never for staff, office or billing. */
export const seesTotals = seesPast;
/** Staff see only their own work: their purchases, sellers and files. Not the stock, not the bills of others, no sum of the company. */
export const ownWorkOnly = (u) => u?.role === 'staff';
/** May this login open the page a link leads to? Used for alerts, which are worked out from what the login has. */
const LINK_AREA = { profit: 'partners', dues: 'dues', party: 'dues', banking: 'banking', payments: 'payments', receipts: 'receipts', expenses: 'expenses', credit: 'credit', reports: 'reports', gst: 'gst', investors: 'investors', payroll: 'payroll', returns: 'returns', settings: 'settings', users: 'users', audit: 'audit', sheet: 'settings' };
export const mayOpen = (u, path) => {
  const page = String(path || '').split(/[/?#]/)[1] || '';
  return !LINK_AREA[page] || !!PERMISSIONS[u?.role]?.[LINK_AREA[page]];
};
/** Which selling price a login sees, everywhere: the owner chooses it in Users & roles. */
export const PRICE_SHOWN = [['retail', 'Retail only'], ['wholesale', 'Wholesale only'], ['both', 'Both']];
/** 'retail' | 'wholesale' | 'both', '' for an investor. The owner and the admins see both. (`wholesale`: the tick of older logins) */
export const priceShown = (u) => (isAdmin(u) || isPartner(u) ? 'both' : !u || u.role === 'investor' ? '' : PRICE_SHOWN.some(([k]) => k === u.priceShown) ? u.priceShown : u.wholesale === true ? 'both' : 'retail');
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
export const roleAdds = (role) => ADD_AREAS.map(([a]) => a).filter((a) => PERMISSIONS[role]?.[a] === 'full' || (role === 'staff' && a === 'purchases'));
/** What the owner may allow a partner who otherwise only looks. Nothing is ticked at first. */
export const PARTNER_ACTIONS = [
  ['expenses', 'May add an expense'],
  ['receipts', 'May record money from a dealer'],
  ['payments', 'May record money paid to a seller'],
];
/** The ticks that make sense for a role. Staff buy; they never sell. */
export const addAreasFor = (role) => (role === 'partner' ? PARTNER_ACTIONS : ADD_AREAS.filter(([a]) => (role === 'staff' ? ['purchases', 'payments'].includes(a) : PERMISSIONS[role]?.[a])));
/** May this login enter something new there? */
export const canAdd = (u, area) => {
  if (!u || u.role === 'investor') return false;
  if (area === 'investors') return isOwner(u);
  if (isAdmin(u)) return true;
  if (isPartner(u)) return Array.isArray(u.adds) && u.adds.includes(area) && PARTNER_ACTIONS.some(([a]) => a === area);
  // paying a seller later than with the bill: only when it is ticked, and only for the own purchases
  if (ownWorkOnly(u) && area === 'payments') return Array.isArray(u.adds) && u.adds.includes('payments');
  if (ownWorkOnly(u) && area !== 'purchases') return false; // staff make no sale, no proforma, no sales return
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
  ['mymoney', 'My transactions'],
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

/** The 4 digits that open the app on one phone. */
export const pinProblem = (v) => (!/^\d{4}$/.test(String(v || '')) ? 'The PIN has 4 digits' : /^(\d)\1{3}$/.test(v) || '0123456789'.includes(v) || '9876543210'.includes(v) ? 'This PIN is too easy. Choose another one' : '');

/** May correct or void money records here: directly (admins) or as a request that the owner or an admin approves. */
export const canAsk = (user, area) => can(user, area, 'full') || (user?.role === 'ops' && can(user, area));
