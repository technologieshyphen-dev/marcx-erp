// The kinds of e-mail the system sends. Each has a switch in Settings (settings.mails), on from the start.
/** [id, label, hint, group] */
export const MAIL_TYPES = [
  ['invest', 'Money put in', 'To the partner or investor', 'Partners and investors'],
  ['withdraw', 'Money taken out', 'To the partner or investor', 'Partners and investors'],
  ['commission', 'Commission paid', 'To the partner or investor', 'Partners and investors'],
  ['profit', 'Profit paid', 'To the investor', 'Partners and investors'],
  ['share', 'Profit share paid', 'To the partner', 'Partners and investors'],
  ['account', 'Other entries on the account', 'Profit share written, moved between accounts, entry cancelled', 'Partners and investors'],
  ['salary', 'Salary slip', 'To the staff member when the salary is paid, with the PDF', 'Staff'],
  ['advance', 'Advance slip', 'To the staff member when an advance is given, with the PDF', 'Staff'],
  ['proforma', 'Proforma invoice', 'To the customer, with the PDF, when you press “E-mail”', 'Customers'],
  ['link', 'Login links', 'First login and “Get a sign-in link by e-mail”', 'Logins and codes'],
  ['login', 'Login codes', 'The code after the password (owner, admins, the CA)', 'Logins and codes'],
  ['security', 'Safety notes', 'New phone or computer, a locked login, a failed backup', 'Logins and codes'],
  ['code', 'Codes for deleting, logins and Settings', 'Always on: without the code nothing can be deleted', 'Logins and codes'],
  ['approval', 'Approval requests', 'With “Approve” and “Reject”', 'For the company'],
  ['report', 'Month report saved', '', 'For the company'],
  ['storage', 'Google Drive almost full', '', 'For the company'],
];
export const ALWAYS_ON = ['code'];
/** Entries of the log from before the kinds had their own names. */
const OLD = { proof: 'Partner / investor', capital: 'Partner / investor' };
export const mailLabel = (kind) => MAIL_TYPES.find(([id]) => id === kind)?.[1] || OLD[kind] || kind;
/** Is this kind switched on? The login code follows “Two-step sign-in”. */
export const mailOn = (settings, kind) => (ALWAYS_ON.includes(kind) ? true : kind === 'login' ? !!settings?.twoStep : settings?.mails?.[kind] !== false);
/** Which kind an entry on a capital account is. */
export const capitalMail = (kind, partner) => ({ introduced: 'invest', withdrawn: 'withdraw', drawings: 'withdraw', profit_paid: partner ? 'share' : 'profit' })[kind] || 'account';
/** Kinds that belong to partners and investors: only the owner sees them in the log. */
export const INVESTOR_MAILS = ['invest', 'withdraw', 'commission', 'profit', 'share', 'account', 'proof'];

/** Expenses that are money for a partner or investor: they lower the profit and never the money he put in. */
export const INVESTOR_CATS = ['Investor profit', 'Investor commission'];
export const PAID_TO_INVESTOR = { 'Investor profit': 'profit', 'Investor commission': 'commission', Commission: 'commission' }; // the last one: entries of before

/**
 * The e-mail a partner or investor gets about his money. kind: see MAIL_TYPES.
 * → { to } when it goes out, or { why } in words when it does not. An account that belongs to a partner ("Momi card") uses his address.
 */
export function investorMail(e, id, kind) {
  const p = (e.investors || []).find((x) => x.id === id);
  const owner = p?.of ? e.investors.find((x) => x.id === p.of) : null;
  const to = p?.email || owner?.email || '';
  if (!p) return { why: '' };
  if (!to) return { why: 'No e-mail saved for this investor' };
  if (p.mailOff || (!p.email && owner?.mailOff)) return { why: `E-mail is switched off for ${p.name}` };
  if (!mailOn(e.settings, kind)) return { why: 'This e-mail is switched off in Settings → E-mails' };
  return { to };
}
